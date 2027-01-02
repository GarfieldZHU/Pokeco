import { atmosphere } from './map-lighting.js';
import type { TimePeriod } from './time-of-day.js';
import type { Point } from './atlas-types.js';

export type TerrainEffectsOptions = Readonly<{ water?: boolean; semanticFields?: boolean; instances?: boolean; palette?: Readonly<{ grassInk?: string; seaInk?: string; rockInk?: string }> }>;
export type TerrainEffectSheet = { id: string; size: Point; rect: readonly [number, number, number, number]; textured?: boolean };
export type TerrainEffectFrame = { period?: TimePeriod; ocean?: { path: Path2D; size: Point; rect: readonly [number, number, number, number] } };
export type TerrainEffectFactory = (gl: WebGL2RenderingContext, invalidate: () => void) => TerrainEffects;

// One RGB8 water field per sheet and one small semantic chunk, independent of the tile LRU.
const budget = 16 * 1024 * 1024;
let residentBytes = 0;
// See docs/gpu-terrain.md for the linear-filtered water field contract.
// Orthographic reflection uses wave crests as a grazing-angle proxy. Vector-only
// sheets approximate depth with a blue wash because they have no base texel.
// Keep GLSL notes outside the literal so they do not ship in the browser shell.
const fragment = `#version 300 es
precision highp float;
uniform sampler2D tile;
uniform vec2 resolution;
uniform sampler2D waterMask;
uniform sampler2D semanticMask;
uniform vec4 mapRect;
uniform vec2 mapSize;
uniform vec4 fieldRect;
uniform vec3 tint;
uniform vec3 wash;
uniform vec3 grassInk;
uniform vec3 seaInk;
uniform vec3 rockInk;
uniform vec2 grade;
uniform float clockTime;
uniform float wetEnabled;
uniform float fieldEnabled;
uniform int oceanPass;
in vec2 uv;
in vec2 screen;
out vec4 color;
float wave(vec2 p) {
  float a = sin(p.x*.56+p.y*.97-clockTime*1.2+sin(p.x*.19+p.y*.13)*1.5);
  float b = sin(p.x*.38-p.y*.65+clockTime*.75);
  return pow(max(0.,a*.68+b*.32),5.);
}
float reflection(float crest, float coverage) {
  float fresnel=.02+.98*pow(.36+.32*crest,5.);
  float foam=(1.-coverage)*(.032+.09*crest);
  return coverage*(foam+.12*fresnel+.036*crest);
}
float plunge(vec2 p) {
  return pow(max(0.,sin(p.y*2.7-clockTime*5.8+sin(p.x*2.1)*1.5)),4.);
}
float grain(vec2 p) {
  vec2 q=fract(p*vec2(1.37,1.83));
  return fract(sin(dot(floor(p),vec2(12.9898,78.233)))*43758.5453)*smoothstep(.05,.35,min(q.x,q.y));
}
// Hand-ink palette anchors match the original HGSS terrain art family.
vec3 fieldInk(int material, vec4 field, vec2 p) {
  float n=grain(p*3.2)-.35;
  if(material<=6) return mix(vec3(.59,.89,.81),seaInk,field.g*field.g)+n*.045;
  if(material==8) return mix(vec3(.34,.61,.35),vec3(.15,.45,.35),field.a)+n*.035;
  if(material>=9&&material<=13) return mix(vec3(.76,.68,.55),rockInk,field.b)+n*.045;
  if(material==14) return vec3(.90,.83,.63)+n*.04;
  return mix(grassInk,min(vec3(1.),grassInk+vec3(.12,.05,.04)),n+.35);
}
void main() {
  vec2 q=(screen-mapRect.xy)/max(mapRect.zw,vec2(1.));
  vec2 p=q*mapSize;
  if(oceanPass==1) {
    float wet=1.;
    if(all(greaterThanEqual(q,vec2(0.)))&&all(lessThanEqual(q,vec2(1.)))) wet=texture(waterMask,q).r;
    float alpha=.009*wet+reflection(wave(p*.68),wet);
    color=vec4(vec3(.55,.84,.91)*alpha,alpha);
  } else if(oceanPass==2 || wetEnabled>.5) {
    vec3 wet=texture(waterMask,q).rgb;
    float bank=max(0.,wet.b-wet.r);
    float fall=smoothstep(.48,1.,wet.g);
    float depth=min(1.,wet.g*(255./112.))*(1.-fall);
    float coverage=oceanPass==2?min(wet.r,wet.b):wet.r;
    float light=mix(reflection(wave(p),wet.r),.11*plunge(p)*wet.r,fall);
    if(oceanPass==2) {
      light*=wet.b;
      float washAlpha=.16*bank+.045*depth*coverage;
      color=vec4(vec3(.65,.93,1.)*light+vec3(.03,.14,.19)*washAlpha,light+washAlpha);
    } else {
      color=texture(tile,uv);
      color.rgb*=exp(-vec3(.08,.035,.012)*depth*coverage);
      color.rgb*=1.-vec3(.24,.14,.08)*bank;
      light-=coverage*mix(.014,.018,fall);
      color.rgb=clamp(color.rgb+light*vec3(.74,1.,1.)*color.a,vec3(0.),vec3(color.a));
    }
  } else {
    color=texture(tile,uv);
  }
  if(oceanPass==0) {
    if(fieldEnabled>.5) {
      vec2 f=(screen-fieldRect.xy)/fieldRect.zw;
      if(all(greaterThanEqual(f,vec2(0.)))&&all(lessThan(f,vec2(1.)))) {
        ivec2 size=textureSize(semanticMask,0);
        int material=int(round(texelFetch(semanticMask,ivec2(f*vec2(size)),0).r*255.));
        vec4 field=texture(semanticMask,f);
        float border=smoothstep(0.,.035,min(min(f.x,1.-f.x),min(f.y,1.-f.y)));
        float detail=grain(f*1024.0)-.35;
        if(material<=6) detail=sin(p.x*.4+p.y*.73)*.5;
        else if(material>=9&&material<=13) detail=(sin(p.x*4.8+p.y*2.1)*.5)*field.b;
        else if(material==8) detail*=1.-.6*field.a;
        // Field-assisted high-frequency ink. The baked base retains its exact relief and canopy anchors.
        border*=smoothstep(9.,13.,mapRect.z/mapSize.x);
        float amount=border*(.018+.026*field.g);
        vec3 ink=fieldInk(material,field,p)*color.a;
        color.rgb=clamp(mix(color.rgb,ink,border*.10)+vec3(detail*amount*color.a),vec3(0.),vec3(color.a));
      }
    }
  }
  color.rgb*=mix(vec3(1.),tint,grade.x);
  // Same premultiplied multiply/screen contract as the Canvas atmosphere.
  vec2 axis=vec2(-resolution.x,resolution.y);
  float horizon=1.-clamp(dot(screen-vec2(resolution.x,0.),axis)/dot(axis,axis),0.,1.);
  // Canvas interpolates both RGB and alpha to transparent black. The
  // premultiplied screen contribution therefore falls off quadratically.
  color.rgb+=(vec3(color.a)-color.rgb)*wash*grade.y*horizon*horizon;
}`;

type Field = { texture: WebGLTexture; bytes: number };
function rgb(hex: string): [number, number, number] {
  return [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255) as [number, number, number];
}

export class TerrainEffects {
  readonly fragment = fragment;
  private readonly gl: WebGL2RenderingContext;
  private readonly invalidate: () => void;
  private options: TerrainEffectsOptions;
  private uniforms = new Map<string, WebGLUniformLocation | null>();
  private fields = new Map<string, Field>();
  private requests = new Map<string, AbortController>();
  private failed = new Set<string>();
  private frames = 0;
  private uploads = 0;
  private ocean?: Field;
  private lastSheet?: TerrainEffectSheet;
  private animatedCpu = 0;
  private readonly reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly lifetime = new AbortController();

  constructor(gl: WebGL2RenderingContext, invalidate: () => void, options: TerrainEffectsOptions) {
    this.gl = gl;
    this.invalidate = invalidate;
    this.options = { ...options };
    this.reduced.addEventListener('change', invalidate, { signal: this.lifetime.signal });
  }

  configure(options: TerrainEffectsOptions): void {
    this.options = { ...options };
    this.invalidate();
  }
  get waterEnabled(): boolean { return this.options.water === true; }
  get animated(): boolean { return this.waterEnabled && !this.reduced.matches && !document.hidden; }

  initialize(program: WebGLProgram): void {
    const gl = this.gl;
    this.uniforms.clear();
    for (const name of ['waterMask', 'semanticMask', 'mapRect', 'mapSize', 'fieldRect', 'tint', 'wash', 'grade',
      'grassInk', 'seaInk', 'rockInk', 'clockTime', 'wetEnabled', 'fieldEnabled', 'oceanPass', 'destination', 'source']) this.uniforms.set(name, gl.getUniformLocation(program, name));
    gl.uniform1i(this.u('waterMask'), 1);
    gl.uniform1i(this.u('semanticMask'), 2);
    // Every active sampler requires a complete texture even if a branch skips it.
    if (!this.texture('empty', new Uint8Array([0, 0, 0, 0]), 1, 1, 4)) throw new Error('Cannot initialize terrain fields');
    this.bind('empty', 1);
    this.bind('empty', 2);
  }
  private u(name: string) { return this.uniforms.get(name) ?? null; }
  private texture(key: string, data: Uint8Array, width: number, height: number, channels: 1 | 2 | 3 | 4): Field | undefined {
    if (data.length !== width * height * channels || residentBytes + data.byteLength > budget) return;
    const gl = this.gl, texture = gl.createTexture();
    if (!texture) return;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const format = channels === 1 ? gl.RED : channels === 2 ? gl.RG : channels===3 ? gl.RGB : gl.RGBA;
    const storage = channels === 1 ? gl.R8 : channels === 2 ? gl.RG8 : channels===3 ? gl.RGB8 : gl.RGBA8;
    gl.texImage2D(gl.TEXTURE_2D, 0, storage, width, height, 0, format, gl.UNSIGNED_BYTE, data);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.activeTexture(gl.TEXTURE0);
    if (gl.getError() !== gl.NO_ERROR) { gl.deleteTexture(texture); return; }
    const field = { texture, bytes: data.byteLength };
    this.fields.set(key, field);
    residentBytes += field.bytes;
    this.uploads++;
    return field;
  }
  private bind(key: string, unit: number): boolean {
    const gl = this.gl, field = this.fields.get(key);
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, (field ?? this.fields.get('empty'))?.texture ?? null);
    gl.activeTexture(gl.TEXTURE0);
    return !!field;
  }
  private load(key: string, width: number, height: number, channels: 2 | 3 | 4): void {
    if (this.fields.has(key) || this.requests.has(key) || this.failed.has(key)) return;
    const controller = new AbortController();
    this.requests.set(key, controller);
    void (async () => {
      try {
        const response = await fetch(new URL(`./field-${key}.gz`, import.meta.url), { signal: controller.signal });
        if (!response.ok || !response.body) throw new Error('Missing terrain field');
        const bytes = new Uint8Array(await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
        if (controller.signal.aborted) return;
        if (!this.texture(key, bytes, width, height, channels)) throw new Error('Invalid terrain field');
        this.invalidate();
      } catch {
        if (!controller.signal.aborted) this.failed.add(key);
      } finally {
        if (this.requests.get(key) === controller) this.requests.delete(key);
      }
    })();
  }

  begin(frame: TerrainEffectFrame | undefined, time: number): void {
    this.lastSheet = undefined;
    const gl = this.gl;
    const period = frame?.period;
    const color = period && period !== 'day' ? atmosphere[period] : undefined;
    gl.uniform3fv(this.u('tint'), color ? rgb(color.multiply) : [1, 1, 1]);
    gl.uniform3fv(this.u('wash'), color ? rgb(color.wash) : [0, 0, 0]);
    gl.uniform2f(this.u('grade'), color?.alpha ?? 0, color?.horizon ?? 0);
    gl.uniform3fv(this.u('grassInk'), this.options.palette?.grassInk ? rgb(this.options.palette.grassInk) : [.65, .81, .43]);
    gl.uniform3fv(this.u('seaInk'), this.options.palette?.seaInk ? rgb(this.options.palette.seaInk) : [.14, .41, .61]);
    gl.uniform3fv(this.u('rockInk'), this.options.palette?.rockInk ? rgb(this.options.palette.rockInk) : [.37, .41, .45]);
    gl.uniform1f(this.u('clockTime'), this.reduced.matches ? 0 : time / 1000 % 3600);
    gl.uniform1i(this.u('oceanPass'), 0);
    if (!this.waterEnabled || !frame?.ocean) return;
    const { path, size, rect } = frame.ocean;
    if (!this.ocean) {
      const canvas = document.createElement('canvas');
      canvas.width = Math.ceil(size[0]); canvas.height = Math.ceil(size[1]);
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.fillStyle = '#000'; ctx.fill(path);
      const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const data = new Uint8Array(canvas.width * canvas.height);
      for (let i = 0; i < data.length; i++) data[i] = rgba[i * 4];
      this.ocean = this.texture('world-ocean', data, canvas.width, canvas.height, 1);
      canvas.width = 0;
    }
    if (!this.ocean) return;
    this.bind('empty', 0);
    this.bind('world-ocean', 1);
    gl.uniform4fv(this.u('mapRect'), rect);
    gl.uniform2fv(this.u('mapSize'), size);
    gl.uniform4f(this.u('destination'), 0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.uniform4f(this.u('source'), 0, 0, 1, 1);
    gl.uniform1i(this.u('oceanPass'), 1);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.uniform1i(this.u('oceanPass'), 0);
  }

  sheet(sheet: TerrainEffectSheet | undefined): void {
    if (sheet && this.lastSheet === sheet) return;
    this.lastSheet = sheet;
    const gl = this.gl;
    gl.uniform1f(this.u('wetEnabled'), 0);
    gl.uniform1f(this.u('fieldEnabled'), 0);
    if (!sheet) return;
    const [x, y, width, height] = sheet.rect;
    const density = width / sheet.size[0];
    gl.uniform4fv(this.u('mapRect'), sheet.rect);
    gl.uniform2fv(this.u('mapSize'), sheet.size);
    if (this.waterEnabled && density >= .65) {
      const key = `${sheet.id}-water`;
      this.load(key, ...sheet.size, 3);
      gl.uniform1f(this.u('wetEnabled'), +this.bind(key, 1));
    }
    if (this.options.semanticFields && sheet.id === 'hgss' && density >= 9) {
      const rect = [x + 288 * density, y + 288 * density, 64 * density, 64 * density];
      if (rect[0] < gl.drawingBufferWidth && rect[1] < gl.drawingBufferHeight && rect[0] + rect[2] > 0 && rect[1] + rect[3] > 0) {
        const key = 'hgss-new-bark';
        this.load(key, 256, 256, 4);
        gl.uniform4fv(this.u('fieldRect'), rect);
        gl.uniform1f(this.u('fieldEnabled'), +this.bind(key, 2));
      }
    }
  }

  vectorWater(sheet: TerrainEffectSheet): void {
    if (!this.waterEnabled || sheet.rect[2] / sheet.size[0] < .65) return;
    const key = `${sheet.id}-water`;
    this.load(key, ...sheet.size, 3);
    if (!this.bind(key, 1)) return;
    this.bind('empty', 0);
    const gl = this.gl;
    gl.uniform4fv(this.u('mapRect'), sheet.rect);
    gl.uniform2fv(this.u('mapSize'), sheet.size);
    gl.uniform4fv(this.u('destination'), sheet.rect);
    gl.uniform4f(this.u('source'), 0, 0, 1, 1);
    gl.uniform1i(this.u('oceanPass'), 2);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.uniform1i(this.u('oceanPass'), 0);
    this.lastSheet = undefined;
  }

  animatedFrame(milliseconds: number): void { this.frames++; this.animatedCpu += milliseconds; }
  diagnostics() { return { animatedFrames: this.frames, animatedCpuMs: this.animatedCpu, fieldUploads: this.uploads, fieldBytes: [...this.fields.values()].reduce((sum, f) => sum + f.bytes, 0), globalFieldBytes: residentBytes, fieldKeys: [...this.fields.keys()], pendingFields: this.requests.size }; }
  reset(): void {
    for (const request of this.requests.values()) request.abort();
    this.requests.clear();
    for (const field of this.fields.values()) { this.gl.deleteTexture(field.texture); residentBytes -= field.bytes; }
    this.fields.clear(); this.failed.clear(); this.ocean = undefined;
  }
  destroy(): void { this.lifetime.abort(); this.reset(); }
}

export const createTerrainEffects = (options: TerrainEffectsOptions): TerrainEffectFactory =>
  (gl, invalidate) => new TerrainEffects(gl, invalidate, options);
