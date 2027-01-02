import type { CaveFace } from './map-lines.js';
import type { AtlasNames, Point } from './atlas-types.js';

export type RoofKindWithRoof = 'lab' | 'house' | 'center' | 'shop' | 'gym';
export type RoofKind = RoofKindWithRoof | 'cave-entrance';
export type Building = { id: string; assetId?: string; kind: RoofKind; center: Point; size: Point; source: string; names: AtlasNames; roofColor?: string };
export type TownExterior = { sheetId: string; townId: string; center: Point; world: Point; cell: number;
  paths: readonly (readonly Point[])[]; buildings: readonly Building[] };

export const townStreetWidth = .82;

export function townBuildingOpacity(cellPixels: number): number {
  const t = Math.min(1, Math.max(0, (cellPixels - 6) / 4));
  return t * t * (3 - 2 * t);
}

function polygon(ctx: CanvasRenderingContext2D, fill: string, points: readonly Point[]): void {
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

// One transparent, original rock shelf shared by regional and editable mouths.
// The bottom centre is the route anchor. Keep the recess higher against the slope.
let caveStamp: HTMLCanvasElement | undefined;
function makeCaveStamp(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 200;
  canvas.height = 144;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2);
  const wash = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(w, h);
    const fade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    fade.addColorStop(0, color);
    fade.addColorStop(1, color.slice(0, 7) + '00');
    ctx.fillStyle = fade;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  };
  const layer = (path: string, fill: string | CanvasGradient) => {
    ctx.fillStyle = fill;
    ctx.fill(new Path2D(path));
  };
  wash(50, 37, 50, 36, '#373c40ed');
  wash(52, 50, 48, 13, '#373130ae');
  wash(49, 57, 27, 15, '#d8b981c9');

  // Fractured bedding, lit from the upper left. Translucent edges carry
  // through the underlying terrain colour without reading the map canvas.
  layer('M5 49L16 33L25 29L36 19L51 20L60 16L73 24L82 26L94 49L75 54L21 52Z', '#58574e90');
  layer('M9 45L27 21L38 20L49 15L45 25L26 34L19 45Z', '#cfbf987e');
  layer('M23 35L35 23L44 23L38 27L57 22L73 26L79 34L58 30L39 33Z', '#e2cda593');
  layer('M67 29L77 27L87 38L82 37L91 48L72 51Z', '#504d48ae');
  layer('M14 50L24 36L37 30L29 47L23 52Z', '#88816c');
  layer('M16 46L25 35L32 34L25 38Z', '#e9d4a9ac');
  const recess = ctx.createLinearGradient(48, 32, 51, 54);
  recess.addColorStop(0, '#121922');
  recess.addColorStop(.56, '#22252b');
  recess.addColorStop(.84, '#49403a');
  recess.addColorStop(1, '#978266');
  layer('M23 51L28 39L33 37L36 32L47 29L55 30L59 28L68 33L74 43L76 51Q52 48 23 51Z', recess);
  layer('M26 47L31 33L45 29L37 35L34 43Z', '#5f5a50b3');
  layer('M64 32L74 37L80 51L71 49Z', '#777160');
  layer('M69 34L75 36L81 46L76 43Z', '#e2cca18a');
  layer('M26 52Q49 46 73 51L66 55L51 53L40 56Z', '#b09977a6');
  layer('M36 52L48 50L63 51L50 52Z', '#efd6a473');

  // Deterministic talus clusters; leave the central approach walkable.
  let seed = 73;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 74; i++) {
    const side = i % 2 ? 1 : -1;
    const x = 50 + side * (15 + 30 * random());
    const y = 47 + random() * 13 - Math.abs(x - 50) * .13;
    const r = (.4 + 4 * random() ** 4) * Math.min(1, (61 - y) / 7);
    ctx.globalAlpha = .35 + random() * .55;
    polygon(ctx, '#484640', [[x-r,y],[x,y-r],[x+r,y],[x+r*1.3,y+r*.6],[x-r,y+r*.45]]);
    polygon(ctx, '#dbc698', [[x-r,y],[x,y-r],[x+r*.65,y-r*.5],[x,y]]);
  }
  // Broken mineral highlights follow the strata, never the dark opening.
  ctx.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 420; i++) {
    const x = 9 + random() * 82;
    const y = 16 + random() * 36;
    if (y > 28 && Math.abs(x - 50) < 12 + (y - 28) * .66) continue;
    ctx.globalAlpha = .1 + random() * .26;
    const length = .4 + random() * 3.2;
    polygon(ctx, i % 2 ? '#fff1c4' : '#392f2a', [[x,y],[x+length,y-1.4],[x+.6,y+.5]]);
  }
  return canvas;
}

export function paintCaveExterior(ctx: CanvasRenderingContext2D, center: Point, size: Point, selected: boolean,
  { offset: [dx, dy], angle }: CaveFace): void {
  caveStamp ??= makeCaveStamp();
  ctx.save();
  ctx.translate(...center);
  // Limit the threshold wash to the Seafoam proportions, even when the
  // nearest route node is several cells away. Routes own the longer line.
  ctx.translate(dx, dy + size[1] / 2);
  ctx.rotate(angle);
  const reach = size[0] * .2;
  const scale = reach / Math.max(reach, Math.hypot(dx, dy));
  const x = (-dx * Math.cos(angle) - dy * Math.sin(angle)) * scale;
  const y = (dx * Math.sin(angle) - dy * Math.cos(angle)) * scale;
  const path = ctx.createLinearGradient(0, 0, x, y);
  path.addColorStop(0, '#76604c');
  path.addColorStop(.46, '#b69b72da');
  path.addColorStop(1, '#ecd39a00');
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(0, y * .7, x, y);
  ctx.lineCap = 'round';
  ctx.lineWidth = reach;
  ctx.strokeStyle = path;
  ctx.stroke();
  ctx.translate(0, -size[1] * .18);
  ctx.scale(size[0] / 100, size[1] / 72);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(caveStamp, -50, -36, 100, 72);
  if (selected) {
    ctx.strokeStyle = '#ffe596';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, 6, 33, 17, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

export type CaveResolver = (center: Point, size: Point) => CaveFace | undefined;

// Local landing details, measured from the lagoon anchor. These short
// illustrative steps do not imply a walkable crossing of Route 126.
export const landings = new Map<string, Point>([
  ['hoenn/lavaridge-spa', [2, -5.3]],
  ['hoenn/sootopolis-gym', [0, -3.8]],
  ['hoenn/sootopolis-villa-4', [-12.2, -6]],
  ['hoenn/sootopolis-villa-5', [11.2, -7.6]],
  ['hoenn/sootopolis-mart', [-9, 8.5]],
  ['hoenn/sootopolis-center', [9, 6.8]],
]);

// Original elevation studies, scaled to the registered footprint. Each ID
// selects a silhouette, roof enamel and a local detail (tiers, bays or badge).
export type Shape = 'memorial' | 'center' | 'shop' | 'pagoda' | 'ruin' | 'radio' | 'well' | 'lantern' | 'store' | 'office' | 'hall' | 'gate' | 'dome' | 'lab' | 'gym' | 'station' | 'cottage' | 'port';
export const designs: Record<string, [Shape, string, number]> = {
  'kalos/restaurant-le-nah': ['store','#ae5842',3],
  'kalos/cafe-classe': ['store','#915379',3],
  'kalos/cafe-woof': ['store','#977345',3],
  'kalos/friseur-furfrou': ['store','#408188',3],
  'kalos/cafe-rouleau': ['store','#637ca2',3],
  'kalos/cafe-gallant': ['store','#9b4646',3],
  'kalos/cafe-kizuna': ['store','#556b90',3],
  'kalos/looker-bureau': ['office','#687279',3],
  'kalos/cafe-cyclone': ['store','#3d866c',3],
  'kalos/battle-institute': ['hall','#3d7799',3],
  'kalos/cafe-bataille': ['store','#a56848',3],
  'kalos/cafe-action': ['store','#b75a46',3],
  'kalos/cafe-ultimo': ['store','#558679',3],
  'kalos/cafe-triste': ['store','#80668d',3],
  'kalos/juice-shoppe': ['store','#d68834',3],
  'kalos/restaurant-le-wow': ['store','#71485e',3],
  'kalos/lysandre-cafe': ['store','#b33330',3],
  'kalos/lumiose-press': ['office','#526787',3],
  'kalos/loto-id': ['store','#477799',3],
  'kalos/shutterbug-cafe': ['store','#4c857a',3],
  'kalos/coiffure-clips': ['store','#ae5f80',3],
  'kalos/cafe-introversion': ['store','#6473a0',3],
  'kalos/stone-emporium': ['store','#508787',3],
  'kalos/laverre-gym': ['gym','#649449',5],
  'kalos/snowbelle-gym': ['gym','#8ec2cf',4],
  'kalos/aquacorde-ball-shop': ['store','#537a91',2],
  'kalos/poke-ball-boutique': ['store','#9e554d',3],
  'kalos/boutique-couture': ['store','#76567c',3],
  'kalos/prism-tower': ['radio','#56aedc',5],
  'kalos/lumiose-station': ['station','#597687',4],
  'kalos/lumiose-museum': ['hall','#748698',3],
  'kalos/hotel-richissime': ['office','#566880',4],
  'kalos/sycamore-lab': ['lab','#538785',3],
  'kalos/pr-video-studio': ['office','#885f80',3],
  'kalos/cafe-soleil': ['store','#ad5a45',2],
  'kalos/lumiose-galette': ['store','#99704c',2],
  'unova/nuvema-juniper': ['lab','#738e8a',3],
  'unova/nuvema-player': ['cottage','#618874',3],
  'unova/nuvema-bianca': ['cottage','#d67b49',3],
  'unova/nuvema-cheren': ['cottage','#556387',3],
  'unova/accumula-center': ['center','#c84e4a',3],
  'unova/striaton-school': ['hall','#965649',3],
  'unova/striaton-center': ['center','#c84e4a',3],
  'unova/striaton-gym': ['gym','#517d99',3],
  'unova/nacrene-cafe': ['shop','#5473a6',3],
  'unova/nacrene-museum': ['hall','#965649',3],
  'unova/nacrene-center': ['center','#c84e4a',3],
  'unova/castelia-gym': ['gym','#517d99',3],
  'unova/castelia-battle-company': ['office','#667984',4],
  'unova/castelia-center': ['center','#c84e4a',3],
  'unova/nimbasa-stadium': ['dome','#65868f',3],
  'unova/nimbasa-theater': ['hall','#965649',3],
  'unova/nimbasa-gym': ['gym','#517d99',3],
  'unova/driftveil-market': ['store','#b9874a',3],
  'unova/driftveil-center': ['center','#c84e4a',3],
  'unova/driftveil-gym': ['gym','#517d99',3],
  'unova/mistralton-cargo': ['port','#496580',3],
  'unova/mistralton-center': ['center','#c84e4a',3],
  'unova/mistralton-gym': ['gym','#517d99',3],
  'unova/icirrus-gym': ['gym','#517d99',3],
  'unova/icirrus-fan-club': ['cottage','#618874',3],
  'unova/opelucid-battle-house': ['cottage','#618874',3],
  'unova/opelucid-gym': ['gym','#517d99',3],
  'unova/opelucid-drayden': ['cottage','#618874',3],
  'unova/lacunosa-center': ['center','#c84e4a',3],
  'unova/lacunosa-executive': ['cottage','#618874',3],
  'unova/undella-riches': ['hall','#965649',3],
  'unova/undella-center': ['center','#c84e4a',3],
  'unova/undella-caitlin': ['cottage','#618874',3],
  'unova/anville-roundhouse': ['station','#4d676f',3],
  'unova/anville-depot-agent': ['cottage','#618874',3],
  'hoenn/pacifidlog-center': ['dome','#ae5448',3],
  'sinnoh/twinleaf-player': ['hall','#557b91',3],
  'sinnoh/twinleaf-rival': ['hall','#557b91',3],
  'sinnoh/twinleaf-home': ['hall','#557b91',3],
  'sinnoh/sandgem-lab': ['hall','#557b91',3],
  'sinnoh/sandgem-assistant': ['hall','#557b91',3],
  'sinnoh/jubilife-tv': ['hall','#557b91',3],
  'sinnoh/jubilife-terminal': ['hall','#557b91',3],
  'sinnoh/jubilife-school': ['hall','#557b91',3],
  'sinnoh/jubilife-poketch': ['office','#557b91',3],
  'sinnoh/jubilife-condominiums': ['hall','#557b91',3],
  'sinnoh/oreburgh-museum': ['hall','#557b91',3],
  'sinnoh/oreburgh-gym': ['gym','#557b91',3],
  'sinnoh/floaroma-flowers': ['hall','#557b91',3],
  'sinnoh/floaroma-home': ['hall','#557b91',3],
  'sinnoh/eterna-gym': ['gym','#557b91',3],
  'sinnoh/eterna-galactic': ['office','#557b91',3],
  'sinnoh/eterna-cycles': ['hall','#557b91',3],
  'sinnoh/eterna-herbs': ['hall','#557b91',3],
  'sinnoh/eterna-condominiums': ['hall','#557b91',3],
  'sinnoh/eterna-fossil': ['hall','#557b91',3],
  'sinnoh/hearthome-contest': ['hall','#557b91',3],
  'sinnoh/hearthome-club': ['hall','#557b91',3],
  'sinnoh/hearthome-poffin': ['hall','#557b91',3],
  'sinnoh/hearthome-gym': ['gym','#557b91',3],
  'sinnoh/hearthome-foreign': ['hall','#557b91',3],
  'sinnoh/hearthome-hotel': ['hall','#557b91',3],
  'sinnoh/hearthome-bebe': ['hall','#557b91',3],
  'sinnoh/solaceon-daycare': ['hall','#557b91',3],
  'sinnoh/solaceon-news': ['office','#557b91',3],
  'sinnoh/solaceon-seals': ['hall','#557b91',3],
  'sinnoh/veilstone-warehouse': ['hall','#557b91',3],
  'sinnoh/veilstone-store': ['hall','#557b91',3],
  'sinnoh/veilstone-gym': ['gym','#557b91',3],
  'sinnoh/veilstone-headquarters': ['office','#557b91',3],
  'sinnoh/veilstone-game': ['hall','#557b91',3],
  'sinnoh/veilstone-prizes': ['hall','#557b91',3],
  'sinnoh/veilstone-massage': ['hall','#557b91',3],
  'sinnoh/pastoria-gym': ['gym','#557b91',3],
  'sinnoh/pastoria-reminder': ['hall','#557b91',3],
  'sinnoh/pastoria-home': ['hall','#557b91',3],
  'sinnoh/celestic-shop': ['hall','#557b91',3],
  'sinnoh/celestic-elder': ['hall','#557b91',3],
  'sinnoh/canalave-library': ['hall','#557b91',3],
  'sinnoh/canalave-gym': ['gym','#557b91',3],
  'sinnoh/canalave-inn': ['hall','#557b91',3],
  'sinnoh/canalave-deleter': ['hall','#557b91',3],
  'sinnoh/snowpoint-gym': ['gym','#557b91',3],
  'sinnoh/snowpoint-northeast': ['hall','#557b91',3],
  'sinnoh/sunyshore-market': ['hall','#557b91',3],
  'sinnoh/sunyshore-lighthouse': ['lantern','#557b91',3],
  'sinnoh/sunyshore-gym': ['gym','#557b91',3],
  'sinnoh/sunyshore-julia': ['hall','#557b91',3],
  'sinnoh/fight-frontier': ['hall','#557b91',3],
  'sinnoh/survival-battleground': ['hall','#557b91',3],
  'sinnoh/resort-villa': ['hall','#557b91',3],
  'sinnoh/resort-syndicate': ['hall','#557b91',3],
  'sinnoh/snowpoint-temple-exterior': ['hall','#557b91',3],
  'hoenn/littleroot-player': ['cottage','#387d81',3],
  'hoenn/littleroot-neighbor': ['cottage','#387d81',3],
  'hoenn/littleroot-birch': ['lab','#387d81',3],
  'hoenn/petalburg-gym': ['gym','#387d81',3],
  'hoenn/rustboro-devon': ['office','#387d81',3],
  'hoenn/rustboro-gym': ['gym','#387d81',3],
  'hoenn/rustboro-school': ['cottage','#387d81',3],
  'hoenn/dewford-hall': ['cottage','#387d81',3],
  'hoenn/dewford-gym': ['gym','#387d81',3],
  'hoenn/slateport-tent': ['dome','#387d81',3],
  'hoenn/slateport-ocean': ['hall','#387d81',3],
  'hoenn/slateport-market': ['cottage','#387d81',3],
  'hoenn/slateport-club': ['cottage','#387d81',3],
  'hoenn/slateport-shipyard': ['port','#387d81',3],
  'hoenn/mauville-gym': ['gym','#387d81',3],
  'hoenn/mauville-bike': ['cottage','#387d81',3],
  'hoenn/mauville-game': ['dome','#387d81',3],
  'hoenn/verdanturf-tent': ['dome','#387d81',3],
  'hoenn/fallarbor-tent': ['dome','#387d81',3],
  'hoenn/fallarbor-cozmo': ['cottage','#387d81',3],
  'hoenn/lavaridge-spa': ['cottage','#387d81',3],
  'hoenn/lavaridge-gym': ['gym','#387d81',3],
  'hoenn/lavaridge-herbs': ['cottage','#387d81',3],
  'hoenn/fortree-tree-1': ['cottage','#387d81',3],
  'hoenn/fortree-tree-2': ['cottage','#387d81',3],
  'hoenn/fortree-tree-3': ['cottage','#387d81',3],
  'hoenn/fortree-gym': ['gym','#387d81',3],
  'hoenn/fortree-tree-7': ['cottage','#387d81',3],
  'hoenn/lilycove-museum': ['hall','#387d81',3],
  'hoenn/lilycove-department-store': ['store','#387d81',3],
  'hoenn/lilycove-contest': ['dome','#387d81',3],
  'hoenn/mossdeep-steven': ['cottage','#387d81',3],
  'hoenn/mossdeep-gym': ['gym','#387d81',3],
  'hoenn/mossdeep-space': ['lab','#387d81',3],
  'hoenn/sootopolis-gym': ['gym','#387d81',3],
  'hoenn/sootopolis-villa-4': ['cottage','#387d81',3],
  'hoenn/sootopolis-villa-5': ['cottage','#387d81',3],
  'hoenn/pacifidlog-raft-1': ['cottage','#387d81',3],
  'hoenn/pacifidlog-raft-3': ['cottage','#387d81',3],
  'hoenn/pacifidlog-raft-4': ['cottage','#387d81',3],
  'hoenn/pacifidlog-raft-5': ['cottage','#387d81',3],
  'hoenn/pacifidlog-raft-6': ['cottage','#387d81',3],
  'hoenn/pokemon-league-exterior': ['hall','#387d81',3],
  'hoenn/sky-pillar-exterior': ['ruin','#387d81',3],
  'hoenn/weather-institute-exterior': ['lab','#387d81',3],
  'hoenn/safari-zone-exterior': ['gate','#387d81',3],
  'hoenn/cable-car-base-exterior': ['cottage','#387d81',3],
  'hoenn/battle-frontier-exterior': ['gate','#387d81',3],
  'hoenn/briney-dock-exterior': ['cottage','#387d81',3],
  'hoenn/slateport-harbor-exterior': ['port','#387d81',3],
  'hoenn/lilycove-harbor-exterior': ['port','#387d81',3],
  'johto/cherrygrove-guide-house': ['cottage','#997142',3],
  'johto/olivine-cafe': ['cottage','#377679',4],
  'johto/cianwood-studio': ['cottage','#586ca1',3],
  'johto/blackthorn-move-house': ['cottage','#606192',4],
  'kanto/fuji-house': ['cottage','#78628a',3],
  'kanto/psychic-house': ['cottage','#88567a',4],
  'kanto/copycat-house': ['cottage','#bf7c72',3],
  'kanto/celadon-restaurant': ['cottage','#ba6943',5],
  'kanto/mt-moon-square-shop': ['cottage','#537b70',3],
  'johto/sprout-tower': ['pagoda','#357969',3],
  'johto/bell-tower': ['pagoda','#a44e34',5],
  'johto/burned-tower': ['ruin','#67504c',2],
  'johto/embedded-tower-exterior': ['ruin','#84766a',3],
  'johto/slowpoke-well': ['well','#b96760',0],
  'johto/goldenrod-radio-tower': ['radio','#b55c3d',4],
  'kanto/lavender-radio-tower': ['radio','#83659d',3],
  'kanto/pokemon-tower': ['memorial','#63527d',6],
  'johto/olivine-lighthouse': ['lantern','#b54739',3],
  'johto/goldenrod-department-store': ['store','#d38637',5],
  'kanto/celadon-department-store': ['store','#318072',4],
  'kanto/silph-co': ['office','#427490',6],
  'kanto/celadon-condominiums': ['office','#537b57',4],
  'johto/goldenrod-station': ['station','#94614b',3],
  'kanto/saffron-station': ['station','#486d82',4],
  'johto/olivine-port-exterior': ['port','#387d81',3],
  'kanto/vermilion-port-exterior': ['port','#b75438',4],
  'johto/elm-lab': ['lab','#397974',2],
  'kanto/oak-lab': ['lab','#a36949',3],
  'kanto/power-plant-exterior': ['lab','#84775a',4],
  'johto/global-terminal': ['dome','#4376aa',3],
  'johto/pokeathlon-dome-exterior': ['dome','#ac5637',5],
  'johto/battle-frontier-exterior': ['dome','#5a779c',6],
  'kanto/indigo-plateau-exterior': ['hall','#655c91',6],
  'kanto/pewter-museum': ['hall','#846f56',5],
  'johto/dance-theater': ['hall','#a13f44',4],
  'kanto/soul-house': ['hall','#695779',3],
  'kanto/fighting-dojo': ['hall','#79533e',2],
  'johto/violet-academy': ['hall','#55798a',4],
  'kanto/trainer-house': ['hall','#478486',3],
  'kanto/pokemon-fan-club': ['dome','#bc6459',2],
  'johto/bell-gate': ['gate','#a44937',3],
  'johto/goldenrod-tunnel': ['gate','#597281',1],
  'johto/goldenrod-tunnel-north': ['gate','#677d89',2],
  'johto/cliff-edge-gate-exterior': ['gate','#7e5947',3],
  'johto/safari-zone-gate-exterior': ['gate','#698240',4],
  'kanto/league-reception-gate-exterior': ['gate','#525176',4],
  'kanto/cycling-road-north-gate-exterior': ['gate','#4b8292',2],
  'kanto/cycling-road-south-gate-exterior': ['gate','#64799b',2],
  'kanto/pal-park': ['gate','#478255',5],
  'johto/kurts-house': ['cottage','#526771',2],
  'johto/cianwood-pharmacy': ['cottage','#457951',3],
  'johto/team-rocket-hq': ['cottage','#876144',4],
  'johto/moomoo-farm-exterior': ['cottage','#a44735',5],
  'johto/day-care-exterior': ['cottage','#c48a35',3],
  'johto/mr-pokemon-house-exterior': ['cottage','#556aa1',2],
  'kanto/sea-cottage-exterior': ['cottage','#407892',4],
  'johto/goldenrod-game-corner': ['dome','#825997',3],
  'kanto/celadon-game-corner': ['dome','#a24c67',4],
  'johto/goldenrod-flower-shop': ['cottage','#ba5a87',4],
  'johto/goldenrod-bike-shop': ['cottage','#377e85',3],
  'kanto/red-home': ['cottage','#b85547',2],
  'kanto/blue-home': ['cottage','#426992',2],
  'johto/new-bark-player-home': ['cottage','#a65042',3],
  'johto/new-bark-neighbor-home': ['cottage','#50769b',3],
  'johto/violet-gym': ['gym','#6695ad',1],
  'johto/azalea-gym': ['gym','#718946',2],
  'johto/goldenrod-gym': ['gym','#bd7288',3],
  'johto/ecruteak-gym': ['gym','#635783',4],
  'johto/cianwood-gym': ['gym','#a35839',5],
  'johto/olivine-gym': ['gym','#657780',6],
  'johto/mahogany-gym': ['gym','#438da4',7],
  'johto/blackthorn-gym': ['gym','#655394',8],
  'kanto/pewter-gym': ['gym','#827059',1],
  'kanto/cerulean-gym': ['gym','#3d83ad',2],
  'kanto/vermilion-gym': ['gym','#b59032',3],
  'kanto/celadon-gym': ['gym','#49814e',4],
  'kanto/fuchsia-gym': ['gym','#8c619b',5],
  'kanto/saffron-gym': ['gym','#ab5769',6],
  'kanto/seafoam-gym-exterior': ['gym','#b94832',7],
  'kanto/viridian-gym': ['gym','#81654c',8],
};

export function hasLandmark(id: string) { return Object.hasOwn(designs, id); }
