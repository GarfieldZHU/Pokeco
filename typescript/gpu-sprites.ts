/** Optional instanced sprite pass for original cartography. All hit tests stay on the CPU. */
export type SpriteInstance = {
    key: string;
    x: number;
    y: number;
    paint: (ctx: CanvasRenderingContext2D) => void;
};
const size = 80; // CSS pixels including the largest supported encounter marker and outline.
const budget = 16 * 1024 * 1024;
let resident = 0;
const vertex = `#version 300 es
precision highp float;
layout(location=0) in vec4 rect;
layout(location=1) in vec4 tile;
uniform vec2 resolution;
out vec2 uv;
void main(){vec2 c=vec2(float(gl_VertexID&1),float(gl_VertexID>>1));vec2 p=(rect.xy+c*rect.zw)/resolution;
 gl_Position=vec4(p.x*2.-1.,1.-p.y*2.,0.,1.);uv=tile.xy+c*tile.zw;}`;
const fragment = `#version 300 es
precision highp float;
uniform sampler2D atlas;
in vec2 uv;
out vec4 color;
void main(){color=texture(atlas,uv);}`;
export class GpuSprites {
    readonly canvas: HTMLCanvasElement;
    private readonly gl: WebGL2RenderingContext;
    private readonly foreground: HTMLCanvasElement;
    private readonly redraw: () => void;
    private readonly lifetime = new AbortController();
    private program?: WebGLProgram;
    private buffer?: WebGLBuffer;
    private texture?: WebGLTexture;
    private positions = new Map<string, [
        number,
        number
    ]>();
    private atlasSize: [
        number,
        number
    ] = [0, 0];
    private atlasKey = '';
    private allocated = 0;
    private lost = false;
    private stream = new Float32Array(0);
    private draws = 0;
    private uploads = 0;
    constructor(foreground: HTMLCanvasElement, gl: WebGL2RenderingContext, redraw: () => void) {
        this.foreground = foreground;
        this.gl = gl;
        this.redraw = redraw;
        this.canvas = gl.canvas as HTMLCanvasElement;
        this.initialize();
        this.canvas.dataset.terrainPlane = 'instances';
        this.canvas.setAttribute('aria-hidden', 'true');
        this.canvas.style.cssText = 'position:absolute;pointer-events:none;display:none';
        foreground.after(this.canvas);
        this.canvas.addEventListener('webglcontextlost', event => { event.preventDefault(); this.lost = true; this.releaseAtlas(); this.hide(); this.redraw(); }, { signal: this.lifetime.signal });
        this.canvas.addEventListener('webglcontextrestored', () => { this.lost = false; try {
            this.initialize();
        }
        catch {
            this.lost = true;
        } this.redraw(); }, { signal: this.lifetime.signal });
    }
    private initialize(): void {
        const gl = this.gl, program = gl.createProgram();
        if (!program)
            throw new Error('Instance program unavailable');
        for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
            const shader = gl.createShader(type);
            if (!shader)
                throw new Error('Instance shader unavailable');
            gl.shaderSource(shader, source);
            gl.compileShader(shader);
            if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
                gl.deleteShader(shader);
                throw new Error('Instance shader failed');
            }
            gl.attachShader(program, shader);
            gl.deleteShader(shader);
        }
        gl.linkProgram(program);
        if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
            gl.deleteProgram(program);
            throw new Error('Instance link failed');
        }
        this.program = program;
        gl.useProgram(program);
        this.buffer = gl.createBuffer() ?? undefined;
        if (!this.buffer)
            throw new Error('Instance buffer unavailable');
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
        for (let location = 0; location < 2; location++) {
            gl.enableVertexAttribArray(location);
            gl.vertexAttribPointer(location, 4, gl.FLOAT, false, 32, location * 16);
            gl.vertexAttribDivisor(location, 1);
        }
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
        gl.clearColor(0, 0, 0, 0);
    }
    private releaseAtlas(): void {
        if (this.texture)
            this.gl.deleteTexture(this.texture);
        this.texture = undefined;
        resident -= this.allocated;
        this.allocated = 0;
        this.atlasKey = '';
        this.positions.clear();
    }
    private prepare(items: readonly SpriteInstance[], dpr: number): boolean {
        const unique = new Map(items.map(item => [item.key, item]));
        const keys = [...unique.keys()].sort();
        const key = JSON.stringify([dpr, keys]);
        if (key === this.atlasKey && this.texture)
            return true;
        const gl = this.gl, tile = Math.ceil(size * dpr), max = Math.min(2048, gl.getParameter(gl.MAX_TEXTURE_SIZE));
        const columns = Math.min(Math.floor(max / tile), Math.max(1, Math.ceil(Math.sqrt(keys.length))));
        if (!columns)
            return false;
        const rows = Math.ceil(keys.length / columns), width = columns * tile, height = rows * tile, bytes = width * height * 4;
        if (height > max || resident - this.allocated + bytes > budget)
            return false;
        const atlas = document.createElement('canvas');
        atlas.width = width;
        atlas.height = height;
        const ctx = atlas.getContext('2d')!;
        this.releaseAtlas();
        for (const [i, key] of keys.entries()) {
            const x = i % columns * tile, y = Math.floor(i / columns) * tile;
            this.positions.set(key, [x, y]);
            ctx.save();
            ctx.translate(x + tile / 2, y + tile / 2);
            ctx.scale(dpr, dpr);
            unique.get(key)!.paint(ctx);
            ctx.restore();
        }
        const texture = gl.createTexture();
        if (!texture)
            return false;
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
        atlas.width = 0;
        if (gl.getError() !== gl.NO_ERROR) {
            gl.deleteTexture(texture);
            return false;
        }
        this.texture = texture;
        this.atlasKey = key;
        this.atlasSize = [width, height];
        this.allocated = bytes;
        resident += bytes;
        this.uploads++;
        return true;
    }
    draw(items: readonly SpriteInstance[], crop?: {width: number; height: number; dpr: number}): boolean {
        if (!items.length || this.lost || this.gl.isContextLost() || !this.program) {
            this.hide();
            return false;
        }
        const gl = this.gl;
        const cssWidth = crop?.width ?? this.foreground.clientWidth;
        const cssHeight = crop?.height ?? this.foreground.clientHeight;
        const width = crop ? Math.ceil(cssWidth * crop.dpr) : this.foreground.width;
        const height = crop ? Math.ceil(cssHeight * crop.dpr) : this.foreground.height;
        if (!cssWidth || !cssHeight || width * height > 8388608) {
            this.hide();
            return false;
        }
        const dpr = width / cssWidth, tile = Math.ceil(size * dpr);
        if (!this.prepare(items, dpr)) {
            this.hide();
            return false;
        }
        if (this.canvas.width !== width || this.canvas.height !== height) {
            this.canvas.width = width;
            this.canvas.height = height;
        }
        if (gl.drawingBufferWidth !== width || gl.drawingBufferHeight !== height) {
            this.hide();
            return false;
        }
        const length = items.length * 8;
        if (this.stream.length < length) this.stream = new Float32Array(2 ** Math.ceil(Math.log2(length)));
        const data = this.stream;
        for (const [i, item] of items.entries()) {
            const [x, y] = this.positions.get(item.key)!;
            const offset = i * 8;
            data[offset] = item.x * dpr - tile / 2;
            data[offset + 1] = item.y * height / cssHeight - tile / 2;
            data[offset + 2] = data[offset + 3] = tile;
            data[offset + 4] = x / this.atlasSize[0];
            data[offset + 5] = y / this.atlasSize[1];
            data[offset + 6] = tile / this.atlasSize[0];
            data[offset + 7] = tile / this.atlasSize[1];
        }
        gl.viewport(0, 0, width, height);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.uniform2f(gl.getUniformLocation(this.program, 'resolution'), width, height);
        gl.bindTexture(gl.TEXTURE_2D, this.texture!);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer!);
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW, 0, length);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, items.length);
        this.draws++;
        if (gl.isContextLost()) {
            this.hide();
            return false;
        }
        // A roof batch is consumed synchronously between the streets and the
        // lamps. It must never float above labels on the ecology plane.
        if (crop) {
            if (this.canvas.dataset.terrainPlane !== 'roofs') this.canvas.dataset.terrainPlane = 'roofs';
            return true;
        }
        this.canvas.style.left = `${this.foreground.offsetLeft}px`;
        this.canvas.style.top = `${this.foreground.offsetTop}px`;
        this.canvas.style.width = `${cssWidth}px`;
        this.canvas.style.height = `${cssHeight}px`;
        this.canvas.style.display = 'block';
        return true;
    }
    diagnostics() { return { draws: this.draws, uploads: this.uploads, bytes: this.allocated, globalBytes: resident }; }
    hide(): void { this.canvas.style.display = 'none'; }
    destroy(): void { this.lifetime.abort(); this.releaseAtlas(); if (this.buffer)
        this.gl.deleteBuffer(this.buffer); if (this.program)
        this.gl.deleteProgram(this.program); this.gl.getExtension('WEBGL_lose_context')?.loseContext(); this.canvas.remove(); }
}
export function createGpuSprites(canvas: HTMLCanvasElement, redraw: () => void): GpuSprites | undefined {
    if (!canvas.parentElement || canvas.offsetParent !== canvas.parentElement)
        return;
    try {
        const gl = document.createElement('canvas').getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
        if (gl)
            return new GpuSprites(canvas, gl, redraw);
    }
    catch { /* Canvas2D remains available. */ }
}
