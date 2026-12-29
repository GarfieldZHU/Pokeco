import type { TerrainEffects, TerrainEffectFactory, TerrainEffectFrame, TerrainEffectSheet, TerrainEffectsOptions } from './terrain-effects.js';
import type { TileSink } from './sheet-texture.js';

// Texture residency is shared across atlas instances, independently of decoded ImageBitmaps.
const budget = 24 * 1024 * 1024;
const resident = new Map<WebGLTexture, { owner: GpuTerrain; image: ImageBitmap; bytes: number }>();
let used = 0;

const vertexSource = `#version 300 es
precision highp float;
uniform vec2 resolution;
uniform vec4 destination;
uniform vec4 source;
out vec2 uv;
out vec2 screen;
void main() {
  vec2 corner = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  screen = destination.xy + corner * destination.zw;
  vec2 p = screen / resolution;
  gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0., 1.);
  uv = source.xy + corner * source.zw;
}`;
const fragmentSource = `#version 300 es
precision highp float;
uniform sampler2D tile;
in vec2 uv;
out vec4 color;
void main() { color = texture(tile, uv); }`;

function shader(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const result = gl.createShader(type);
  if (!result) throw new Error('Terrain shader unavailable');
  gl.shaderSource(result, source);
  gl.compileShader(result);
  if (!gl.getShaderParameter(result, gl.COMPILE_STATUS)) {
    gl.deleteShader(result);
    throw new Error('Terrain shader compilation failed');
  }
  return result;
}

function program(gl: WebGL2RenderingContext, fragment = fragmentSource) {
  const result = gl.createProgram();
  if (!result) throw new Error('Terrain program unavailable');
  try {
    for (const [type, source] of [[gl.VERTEX_SHADER, vertexSource], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const stage = shader(gl, type, source);
      gl.attachShader(result, stage);
      gl.deleteShader(stage);
    }
    gl.linkProgram(result);
    if (!gl.getProgramParameter(result, gl.LINK_STATUS)) throw new Error('Terrain program linking failed');
    return result;
  } catch (error) {
    gl.deleteProgram(result);
    throw error;
  }
}

export type TerrainCompositorFactory = (canvas: HTMLCanvasElement, redraw: () => void) => GpuTerrain | undefined;

type Quad = { image: ImageBitmap; source: readonly [number, number, number, number]; destination: readonly [number, number, number, number]; sheet?: TerrainEffectSheet };

export class GpuTerrain implements TileSink {
  readonly canvas: HTMLCanvasElement;
  readonly backing: CanvasRenderingContext2D;
  private readonly textures = new Map<ImageBitmap, WebGLTexture>();
  private pipeline?: WebGLProgram;
  private resolution: WebGLUniformLocation | null = null;
  private destination: WebGLUniformLocation | null = null;
  private source: WebGLUniformLocation | null = null;
  private maxSize = 0;
  private failed = false;
  private lost = false;
  private draws = 0;
  private visible = false;
  private frameKey?: string;
  private renderedFrames = 0;
  private pendingKey?: string;
  private cssSize = '';
  private uploads = 0;
  private readonly lifecycle = new AbortController();
  private effects?: TerrainEffects;
  private pendingEffects?: TerrainEffectsOptions;
  private sheetFrame?: TerrainEffectSheet;
  private effectFrame?: TerrainEffectFrame;
  private quads: Quad[] = [];
  private vectorSheets: TerrainEffectSheet[] = [];
  private animation?: number;
  private lastAnimation = 0;
  private readonly originalPosition: string;

  private readonly foreground: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly redraw: () => void;

  constructor(foreground: HTMLCanvasElement, gl: WebGL2RenderingContext,
    backing: CanvasRenderingContext2D, redraw: () => void, effectFactory?: TerrainEffectFactory) {
    this.foreground = foreground;
    this.gl = gl;
    this.redraw = redraw;
    this.canvas = gl.canvas as HTMLCanvasElement;
    this.backing = backing;
    this.originalPosition = foreground.style.position;
    this.effects = effectFactory?.(gl, () => { this.frameKey = undefined; this.redraw(); });
    try { this.initialize(); } catch (error) { this.effects?.destroy(); throw error; }
    const options = { signal: this.lifecycle.signal };
    this.canvas.addEventListener('webglcontextlost', event => {
      event.preventDefault();
      this.lost = true;
      this.pipeline = undefined;
      this.clearTextures();
      this.effects?.reset();
      this.hide();
      this.redraw();
    }, options);
    this.canvas.addEventListener('webglcontextrestored', () => {
      this.lost = false;
      try { this.initialize(); this.failed = false; } catch { this.failed = true; }
      this.redraw();
    }, options);
    for (const [canvas, name] of [[backing.canvas, 'backing'], [this.canvas, 'tiles']] as const) {
      canvas.dataset.terrainPlane = name;
      canvas.setAttribute('aria-hidden', 'true');
      canvas.style.cssText = 'position:absolute;pointer-events:none;display:none';
      foreground.before(canvas);
    }
    foreground.style.position = 'relative';
    foreground.ownerDocument.addEventListener('visibilitychange', () => {
      if (!foreground.ownerDocument.hidden) {
        this.frameKey = undefined;
        this.redraw();
      }
    }, options);
  }

  private initialize(): void {
    const gl = this.gl;
    this.pipeline = program(gl, this.effects?.fragment);
    gl.useProgram(this.pipeline);
    this.resolution = gl.getUniformLocation(this.pipeline, 'resolution');
    this.destination = gl.getUniformLocation(this.pipeline, 'destination');
    this.source = gl.getUniformLocation(this.pipeline, 'source');
    gl.uniform1i(gl.getUniformLocation(this.pipeline, 'tile'), 0);
    gl.enable(gl.BLEND);
    // SheetTexture decodes explicitly premultiplied ImageBitmaps. Keep the
    // framebuffer premultiplied for the browser compositor as well.
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
    if (this.effects) this.effects.initialize(this.pipeline);
    this.maxSize = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), gl.getParameter(gl.MAX_RENDERBUFFER_SIZE));
  }

  begin(width: number, height: number, cssWidth: number, cssHeight: number, key: string, frame?: TerrainEffectFrame): false | 'paint' | 'reuse' {
    if (this.failed || this.lost || this.gl.isContextLost() || width * height > 8_388_608 ||
        width > this.maxSize || height > this.maxSize || !width || !height) {
      this.hide();
      return false;
    }
    // The browser retains the last presented canvas image while the foreground
    // changes. Camera, terrain visibility, size and tile revision are in the key.
    if (this.visible && this.frameKey === key) return 'reuse';
    this.pendingKey = key;
    this.effectFrame = frame;
    this.quads = [];
    this.vectorSheets = [];
    this.sheetFrame = undefined;
    const size = `${cssWidth}:${cssHeight}`;
    for (const canvas of [this.backing.canvas, this.canvas]) {
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      if (size !== this.cssSize || !this.visible) {
        canvas.style.left = `${this.foreground.offsetLeft}px`;
        canvas.style.top = `${this.foreground.offsetTop}px`;
        canvas.style.width = `${cssWidth}px`;
        canvas.style.height = `${cssHeight}px`;
      }
    }
    this.cssSize = size;
    if (this.gl.drawingBufferWidth !== width || this.gl.drawingBufferHeight !== height) {
      this.hide();
      return false;
    }
    this.draws = 0;
    this.gl.viewport(0, 0, width, height);
    this.gl.clear(this.gl.COLOR_BUFFER_BIT);
    this.gl.uniform2f(this.resolution, width, height);
    this.effects?.begin(frame, performance.now());
    this.renderedFrames++;
    return 'paint';
  }

  private texture(image: ImageBitmap): WebGLTexture | undefined {
    this.gl.activeTexture(this.gl.TEXTURE0);
    let texture = this.textures.get(image);
    if (texture) {
      const entry = resident.get(texture)!;
      resident.delete(texture);
      resident.set(texture, entry);
      this.gl.bindTexture(this.gl.TEXTURE_2D, texture);
      return texture;
    }
    const gl = this.gl;
    const bytes = image.width * image.height * 4;
    if (bytes > budget || image.width > this.maxSize || image.height > this.maxSize) return;
    while (used + bytes > budget) {
      const entry = resident.values().next().value!;
      entry.owner.drop(entry.image);
    }
    texture = gl.createTexture() ?? undefined;
    if (!texture) return;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      if (gl.getError() !== gl.NO_ERROR) throw new Error('Terrain texture upload failed');
    } catch {
      gl.deleteTexture(texture);
      return;
    }
    this.textures.set(image, texture);
    resident.set(texture, { owner: this, image, bytes });
    used += bytes;
    this.uploads++;
    return texture;
  }

  setSheet(sheet: TerrainEffectSheet): void {
    this.sheetFrame = sheet;
    if (!sheet.textured && this.effects?.waterEnabled) {
      this.vectorSheets.push(sheet);
      this.effects.vectorWater(sheet);
    }
  }
  get supportsEffects(): boolean { return !!this.effects; }
  get waterEnabled(): boolean { return !!this.effects?.waterEnabled; }
  configureEffects(options: TerrainEffectsOptions): void {
    if (!this.effects) {
      const loading = this.pendingEffects;
      this.pendingEffects = options;
      if (!loading) void import('./terrain-effects.js').then(({ createTerrainEffects }) => {
        if (this.lifecycle.signal.aborted || this.failed) return;
        const previous = this.pipeline;
        this.effects = createTerrainEffects(this.pendingEffects!)(this.gl, () => {
          this.frameKey = undefined;
          this.redraw();
        });
        this.pendingEffects = undefined;
        // Context restoration initializes the latest requested program itself.
        if (this.lost) return;
        try {
          this.initialize();
        } catch {
          this.failed = true;
          this.hide();
        }
        if (previous && previous !== this.pipeline) this.gl.deleteProgram(previous);
        this.frameKey = undefined;
        this.redraw();
      }).catch(() => { this.pendingEffects = undefined; });
      return;
    }
    this.effects.configure(options);
    // A stationary camera can have a new palette, mask or water switch.
    this.frameKey = undefined;
  }

  draw(image: ImageBitmap, sx: number, sy: number, sw: number, sh: number,
    dx: number, dy: number, dw: number, dh: number): void {
    const quad: Quad = { image, source: [sx / image.width, sy / image.height, sw / image.width, sh / image.height],
      destination: [dx, dy, dw, dh], sheet: this.sheetFrame };
    if (this.effects) this.quads.push(quad);
    this.drawQuad(quad);
  }

  private drawQuad(quad: Quad): void {
    if (this.failed || this.lost) return;
    if (!this.texture(quad.image)) {
      if (this.gl.isContextLost()) this.lost = true;
      else this.failed = true;
      return;
    }
    const gl = this.gl;
    this.effects?.sheet(quad.sheet);
    gl.uniform4fv(this.source, quad.source);
    gl.uniform4fv(this.destination, quad.destination);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    this.draws++;
  }

  private animate = (time: number): void => {
    this.animation = undefined;
    if (!this.visible || !this.effects?.animated || this.lost || this.failed) return;
    if (this.gl.isContextLost()) return;
    if (time - this.lastAnimation >= 32) {
      this.lastAnimation = time;
      const start = performance.now();
      this.gl.clear(this.gl.COLOR_BUFFER_BIT);
      this.effects.begin(this.effectFrame, time);
      for (const sheet of this.vectorSheets) this.effects.vectorWater(sheet);
      for (const quad of this.quads) this.drawQuad(quad);
      this.effects.animatedFrame(performance.now() - start);
      if (this.failed || this.lost) { this.hide(); this.redraw(); return; }
    }
    this.animation = requestAnimationFrame(this.animate);
  };

  finish(): boolean {
    if (this.failed || this.lost || this.gl.isContextLost()) {
      this.hide();
      this.clearTextures();
      return false;
    }
    if (!this.visible) {
      this.backing.canvas.style.display = this.canvas.style.display = 'block';
      this.visible = true;
    }
    if (this.pendingKey !== undefined) this.frameKey = this.pendingKey;
    this.pendingKey = undefined;
    if (this.effects?.animated && this.animation === undefined) this.animation = requestAnimationFrame(this.animate);
    // Transparent planes have no role in keyboard, pointer, or accessibility handling.
    return true;
  }

  hide(): void {
    if (this.animation !== undefined) cancelAnimationFrame(this.animation);
    this.animation = undefined;
    this.quads = [];
    this.vectorSheets = [];
    this.frameKey = this.pendingKey = undefined;
    if (!this.visible) return;
    this.backing.canvas.style.display = this.canvas.style.display = 'none';
    this.visible = false;
  }

  diagnostics() {
    let bytes = 0;
    for (const texture of this.textures.values()) bytes += resident.get(texture)!.bytes;
    return { draws: this.draws, uploads: this.uploads, renderedFrames: this.renderedFrames, bytes, globalBytes: used, effects: this.effects?.diagnostics() };
  }

  private drop(image: ImageBitmap): void {
    const texture = this.textures.get(image);
    if (!texture) return;
    used -= resident.get(texture)!.bytes;
    resident.delete(texture);
    this.textures.delete(image);
    this.gl.deleteTexture(texture);
  }

  private clearTextures(): void {
    for (const image of this.textures.keys()) this.drop(image);
  }

  destroy(): void {
    this.lifecycle.abort();
    this.hide();
    this.effects?.destroy();
    this.clearTextures();
    if (this.pipeline) this.gl.deleteProgram(this.pipeline);
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.foreground.style.position = this.originalPosition;
    for (const canvas of [this.backing.canvas, this.canvas]) {
      canvas.width = canvas.height = 0;
      canvas.remove();
    }
  }
}

export const createGpuTerrain = (canvas: HTMLCanvasElement, redraw: () => void, effectFactory?: TerrainEffectFactory): GpuTerrain | undefined => {
  if (!canvas.parentElement || canvas.offsetParent !== canvas.parentElement) return;
  const document = canvas.ownerDocument;
  try {
    const gl = document.createElement('canvas').getContext('webgl2', {
      alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false,
    });
    const backing = document.createElement('canvas').getContext('2d');
    if (gl && backing) return new GpuTerrain(canvas, gl, backing, redraw, effectFactory);
  } catch { /* Allow the Canvas2D renderer to initialize normally. */ }
};
