// Loaded only by the demo's ?debug=overlay switch. Never draw into the map
// canvas or ask the tile manager for resources just to inspect a frame.
import type { MapController } from './atlas-controller.js';
import type { Point } from './atlas-types.js';

export function inspectAtlas(getMap: () => MapController | undefined): void {
  const surface = document.querySelector<HTMLCanvasElement>('#atlas-canvas')!;
  const observer = new MutationObserver(attach);
  observer.observe(surface, { attributes: true });
  attach();

  function attach() {
    const map = getMap();
    if (!map) return;
    observer.disconnect();
    const overlay = document.createElement('canvas');
    overlay.dataset.debugOverlay = 'atlas';
    overlay.setAttribute('aria-hidden','true');
    overlay.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:1;width:100%;height:100%';
    surface.after(overlay);
    const ctx = overlay.getContext('2d')!;
    const diag = map.renderer.diagnostics();
    const routes = new Set(diag.worldSheets.flatMap(s => s.sheet.segments.map(r => r.feature)));
    let cursor: Point | undefined;
    let pending: number | undefined;
    const schedule = () => {
      pending ??= requestAnimationFrame(() => {
        pending = undefined;
        draw(map);
      });
    };
    surface.addEventListener('pointermove', event => {
      cursor = [event.offsetX,event.offsetY];
      schedule();
    });
    surface.addEventListener('pointerleave', () => { cursor = undefined; schedule(); });
    diag.observeDraw(schedule);
    schedule();

    function draw(m: MapController) {
      const { width, height, left, top } = surface.getBoundingClientRect();
      if (!width || !height) return;
      if (overlay.width !== surface.width) overlay.width = surface.width;
      if (overlay.height !== surface.height) overlay.height = surface.height;
      ctx.setTransform(surface.width/width,0,0,surface.height/height,0,0);
      ctx.clearRect(0,0,width,height);
      const {view} = m.getState();
      const levels = new Set<number>();
      for (const s of diag.worldSheets) {
        if (view.kind === 'scene' || (view.kind === 'region' && view.sheetId !== s.id)) continue;
        const tile = m.data.worldSheets.find(w => w.id === s.id)?.pyramid?.tile;
        if (!tile || !s.texture) continue;
        const toPixel = (cell: Point) => m.project(view.kind === 'world' ? s.project(cell) : cell);
        for (const key of s.texture.cache.keys()) {
          const match = /(?:^|\/)(\d+)\/(\d+)-(\d+)\.webp$/.exec(key);
          if (!match) continue;
          const [,level,col,row] = match.map(Number);
          const [x,y] = toPixel([col/level,row/level]);
          const [right,bottom] = toPixel([Math.min((col+tile)/level,s.sheet.size[0]),
            Math.min((row+tile)/level,s.sheet.size[1])]);
          if (x>=width || right<=0 || y>=height || bottom<=0) continue;
          levels.add(level);
          ctx.strokeStyle = '#72faffb0';
          ctx.strokeRect(x,y,right-x,bottom-y);
          if (right-x>48 && bottom-y>20) {
            ctx.fillStyle = '#003942da';
            ctx.fillRect(x,y,30,15);
            ctx.fillStyle = '#bcffff';
            ctx.fillText('L'+level,x+4,y+11);
          }
        }
      }
      const labels = diag.labelBounds();
      ctx.strokeStyle = '#ff79cf';
      for (const box of labels) ctx.strokeRect(box.x,box.y,box.width,box.height);
      // Probe the real picker instead of approximating widths from visible
      // strokes. Cap the sample at 81 probes even for large displays.
      const hits = new Set<string>();
      if (cursor && view.kind !== 'scene') {
        ctx.fillStyle = '#ffe369a0';
        for (let i=-4;i<=4;i++) for (let j=-4;j<=4;j++) {
          const x = cursor[0]+i*4, y = cursor[1]+j*4;
          if (x<0 || y<0 || x>=width || y>=height) continue;
          for (const id of m.renderer.renderedBaseFeatures([x,y])) if (routes.has(id)) {
            hits.add(id);
            ctx.fillRect(x-1.5,y-1.5,3,3);
          }
        }
      }
      // Use each actual compositor rectangle. A mobile caption offset or a
      // stale plane size must be visible even if the tile grid itself aligns.
      const planes: string[] = [];
      ctx.save();
      ctx.setLineDash([6, 6]);
      for (const plane of surface.parentElement!.querySelectorAll<HTMLCanvasElement>('canvas[data-terrain-plane]')) {
        if (!plane.getClientRects().length) continue;
        const bounds = plane.getBoundingClientRect();
        ctx.strokeStyle = ['#64ff92', '#ffaa6c', '#cf91ff'][planes.length % 3];
        const inset = 1 + planes.length * 2;
        ctx.strokeRect(bounds.left - left + inset, bounds.top - top + inset,
          bounds.width - 2 * inset, bounds.height - 2 * inset);
        planes.push(plane.dataset.terrainPlane!);
      }
      ctx.restore();
      const status = [planes.length ? 'GL '+planes.join('+')+'+ink' : '2D',
        'cache '+([...levels].sort((a,b)=>a-b).join('/') || '–'), 'labels '+labels.length, ...hits].join(' · ');
      ctx.font = '11px monospace';
      ctx.fillStyle = '#081523e8';
      ctx.fillRect(3,height-20,Math.min(width-6,ctx.measureText(status).width+12),17);
      ctx.fillStyle = '#fff';
      ctx.fillText(status,9,height-8,width-20);
    }
  }
}
