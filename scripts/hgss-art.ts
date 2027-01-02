import { moorDepth } from '../typescript/icirrus.ts';
import { checkInlandWater } from './inland-water.ts';
// All positions are in the authored scene plane. Generate art before slicing.
import type { RegionalSheet } from '../typescript/regional.ts';
import type { TownExterior } from '../typescript/town-buildings.ts';
import type { Point } from '../typescript/atlas-types.ts';
import { distanceToLineSquared, traceContour, roundRoute, streetCurve, riverBridges } from '../typescript/map-lines.ts';
import { hoennReefGuides } from './hoenn-terrain.ts';

type Clearance = Pick<TownExterior, 'center' | 'paths'> & {
  buildings: readonly { center: Point; size: Point }[];
};
type Profile = { coast: number; contour: number; route?: number };
const unit = 8;
type ArtPatch = { x: number; y: number; size: number; density: 16 | 32; gutter: number };
function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}
function rng(seed: number) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
const random = rng(785432);
const lattice = Float32Array.from({ length: 512 * 512 }, () => random() * 2 - 1);
const clamp = (v: number) => Math.max(0, Math.min(1, v));
const smooth = (v: number) => v * v * (3 - 2 * v);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
function noise(x: number, y: number) {
  const i = Math.floor(x),
    j = Math.floor(y),
    a = smooth(x - i),
    b = smooth(y - j);
  const l = i & 511,
    r = (i + 1) & 511,
    u = (j & 511) * 512,
    d = ((j + 1) & 511) * 512;
  return mix(mix(lattice[l + u], lattice[r + u], a), mix(lattice[l + d], lattice[r + d], a), b);
}
function palette(colors: string) {
  return colors.split(' ').map((c) => [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16)));
}
function ramp(colors: number[][], value: number, out: Uint8ClampedArray, p: number, light = 0) {
  const t = clamp(value) * (colors.length - 1),
    i = Math.min(colors.length - 2, Math.floor(t));
  for (let j = 0; j < 3; j++) out[p + j] = mix(colors[i][j], colors[i + 1][j], t - i) + light;
  out[p + 3] = 255;
}
const grassInk = palette('559c73 83ba68 a6cf70 c5db78 e6e891 f9e6a7');
const seaInk = palette('fcf9df 98e4ce 51cdbf 2bb2b7 218eb0 24689a 264d81');
const rockInk = palette('405769 5b6974 81857e a59980 c2ae8d e0c99c fce5b6');
const iceInk = palette('7595a6 9bbbc5 c0d5d7 dceaea fffbdf fffef6');
const frostInk = palette('285f89 3e93ae 75c6cf b0dfe0 d0e9ed');
const forestInk = palette('12565a 176a59 378359 569c59 83af57');
const kinds = [
  'ocean',
  'shallows',
  'water',
  'land',
  'forest',
  'foothill',
  'cliff',
  'mountain',
  'snow',
  'volcanic',
  'deep_sea',
  'lagoon',
  'sand',
  'marsh',
  'city',
];
// All layers share one pixel plane, including the neighbourhood outside each output tile.
function makeMask(scene: RegionalSheet, profile: Profile, w: number, h: number, towns: Clearance[],
  density = unit, originX = 0, originY = 0) {
  const ctx = canvas(w, h).getContext('2d', { willReadFrequently: true })!;
  const mask = new Uint8Array(w * h);
  ctx.setTransform(density, 0, 0, density, -originX, -originY);
  for (const layer of scene.layers) {
    // A continuous wet mask prevents a bank across the lip or plunge pool.
    const terrain = layer.terrain === 'lake' || layer.terrain === 'waterfall' ? 'water' : layer.terrain;
    const path = new Path2D();
    traceContour(path, layer.polygon, ['land', 'shallows'].includes(terrain) ? profile.coast : profile.contour);
    const key = kinds.indexOf(terrain);
    if (key < 0) throw Error('Add a palette for ' + terrain);
    const xs = layer.polygon.map(p => p[0]), ys = layer.polygon.map(p => p[1]);
    const x = Math.max(0, Math.min(...xs) * density - originX);
    const y = Math.max(0, Math.min(...ys) * density - originY);
    const width = Math.min(w, Math.max(...xs) * density - originX) - x;
    const height = Math.min(h, Math.max(...ys) * density - originY) - y;
    if (width <= 0 || height <= 0) continue;
    ctx.clearRect((x + originX) / density, (y + originY) / density, width / density, height / density);
    ctx.fill(path);
    const pixels = ctx.getImageData(x, y, width, height).data;
    for (let j = 0; j < height; j++) for (let i = 0; i < width; i++) {
      if (pixels[(j * width + i) * 4 + 3] >= 128) mask[(y + j) * w + x + i] = key;
    }
  }
  // Exclude tree centres along walks and at building entrances. Keep the paths themselves live.
  ctx.clearRect(originX / density, originY / density, w / density, h / density);
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.lineWidth = 6;
  function road(points: readonly Point[], shift: number) {
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x + shift, y + shift);
    ctx.stroke();
  }
  for (const route of scene.segments) {
    if (['walk', 'trail', 'bike'].includes(route.mode) ||
        (scene.regions.includes('hoenn') && route.mode === 'surf')) road(route.points, .5);
  }
  for (const { cell: [x, y], kind } of scene.places) {
    if (kind !== 'route') ctx.fillRect(x - 3, y - 3, 7, 7);
  }
  for (const town of towns) {
    ctx.save();
    ctx.translate(...town.center);
    for (const path of town.paths) road(path, 0);
    for (const { center: [x, y], size: [a, b] } of town.buildings) {
      ctx.fillRect(x - a / 2 - 3, y - b / 2 - 3, a + 6, b + 7);
    }
    ctx.restore();
  }
  const pixels = ctx.getImageData(0, 0, w, h).data;
  const clear = new Uint8Array(mask.length);
  for (let i = 0; i < clear.length; i++) clear[i] = pixels[4 * i + 3];
  ctx.canvas.width = 0;
  return { mask, clear };
}
// Symmetric distance to the nearest change in class. Off-map pixels are unknown.
// Restrict temporary blend fields to the actual biome, with a grass rim.
// A full 7168 × 4608 Float32 plane would cost 126 MiB per material.
function biomeEdge(mask: Uint8Array, w: number, h: number, kind: number) {
  let left = w, right = -1, top = h, bottom = -1;
  for (let i = mask.indexOf(kind); i !== -1; i = mask.indexOf(kind, i+1)) {
    const x = i % w, y = Math.floor(i / w);
    left = Math.min(left,x); right = Math.max(right,x);
    top = Math.min(top,y); bottom = Math.max(bottom,y);
  }
  if (right < left) return () => 0;
  const width = right-left+3, height = bottom-top+3;
  const local = new Uint8Array(width*height);
  for (let y = top; y <= bottom; y++)
    local.set(mask.subarray(y*w+left, y*w+right+1), (y-top+1)*width+1);
  const field = distance(local,width,height,k => k === kind);
  return (x: number,y: number) => field[(Math.floor(y)-top+1)*width + Math.floor(x)-left+1] ?? 0;
}

function distance(mask: Uint8Array, w: number, h: number, test: (k: number) => boolean) {
  const field = new Float32Array(mask.length);
  const classify = kinds.map((_, i) => +test(i));
  field.fill(512);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x,
        v = classify[mask[i]];
      if (x && classify[mask[i - 1]] !== v) field[i] = field[i - 1] = 0.5;
      if (y && classify[mask[i - w]] !== v) field[i] = field[i - w] = 0.5;
    }
  for (const step of [1, -1]) {
    for (let y = step > 0 ? 0 : h - 1; y >= 0 && y < h; y += step) {
      for (let x = step > 0 ? 0 : w - 1; x >= 0 && x < w; x += step) {
        const i = y * w + x,
          above = i - w * step;
        if (x - step >= 0 && x - step < w) field[i] = Math.min(field[i], field[i - step] + 1);
        if (above < 0 || above >= mask.length) continue;
        field[i] = Math.min(
          field[i],
          field[above] + 1,
          (x ? field[above - 1] : 512) + 1.414,
          (x < w - 1 ? field[above + 1] : 512) + 1.414,
        );
      }
    }
  }
  return field;
}

// A volcano profile defines local art units relative to an authored sheet area.
// The same relief field serves every patch and density.
type VolcanicProfile = {
  bounds: readonly [left: number, top: number, right: number, bottom: number];
  units: number;
  summit: Point;
  craterRadii: Point;
  coneHeight: number;
  craterDepth: number;
  shoulders: ReadonlyArray<readonly [x: number, y: number, radiusX: number, radiusY: number, height: number]>;
  bay: readonly [x: number, y: number, radiusX: number, radiusY: number];

};
const cinnabar: VolcanicProfile = {
  bounds: [444, 398, 507, 445], units: 14.6,
  summit: [574, 264],
  craterRadii: [78, 53],
  coneHeight: 118,
  craterDepth: 65,
  // Original Cinnabar demo: eroded shoulders and a broad southwest sandy bay.
  shoulders: [[330, 278, 135, 104, 77], [642, 433, 96, 119, 58]],
  bay: [347, 505, 174, 103],
};

function volcanicRelief(layout: VolcanicProfile, coastAt: (x: number, y: number) => number) {
  const { summit, craterRadii, shoulders, bay, bounds: [left, top, right, bottom], units } = layout;
  const w = Math.ceil((right - left) * units) + 4, h = Math.ceil((bottom - top) * units) + 4;
  const ease = (t: number) => smooth(clamp(t));
  const dome = (x: number, y: number, cx: number, cy: number, rx: number, ry: number) =>
    Math.exp(-(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2));
  const elevation = new Float32Array(w * h);
  const crater = new Float32Array(w * h);
  const coverage = new Float32Array(w * h);

  // Continuous slopes. Bend the atlas's ridged noise along the drainage direction.
  for (let i = 0; i < elevation.length; i++) {
    const x = i % w, y = Math.floor(i / w);
    const d = coastAt((left + x / units) * unit, (top + y / units) * unit) * units / unit;
    const u = x + 21 * noise(x / 68, y / 86) + 4 * noise(x / 18, y / 23);
    const v = y + 18 * noise(x / 91 + 5, y / 72) + 3 * noise(x / 21, y / 17);
    const dx = (u - summit[0]) / craterRadii[0];
    const dy = (v - summit[1]) / craterRadii[1] + .18 * dx;
    const r = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    const rim = r + .076 * noise(x / 26, y / 22) + .026 * noise(x / 9, y / 8) + .012 * noise(x / 4, y / 3);
    crater[i] = rim;
    const a = u + 12 * noise(u / 51, v / 91), b = v + 11 * noise(u / 62, v / 55);
    const ridge = (size: number) => 1 - Math.abs(noise((a + .42 * b) / size, (b - .24 * a) / (size * 1.35)));
    const strata = 41 * ridge(145) + 21 * ridge(65) + 10 * ridge(28) + 3.9 * ridge(11) + 1.4 * ridge(5) - 50;
    // Sample on a circle so radial gullies have no seam at +/- pi.
    function gully(frequency: number) {
      const t = angle + .12 * r + .073 * noise(x / 39, y / 44);
      return Math.abs(noise(80 + Math.cos(t) * frequency + r * 1.2, 40 + Math.sin(t) * frequency + r * .7));
    }
    const flutes = (gully(4) - .34) * 8 + (gully(9) - .33) * 3.2 + (gully(17) - .32) * 1.3;
    const cone = layout.coneHeight * Math.exp(-.68 * Math.max(0, rim - 1));
    const bowl = layout.craterDepth * ease((1.04 - rim) / .62);
    const lip = (9 + 4 * noise(x / 16, y / 11)) * Math.exp(-(((rim - 1) / .145) ** 2));
    let rise = cone - bowl + lip;
    for (const [cx, cy, rx, ry, amplitude] of shoulders) rise += amplitude * dome(a, b, cx, cy, rx, ry);
    const fan = dome(a, b, ...bay) + .1 * noise(x / 41, y / 44) + .037 * noise(x / 14, y / 12);
    const beach = ease((fan - .12) / .57);
    const footprint = ease((d - 5) / 62) * (1 - .99 * beach);
    const weight = ease((d - 6) / 34) * (1 - beach);
    const gullies = flutes * ease((r - .34) / .8) * ease((4.1 - r) / 1.8);
    coverage[i] = weight;
    elevation[i] = Math.max(0, rise * footprint + weight * (strata + gullies));
  }

  const basalt = palette('383747 60484a 87574a a4654c c38661 dfa573 f5d7a2');
  const sand = palette('b48e64 d8b373 eccd88 f6df9e ffecc0');

  const tint = new Uint8ClampedArray(4);
  const stride = 2;
  function shade(x: number, y: number, pixels: Uint8ClampedArray, p: number, grain: number) {
    const column = Math.min(w - 3, Math.max(2, Math.round(x)));
    const row = Math.min(h - 3, Math.max(2, Math.round(y)));
    const i = row * w + column;
    const wash = noise(x / 140, y / 110) * .6 + noise(x / 48, y / 38) * .28 + noise(x / 16, y / 13) * .12;
    const fine = noise(x / 4, y / 3);
    const dx = (elevation[i + stride] - elevation[i - stride]) / 4;
    const dy = (elevation[i + stride * w] - elevation[i - stride * w]) / 4;
    const light = (dx * .74 + dy * .67) / Math.sqrt(1 + dx * dx + dy * dy);
    // Contrast narrow crests and crevices separately from the broad slope.
    const cross = w;
    const curvature = elevation[i] - .25 * (elevation[i - 1] + elevation[i + 1]
      + elevation[i - cross] + elevation[i + cross]);
    const summitBand = ease(1 - Math.abs(crater[i] - 1.03) / .22);
    const interior = ease((1.02 - crater[i]) / .48);
    const chips = noise(x / 2.3, y / 1.7) * .04 + noise(x / 1.1, y / .9) * .021;
    const detail = Math.tanh(curvature * 2.2) * .105 + chips;
    let tone = .51 + .435 * light + wash * .105 + fine * .045 - interior * .32;
    tone += detail + summitBand * (.09 + .11 * fine + detail);
    tone = mix(tone, Math.floor(tone * 10) / 10, .33);
    const oxide = clamp(.59 + .34 * wash + .08 * fine + interior * .36 - summitBand * .24);
    ramp(rockInk, tone, pixels, p, grain);
    ramp(basalt, tone, tint, 0, grain);
    for (let j = 0; j < 3; j++) pixels[p + j] = mix(pixels[p + j], tint[j], oxide);
    const scree = noise(x / 13, y / 17) * .17 + fine * .09 + grain * .012;
    const rock = ease(coverage[i] * 1.52 + wash * .31 + scree);
    ramp(sand, .59 + .23 * wash + .055 * fine - rock * .23, tint, 0, grain);
    for (let j = 0; j < 3; j++) pixels[p + j] = mix(tint[j], pixels[p + j], rock);
    // Sparse, coordinate-stable chips in the graded talus material.
    // Their size is in local art units, so close-ups resolve the same stones.
    const cellX = Math.floor(x / 8), cellY = Math.floor(y / 8);
    const talus = ease(1 - Math.abs(coverage[i] - .43) / .43);
    if (talus > .05 && crater[i] > 1.15 && noise(cellX + 61, cellY + 17) > .25 - .4 * talus) {
      const u = x - (cellX * 8 + 4 + noise(cellX + 21, cellY + 79) * 1.8);
      const v = y - (cellY * 8 + 4 + noise(cellX + 91, cellY + 11) * 1.8);
      const radius = 1.05 + .55 * noise(cellX + 43, cellY + 31);
      const distance = Math.hypot(u, v * 1.25) / radius;
      const edge = ease((1.3 - distance) / .45) * talus;
      const highlight = 24 - (u * .74 + v * .67) / radius * 58;
      for (let j = 0; j < 3; j++) pixels[p + j] += edge * highlight;
    }
  }
  return shade;
}

// Bake once per variant. The same transparent stamp can be used by other regional sheets.
const reefProfiles = [
  [[-.08, 0, .91, .62, .35], [.57, .24, .38, .26, -.2]],
  [[-.47, .06, .58, .49, -.25], [.27, -.13, .67, .53, .5], [.69, .36, .34, .25, -.35]],
  [[-.32, -.06, .76, .39, .5], [.33, .1, .75, .37, -.29], [-.7, .36, .24, .18, .2]],
] as const;
const reefStamps = new Map<number, HTMLCanvasElement>();
export function reefStamp(variant: number) {
  const cached = reefStamps.get(variant);
  if (cached) return cached;
  const stamp = canvas(192, 144);
  const ctx = stamp.getContext('2d')!;
  const picture = ctx.createImageData(192, 144);
  const stone = palette('142f40 284552 496371 70858a 98a79f c3c9b3 e9e3c6');
  const seed = 31 * variant;
  function surface(x: number, y: number) {
    const u = x + .085 * noise(x * 4 + seed, y * 4);
    const v = y + .064 * noise(x * 5, y * 5 + seed);
    let z = -2;
    for (const [cx, cy, rx, ry, skew] of reefProfiles[variant]) {
      const a = (u - cx + (v - cy) * skew) / rx, b = (v - cy) / ry;
      // Intersect tilted planes to form fractured, uneven caps.
      const edge = Math.max(Math.abs(a), Math.abs(b), .72 * Math.abs(a + b), .76 * Math.abs(a - b));
      z = Math.max(z, ry * Math.min(1.8 * (1 - edge), .81 - .25 * Math.abs(a + .4 * b) - .14 * b));
    }
    return z + .044 * noise(8 * x + seed, 6 * y) - .056 * Math.abs(noise(13 * x, 11 * y + seed));
  }
  for (let row = 0; row < 144; row++) for (let col = 0; col < 192; col++) {
    const x = (col - 96) / 64, y = (row - 72) / 64;
    const p = (row * 192 + col) * 4, z = surface(x, y);
    const fine = noise(x * 43, y * 51 + seed);
    if (z > 0) {
      const dx = surface(x + .036, y) - surface(x - .036, y);
      const dy = surface(x, y + .036) - surface(x, y - .036);
      const light = (.6 * dx + .8 * dy) / Math.hypot(.062, dx, dy);
      const level = .29 + light * .44 + z * .85 + fine * .045;
      ramp(stone, mix(level, Math.round(level * 9) / 9, .38), picture.data, p);
    } else {
      const foam = clamp(1 + z * 10 + .37 * fine);
      const shadow = clamp(1 + surface(x - .11, y - .14) * 3.5);
      picture.data.set([24 + 209 * foam, 89 + 164 * foam, 102 + 138 * foam, 142 * shadow + 208 * foam], p);
    }
  }
  ctx.putImageData(picture, 0, 0);
  ctx.strokeStyle = '#ebffeda8';
  ctx.lineWidth = 1.8;
  for (const [a, b, r] of [[.21, 1.44, 1], [2.1, 3.52, 1.07], [3.8, 4.64, 1], [.9, 2, 1.19]]) {
    ctx.beginPath();
    ctx.ellipse(96, 74, 75 * r, 44 * r, .04, a, b);
    ctx.stroke();
  }
  reefStamps.set(variant, stamp);
  return stamp;
}

// Sheet coordinates, radius in cells, variant. Preserve open water at the eastern landing.
const seafoamReefs = [
  [539.1, 410.2, .83, 0], [537.2, 413, 1.12, 1], [536.7, 416, 1.03, 2],
  [537.5, 419.2, 1.1, 0], [539.8, 422.7, .94, 1], [543.3, 424.5, 1.04, 2],
  [546.6, 427.5, .95, 0], [549.6, 428.1, .82, 1], [557.5, 428.1, 1.06, 0],
  [559.8, 425.9, .94, 1],
] as const;

// Distance in sheet cells to a polyline. Coordinates with .5 offsets refer
// to cell centres, matching both the route renderer and the raster mask.
function distanceToPath(x: number, y: number, points: readonly Point[]): number {
  let distance = Infinity;
  for (let i = 1; i < points.length; i++) {
    const [a, b] = points[i - 1], [c, d] = points[i];
    const dx = c - a, dy = d - b;
    const length = dx * dx + dy * dy;
    const t = length ? clamp(((x - a) * dx + (y - b) * dy) / length) : 0;
    distance = Math.min(distance, Math.hypot(x - a - t * dx, y - b - t * dy));
  }
  return distance;
}

function surfaceRoutePoints(scene: RegionalSheet, route: RegionalSheet['segments'][number], radius: number) {
  const anchors = new Set([
    ...scene.places.map(({ cell }) => cell.join(',')),
    ...scene.segments.flatMap(({ points }) => [points[0].join(','), points.at(-1)!.join(',')]),
  ]);
  const points = route.offshore_only ? route.points.slice(1, -1) : route.points;
  return streetCurve(route.feature, points, radius, anchors).map(([x, y]): Point => [x + .5, y + .5]);
}

// Flood each catchment separately in the final eroded mask. Restrict the
// search to its vicinity so an offshore detour cannot hide a closed channel.
function checkRiverSystems(scene: RegionalSheet, mask: Uint8Array, w: number, hoenn: boolean) {
  const rivers: Record<string, Point[]> = hoenn ? {
    meteor: [[127, 123], [127, 140], [158, 110], [175, 124], [198, 86], [198, 75]],
    pyre: [[550, 222], [528, 244], [578, 245], [550, 265], [545, 286], [545, 300]],
    weather: [[442, 136], [443, 157], [448, 182], [435, 335], [435, 350]],
    petalburg: [[134, 260], [116, 268], [80, 272], [70, 272]],
  } : {
    violet: [[198, 206], [210, 236], [198, 268], [198, 290], [207, 315], [185, 353], [218, 353], [198, 364]],
    westFalls: [[25, 274], [24, 285], [21, 297], [13, 301]],
    eastFalls: [[53, 290], [51, 302], [49, 311], [45, 315]],
    mortar: [[218, 108], [208, 130], [232, 110], [230, 130], [221, 151], [200, 165]],
    tohjo: [[368, 290], [365, 322], [377, 322], [365, 344], [365, 355]],
    cerulean: [[585, 157], [601, 138], [600, 94], [598, 84]],
    power: [[698, 157], [712, 171], [735, 181], [746, 181]],
    vermilion: [[616, 319], [616, 369], [644, 339], [616, 396], [657, 383], [689, 361], [704, 280], [704, 320]],
  };
  const wet = (x: number, y: number) => mask[(y * unit + unit / 2) * w + x * unit + unit / 2] < 3;
  for (const [name, samples] of Object.entries(rivers)) {
    const xs = samples.map(p => p[0]), ys = samples.map(p => p[1]);
    const left = Math.min(...xs) - 10, right = Math.max(...xs) + 10;
    const top = Math.min(...ys) - 10, bottom = Math.max(...ys) + 10;
    const seen = new Set<number>(), stack = [samples[0]];
    while (stack.length) {
      const [x, y] = stack.pop()!;
      if (x < left || y < top || x > right || y > bottom || seen.has(y * w + x) || !wet(x, y)) continue;
      seen.add(y * w + x);
      stack.push([x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]);
    }
    for (const [x, y] of samples) if (!seen.has(y * w + x)) throw Error(name + ' disconnected at ' + [x, y]);
  }

  const decks = riverBridges.filter(bridge => scene.segments.some(s => s.feature === bridge.feature));
  for (const { feature, points } of decks) {
    if (wet(...points[0]) || wet(...points.at(-1)!)) throw Error(feature + ' bridge has no dry landing');
  }
  for (const { feature, mode, points } of scene.segments) {
    if (!['walk', 'bike', 'trail'].includes(mode)) continue;
    const spans = decks.filter(deck => deck.feature === feature);
    if (!hoenn && !spans.length) continue;
    for (let j = 1; j < points.length; j++) {
      const [u, v] = points[j - 1], [x, y] = points[j];
      const n = Math.max(1, Math.abs(x - u), Math.abs(y - v));
      for (let step = 0; step <= n; step++) {
        const px = Math.round(mix(u, x, step / n)), py = Math.round(mix(v, y, step / n));
        if (wet(px, py) && !spans.some(deck => distanceToPath(px, py, deck.points) < 1e-6))
          throw Error(feature + ' crosses water at ' + [px, py]);
      }
    }
  }
}

// Allow the last few cells of a walk to reach a ship or a Surf handoff.
function checkSinnohLandings(scene: RegionalSheet, mask: Uint8Array, w: number, radius: number) {
  const handoffs = new Set(scene.segments.filter(s => ['surf', 'ferry'].includes(s.mode))
    .flatMap(s => [s.points[0].join(','), s.points.at(-1)!.join(',')]));
  for (const segment of scene.segments) {
    if (!['walk', 'bike', 'trail'].includes(segment.mode)) continue;
    const decks = riverBridges.filter(bridge => bridge.feature === segment.feature);
    for (const deck of decks) {
      for (const [x, y] of [deck.points[0], deck.points.at(-1)!]) {
        if (mask[(y * unit + unit / 2) * w + x * unit + unit / 2] < 3)
          throw Error(segment.feature + ' bridge endpoint in water ' + [x, y]);
      }
    }
    for (const rounding of [0, radius]) {
      const points = surfaceRoutePoints(scene, segment, rounding);
      const spans = decks.map(deck => streetCurve(deck.feature, deck.points, rounding));
      for (let i = 1; i < points.length; i++) {
        const [a, b] = points[i - 1], [u, v] = points[i];
        const steps = Math.max(1, Math.ceil(Math.hypot(u - a, v - b) * 2));
        for (let j = 0; j <= steps; j++) {
          const x = mix(a, u, j / steps), y = mix(b, v, j / steps);
          if (mask[Math.floor(y * unit) * w + Math.floor(x * unit)] >= 3) continue;
          if (spans.some(span => distanceToPath(x - .5, y - .5, span) < .5)) continue;
          const landing = [segment.points[0], segment.points.at(-1)!].some(([cx, cy]) =>
            handoffs.has([cx, cy].join(',')) && Math.hypot(x - cx - .5, y - cy - .5) <= 5);
          if (!landing) throw Error(segment.feature + ' crosses water at ' + [x, y]);
        }
      }
    }
  }
}

function checkWaterRoutes(scene: RegionalSheet, mask: Uint8Array, w: number, radius: number) {
  for (const route of scene.segments.filter(({ mode }) => mode === 'surf' || mode === 'ferry')) {
    if (!scene.regions.includes('hoenn') && !scene.regions.includes('sinnoh') && !['unova/undella-bay', 'johto/ss-aqua', 'johto/route-41', 'johto/route-42', 'kanto/route-27',
      'kanto/route-10', 'kanto/cerulean-cave-access'].includes(route.feature)) continue;
    // Check both the authored cell-centre path and the visible rounded line.
    for (const rounding of [0, radius]) {
      const points = surfaceRoutePoints(scene, route, rounding);
      const cells: { water: boolean; distance: number; point: Point }[] = [];
      let travelled = 0;
      for (let i = 1; i < points.length; i++) {
        const [u, v] = points[i - 1], [x, y] = points[i];
        const length = Math.hypot(x - u, y - v), steps = Math.max(1, Math.ceil(length * 2));
        for (let step = 0; step <= steps; step++) {
          const t = step / steps, px = mix(u, x, t), py = mix(v, y, t);
          const water = mask[Math.floor(py * unit) * w + Math.floor(px * unit)] < 3;
          cells.push({ water, distance: travelled + length * t, point: [px, py] });
        }
        travelled += length;
      }
      const first = cells.findIndex(cell => cell.water), last = cells.findLastIndex(cell => cell.water);
      const crossing = first < 0 || cells.slice(first, last + 1).some(cell => !cell.water);
      const overland = first < 0 || cells[first].distance > 5 || travelled - cells[last].distance > 5;
      const offshore = route.mode === 'ferry' || route.feature === 'hoenn/route-126';
      if (crossing || overland || (offshore && cells.some(cell => !cell.water))) {
        const dry = cells.filter(cell => !cell.water).map(cell => cell.point.map(n => Math.round(n * 10) / 10));
        throw Error(route.feature + ' crosses land in the rendered waterway: ' + JSON.stringify(dry.slice(0, 12)));
      }
    }
  }
}

function paintHoennReefs(ctx: CanvasRenderingContext2D, scene: RegionalSheet, water: Uint8Array, w: number, h: number, rounding: number) {
  const corridors = scene.segments.filter(({ mode }) => ['walk', 'trail', 'bike', 'surf', 'ferry'].includes(mode))
    .flatMap(route => [surfaceRoutePoints(scene, route, 0), surfaceRoutePoints(scene, route, rounding)]);
  const anchors = scene.places.filter(({ kind }) => kind !== 'route').map(({ cell }) => cell);
  const selected: { x: number; y: number; radius: number }[] = [];
  const jitter = rng(13896);
  const offsets: Point[] = [[0, 0]];
  for (let ring = 1; ring <= 7; ring++) {
    const radius = ring * .7;
    const start = jitter() * Math.PI * 2;
    for (let i = 0; i < 12; i++) {
      const angle = start + i * Math.PI / 6;
      offsets.push([Math.cos(angle) * radius, Math.sin(angle) * radius]);
    }
  }
  function fits(x: number, y: number, radius: number) {
    const clearance = radius * 1.875 + 1.65;
    if (corridors.some(points => distanceToPath(x, y, points) < clearance) ||
        anchors.some(([u, v]) => Math.hypot(x - u - .5, y - v - .5) < clearance + 1.5) ||
        selected.some(rock => Math.hypot(x - rock.x, y - rock.y) < (radius + rock.radius) * 1.35)) return false;
    const left = Math.floor((x - 1.5 * radius - .4) * unit);
    const right = Math.ceil((x + 1.5 * radius + .4) * unit);
    const top = Math.floor((y - 1.125 * radius - .4) * unit);
    const bottom = Math.ceil((y + 1.125 * radius + .4) * unit);
    if (left < 0 || top < 0 || right >= w || bottom >= h) return false;
    for (let row = top; row <= bottom; row++) for (let col = left; col <= right; col++) {
      if (water[row * w + col] !== 1) return false;
    }
    return true;
  }
  for (const group of hoennReefGuides) {
    let count = 0;
    for (const [x, y, radius] of group.rocks) {
      const offset = offsets.find(([dx, dy]) => fits(x + dx, y + dy, radius));
      if (!offset) continue;
      const u = x + offset[0], v = y + offset[1];
      selected.push({ x: u, y: v, radius });
      const r = radius * unit;
      ctx.drawImage(reefStamp(Math.floor(jitter() * 3)), u * unit - 1.5 * r,
        v * unit - 1.125 * r, 3 * r, 2.25 * r);
      count++;
    }
    console.info('Reef guide: ' + group.name + ' ' + count + '/' + group.rocks.length);
    if (count < group.minimum) throw Error('Insufficient safe shallow reef placements for ' + group.name + ': ' + count);
  }
}

function pyreArea(x: number, y: number) {
  return x > 533 * unit && x < 567 * unit && y > 229 * unit && y < 261 * unit;
}
function hoennCompactIsland(x: number, y: number) {
  const u = x / unit, v = y / unit;
  return (u > 820 && v > 330 && v < 395)
    || (u > 746 && u < 782 && v > 160 && v < 201)
    || (u > 62 && u < 76 && v > 393 && v < 407)
    || (u > 178 && u < 198 && v > 458 && v < 471);
}
function pyrePlateau(x: number, y: number, summit: Point) {
  const u = (x / unit - summit[0]) / 4.35;
  const v = (y / unit - summit[1]) / 3.05;
  return Math.hypot(u, v) + .065 * noise(x / 7, y / 6);
}

function paintPyreOrbs(ctx: CanvasRenderingContext2D, summit: Point) {
  // Two small raised stone settings on the summit terrace; the decorative
  // gems never affect graph access or edition-specific story progression.
  for (const [offset, color, glint] of [[-1.45, '#a63435', '#ffc9aa'], [1.45, '#2875a9', '#c4f5ff']] as const) {
    const x = (summit[0] + offset) * unit, y = (summit[1] - .8) * unit;
    ctx.fillStyle = '#514b428f';
    ctx.beginPath(); ctx.ellipse(x + 1, y + 2, 5.8, 3.6, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#a29680';
    ctx.beginPath(); ctx.ellipse(x, y, 4.8, 3.1, 0, 0, Math.PI * 2); ctx.fill();
    const sphere = ctx.createRadialGradient(x - 1, y - 1.6, .2, x, y, 4);
    sphere.addColorStop(0, glint); sphere.addColorStop(.42, color); sphere.addColorStop(1, '#503b44');
    ctx.fillStyle = sphere;
    ctx.beginPath(); ctx.arc(x, y - .8, 3.7, 0, Math.PI * 2); ctx.fill();
  }
}

// Identify the summit clearing through its authored landmark and surrounding layers.
// Distances to the plateau and the outer massif blend the same ridged material at both edges.
function insideRing(x: number, y: number, ring: readonly Point[]): boolean {
  let inside = false;
  let previous = ring.at(-1)!;
  for (const point of ring) {
    if ((previous[1] > y) !== (point[1] > y) &&
        x < previous[0] + (point[0] - previous[0]) * (y - previous[1]) / (point[1] - previous[1])) {
      inside = !inside;
    }
    previous = point;
  }
  return inside;
}

function ringDistance(x: number, y: number, ring: readonly Point[]): number {
  let nearest = Infinity;
  let previous = ring.at(-1)!;
  for (const point of ring) {
    const dx = point[0] - previous[0], dy = point[1] - previous[1];
    const t = clamp(((x - previous[0]) * dx + (y - previous[1]) * dy) / (dx * dx + dy * dy));
    nearest = Math.min(nearest, Math.hypot(x - previous[0] - t * dx, y - previous[1] - t * dy));
    previous = point;
  }
  return nearest;
}

function mtMoonRelief(scene: RegionalSheet) {
  const square = scene.places.find(place => place.id === 'kanto/mt-moon-square');
  if (!square) return undefined;
  const center = [square.cell[0] + .5, square.cell[1] + .5] as const;
  const mountain = scene.layers.find(layer => layer.terrain === 'mountain' && insideRing(...center, layer.polygon));
  const plateau = scene.layers.findLast(layer => layer.terrain === 'land' && insideRing(...center, layer.polygon));
  if (!mountain || !plateau) return undefined;
  const box = (ring: readonly Point[]) => [
    Math.min(...ring.map(point => point[0])), Math.min(...ring.map(point => point[1])),
    Math.max(...ring.map(point => point[0])), Math.max(...ring.map(point => point[1])),
  ];
  const [left, top, right, bottom] = box(mountain.polygon);
  const [west, north, east, south] = box(plateau.polygon);
  return {
    covers: (x: number, y: number) => x >= left * unit && x < right * unit && y >= top * unit && y < bottom * unit,
    clearing: (x: number, y: number) => x >= west * unit && x < east * unit && y >= north * unit && y < south * unit
      && insideRing(x / unit, y / unit, plateau.polygon),
    elevation(x: number, y: number, reliefDistance: number, ridge: (size: number) => number) {
      const u = x / unit, v = y / unit;
      const outer = smooth(clamp(ringDistance(u, v, mountain.polygon) / 6));
      // Measure the inner slope after composing cliffs and mountain. Their
      // shared edge is solid rock, not another descent to the clearing.
      const rim = mix(1, smooth(clamp(reliefDistance / (3 * unit))), outer);
      const westernPeak = 19 * Math.exp(-(((u - 510) / 14) ** 2 + ((v - 154) / 17) ** 2));
      const rock = 13 + westernPeak + 19 * ridge(92) + 11 * ridge(38) + 5 * ridge(13) + 2.6 * ridge(5);
      return outer * (56 + rock * rim);
    },
  };
}

const pondInk = palette('b8d9ba 73bcb8 48a3b3 3788a2 2e698d');

const calderaInk = palette('566676 919d9f c2c2b5 e0dcc5 f9eed1 fff9e3');
const basaltInk = palette('292735 453946 655059 967263 ca9267 ffe09b');
const trenchInk = palette('236f9d 185288 15386c 163665');
const lagoonInk = palette('fff7cc 87ead2 40ced0 239cbb 207ea7');

// Elliptical cone in sheet coordinates. Use the same wind-eroded rim for
// height, basalt and the incandescent vent so shadows follow the lava edge.
function chimney(x: number, y: number) {
  const u = (x / unit - 316.5) / 35, v = (y / unit - 143.5) / 27;
  const r = Math.hypot(u, v);
  const a = Math.atan2(v, u);
  const rim = r + .025 * noise(x / 24, y / 18) + .014 * Math.sin(5 * a) + .007 * noise(x / 5, y / 6);
  const warp = .05 * noise(x / 62, y / 49) + .012 * noise(x / 15, y / 21);
  const flutes = Math.abs(noise((u + warp) / (r + .2) * 9 + r * 3, (v - warp) / (r + .2) * 9));
  const z = 175 * (1 - rim) - 87 * smooth(clamp((.25 - rim) / .09))
    - 21 * flutes * smooth(clamp((rim - .2) / .32)) + 12 * noise(x / 39, y / 25) + 4 * noise(x / 14, y / 17);
  return { rim, z, weight: smooth(clamp((1.18 - r) / .56)) };
}

// South-facing falls use the two northern vertices for the spill lip and
// the southern pair for impact. Sample in sheet units, including patch gutters.
function paintFalls(scene: RegionalSheet, image: ImageData, mask: Uint8Array, density: number, ox: number, oy: number) {
  const { width, height, data } = image;
  for (const { terrain, polygon } of scene.layers) {
    if (terrain !== 'waterfall') continue;
    const [[a, top], [b, north], [c, bottom], [d, south]] = polygon;
    if (polygon.length !== 4 || north !== top || south !== bottom || a >= b || d >= c || bottom <= top)
      throw new Error('Expected waterfall lip and foot in clockwise order');
    // Match the water's drop on the banks. Stagger the ledges across the
    // slope; use the same northwest light as the regional height field.
    const elevation = (x: number, y: number) => {
      const run = bottom - top;
      const fault = x + .28 * y + .42 * noise(x / 2, y / 3);
      const ledge = (y - top + 1.4 * noise(x / 4, y / 5) + .4 * noise(fault, y / 2)) / run;
      const shelves = .58 * smooth(clamp(ledge * 2.4)) + .42 * smooth(clamp((ledge - .44) * 1.8));
      return run * .8 * (1 - shelves) + 1.3 * Math.abs(noise(fault / 2, y / 3))
        + .31 * noise(fault * 1.5, y * .66) + .08 * noise(x * 3, y * 3);
    };
    const left = Math.max(0, (Math.min(a, d) - 11) * density - ox);
    const right = Math.min(width, (Math.max(b, c) + 11) * density - ox);
    const end = Math.min(height, (bottom + 10) * density - oy);
    for (let j = Math.max(0, (top - 11) * density - oy); j < end; j++) {
      const y = (j + oy + .5) / density;
      for (let i = left; i < right; i++) {
        const x = (i + ox + .5) / density;
        const p = (j * width + i) * 4;
        const t = clamp((y - top) / (bottom - top));
        const half = mix(b - a, c - d, t * t) * .5;
        const centre = mix(a + b, c + d, t) * .5;
        const grit = noise(x * 7, y * 7);
        // The current gathers into channels above an uneven sill, then fans
        // out below it. Advect the fine streaks along the same curved flow.
        const bend = .23 * noise(centre, y * .24) + .13 * noise(x * 1.3, y * .61);
        const u = (x - centre + bend) / half;
        const lane = u * (b - a) * .5;
        const groove = noise(lane * 1.12, top);
        const edge = Math.abs(u) + .065 * noise(x * 1.4, y * 1.2) + .035 * grit;
        const lip = y - top - .85 * (1 - u * u) + .36 * groove + .14 * noise(x * 3, top);
        const foot = y - bottom + .84 * u * u + .36 * noise(x * 1.7, y) + .14 * grit;
        const reach = Math.hypot((x - centre) / (half + 10), (y - (top + bottom) / 2) / ((bottom - top) / 2 + 11));
        const fade = smooth(clamp((1 - reach + .06 * noise(x / 3, y / 4)) * 2.6));
        if (!fade) continue;
        const kind = mask[j * width + i];
        if (kind > 2) {
          if (kind !== 6 && kind !== 7) continue;
          // Short shelves, angled fractures and a shaded scarp. Extend the
          // upper ledge into both banks instead of outlining the wet mask.
          const dx = (elevation(x + .16, y) - elevation(x - .16, y)) / .32;
          const dy = (elevation(x, y + .16) - elevation(x, y - .16)) / .32;
          const light = (.74 * dx + .67 * dy) / Math.hypot(1, dx, dy);
          const value = clamp(.54 + .45 * light + .055 * grit + .09 * noise(x, y)
            - .1 * Math.exp(-Math.abs(edge - 1) * 3));
          const bank = smooth(clamp((half + 5 - Math.abs(x - centre) + noise(x, y)) / 4));
          const old = [data[p], data[p + 1], data[p + 2]];
          ramp(rockInk, value, data, p);
          for (let k = 0; k < 3; k++) data[p + k] = mix(old[k], data[p + k], fade * (.32 + .61 * bank));
          continue;
        }
        // Broken margins expose the recessed bank instead of a straight white edge.
        const wall = edge + .13 * noise(lane * .67, y * .36) + .045 * grit;
        const across = smooth(clamp((1.12 - wall) / .53));
        const shadow = smooth(clamp((wall - .53) / .54)) * Math.exp(-Math.abs(wall - 1) * 1.7);
        const crest = Math.exp(-lip * lip * 2.8);
        const plunge = smooth(clamp((lip + 1.6) / 2.3)) * smooth(clamp((1.4 - foot) / 2.2));
        const flow = lane + .075 * noise(x * 2, y * .83) + .06 * Math.sin(1.8 * y + groove);
        const ribbon = noise(flow * 3.4, y * .42) + .45 * noise(flow * 7, y * .93);
        const run = smooth(clamp((lip + 4) / 4)) * smooth(clamp((2 - foot) / 2));
        const light = clamp(.36 + .23 * groove + .26 * ribbon + .055 * grit
          + .41 * crest + .21 * t * t - .24 * edge ** 4);
        const radius = Math.hypot(u * .78, (y - bottom) / 4.6) + .07 * noise(x * .8, y * 1.2) + .025 * grit;
        const spray = Math.exp(-foot * foot * .41) * across * (.67 + .27 * grit);
        const froth = clamp((1.65 - radius) * .52) * (.73 + .32 * grit) * smooth(clamp((foot + 2) / 2));
        const ripple = (Math.exp(-((radius - .97) ** 2) * 170) + .62 * Math.exp(-((radius - 1.42) ** 2) * 210))
          * clamp(foot) * (.39 + .23 * grit);
        const shade = fade * smooth(clamp((bottom + 4 - y) / 5)) * (.08 + (.23 + .49 * shadow) * plunge);
        for (let k = 0; k < 3; k++) {
          const pool = mix(data[p + k], [12, 80, 109][k], shade);
          const stream = mix([14, 115, 142][k], [236, 255, 249][k], light);
          const current = mix(pool, stream, across * run * (.38 + .62 * plunge));
          data[p + k] = mix(current, [242, 255, 248][k], clamp(spray + froth + ripple) * smooth(clamp(fade * 3)));
        }
      }
    }
  }
}

export function makeArt(scene: RegionalSheet, style: Profile, towns: Clearance[], patch?: ArtPatch) {
  const [w, h] = scene.size.map((n) => n * unit);
  const density = patch?.density ?? unit;
  const pad = patch?.gutter ?? 0;
  const originX = patch ? patch.x * density - pad : 0;
  const originY = patch ? patch.y * density - pad : 0;
  const outW = patch ? patch.size * density + pad * 2 : w;
  const outH = patch ? patch.size * density + pad * 2 : h;
  if (originX < 0 || originY < 0 || originX + outW > scene.size[0] * density ||
      originY + outH > scene.size[1] * density) throw new RangeError('Art patch lies outside the sheet');
  const art = canvas(outW, outH);
  const ctx = art.getContext('2d', { willReadFrequently: true })!;
  const { mask, clear } = makeMask(scene, style, w, h, towns);
  const hoenn = scene.regions.includes('hoenn');
  const sinnoh = scene.regions.includes('sinnoh');
  const kalos = scene.regions.includes('kalos');
  const unova = scene.regions.includes('unova');
  const hgss = scene.regions.includes('johto');
  const islandBluff = (x: number, y: number) => hgss && (
    (x >= 538 * unit && x < 561 * unit && y >= 409 * unit && y < 426 * unit) ||
    (x >= 86 * unit && x < 114 * unit && y >= 263 * unit && y < 292 * unit));
  const pyrePlace = hoenn ? scene.places.find(place => place.id === 'hoenn/mt-pyre') : undefined;
  const pyreSummit: Point | undefined = pyrePlace ? [pyrePlace.cell[0] + .5, pyrePlace.cell[1] + .5] : undefined;
  const pyreTrail = scene.segments.find(segment => segment.feature === 'hoenn/route-122' && segment.mode === 'trail');
  const pyreWalk = pyreTrail ? roundRoute(pyreTrail.points.map(([x, y]): Point => [x + .5, y + .5]), 1.1) : [];
  if (hoenn && patch) throw new Error('Emerald supports base levels only');
  // Break straight survey edges with sub-cell erosion. Leave route corridors and place clearances
  // unchanged, and sample the same offset for every layer at a given pixel.
  if (hoenn || sinnoh || hgss) {
    const source = mask.slice();
    for (let y = 8; y < h - 8; y++) for (let x = 8; x < w - 8; x++) {
      const i = y * w + x;
      // Restrict the HGSS pass to the surveyed western inlets, border and cape.
      if (hgss && !((x < 115 * unit && y > 215 * unit) ||
          (x > 265 * unit && x < 445 * unit && y > 321 * unit) ||
          (x > 614 * unit && y < 112 * unit))) continue;
      if (clear[i] || (source[i] === source[i - 8] && source[i] === source[i + 8] &&
          source[i] === source[i - 8 * w] && source[i] === source[i + 8 * w])) continue;
      const dx = Math.round(5 * noise(x / 42, y / 41) + 2 * noise(x / 9, y / 8));
      const dy = Math.round(5 * noise(x / 36 + 51, y / 37) + 2 * noise(x / 8, y / 11));
      mask[i] = source[i + dy * w + dx];
    }
  }
  const water = hoenn || unova ? mask.slice() : undefined;
  if (water) {
    // Deep patches and the lagoon are water for shoreline distance. Keep
    // the bathymetry separately so their boundaries never acquire beaches.
    for (let i = 0; i < mask.length; i++) {
      if (unova) {
        // Keep dune and marsh IDs intact. Only the Dive patch is deep water.
        if (mask[i] === 10) mask[i] = 2;
        continue;
      }
      if (mask[i] === 12) mask[i] = 3;
      else if (mask[i] >= 10) mask[i] = 2;
      if (mask[i] === 9) mask[i] = 7;
    }
  }
  if (!patch) checkInlandWater(scene, unit, (x, y) => mask[y * w + x] < 3);
  if (hgss && !patch) {
    // Flood at native L8 after smoothing and erosion. A single pixel neck
    // between entrances or to either coast must fail the bake.
    const visited = new Set<number>();
    for (const [x, y] of [[90,270], [104,267], [92,288], [111,283]]) {
      const seed = (y * unit + 4) * w + x * unit + 4;
      if (visited.has(seed) || mask[seed] < 3) throw Error('Merged or submerged Whirl Island at ' + [x, y]);
      const stack = [seed];
      while (stack.length) {
        const p = stack.pop()!;
        if (visited.has(p) || mask[p] < 3) continue;
        if (p % w < 85 * unit || p % w >= 114 * unit || p < 261 * unit * w || p >= 294 * unit * w)
          throw Error('Whirl Island touches mainland at ' + [x, y]);
        visited.add(p);
        stack.push(p - w, p + w, p - 1, p + 1);
      }
    }
  }
  if (sinnoh) checkSinnohLandings(scene, mask, w, style.route ?? 4);
  else if (unova && !patch) {
    for (let x = 821 * unit; x < w; x++) {
      if (mask[(216 * unit + 4) * w + x] >= 3) throw Error('Undella Bay is landlocked at pixel ' + x);
    }
    // Sample the eroded output, not only the pre-bake vector polygons.
    for (const [x,y] of [[552,104], [484,337], [331,242], [531,250]]) {
      if (mask[(y * unit + 4) * w + x * unit + 4] >= 3) throw new Error('Dry Unova channel at ' + [x,y]);
    }
    for (const [x,y] of [[486,199], [515,511], [511,250], [529,103], [576,105]]) {
      if (mask[(y * unit + 4) * w + x * unit + 4] < 3) throw new Error('Submerged Unova approach at ' + [x,y]);
    }
  } else if (kalos && !patch) {
    for (const [x,y,key] of [[448,264,14],[473,264,14],[441,259,2],[437,258,2],[455,274,2],[461,276,2],[467,281,2],[648,420,8],[436,272,4]]) {
      if (mask[(y * unit + 4) * w + x * unit + 4] !== key) throw Error('Kalos material mismatch at ' + [x,y]);
    }
  } else if (!patch) checkRiverSystems(scene, mask, w, hoenn);
  checkWaterRoutes(scene, mask, w, style.route ?? 4);
  const coast = distance(mask, w, h, (k) => k < 3);
  const woods = distance(mask, w, h, (k) => k === 4);
  const relief = distance(mask, w, h, (k) => k >= 6 && k <= 8);
  const upland = distance(mask, w, h, (k) => k >= 5 && k <= 8);
  const peak = distance(mask, w, h, (k) => k === 7 || k === 8);
  const shoal = distance(mask, w, h, (k) => k === 1);
  const snowOrTrench = hoenn && water ? distance(water, w, h, k => k === 10) : distance(mask, w, h, k => k === 8);
  const trench = unova && water ? distance(water, w, h, k => k === 10) : snowOrTrench;
  const moon = mtMoonRelief(scene);
  const height = new Float32Array(w * h);
  const picture = ctx.createImageData(outW, outH),
    rgba = picture.data;
  const rand = rng(24935 + w); // HGSS art revision 1, full sheet origin (0, 0).
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x,
        k = mask[i];
      if (k < 5 || k > 8) {
        if (k >= 2 && k <= 4 && moon?.clearing(x, y)) {
          height[i] = (k === 2 ? 54 : 56) + noise(x / 60, y / 48);
        }
        continue;
      }
      const a = x + 28 * noise(x / 87, y / 107) + 5 * noise(x / 17, y / 34),
        b = y + 21 * noise(x / 92 + 5, y / 75);
      const ridge = (size: number) => 1 - Math.abs(noise((a + 0.42 * b) / size, (b - 0.24 * a) / (size * 1.35)));
      if (k >= 6 && k <= 7 && moon?.covers(x, y)) {
        height[i] = moon.elevation(x, y, relief[i], ridge);
        continue;
      }
      const weight =
        0.26 +
        (k >= 6 ? 0.65 * smooth(clamp(relief[i] / 45)) : 0) +
        (k >= 7 ? 0.33 * smooth(clamp(peak[i] / 55)) : 0);
      if (sinnoh && k >= 7) {
        height[i] = coronetHeight(x, y, relief[i], ridge);
        continue;
      }
      if (islandBluff(x, y)) {
        // Scale the shared ridges down to the short, deeply incised island bluffs.
        const t = smooth(clamp(relief[i] / 17));
        height[i] = t * (10 + 13 * ridge(26) + 6 * ridge(10) + 2.6 * ridge(4))
          + Math.min(36, relief[i]) * .34;
        continue;
      }
      if (pyreSummit && pyreArea(x, y)) {
        // The south entry is low and the ridge rises north to the orb terrace.
        const north = smooth(clamp((258 - y / unit) / 23));
        const t = smooth(clamp(relief[i] / 22));
        const h = t * (22 + north * 64 + 19 * ridge(36) + 10 * ridge(15) + 4 * ridge(6)) + relief[i] * .16;
        const plateau = smooth(clamp((1.55 - pyrePlateau(x, y, pyreSummit)) / .65));
        height[i] = mix(h, 104 + .7 * noise(x / 12, y / 11), plateau);
        continue;
      }
      if (hoenn && hoennCompactIsland(x, y)) {
        // Short steep ridges with smaller erosion features on compact islands.
        const t = smooth(clamp(relief[i] / 24));
        height[i] = t * (13 + 22 * ridge(48) + 13 * ridge(20) + 6 * ridge(8)) + relief[i] * .36;
        continue;
      }
      if (hoenn && x > 615 * unit && x < 710 * unit && y > 290 * unit && y < 375 * unit) {
        const t = smooth(clamp(relief[i] / 42));
        height[i] = t * (6 + 19 * ridge(34) + 10 * ridge(14) + 4 * ridge(6)) + relief[i] * .13;
        continue;
      }
      const m = ridge(145) * 44 + ridge(65) * 19 + ridge(28) * 8 + ridge(11) * 2.8;
      height[i] =
        weight * (m - 27) * clamp(upland[i] / 42) +
        (k >= 7 ? Math.min(peak[i], 140) * 0.34 : 0) +
        Math.min(55, upland[i]) * 0.23 +
        (k >= 6 ? Math.min(relief[i], 240) * 0.29 + Math.min(relief[i], 15) * 0.68 : 0);
      if (hoenn && Math.abs(x / unit - 316) < 43 && Math.abs(y / unit - 143) < 34) {
        const cone = chimney(x, y);
        height[i] = mix(height[i], cone.z + 55 + .43 * m, cone.weight * smooth(clamp(relief[i] / 42)));
      }
    }
  // Rasterize the authored contours again at the output density. The 8px scalar
  // fields supply broad lighting and depth without allocating full-sheet HD fields.
  const output = patch ? makeMask(scene, style, outW, outH, towns, density, originX, originY) : { mask, clear };
  const ratio = unit / density;
  const baseSample = (offset: number, origin: number) => patch ? (offset + origin + .5) * ratio - .5 : offset;
  const fieldAt = (field: Float32Array, x: number, y: number) => {
    if (!patch && Number.isInteger(x) && Number.isInteger(y)) return field[y * w + x];
    const u = Math.max(0, Math.min(w - 1, x)), v = Math.max(0, Math.min(h - 1, y));
    const left = Math.min(w - 2, Math.floor(u)), top = Math.min(h - 2, Math.floor(v));
    const a = top * w + left;
    return mix(mix(field[a], field[a + 1], u - left),
      mix(field[a + w], field[a + w + 1], u - left), v - top);
  };
  const tint = new Uint8ClampedArray(4);
  const duneEdge = unova && biomeEdge(mask,w,h,12);
  const moorEdge = unova && biomeEdge(mask,w,h,13);
  const [islandX, islandY, islandEndX, islandEndY] = cinnabar.bounds.map(v => v * unit);
  const volcano = hgss && originX * ratio < islandEndX && originY * ratio < islandEndY &&
    (originX + outW) * ratio > islandX && (originY + outH) * ratio > islandY
    ? volcanicRelief(cinnabar, (x, y) => fieldAt(coast, x, y)) : undefined;
  for (let row = 0; row < outH; row++)
    for (let col = 0; col < outW; col++) {
      const x = baseSample(col, originX), y = baseSample(row, originY);
      const i = row * outW + col, p = i * 4, k = output.mask[i];
      const sample = (field: Float32Array, u = x, v = y) => fieldAt(field, u, v);
      const d = sample(coast);
      const wash =
        noise(x / 140, y / 110) * 0.6 + noise(x / 48, y / 38) * 0.28 + noise(x / 16, y / 13) * 0.12;
      const fine = noise(x / 4, y / 3);
      const grain = (patch ? noise(x * 3.1, y * 3.1) * 4 : (rand() - 0.5) * 8) + fine * 3;
      const moonClearing = moon?.clearing(x, y);
      if (sinnoh && k === 2 && x < 400 * unit && y < 120 * unit) {
        const edge = Math.exp(-d / 60);
        ramp(frostInk, edge + .12 * wash + .03 * noise(x / 21, y / 3), rgba, p, grain);
      } else if (k === 2 && moonClearing) {
        const ripple = 0.05 * noise(x / 18, y / 3) + 0.025 * noise(x / 4, y / 2);
        const depth = .18 + .54 * smooth(clamp(d / 20)) + wash * .07 + ripple;
        ramp(pondInk, depth, rgba, p, grain * .55);
      } else if (k < 3) {
        const tide = noise(x / 65, y / 34) * 4 + noise(x / 15, y / 7) * 1.8;
        const t = d + tide * clamp(d / 15);
        let depth = 0.18 + 0.32 * (1 - Math.exp(-d / 45)) + 0.36 * (1 - Math.exp(-d / 225)) + 0.053 * wash;
        if (k === 1) {
          const shelf = smooth(clamp(sample(shoal) / 65));
          depth -= 0.11 * clamp(d / 22) * shelf;
          if (hoenn) depth = mix(depth, Math.min(depth, .43 + .07 * wash), shelf * .72);
        }
        if (k === 2) depth += 0.02 * clamp(d / 45);
        if (t < 1.6) depth = 0.04;
        else if (t < 4) depth = 0.13;
        else if (t < 9) depth = 0.20;
        else if (t < 17) depth = 0.26;
        const foam =
          (Math.abs(t - 12) < 1.4 || Math.abs(t - 26) < 1 || Math.abs(t - 46) < 0.8) && fine + wash > -0.43;
        const wave = noise((x + 3 * wash) / 19, y / 2.4) * 6 + noise(x / 55, y / 8) * 4;
        const shimmer = grain * .55 + wave + (foam ? 40 : 0);
        if (water?.[i] === 11) {
          ramp(lagoonInk, .08 + .83 * (1 - Math.exp(-t / 54)) + wash * .09, rgba, p, shimmer);
        } else if (water?.[i] === 10) {
          const drop = smooth(clamp((sample(trench) + 26 * wash + 4 * fine) / 82));
          const edge = smooth(clamp(sample(trench) / 38)) * smooth(clamp(d / 48));
          ramp(trenchInk, drop * .73 + .21 * wash + fine * .05, rgba, p, shimmer * .64);
          if (edge < 1) {
            const tint = [rgba[p], rgba[p + 1], rgba[p + 2]];
            ramp(seaInk, depth, rgba, p, shimmer);
            for (let c = 0; c < 3; c++) rgba[p + c] = mix(rgba[p + c], tint[c], edge);
          }
        } else {
          ramp(seaInk, depth, rgba, p, shimmer);
          if (hoenn && k === 1 && Math.abs(x / unit - 540) < 30 && Math.abs(y / unit - 444) < 20) {
            const colony = smooth(clamp((noise(x / 41, y / 32) + .15) * 1.8));
            const edge = smooth(clamp(sample(shoal) / 45));
            const extent = smooth(clamp((1 - Math.hypot((x / unit - 540) / 30, (y / unit - 444) / 20)) * 3));
            const bed = colony * edge * extent * .47;
            for (let c = 0; c < 3; c++) rgba[p + c] = mix(rgba[p + c], [106, 197, 177][c] + 12 * fine, bed);
          }
        }
      } else if (volcano && x > islandX && x < islandEndX && y > islandY && y < islandEndY) {
        volcano((x - islandX) * cinnabar.units / unit, (y - islandY) * cinnabar.units / unit, rgba, p, grain);
      } else if (kalos && k === 14) {
        // Light limestone setts. Use the sheet origin so joints meet across tiles.
        const radius = Math.hypot(x-448.5*unit,y-264.5*unit);
        const plaza = radius < 5.7*unit;
        const rim = plaza && (Math.abs(radius-5.35*unit) < 1.8 || Math.abs(radius-4.3*unit) < 1.2
          || Math.abs(radius-3.2*unit) < .9);
        const spoke = plaza && Math.abs(Math.sin(8*Math.atan2(y-264.5*unit,x-448.5*unit))) < .21;
        const inlay = plaza && spoke && radius>4.3*unit && radius<5.35*unit;
        const joint = plaza ? radius % 6 < .9 : y % 5 < .8 || (x + 4*Math.floor(y/5)) % 9 < .9;
        const curb = Math.abs(radius-30*unit) < 1.6 || Math.abs(radius-29.4*unit)<.8;
        const terrace = radius > 29.4*unit && radius < 32*unit;
        const light = grain + 11*wash + (plaza ? 19 : terrace ? -12 : 0) - (curb ? 32 : 0) - (joint || spoke ? 13 : 0) - (rim ? 43 : 0);
        rgba[p] = 210 + light - (rim ? 21 : 0) - (inlay ? 110 : 0);
        rgba[p+1] = 198 + light - (inlay ? 28 : 0);
        rgba[p+2] = 171 + light + (rim ? 23 : 0);
        rgba[p+3] = 255;
      } else if ((unova || kalos) && k === 12) {
        // Desert Resort. Long windward faces, narrow slip faces, fine ripples.
        const lee = y * .074 + x * .028 + 2.2 * wash;
        const ridge = Math.sin(lee) - .38 * Math.sin(2 * lee);
        ramp(bankInk, .63 + .16 * ridge + .035 * Math.sin(lee * 9 + fine) + .18 * wash, rgba, p, grain);
      } else if ((unova || kalos) && k === 13) {
        const pool = unova ? .46 + .32*wash - 1.28*smooth(clamp(.54 + moorDepth(x/unit,y/unit)))
          : noise(x / 41, y / 24) + .3 * wash;
        ramp(peatInk, .47 + .36 * pool, rgba, p, grain + (pool < -.24 ? 5 * noise(x / 19, y / 2) : 0));
      } else if (sinnoh && k === 13) {
        // Six reed basins flank the Great Marsh tram corridor. Keep the
        // boardwalks in the material field, outside the navigable route graph.
        const u = x / unit, v = y / unit;
        const basin = u > 542 && v < 441;
        const lane = Math.min(Math.abs(u - 575), Math.abs(v - 410), Math.abs(v - 424));
        const berm = basin ? smooth(clamp((1.4 + wash - lane) * .96)) : 0;
        const pools = noise(x / 51, y / 30) + .45 * wash + .15 * fine + .8 * berm;
        ramp(peatInk, .45 + .46 * pools, rgba, p, grain + (pools < -.43 ? 7 * noise(x / 16, y / 2) : 0));
      } else if (sinnoh && k === 12) {
        const dune = x > 790 * unit
          ? .82 * Math.sin(y / 5 - x / 19 + 3 * wash) + .32 * noise(x / 57, y / 2)
          : Math.sin(y / 7 + x / 26 + 4 * noise(x / 84, y / 73));
        ramp(bankInk, .78 + .15 * dune + .24 * wash, rgba, p, grain);
      } else if (sinnoh && k === 9) {
        const u = (x / unit - 781) / 24, v = (y / unit - 59) / 18;
        const rim = Math.hypot(u, v) + .08 * noise(x / 33, y / 23);
        const gullies = noise(13 * u + 2 * wash, 6 * v);
        const sun = (u + v) * (rim < .46 ? .29 : -.26);
        ramp(ashInk, .55 + sun + .16 * gullies + .28 * wash + .22 * Math.exp(-Math.abs(rim - .46) * 22)
          - .35 * clamp((.4 - rim) * 6), rgba, p, grain);
      } else if (kalos && k === 4 && Math.hypot(x-448.5*unit,y-264.5*unit)<21*unit) {
        // A route's rectangular exclusion mask is not a lawn material boundary.
        const stripe = Math.cos((x+y)*.42);
        ramp(forestInk, .88 + stripe*.028 + wash*.18 + fine*.05, rgba, p, grain);
      } else if (k === 4) {
        ramp(forestInk, (output.clear[i] ? .73 : .4) + wash * .33, rgba, p, grain);
      } else if (k >= 5 && k <= 8) {
        const left = Math.max(0, x - 3), right = Math.min(w - 1, x + 3);
        const up = Math.max(0, y - 3), down = Math.min(h - 1, y + 3);
        const dx = (sample(height, right, y) - sample(height, left, y)) / 6;
        const dy = (sample(height, x, down) - sample(height, x, up)) / 6;
        const light = (dx * 0.74 + dy * 0.67) / Math.sqrt(1 + dx * dx + dy * dy);
        let value = 0.49 + light * 0.48 + wash * 0.13 + fine * 0.035;
        value = mix(value, Math.floor(value * 10) / 10, 0.33);
        const snowLimit =
          (k === 8 ? sample(snowOrTrench) : -sample(snowOrTrench)) + 21 * noise(x / 33, y / 52) + fine * 6 + light * 38;
        const snow = sinnoh
          ? k >= 7 && (snowLimit > -10 || sample(height) + 30 * wash + 9 * fine > 139)
          : !hoenn && k >= 7 && snowLimit > -17;
        if (sinnoh && k === 8 && y < 183 * unit) {
          const wind = y + x * .22 + 13 * noise(x / 100, y / 42);
          const drift = noise(x / 77, wind / 15) + .3 * fine + .25 * noise(x / 21, wind / 1.6);
          // Packed snow on the cleared approach with a windward lip.
          const packed = output.clear[i] && y > 122 * unit ? .045 + .03 * noise(x / 6, y / 4) : 0;
          ramp(iceInk, .72 - packed + light * .28 + drift * .10 + .19 * wash, rgba, p, grain * .66);
        } else if (k === 5) {
          ramp(grassInk, 0.39 + light * 0.6 + wash * 0.19, rgba, p, grain - 11);
          rgba[p] += 8;
          rgba[p + 1] -= 8;
        } else {
          const smallBluff = islandBluff(x, y)
            || (hoenn && (pyreArea(x, y) || hoennCompactIsland(x, y)));
          const lunarMassif = k >= 6 && k <= 7 && moon?.covers(x, y);
          if (smallBluff || lunarMassif || (sinnoh && (k === 6 || k === 7))) {
            // Weathered seams and small angular outcrops at the native output density.
            const u = x + .56 * y + 4 * noise(x / 11, y / 14);
            const v = y - .25 * x + 3 * noise(x / 9, y / 7);
            const fracture = (a: number, b: number) =>
              Math.abs(noise(a / 6, b / 10)) + .38 * Math.abs(noise(a / 2.8, b / 3.6));
            const facets = fracture(u - .8, v - .5) - fracture(u + .8, v + .5);
            value += (sinnoh ? .22 : .43) * facets + .06 * noise(u / 1.6, v / 2.4);
          }
          const outcrop = smallBluff || lunarMassif ? clamp(.52 + sample(relief) / 38 + wash * .48 + fine * .15)
            : clamp((sample(relief) + wash * 24 + fine * 7) / 50);
          if (hoenn && x > 615 * unit && x < 710 * unit && y > 290 * unit && y < 375 * unit) {
            ramp(calderaInk, value + .112 + .06 * noise(x / 8, y / 4), rgba, p, grain);
          } else if (snow) {
            ramp(iceInk, value + 0.09 + clamp(snowLimit / 95) * 0.12, rgba, p, grain);
          } else {
            ramp(rockInk, value - 0.048 + (k >= 7 ? 0.156 * smooth(clamp(sample(peak) / 52)) : 0), rgba, p, grain);
            const lichen = clamp((1 - outcrop) * 0.88 + wash * 0.3 + fine * 0.15);
            const shadow = light * 41 + grain;
            rgba[p] = mix(rgba[p], 144 + shadow, lichen);
            rgba[p + 1] = mix(rgba[p + 1], 166 + shadow, lichen);
            rgba[p + 2] = mix(rgba[p + 2], 93 + shadow, lichen);
            if (hoenn && Math.abs(x / unit - 316) < 43 && Math.abs(y / unit - 143) < 34) {
              const { rim, weight } = chimney(x, y);
              const old = [rgba[p], rgba[p + 1], rgba[p + 2]];
              ramp(basaltInk, value - .06 + .17 * Math.exp(-Math.abs(rim - .24) * 24), rgba, p, grain);
              const blend = weight * smooth(clamp(sample(relief) / 42));
              for (let c = 0; c < 3; c++) rgba[p + c] = mix(old[c], rgba[p + c], blend);
              if (rim < .175) {
                const crust = Math.abs(noise(x / 13, y / 9) + .18 * fine);
                const heat = clamp(1 - crust * 2.5) * smooth(clamp((.175 - rim) / .045));
                rgba[p] = 79 + heat * 215 + grain;
                rgba[p + 1] = 39 + heat ** 2 * 145 + grain;
                rgba[p + 2] = 42 + heat ** 4 * 31 + grain;
              }
            }
            if (smallBluff && !hoenn) {
              const blend = smooth(clamp((sample(relief) + 2 * fine + wash * 5) / 7));
              const edge = [188, 184, 109];
              for (let c = 0; c < 3; c++) rgba[p + c] = mix(edge[c] + grain + 25 * wash, rgba[p + c], blend);
            }
          }
        }
      } else {
        const shade = clamp(1 - sample(woods) / 44) * 0.19 + clamp(1 - sample(upland) / 45) * 0.16;
        const patches = noise(x / 33, y / 24) + 0.22 * fine;
        let level = 0.564 + wash * 0.28 + patches * 0.055 - shade;
        if (patches > 0.44) level += 0.068;
        if (patches < -0.38) level -= 0.05;
        ramp(grassInk, level, rgba, p, grain);
        if (moonClearing && k === 3) {
          const rimShade = .10 * (1 - smooth(clamp(sample(upland) / 28)));
          ramp(grassInk, .51 + wash * .18 + patches * .10 - rimShade, rgba, p, grain);
          const sand = smooth(clamp((y / unit - 163.8 + .65 * patches) / 2.2));
          for (let c = 0; c < 3; c++) rgba[p + c] = mix(rgba[p + c], [220, 197, 137][c] + 19 * wash + grain, .85 * sand);
        }
        if (hgss && x > 538 * unit && x < 561 * unit && y > 410 * unit && y < 428 * unit) {
          const u = x / unit, v = y / unit;
          const saddle = 417.5 + .28 * patches;
          const sand = Math.min(Math.abs(v - saddle) / 1.55, Math.hypot((u - 553) / 4, (v - 426) / 2));
          if (sand < 1.35) {
            const fade = smooth(clamp((1.35 - sand) * 2));
            for (let c = 0; c < 3; c++) rgba[p + c] = mix(rgba[p + c], [239, 218, 160][c] + 16 * wash + grain, fade);
          }
        }
        if (k === 9) ramp(lavaInk, 0.48 + wash * .32 + patches * .16, rgba, p, grain);
      }
      if (unova && (k === 12 || k === 13)) {
        const edge = k === 12 ? duneEdge : moorEdge;
        const distance = edge && edge(x,y);
        if (distance !== false && distance < 64) {
          const weight = smooth(clamp(distance / (38 + 20 * wash + 7 * fine)));
          const shade = clamp(1 - sample(woods) / 44) * .19 + clamp(1 - sample(upland) / 45) * .16;
          ramp(grassInk, .564 + wash * .28 - shade, tint, 0, grain);
          for (let c = 0; c < 3; c++) rgba[p+c] = mix(tint[c],rgba[p+c],weight);
        }
      }
      if (hoenn && !pyreArea(x, y) && (k === 7 || k === 6) && (x < 610 * unit || hoennCompactIsland(x, y)) && d > 10 && sample(relief) < 35) {
        const edgeWidth = hoennCompactIsland(x, y) ? 17 : 35;
        const fade = smooth(clamp((sample(relief) + wash * edgeWidth * .4 + fine * 3) / edgeWidth));
        for (let c = 0; c < 3; c++) rgba[p + c] = mix([181, 204, 109][c] + wash * 23 + grain, rgba[p + c], fade);
      }
      if (hoenn && (k === 3 || k === 7) && y < 206 * unit && x < 425 * unit) {
        const u = x / unit, v = y / unit;
        const patches = noise(x / 33, y / 24) + .22 * fine;
        const falloff = k === 7 ? 1 - smooth(clamp(sample(relief) / 49)) : 1;
        const drift = .14 * wash + .045 * patches;
        const sand = falloff * smooth(clamp((1.1 - Math.hypot((u - 382) / 30, (v - 145) / 41) + drift) * 5));
        const ash = falloff * smooth(clamp((1.1 - Math.hypot((u - 295) / 89, (v - 109) / 17) + drift) * 4));
        const dune = Math.sin(y / 9 + x / 23 + 5 * noise(x / 96, y / 78) + .45 * patches);
        const sun = 9 * dune + 20 * wash + grain - (dune < -.8 ? 8 : 0);
        const dust = 22 * wash + 11 * patches + grain + (fine > .79 ? 29 : 0);
        for (let c = 0; c < 3; c++) {
          const fall = mix(rgba[p + c], [159, 152, 151][c] + dust, ash);
          rgba[p + c] = mix(fall, [230, 188, 111][c] + sun, sand);
        }
        if (k === 3 && Math.max(ash, sand) > .45) mask[i] = 9;
      }
      if (hoenn && water?.[i] === 12) {
        // Warm pale sand over the authored small-bar land footprint.
        // Exclude mainland grass and trees, retain tiny beach stones.
        const shade = 15 * wash + 5 * fine + grain - 9 * Math.abs(noise(x / 22, y / 15));
        for (let c = 0; c < 3; c++) rgba[p + c] = [231, 213, 160][c] + shade;
        mask[i] = 9;
      }
      if (pyreSummit && pyreArea(x, y) && k >= 3) {
        if (k === 3 && y / unit > 251) {
          const foot = smooth(clamp((y / unit - 251 + wash * 2) / 5)) * .85;
          for (let c = 0; c < 3; c++) rgba[p + c] = mix(rgba[p + c], [211, 194, 145][c] + 15 * wash + grain, foot);
        }
        const plateau = pyrePlateau(x, y, pyreSummit);
        // Irregular stone terrace and a subdued worn footpath, separate from
        // the interactive orange trail overlay.
        const terrace = smooth(clamp((1.1 - plateau) * 5));
        if (terrace > 0) {
          const rim = Math.exp(-((plateau - .84) ** 2) * 140);
          const slab = [197, 185, 157], light = 14 * wash + 8 * fine + grain - 34 * rim;
          for (let c = 0; c < 3; c++) rgba[p + c] = mix(rgba[p + c], slab[c] + light, terrace);
        } else {
          const distance = distanceToPath(x / unit, y / unit, pyreWalk);
          const wear = smooth(clamp((.95 - distance + .10 * fine) / .65)) * .82;
          for (let c = 0; c < 3; c++) rgba[p + c] = mix(rgba[p + c], [208, 182, 138][c] + 17 * wash + grain, wear);
        }
      }
      // Feather snow and scree around the summit instead of switching
      // abruptly at the snow mask or a single elevation threshold.
      if (sinnoh && (k === 6 || k === 7 || k === 8) && y >= 183 * unit) {
        const edge = sample(snowOrTrench);
        const blend = smooth(clamp((15 - edge + 4 * fine) / 15));
        const stria = noise(x / 4 + y / 6, y / 12) * 18 + 32 * wash + grain;
        for (let c = 0; c < 3; c++)
          rgba[p + c] = mix(rgba[p + c], [174, 177, 169][c] + stria, blend * .71);
      }
      if (sinnoh && k === 8 && Math.abs(x / unit - 452) < 7 && Math.abs(y / unit - 311) < 7) {
        const terrace = Math.hypot((x / unit - 452) / 5, (y / unit - 311) / 3.5);
        const stone = smooth(clamp((1 - terrace + .04 * fine) * 6));
        const row = Math.floor(y / 8);
        const joint = (x + 5 * (row % 2)) % 11;
        const bevel = Math.min(joint, y % 8);
        const slab = noise(Math.floor((x + 5 * (row % 2)) / 11), row) * 14 + grain
          - 41 * clamp(1 - bevel / .8) + 16 * clamp(1 - Math.abs(bevel - 1) * 2);
        for (let c = 0; c < 3; c++) rgba[p + c] = mix(rgba[p + c], [196, 200, 202][c] + slab, stone);
      }
      if (sinnoh && k >= 3 && x > 515 * unit && x < 582 * unit && y > 190 * unit && y < 260 * unit) {
        const valley = clamp(1 - Math.hypot((x / unit - 548) / 32, (y / unit - 226) / 33));
        const mist = valley * (.27 + .12 * noise(x / 82, y / 18));
        for (let c = 0; c < 3; c++) rgba[p + c] = mix(rgba[p + c], [200, 221, 227][c], mist);
      }
      if (sinnoh && k === 3) {
        // Cooler lowlands and a broken, grass-covered apron along the divide.
        const shade = 1 - smooth(clamp(sample(upland) / 65));
        rgba[p] -= 16 + 9 * shade;
        rgba[p + 1] -= 5;
        rgba[p + 2] += 12 + 6 * shade;
      }
      if (kalos && k === 14 && d < 10) {
        // Quay coping replaces the natural sand lip on urban canal banks.
        const light = d < 2 ? -65 : d < 4 ? 24 : d < 5 || d > 9 ? -28 : 4;
        rgba[p] = 201 + light; rgba[p+1] = 198 + light; rgba[p+2] = 172 + light;
      } else if (k >= 3 && d < 8 + wash * 3 + fine) {
        const lip = d < 1 ? -0.14 : d < 3 ? 0.12 : d < 5 ? 0.78 : 0.97;
        ramp(bankInk, lip, rgba, p, grain);
      }
    }
  if (kalos && !patch) {
    for (let i = 0; i < mask.length; i++) {
      if (mask[i] === 14 && rgba[i*4+3] !== 255) throw Error('Transparent city pavement at pixel ' + i);
    }
  }
  ctx.putImageData(picture, 0, 0);
  if (patch) {
    // Match the v1 RNG state at the start of decoration. Replay the existing
    // vector primitives with a new transform so tree and rock anchors stay put.
    for (let i = 0; i < w * h; i++) rand();
    ctx.setTransform(1 / ratio, 0, 0, 1 / ratio, -originX, -originY);
  }
  // Keep grass and forest decoration away from the volcanic beach.
  if (hgss) for (let y = islandY; y < islandEndY; y++) for (let x = islandX; x < islandEndX; x++) {
    if (mask[y * w + x] === 3) mask[y * w + x] = 9;
  }
  const matureTrees = decorate(hgss, hoenn, sinnoh, unova, ctx, clear, w, h, mask, coast, woods, rand, patch && [
    originX * ratio, originY * ratio, (originX + outW) * ratio, (originY + outH) * ratio,
  ]);
  if (kalos && !patch) lumioseGardens(ctx, scene, towns, mask, coast, w, matureTrees);
  ctx.resetTransform();
  // Fade the open sea into the common world water, never fade islands or narrow channels.
  const result = ctx.getImageData(0, 0, outW, outH);
  for (let i = 0; i < output.mask.length; i++) {
    if (output.mask[i] > 1 && water?.[i] !== 10) continue;
    const x = baseSample(i % outW, originX), y = baseSample(Math.floor(i / outW), originY);
    const edge = Math.min(x, y, w - 1 - x, h - 1 - y);
    const depth = fieldAt(coast, x, y);
    const shelf = hoenn && output.mask[i] === 1 ? smooth(clamp(fieldAt(shoal, x, y) / 72)) : 0;
    const dive = water?.[i] === 10 ? smooth(clamp(fieldAt(trench, x, y) / 44)) : 0;
    const visibility = smooth(clamp(edge / 73)) * Math.max(shelf, dive, smooth(clamp((315 - depth) / 238)));
    result.data[i * 4 + 3] = Math.round(visibility * 255);
  }
  paintFalls(scene, result, output.mask, density, originX, originY);
  ctx.putImageData(result, 0, 0);
  if (hoenn && water) {
    // Routes 132–134. The tapered foam tips point west. Leave the calm
    // water above Sealed Chamber and the northern approach to Slateport open.
    ctx.save();
    ctx.setTransform(density, 0, 0, density, -originX, -originY);
    ctx.lineCap = 'round';
    for (const [start, end, latitude] of [[530, 494, 446], [488, 435, 446], [428, 414, 444], [409, 396, 439], [380, 369, 439]]) {
      for (let x = start; x >= end; x -= 6) {
        for (const bank of [-1, 1]) {
          // Anchor variation to the sheet so adjacent tiles share the same wake.
          const rand = rng(159 + x * 8191 + bank * 9176);
          const cx = x + (rand() - .5) * 1.3;
          const y = latitude + bank * (4.5 + .7 * Math.sin(x / 6) + (rand() - .5) * .8);
          const index = Math.floor(y * unit) * w + Math.floor(cx * unit);
          if (water[index] >= 3 || coast[index] < 3 * unit || Math.abs(cx - 389.5) < 9) continue;
          // A crescent of breaking water, followed by two trailing streaks.
          // The bright western nose leads the fading eastern tail.
          const reach = 1.95 + rand() * .7, spread = .65 + .36 * rand();
          const crest = ctx.createLinearGradient(cx - 1.5, y, cx + reach, y);
          crest.addColorStop(0, '#e3fff5');
          crest.addColorStop(.42, '#9aede9da');
          crest.addColorStop(1, '#81dada00');
          ctx.beginPath();
          ctx.moveTo(cx + reach, y - spread);
          ctx.bezierCurveTo(cx - .8, y - spread, cx - 1.25, y - .45, cx - 1.55, y);
          ctx.bezierCurveTo(cx - 1, y + .74, cx + .8, y + spread, cx + reach, y + spread * .8);
          ctx.strokeStyle = '#11798758';
          ctx.lineWidth = .54;
          ctx.stroke();
          ctx.strokeStyle = crest;
          ctx.lineWidth = .32;
          ctx.stroke();
          ctx.lineWidth = .15;
          for (const side of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(cx - .72 + rand() * .5, y + side * .18);
            ctx.quadraticCurveTo(cx + .22, y + side * .48, cx + reach, y + side * .3);
            ctx.stroke();
          }
        }
      }
    }
    ctx.restore();
    paintHoennReefs(ctx, scene, water, w, h, style.route ?? 4);
  }
  if (pyreSummit) paintPyreOrbs(ctx, pyreSummit);
  return art;
}
// Platinum relief uses sheet cells. Snowpoint is a low coastal snowfield,
// while the broken north-south divide rises towards Spear Pillar.
function coronetHeight(x: number, y: number, edge: number, ridge: (size: number) => number) {
  const u = x / unit, v = y / unit;
  const spine = 430 + 8 * Math.sin(v / 15) + 14 * Math.exp(-(((v - 311) / 25) ** 2));
  const fold = Math.abs(u - spine + 4 * noise(x / 82, y / 107));
  const crest = clamp(1 - fold / 42);
  const high = Math.max(
    .77 * clamp(1 - Math.hypot((u - 428) / 32, (v - 218) / 45)),
    clamp(1 - Math.hypot((u - 452) / 32, (v - 311) / 46)),
    .6 * clamp(1 - Math.hypot((u - 423) / 27, (v - 279) / 31)));
  const alpine = smooth(clamp((v - 128) / 60)) * smooth(clamp((u - 375) / 36));
  const spur = 41 * ridge(104) + 17 * ridge(39) + 6 * ridge(13) + 2 * ridge(5);
  const rise = smooth(clamp(edge / 68));
  const flank = Math.sign(u - spine);
  const ravine = Math.abs(noise(fold / 11, (v + flank * fold * .52) / 9));
  const shoulder = 24 * Math.min(1, ravine * 3) * (1 - crest);
  const summit = smooth(clamp((7 - Math.hypot(u - 452, v - 311)) / 3));
  const z = rise * (6 + .09 * spur + alpine * (84 * crest + 123 * high + spur + shoulder));
  return mix(z, 226 + .5 * noise(x / 8, y / 9), summit);
}

const peatInk = palette('316469 538a80 82ac83 b2b976 99904e 787445');
const ashInk = palette('393c49 55505b 766970 9c8880 b49d8d d6bd9f');
const lavaInk = palette('563e42 86594a b6714a d39861 f0c279');
const bankInk = palette('674e46 a7805a d39f67 f4d796 f7e6a1');
// Small street trees use their actual canopy radius. The forest clearance
// mask reserves six cells for mature trees and would erase every inner court.
function lumioseGardens(ctx: CanvasRenderingContext2D, scene: RegionalSheet, towns: Clearance[],
  mask: Uint8Array, coast: Float32Array, width: number, matureTrees: ReturnType<typeof decorate>) {
  const town = towns.find(t => t.center[0] === 448.5 && t.center[1] === 267.5);
  if (!town) return;
  const walks = scene.segments.filter(s => s.points.some(([x,y]) => Math.hypot(x-448,y-264)<34))
    .map(s => surfaceRoutePoints(scene,s,4));
  walks.push(...town.paths.map(path => path.map(([x,y]): Point => [x+town.center[0],y+town.center[1]])));
  const planted: [number,number,number][] = [];
  for (const [u,v,size] of matureTrees) {
    if (Math.hypot(u/unit-448.5,v/unit-264.5)<35) planted.push([u/unit,v/unit,1.35*size/unit]);
  }
  const fits = (x:number,y:number,r:number) => {
    if (Math.hypot(x-448.5,y-264.5)<6+r || planted.some(([a,b,d])=>Math.hypot(a-x,b-y)<r+d+.35)) return false;
    for (let v=Math.floor((y-r)*unit);v<=(y+r)*unit;v++)
      for (let u=Math.floor((x-r)*unit);u<=(x+r)*unit;u++)
        if ((mask[v*width+u]!==14 && mask[v*width+u]!==4) || coast[v*width+u]<5) return false;
    if (town.buildings.some(({center:[a,b],size:[w,h]}) =>
      Math.abs(x-town.center[0]-a)<w/2+r+.45 && Math.abs(y-town.center[1]-b)<h/2+r+.6)) return false;
    if (walks.some(path=>path.some((p,i)=>i>0 && distanceToLineSquared([x,y],path[i-1],p)<(r+1)**2))) return false;
    planted.push([x,y,r]);
    return true;
  };
  ctx.save();
  ctx.scale(unit,unit);
  function disc(x:number,y:number,r:number,color:string) {
    ctx.fillStyle=color;
    ctx.beginPath(); ctx.arc(x,y,r,0,2*Math.PI); ctx.fill();
  }
  // Paved pocket squares with shallow ornamental basins, never navigable water.
  for (const [x,y] of [[422.5,265],[466,246],[458,288],[444,256],[470,271],[440,242]]) {
    if (!fits(x,y,2)) continue;
    disc(x,y,2,'#b79e7d'); disc(x,y,1.88,'#f5e7c9');
    disc(x,y,1.34,'#667780'); disc(x,y,1.18,'#8ccfce'); disc(x,y,.94,'#55a8b6');
    for (const side of [-1,1]) disc(x+side*.72,y,.14,'#ecffff');
    disc(x,y,.49,'#458699'); disc(x,y-.18,.36,'#ffefcb'); disc(x,y-.36,.2,'#fff');
  }
  function tree(x:number,y:number,idx:number) {
    const r = idx%4===0 ? .92 : .72;
    if (!fits(x,y,r+.16)) return;
    disc(x+.13,y+.16,r,'#65574763');
    const lawn = mask[Math.floor(y*unit)*width+Math.floor(x*unit)]===4;
    disc(x,y,r,lawn?'#46774f':'#f6e2bc');
    disc(x,y,r*.9,'#44644e');
    disc(x-.05,y-.08,r*.75,idx%5 ? '#679657':'#bc7364');
    disc(x-.16,y-.24,r*.48,idx%5 ? '#98ba64':'#f4af88');
    disc(x+.23,y-.23,.14,'#cbd781');
    disc(x+.26,y+.18,.19,idx%5 ? '#79a750':'#db8d79');
    disc(x-.24,y-.33,.10,'#d9d98d');
  }
  // Clustered flowering trees in the inner parks along the two canal reaches.
  for (let v=-16;v<=16;v+=2) for (let u=-16;u<=16;u+=2) {
    const x=448.5+u+.55*Math.sin(v), y=264.5+v+.5*Math.sin(u);
    if (mask[Math.floor(y*unit)*width+Math.floor(x*unit)]===4) tree(x,y,u+v);
  }
  for (const [radius,count] of [[28,56],[24,48],[17,36],[9,20]]) {
    for (let i=0;i<count;i++) {
      const t=2*Math.PI*i/count;
      tree(448.5+radius*Math.cos(t),264.5+radius*Math.sin(t),i);
    }
  }
  ctx.restore();
}

function decorate(hgss: boolean, hoenn: boolean, sinnoh: boolean, unova: boolean, ctx: CanvasRenderingContext2D, clear: Uint8Array, w: number, h: number, mask: Uint8Array, coast: Float32Array, woods: Float32Array, rand: () => number, clip?: readonly [number, number, number, number]) {
  // Skip drawing off-patch primitives, but consume their random values as usual.
  const visible = (x: number, y: number, reach: number) => !clip ||
    (x + reach >= clip[0] && y + reach >= clip[1] && x - reach < clip[2] && y - reach < clip[3]);
  const pick = (a: string[]) => a[Math.floor(rand() * a.length)];
  function oval(x: number, y: number, rx: number, ry: number, col: string, turn = 0) {
    if (!visible(x, y, Math.max(rx, ry) + 1)) return;
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
    ctx.fill();
  }
  function stroke(x: number, y: number, u: number, v: number, color: string, width: number) {
    if (!visible(x, y, Math.max(Math.abs(u - x), Math.abs(v - y)) + width + 1)) return;
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(u, v);
    ctx.stroke();
  }
  ctx.lineCap = 'round';
  const types = [
    ['#1c6054', '#26805a', '#469857', '#6bb254', '#a4cf60', '#d7e67c'],
    ['#14554e', '#146958', '#258260', '#459e66', '#79ba68', '#b4d579'],
    ['#196756', '#338657', '#62aa54', '#8fc44f', '#bdd760', '#f6ea82'],
    ['#20594f', '#256f5d', '#348762', '#57a05b', '#8bb65c', '#b9dc6f'],
  ];
  if (hoenn) types.push(
    ['#103f48', '#105551', '#147365', '#31946c', '#68b666', '#b5d778'],
    ['#164952', '#125e57', '#277d60', '#56a55c', '#98c558', '#d6df70'],
  );
  function canopy(x: number, y: number, s: number, tone: number) {
    const ink = types[tone];
    const r = s * (0.91 + rand() * 0.19);
    oval(x + s * 0.17, y + s * 0.54, r * 1.09, s * 0.76, '#123e4b48');
    oval(x, y + s * 0.25, r * 0.95, s * 0.81, ink[0]);
    for (let j = 0; j < 9; j++) {
      const a = (j / 9) * 6.28;
      const u = x + Math.cos(a) * r * 0.61,
        v = y + Math.sin(a) * s * 0.55;
      const size = (0.39 + rand() * 0.17) * s;
      oval(u, v + 2, size, size * 0.94, ink[0]);
      oval(u, v, size * 0.96, size * 0.96, ink[v < y ? 2 : 1]);
    }
    for (let j = 0; j < 15; j++) {
      const a = rand() * 6.28,
        rad = Math.sqrt(rand()) * 0.78;
      const u = Math.cos(a) * rad,
        v = Math.sin(a) * rad;
      const z = (0.23 + rand() * 0.22) * s;
      const b = Math.max(1, Math.min(4, Math.floor(2.7 - u * 0.85 - v * 1.25 + rand() * 0.65)));
      oval(x + u * r, y + (v - 0.1) * s, z, z * 0.94, ink[b]);
    }
    for (let j = 0; j < 27; j++) {
      const a = rand() * 6.28,
        rad = Math.sqrt(rand()) * 0.89;
      const u = Math.cos(a) * rad,
        v = Math.sin(a) * rad;
      const b = Math.min(5, Math.max(1, Math.floor(3.4 - u * 0.93 - v * 1.58 + rand() * 0.9)));
      oval(x + u * r, y + (v - 0.11) * s, s * (0.04 + rand() * 0.12), s * 0.052, ink[b], rand() * 2 - 1);
    }
  }
  function flower(a: number, b: number, petal: string) {
    oval(a, b + 2, 2.6, 1.4, '#4679429c');
    oval(a, b, 2, 1.7, petal);
    oval(a - .5, b - .66, .9, .8, '#fff9ce');
  }
  // Local seed keeps the flower beds identical across tile gutters and zooms.
  function flowerBed(x: number, y: number, color: string, seed: number) {
    const jitter = rng(seed);
    for (let i = 0; i < 5; i++) {
      const a = x * unit + (i % 3 - 1 + .45 * jitter()) * 4.4;
      const b = y * unit + (Math.floor(i / 3) - .5 + .55 * jitter()) * 3.3;
      const index = Math.floor(b) * w + Math.floor(a);
      if (mask[index] !== 3 || coast[index] < 5) continue;
      oval(a - 1.6, b + 1, 1.9, .8, '#568144', .45);
      oval(a + 1.6, b + .8, 1.8, .85, '#739c43', -.5);
      flower(a, b, i === 3 ? '#fff2c1' : color);
    }
  }
  function boulder(x: number, y: number, s: number) {
    oval(x + s * 0.2, y + s * 0.29, s * 1.14, s * 0.54, '#263f453b');
    oval(x, y, s, s * 0.72, '#676656');
    oval(x - s * 0.1, y - s * 0.21, s * 0.87, s * 0.55, '#a59672');
    oval(x - s * 0.28, y - s * 0.37, s * 0.57, s * 0.28, '#ddca91', -0.22);
  }
  for (let count = 0; count < (w * h) / 35; count++) {
    const x = rand() * w,
      y = rand() * h,
      i = Math.floor(y) * w + Math.floor(x),
      k = mask[i],
      d = coast[i];
    if (k < 3 && d > 9 && rand() < 0.195) {
      const s = rand() ** 3 * 10 + 1.3;
      const ink = pick(['#e6fffa67', '#fffedf91', '#066d983e', '#146a9242']);
      oval(x, y, s, 0.45 + rand() * 0.7, ink, rand() * 0.16 - 0.08);
      if (s > 8) oval(x - 5, y + 3, s * 0.33, 0.65, ink);
      if (rand() < 0.007) {
        stroke(x - 4, y, x + 4, y, '#fff9d7', 1.5);
        stroke(x, y - 4, x, y + 4, '#fff9d7', 1.5);
      }
    }
    if (k >= 3 && d < 10 && rand() < 0.14) boulder(x, y, 1 + rand() ** 3 * 5);
    // Cut stumps on the shallow, walkable Moor. Never stamp on the Route 8 fork.
    if (unova && k === 13 && !clear[i] && y < 98*unit && noise(x/41,y/24) < -.22 && i % 13 === 0) {
      oval(x,y+1,4,1.6,'#394f4788');
      oval(x,y,2.6,2,'#614d37');
      oval(x,y-1.6,2.5,1.4,'#d1ae6e');
      oval(x,y-1.6,1.3,.7,'#926a41');
    }
    if (k === 13 && !sinnoh && !clear[i] && noise(x/41,y/24) > .14) {
      oval(x,y,2.8,.85,'#415d4780');
      stroke(x-1,y,x-2,y-3,'#5b703c',.9);
      stroke(x,y,x+.4,y-4,'#e3d681',1);
      stroke(x+1,y,x+2.5,y-2.4,'#74884b',1);
    }
    if ((k === 3 || k === 5) && d > 13) {
      const group = noise(x / 57, y / 35);
      if (group < -0.3 && rand() < 0.7) continue;
      const color = pick(['#6587426e', '#fff4a588', '#6f944873', '#77a54cb3', '#e0ed7d96']);
      const s = 0.7 + rand() * 1.8;
      if (rand() < 0.32) {
        stroke(x, y, x - s, y - s * 1.4, color, 1.2);
        stroke(x + 1, y, x + 1 + s * 0.85, y - s * 1.85, color, 1.1);
      } else oval(x, y, s, 0.55 + rand() * 0.6, color, -0.3);
      if (rand() < 0.009 && group > 0.08) {
        const petal = pick(['#fff6cb', '#ff9361', '#ffcf43']);
        for (let j = 0; j < 6; j++) {
          const a = x + rand() * 24 - 12,
            b = y + rand() * 14 - 7;
          flower(a, b, petal);
        }
      }
    }
    if ((k === 6 || k === 7) && rand() < 0.13) {
      const s = rand() * 4;
      stroke(x, y, x + s, y - s * 0.55, pick(['#f9e4b490', '#524f5957']), 0.5 + rand() * 1.3);
    }
  }
  if (hoenn) {
    const coral = rng(138);
    // A colony beneath the raft town, with a clear east-west surf channel.
    for (let j = 0; j < 360; j++) {
      const u = 540 + (coral() - .5) * 46;
      const v = 444 + (coral() - .5) * 30;
      const x = u * unit, y = v * unit;
      if (Math.abs(v - 444) < 3 || mask[Math.floor(y) * w + Math.floor(x)] !== 1) continue;
      const cluster = noise(u / 5, v / 3);
      if (cluster < -.15) continue;
      const radius = 3 + coral() * 5;
      oval(x + 1, y + 1, radius * 1.2, radius * .65, '#157b8d73');
      for (let k = 0; k < 5; k++) {
        const angle = coral() * Math.PI * 2;
        const reach = radius * coral();
        oval(x + Math.cos(angle) * reach, y + Math.sin(angle) * reach,
          1 + coral() * 2.8, 1 + coral() * 2, k % 2 ? '#d5b68caa' : '#c899a4aa');
      }
    }
    for (let j = 0; j < 180; j++) {
      const u = 824 + coral() * 21, v = 314 + coral() * 55;
      flowerBed(u, v, ['#ee827d', '#fff6cb', '#efb6d1'][j % 3], 13800 + j);
    }
  }
  // Mt. Moon pond. Leave the eastern approach and southern gate clear.
  const blossom = ['#ee827d', '#fff6cb', '#ffc456'];
  if (sinnoh) {
    // Keep supplementary details deterministic at every density and origin.
    for (const side of [-1, 1]) {
      for (const dy of [-1.85, 0, 1.85]) {
        const x = (452 + side * 3) * unit, y = (311 + dy) * unit;
        const rise = side * dy > 0 ? 6 : 12;
        oval(x + 3, y + 1, 6, 2.4, '#35496466', .25);
        oval(x, y, 4, 2, '#6a7887');
        stroke(x, y - 1, x, y - rise, '#667985', 5);
        stroke(x - 1, y - 1, x - 1, y - rise, '#c7d5da', 2.6);
        oval(x, y - rise, 3.3, 1.65, '#f1f6e5');
      }
    }
    // Ash scree on Stark Mountain, meadow plots at the mansion and
    // low brush along Route 229. Never place clumps in a road clearance.
    for (const [cx, cy, rx, ry, count] of [[781, 68, 31, 28, 900], [463, 429, 12, 6, 220],
      [813, 135, 18, 7, 380], [761, 295, 30, 21, 720]]) {
      for (let n = 1; n <= count; n++) {
        const a = n * 2.399963 + noise(n * .34, cy) * .18;
        const r = Math.sqrt(n / count) * (.89 + .19 * noise(n * .46, cx));
        const x = Math.floor((cx + rx * r * Math.cos(a)) * unit);
        const y = Math.floor((cy + ry * r * Math.sin(a)) * unit);
        const i = y * w + x;
        if (clear[i] || coast[i] < 9) continue;
        if (mask[i] === 9 || (cx === 761 && mask[i] === 6)) {
          if (noise(x / 33, y / 44) + .32 * noise(x, y) < -.17) continue;
          const s = 1 + Math.abs(noise(x / 4, y / 5)) * 4;
          oval(x, y, s, s * .65, '#4a41499c');
          oval(x - .6, y - .8, s * .82, s * .46, '#c6b69cbb', -.3);
        } else if (cx === 463 && mask[i] === 3) {
          flowerBed(x / unit, y / unit, n % 3 ? '#fff1b4' : '#e594a5', n + 2100);
        } else if (cx === 813 && mask[i] === 3) {
          for (let b = -1; b <= 1; b++) stroke(x, y, x + b * 3, y - 4 + b, b ? '#487144' : '#bbcd71', 1.6);
        }
      }
    }
    // Broken plank walks divide the six wetland sectors. Stop at dry ground.
    for (let y = 395; y < 438; y += .625) {
      const x = 575 * unit, v = y * unit;
      if (mask[v * w + x] !== 13 || clear[v * w + x]) continue;
      stroke(x - 4, v + 1, x + 4, v + 1, '#594532a6', 4);
      stroke(x - 4, v, x + 4, v, noise(x, v) > 0 ? '#ceb686' : '#b49a73', 3.5);
    }
    // Seeded meadow clusters, wetland reeds and wind-loaded conifers.
    for (let n = 0; n < 1500; n++) {
      const x = 208 + 25 * (rand() * 2 - 1), y = 238 + 17 * (rand() * 2 - 1);
      if (Math.hypot((x - 208) / 25, (y - 238) / 17) > 1 || clear[Math.floor(y * unit) * w + Math.floor(x * unit)]) continue;
      const hue = noise(x / 6, y / 5);
      flowerBed(x, y, hue < -.2 ? '#87c8ed' : hue > .2 ? '#ff93a7' : '#ffda51', n + 1);
    }
    for (let n = 0; n < 8500; n++) {
      const north = n % 2 === 0;
      const x = Math.floor((north ? 334 + 126 * rand() : 476 + 130 * rand()) * unit);
      const y = Math.floor((north ? 65 + 123 * rand() : 395 + 65 * rand()) * unit);
      const i = y * w + x;
      if (clear[i] || coast[i] < 14) continue;
      if (mask[i] === 13) {
        for (let blade = -1; blade <= 1; blade++)
          stroke(x, y, x + 3 * blade, y - 4 - 5 * rand(), blade ? '#556838' : '#d6ce83', 1.4);
      } else if (mask[i] === 8 && noise(x / 92, y / 68) > .32) {
        oval(x + 2, y + 1, 7, 3, '#567a9259');
        for (let j = 0; j < 3; j++) {
          const r = (7 - j * 1.6) * (1 + .25 * noise(x, y)), base = y - j * 5;
          ctx.beginPath();
          ctx.moveTo(x - r, base);
          ctx.lineTo(x - .8, base - 12);
          ctx.lineTo(x + r, base);
          ctx.quadraticCurveTo(x, base + 2, x - r, base);
          ctx.fillStyle = '#305865';
          ctx.fill();
          for (const side of [-1, 1]) {
            stroke(x, base - 8, x + side * r * .73, base - 2.6, side < 0 ? '#ecf6f4' : '#90b5c2', 2.6);
            oval(x + side * r * .42, base - 3.3, r * .45, 1.6, '#def0ed', side * .36);
          }
          oval(x - 1, base - 7, r * .43, 2.2, '#ffffff');
        }
      }
    }
  }
  if (hgss) for (const [i, [x, y, tone]] of [
    [525.4,154.1,0], [527.4,154,1], [530,154.2,0], [531.6,155.2,2],
    [524.4,156.6,1], [524.4,159.6,0], [525.6,161.3,2], [526.9,162,0],
    [530.1,161.7,1], [531.6,160.6,0], [531.8,156.5,1],
  ].entries()) flowerBed(x, y, blossom[tone], 7301 + i);
  const trees: [number, number, number, number][] = [];
  for (let y = 2; y < h + 16; y += 14) {
    for (let x = 0; x < w + 12; x += 18) {
      const u = x + rand() * 16 - 8,
        v = y + rand() * 13 - 7;
      if (u < 0 || u >= w || v < 0 || v >= h) continue;
      const i = Math.floor(v) * w + Math.floor(u),
        k = mask[i],
        m = noise(u / 95, v / 103);
      if (coast[i] < 18 || k === 9 || clear[i]) continue;
      const edge = k === 3 && woods[i] < 23 && rand() < 0.56;
      const patch = k === 3 && noise(u / 71 + 20, v / 64) > 0.63 && rand() < 0.64;
      const slope = k === 5 && noise(u / 49, v / 65) > 0.19 && rand() < 0.72;
      if (k !== 4 && !edge && !patch && !slope) continue;
      const s = (13 + rand() * 9) * (k === 4 ? 1 : edge ? 0.84 : 0.62);
      const type = m + rand() * 0.47;
      const rainforest = hoenn && k === 4 && u > 390 * unit && v < 220 * unit;
      if (rainforest) trees.push([u, v, s * (1.06 + .15 * m), type < .35 ? 4 : 5]);
      else trees.push([u, v, s, type < -0.14 ? 1 : type < 0.29 ? 3 : type < 0.69 ? 0 : 2]);
    }
  }
  if (hgss) {
    ctx.save();
    ctx.scale(unit, unit);
    // Broken arcs leave open water visible between the four cave approaches.
    // The northeast leg is only two cells east of the open channel.
    for (const [x, y, width] of [[94.5,264.5,1], [101.5,261.5,.65], [95.5,282.5,1], [105.5,283.5,1]]) {
      ctx.save();
      ctx.translate(x, y);
      ctx.scale(width, .76);
      const bowl = ctx.createRadialGradient(0, 0, .12, 0, 0, 2.4);
      bowl.addColorStop(0, '#114e68ef');
      bowl.addColorStop(.56, '#117b92a6');
      bowl.addColorStop(1, '#45cfc400');
      ctx.fillStyle = bowl;
      ctx.fillRect(-2.4, -2.4, 4.8, 4.8);
      ctx.lineCap = 'round';
      // Two broken ribbons wind into a dark eye. No hard outline.
      for (const [phase, start, end] of [[0, 0, 1], [3.14, .15, .85], [3.14, .93, 1.04]]) {
        ctx.beginPath();
        for (let i = 0; i <= 48; i++) {
          const t = mix(start, end, i / 48);
          const a = phase + t * 4.55 + x * .6;
          const r = .38 + t * 1.64;
          ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ctx.strokeStyle = '#68ddd8a8';
        ctx.lineWidth = .45;
        ctx.stroke();
        ctx.strokeStyle = '#dcfff4ed';
        ctx.lineWidth = .21;
        ctx.stroke();
      }
      ctx.restore();
    }
    // Weathered, staggered flagstones around the open Alph court.
    for (let row = -6; row <= 6; row++) for (let col = -5; col <= 5; col++) {
      const n = noise(col * 3.7, row * 2.3);
      if (row * row + col * col > 30 + 9 * n || n < -.52) continue;
      const x = 176 + col * 1.44 + (row & 1) * .72, y = 246 + row * .96;
      ctx.fillStyle = '#555d4966';
      ctx.fillRect(x, y, 1.35, .9);
      ctx.fillStyle = n > .1 ? '#c5ba91cc' : '#a99f80cc';
      ctx.fillRect(x, y, 1.29, .72);
    }
    ctx.strokeStyle = '#eed69a';
    ctx.lineWidth = .85;
    ctx.beginPath();
    ctx.ellipse(116.5, 195, 6, 5, 0, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
  }
  if (hgss) for (const [x, y, radius, variant] of seafoamReefs) {
    const r = radius * unit;
    if (visible(x * unit, y * unit, 2 * r)) {
      ctx.drawImage(reefStamp(variant), x * unit - 1.5 * r, y * unit - 1.125 * r, 3 * r, 2.25 * r);
    }
  }
  // Sort planted groves with the wild canopy so nearer crowns overlap distant ones.
  if (hgss) for (const [x, y, size, tone] of [
    // National Park, leave both path entrances clear.
    [109,193,10,0], [110,191,10,1], [112,190,11,3], [114,189,10,2],
    [117,189,11,0], [120,190,10,3], [122,191,11,1], [124,193,9,0],
    [109,196,10,1], [110,198,10,0], [112,200,10,3], [119,201,10,0],
    [121,200,10,2], [123,198,9,3],
    [549.9,410.9,9,2], [552.5,411.2,11,1], [555,412,10,0], [557.4,413.3,9,3],
    [540.8,419.9,8,3], [543.6,421.4,7,2], [546.7,423.4,9,0], [548.1,425,7,1],
    [527,424.5,8,2], [532,424.4,7,0], [518,428.4,6,2], [528,433.3,6,3], [534,433.7,6,2],
    // Mt. Moon: a sheltered shop frontage between the pond and the cave.
    [533.7,151.5,8,1], [535.6,151,9,2], [537.4,151.3,9,0], [538.8,152,8,1],
    [534.3,153.1,9,0], [536.2,152.9,9,1], [538.1,153.4,9,2], [538.9,154.9,7,0],
    // Two staggered banks leave a narrow glade east of the rock face.
    [547.1,150.5,8,0], [549,150.7,9,2], [547.2,152.1,8,1], [549.6,152.5,8,0],
    [547.3,153.7,7,2], [549.7,154.1,9,1], [549.3,155.9,8,0],
  ]) trees.push([x * unit, y * unit, size, tone]);
  for (const tree of trees.sort((a, b) => a[1] - b[1])) canopy(...tree);
  return trees;
}
