import { loadElevation, paintTownExterior, paintTownLights } from './town-art.js';
import { paintAtmosphere, paintBeacon } from './map-lighting.js';
import type { Building, TownExterior } from './town-buildings.js';
import type { Point } from './atlas-types.js';
import type { RegionalSheet } from './regional.js';

type Deck = { points: Point[] };

interface Reservation extends TownExterior {
  townId: string;
  source: string;
  conflicts: string[];
  paths: Point[][];
  buildings: (Building & {label: string; door: Point})[];
}

const data: RegionalSheet & { towns: Reservation[]; entrances: Point[]; bridges: Deck[]; landings: Deck[] } =
  await (await fetch(new URL('platinum-review.json', import.meta.url))).json();
const canvas = document.querySelector('canvas')!;
const select = document.querySelector('select')!;
const status = document.querySelector('strong')!;
const list = document.querySelector('ol')!;
const checked = (id: string) => document.querySelector<HTMLInputElement>('#' + id)!.checked;
const places = [...data.places].sort((a,b) => Number(b.kind === 'settlement') - Number(a.kind === 'settlement'));
for (const place of places) select.add(new Option(place.name, place.id));
select.value = places.some(p => p.id === location.hash.slice(1)) ? location.hash.slice(1) : places[0].id;
let revision = 0;
let selected: string | undefined;
let hit: ((x: number,y: number) => void) | undefined;
const lot = document.querySelector<HTMLElement>('#lot')!;
canvas.addEventListener('click', event => {
  const bounds = canvas.getBoundingClientRect();
  hit?.((event.clientX-bounds.left)*canvas.width/bounds.width,
        (event.clientY-bounds.top)*canvas.height/bounds.height);
});

// Selection and lighting redraw the same terrain. Keep a bounded decode cache.
const decodedTiles = new Map<string, Promise<HTMLImageElement>>();
function tile(url: string) {
  let pending = decodedTiles.get(url);
  if (!pending) {
    const image = new Image();
    image.src = url;
    pending = image.decode().then(() => image).catch(error => {
      if (decodedTiles.get(url) === pending) decodedTiles.delete(url);
      throw error;
    });
    if (decodedTiles.size >= 32) decodedTiles.delete(decodedTiles.keys().next().value!);
    decodedTiles.set(url,pending);
  }
  return pending;
}

async function render() {
  const current = ++revision;
  const place = places[select.selectedIndex];
  document.querySelector<HTMLElement>('#paradise')!.hidden = place.id !== 'sinnoh/white-rock';
  const town = data.towns.find(t => t.townId === place.id);
  const facades = checked('facades'), plans = checked('plans'), night = checked('night');
  const show = town && (facades || plans);
  const chosen = show ? town.buildings.find(b => b.id === selected) : undefined;
  if (!chosen) selected = undefined;
  hit = undefined;
  const source = document.querySelector<HTMLAnchorElement>('#source')!;
  source.href = chosen?.source ?? town?.source ?? place.url;
  history.replaceState(null, '', '#' + place.id);
  const [cx, cy] = place.cell.map(n => n + .5);
  const scale = Math.min(devicePixelRatio, 2);
  const width = Math.round(canvas.clientWidth * scale), height = Math.round(canvas.clientHeight * scale);
  // Keep framing stable when the overlay is hidden for terrain comparison.
  const bounds = [0, 1].map(axis => {
    const coordinates = town?.paths.flat().map(point => point[axis]) ?? [];
    for (const site of town?.buildings ?? []) {
      const c = site.center[axis], r = site.size[axis] / 2;
      coordinates.push(c - r, c + r);
    }
    const low = Math.min(-18, ...coordinates), high = Math.max(18, ...coordinates);
    return { offset: (low + high) / 2, span: high - low + 6 };
  });
  const zoom = Math.min(Math.min(width, height) / (town ? 52 : 105),
    width / bounds[0].span, height / bounds[1].span);
  const level = zoom > 5 ? 8 : 4;
  const left = cx + bounds[0].offset - width / zoom / 2;
  const top = cy + bounds[1].offset - height / zoom / 2;
  const tiles: Promise<{ image: HTMLImageElement; x: number; y: number }>[] = [];
  for (let y = Math.max(0, Math.floor(top * level / 512) * 512); y < Math.min(data.size[1], top + height / zoom) * level; y += 512)
    for (let x = Math.max(0, Math.floor(left * level / 512) * 512); x < Math.min(data.size[0], left + width / zoom) * level; x += 512) {
      const url = new URL('terrain/platinum/' + level + '/' + x + '-' + y + '.webp', import.meta.url);
      tiles.push(tile(url.href).then(image => ({image,x,y})));
    }
  status.textContent = '正在加载 ' + place.name;
  const [decoded] = await Promise.all([Promise.all(tiles), facades && town
    ? Promise.all(town.buildings.map(b => loadElevation(b.assetId ?? b.id))) : undefined]);
  if (revision !== current) return;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(zoom, zoom);
  ctx.translate(-left, -top);
  for (const { image, x, y } of decoded) ctx.drawImage(image, 16,16,512,512,x / level,y / level,512 / level,512 / level);
  function line(points: readonly Point[], color: string, thickness: number) {
    ctx.beginPath();
    for (const point of points) ctx.lineTo(...point);
    ctx.lineWidth = thickness;
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  if (checked('edges')) for (const layer of data.layers) line([...layer.polygon,layer.polygon[0]], '#173945bb', 1.5 * scale / zoom);
  ctx.translate(.5,.5);
  if (checked('roads')) {
    for (const segment of data.segments) {
      ctx.setLineDash(segment.mode === 'cave' ? [1,1] : []);
      line(segment.points, '#193745', .81);
      line(segment.points, ['ferry','surf'].includes(segment.mode) ? '#79efff' : '#fff1b8', .46);
    }
    ctx.setLineDash([]);
    for (const bridge of [...data.bridges, ...data.landings]) line(bridge.points, '#bc7135', 1);
  }
  if (checked('roads')) for (const [x,y] of data.entrances) {
    ctx.fillStyle = '#392f37';
    ctx.strokeStyle = '#fff5ce';
    ctx.lineWidth = .22;
    ctx.beginPath();
    ctx.arc(x,y,1.25,Math.PI,2*Math.PI);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
  ctx.translate(...place.cell);
  if (night) {
    ctx.save();
    ctx.resetTransform();
    paintAtmosphere(ctx,'night',[width,height]);
    ctx.restore();
  }
  lot.hidden = !chosen;
  if (chosen) {
    const coords = (point: Point) => point.map((n,i) => +(n + place.cell[i] + .5).toFixed(3)).join(', ');
    lot.textContent = [chosen.names.zh,chosen.names.en,chosen.names.ja,chosen.id,
      '中心 ('+coords(chosen.center)+')','入口 ('+coords(chosen.door)+')'].join(' · ');
  }
  const key = show ? place.id : '';
  if (list.dataset.town !== key) {
    list.replaceChildren();
    list.dataset.town = key;
  }
  if (town && show) {
    if (facades) {
      const origin: Point = [(cx-left)*zoom,(cy-top)*zoom];
      ctx.save();
      ctx.resetTransform();
      ctx.save();
      if (night) ctx.filter = 'brightness(.53)';
      paintTownExterior(ctx,town,origin,zoom,1,selected,undefined,undefined,checked('roads'));
      ctx.restore();
      if (night) paintTownLights(ctx,town,origin,zoom,1,paintBeacon);
      ctx.restore();
    }
    const inverse = ctx.getTransform().inverse();
    hit = (x,y) => {
      const point = inverse.transformPoint({x,y});
      selected = town.buildings.findLast(b => Math.abs(b.center[0]-point.x) <= b.size[0]/2 &&
        Math.abs(b.center[1]-point.y) <= b.size[1]/2)?.id;
      refresh();
    };
    if (plans && checked('roads')) for (const path of town.paths) line(path, '#fffae3', .82);
    if (!list.children.length) for (const b of town.buildings) {
      const item = document.createElement('li');
      const button = document.createElement('button');
      button.textContent = b.label;
      button.onclick = () => { selected = selected === b.id ? undefined : b.id; refresh(); };
      item.append(button);
      list.append(item);
    }
    town.buildings.forEach(({center:[x,y],size:[w,h],door,id}, index) => {
      const active = id === selected;
      list.children[index].firstElementChild!.setAttribute('aria-pressed',String(active));
      if (!plans && !active) return;
      const conflict = town.conflicts.some(message => message.includes(id) || message.includes('street'));
      ctx.fillStyle = facades ? '#13303a22' : '#13303ae6';
      ctx.fillRect(x-w/2,y-h/2,w,h);
      ctx.strokeStyle = conflict ? '#ff4555' : active ? '#66ffff' : '#ffdb7c';
      ctx.lineWidth = .18;
      ctx.strokeRect(x-w/2,y-h/2,w,h);
      ctx.fillStyle = 'white';
      ctx.beginPath();
      ctx.arc(...door,.29,0,Math.PI*2);
      ctx.fill();
      if (facades) return;
      ctx.font = 'bold 1.28px system-ui';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(String(index+1),x,y);

    });
  } else {
    ctx.strokeStyle = '#fff4af';
    ctx.lineWidth = .45;
    ctx.beginPath();
    ctx.arc(0,0,1.7,0,Math.PI*2);
    ctx.stroke();
  }
  canvas.dataset.mode = [plans,facades,night].map(Number).join('');
  status.textContent = place.name + ' · ' + place.cell.join(', ') + (town ? ' · ' + town.buildings.length + ' 栋建筑 · ' + town.conflicts.length + ' 项冲突' : '');
}
function refresh() {
  const pending = render(), token = revision;
  void pending.catch(() => { if (token === revision) status.textContent = '瓦片加载失败，请重新选择地点。'; });
}
document.querySelector('nav')!.addEventListener('change', refresh);
for (const id of ['prev','next']) document.getElementById(id)!.onclick = () => {
  select.selectedIndex = (select.selectedIndex + (id === 'prev' ? -1 : 1) + places.length) % places.length;
  refresh();
};
new ResizeObserver(refresh).observe(canvas);
