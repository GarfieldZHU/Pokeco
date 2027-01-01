// Original south-facing elevations. All coordinates below are in the fitted
// elevation. Plot coordinates, road masks and picking remain in sheet cells.
import type { Point, ExteriorLight } from './atlas-types.js';
import { townStreetWidth } from './town-buildings.js';

type Style = 'center' | 'shop' | 'home' | 'lab' | 'cafe' | 'gym';
const accents: Record<string, string> = {
  'sinnoh/oreburgh-gym': '#93725b',
  'sinnoh/eterna-gym': '#73934f',
  'sinnoh/hearthome-gym': '#856eaa',
  'sinnoh/veilstone-gym': '#ae654a',
  'sinnoh/pastoria-gym': '#498ca6',
  'sinnoh/canalave-gym': '#708691',
  'sinnoh/sunyshore-gym': '#c99439',
  'hoenn/petalburg-gym': '#a5816e',
  'hoenn/rustboro-gym': '#93755c',
  'hoenn/dewford-gym': '#ae674c',
  'hoenn/mauville-gym': '#c89a38',
  'hoenn/lavaridge-gym': '#c25a43',
  'hoenn/mossdeep-gym': '#886596',
  'hoenn/sootopolis-gym': '#377ca0',
  'unova/castelia-gym': '#849644',
  'unova/nimbasa-gym': '#d29832',
  'unova/driftveil-gym': '#926546',
  'unova/mistralton-gym': '#5d96ae',
  'unova/icirrus-gym': '#6fabb8',
  'unova/opelucid-gym': '#745d94',
  'sinnoh/twinleaf-player': '#b7614f',
  'sinnoh/twinleaf-rival': '#547f9f',
  'sinnoh/twinleaf-home': '#678879',
  'hoenn/littleroot-player': '#ad6046',
  'hoenn/littleroot-neighbor': '#487b9f',
  'sinnoh/sandgem-assistant': '#6a9485',
};
const homes = new Set([
  'johto/new-bark-player-home',
  'johto/new-bark-neighbor-home',
  'kanto/red-home',
  'kanto/blue-home',
  'sinnoh/twinleaf-player',
  'sinnoh/twinleaf-rival',
  'sinnoh/twinleaf-home',
  'sinnoh/sandgem-assistant',
  'sinnoh/floaroma-home',
  'sinnoh/hearthome-bebe',
  'sinnoh/solaceon-seals',
  'sinnoh/pastoria-home',
  'sinnoh/canalave-deleter',
  'hoenn/littleroot-player',
  'hoenn/littleroot-neighbor',
  'hoenn/mossdeep-steven',
]);
const labs = new Set([
  'johto/elm-lab',
  'kanto/oak-lab',
  'sinnoh/sandgem-lab',
  'hoenn/littleroot-birch',
  'unova/nuvema-juniper',
]);

export function sharedElevation(id: string): Style | undefined {
  if (id === 'center' || id === 'hoenn/pacifidlog-center' || (id.startsWith('unova/') && id.endsWith('-center')))
    return 'center';
  // Distinctive canopy, ice and cave sites retain their own architecture.
  if (
    id === 'gym' ||
    (id.endsWith('-gym') && !['kalos/laverre-gym', 'kalos/snowbelle-gym', 'hoenn/fortree-gym', 'sinnoh/snowpoint-gym', 'unova/striaton-gym'].includes(id))
  )
    return 'gym';
  if (id === 'shop') return 'shop';
  if (id === 'unova/nacrene-cafe') return 'cafe';
  if (id === 'lab' || labs.has(id)) return 'lab';
  if (id === 'house' || homes.has(id) || id.startsWith('unova/nuvema-')) return 'home';
}

export function elevationFit(style: Style, w: number, h: number): Point {
  const ratio = style === 'home' ? 1.15 : style === 'shop' ? 1.46 : 1.38;
  const width = Math.min(w, h * ratio) * (style === 'shop' ? 0.9 : style === 'home' ? 0.94 : 1);
  return [width, Math.min(h, width / ratio)];
}

export const serviceLights: ExteriorLight[] = [
  { at: [0.5, 0.805], radius: 0.21 },
  { at: [0.215, 0.73], radius: 0.13 },
  { at: [0.785, 0.73], radius: 0.13 },
];

export function paintShared(
  ctx: CanvasRenderingContext2D,
  style: Style,
  edition: string,
  id: string,
  width: number,
  height: number,
  level: number,
  tint?: string,
) {
  const clinic = style === 'center',
    mart = style === 'shop',
    lab = style === 'lab';
  const island = id === 'hoenn/pacifidlog-center';
  const emerald = edition === 'emerald',
    platinum = edition === 'platinum',
    unova = edition === 'black-white';
  const small = level <= 32,
    fine = level >= 128;
  const [w, h] = elevationFit(style, width, height);
  const ink = '#394b4c',
    plaster = emerald ? '#fff0ce' : '#f9f2da';
  const roof =
    tint ??
    accents[id] ??
    (clinic
      ? emerald
        ? '#df5a39'
        : platinum
          ? '#ca4553'
          : unova
            ? '#c83f39'
            : '#df4940'
      : mart
        ? emerald
          ? '#398bc1'
          : '#457cc4'
        : lab
          ? '#568f93'
          : style === 'cafe'
            ? '#a65c39'
            : '#b96e52');
  const sill = Math.min(44, (100 * townStreetWidth) / w);
  const gate = sill * 0.5;
  ctx.save();
  ctx.translate(50 * (1 - w / width), 100 * (1 - h / height));
  ctx.scale(w / width, h / height);
  ctx.lineJoin = 'round';
  const box = (x: number, y: number, b: number, d: number, fill: string, r = 0) => {
    ctx.fillStyle = fill;
    ctx.beginPath();
    ctx.roundRect(x, y, b, d, r);
    ctx.fill();
  };
  const path = (d: string, fill: string, edge = false) => {
    const shape = new Path2D(d);
    ctx.fillStyle = fill;
    ctx.fill(shape);
    if (edge) {
      ctx.strokeStyle = ink;
      ctx.lineWidth = small ? 2.6 : 1.55;
      ctx.stroke(shape);
    }
  };
  // Foundation, return wall and glazed street frontage.
  box(6, 86, 93, 12, '#263b4145', 6);
  path('M7 42H94V84L88 94H7Z', '#879a91', true);
  box(8, 46, 79, 47, plaster);
  box(8, 53, 3, 33, '#ffffff7a');
  box(84, 54, 3, 32, '#655c4730');
  if (!small) box(90, 62, 2.5, 13, '#45606a');
  box(8, 87, 79, 6, island ? '#996947' : '#afb6a7');
  box(8, 51, 79, 9, '#40545a35');
  if (clinic || mart) box(8, 82, 79, 4, roof);
  else box(8, 83, 79, 4, '#bca785');
  if (island) for (const x of [10, 25, 72, 84]) box(x, 89, 4, 10, '#715036');
  const glass = (x: number, y: number, b: number, d: number) => {
    box(x, y, b, d, ink, 1.8);
    box(x + 1.6, y + 1.7, b - 3.2, d - 3.4, '#6599ab', 1);
    box(x + 1.6, y + 2, b - 3.2, d * 0.36, '#b8e3df');
    if (!small) box(x + b / 2 - 0.7, y + 1, 1.4, d - 2, '#485f67');
    if (fine) box(x + 3, y + 3, 1.2, d - 6, '#e4faf382');
  };
  for (const x of style === 'gym' ? [24, 73] : [21.5, 77]) {
    const b = lab ? 17 : mart ? 16 : style === 'gym' ? 10 : 13;
    glass(x - b / 2, 64, b, 16);
    if (!small) box(x - b / 2 - 1, 80, b + 2, 2, '#a19276');
  }
  if (style === 'home' || style === 'cafe') {
    box(38, 59, 24, 36, ink, 3);
    box(40, 61, 20, 32, '#965e40', 2);
    box(43, 64, 14, 11, '#f7d792', 1);
    box(43, 79, 14, 12, '#774833');
    if (!small) box(55, 77, 3, 3, '#fce083', 1);
    box(34, 56, 32, 5, '#785141', 1);
  } else {
    box(48 - gate, 58, sill + 4, 38, ink, 2);
    glass(50 - gate, 61, sill, 34);
    if (!small) box(50 - gate, 86, sill, 7, '#375f6c');
    if (!small && mart) {
      for (const x of [14, 70]) box(x, 75, 14, 4, '#b4d8dc');
    }
  }
  box(50 - gate, 94, sill, 6, '#b7a281');
  box(50 - gate, 94, sill, 3, '#f6e5be');
  // Large uninterrupted planes survive the smallest stamp.
  const hangar = id === 'unova/mistralton-gym';
  if (hangar) {
    // The airfield hangar has a barrel roof and a wide sliding door.
    path('M3 54V39Q5 4 49 4Q95 4 97 39V54Z',roof,true);
    path('M6 39Q18 8 49 8Q80 8 95 39Q74 17 49 17Q20 17 6 39Z','#ffffff55');
    path('M6 46Q8 22 49 22Q91 22 94 46Z','#395b72',true);
    if (!small) for (const x of [19,30,65,76]) glass(x,35,8,9);
    for (const x of [10,75]) {
      box(x,54,13,33,'#7395a6');
      box(x,82,13,5,'#edb654');
      if (fine) for (const y of [60,66,72,78]) box(x,y,13,1,'#455f72');
    }
  } else if (style === 'gym') {
    path('M3 52V29L19 8H81L97 29V54H3Z', '#dedccc', true);
    path('M4 34L20 9H80L96 34V45H4Z', roof, true);
    path('M4 33L20 9H80L84 15H22L9 33Z', '#ffffff47');
    path('M80 9L96 34V45H87L75 9Z', '#29354448');
    if (!small) for (const x of [10, 74]) glass(x, 32, 16, 12);
    box(10, 57, 5, 31, '#a4947e');
    box(81, 57, 5, 31, '#a4947e');
  } else if (clinic && edition === 'x-y') {
    path('M3 48L14 15L24 7H82L97 36V54H3Z', '#596578', true);
    path('M4 40L18 13H77L86 40Z', roof);
    for (const x of [15,68]) {
      path(`M${x} 36v-14l8 -6l8 6v14Z`, plaster, true);
      glass(x+3,23,10,12);
    }
    box(4,40,92,11,roof);
  } else if (clinic && !emerald && !platinum) {
    path(
      unova ? 'M4 47L10 16Q12 7 23 7H79Q90 7 92 17L97 47V55H4Z' : 'M3 48Q3 6 28 6H73Q95 6 97 48V55H3Z',
      roof,
      true,
    );
    path('M9 34Q14 9 29 9H75L82 14H29Q17 14 9 34', '#ffffff42');
    if (unova) glass(17, 18, 66, 12);
  } else {
    const ridge = platinum ? 9 : emerald ? 17 : 11;
    path(`M3 47L16 ${ridge}H84L97 47V55H3Z`, roof, true);
    path(`M3 47L16 ${ridge}H84L80 ${ridge + 5}H19L8 47`, '#ffffff48');
    path(`M80 ${ridge + 5}L84 ${ridge}L97 47H87Z`, '#23395144');
    if (platinum && (clinic || mart)) {
      box(23, 5, 54, 11, ink, 2);
      box(24, 6, 52, 8, roof, 2);
      box(25, 7, 50, 2, '#ffffff60');
    }
    if (style === 'home' || style === 'cafe') {
      if (!small) {
        box(67, 5, 10, 17, ink);
        box(68, 7, 8, 14, '#ae8b72');
        box(65, 4, 14, 5, '#745d51');
      }
      path('M27 46L49 21L72 46Z', plaster, true);
      path('M23 47L49 16L76 47H69L49 25L30 47Z', roof, true);
      if (!small) glass(44, 32, 10, 12);
    }
    if (lab) {
      box(16, 6, 19, 27, ink, 2);
      box(18, 7, 15, 24, '#c8d4c9', 2);
      if (!small) for (const y of [12, 18, 24]) box(20, y, 11, 2, '#657d7c');
      glass(41, 21, 37, 15);
      if (!small) box(34, 52, 32, 6, '#57878a');
    }
    if (fine) for (const x of [13, 84]) box(x, 38, 3, 7, '#243c4926');
  }
  if (!small) {
    // Soft light on the top plane and a single recessed eave.
    box(9, 42, 82, 4, '#502e3336');
    if (style === 'gym' && !hangar) {
      path('M3 52V29L19 8H81L97 29V54H3Z', '#dedccc', true);
      path('M4 34L20 9H80L96 34V45H4Z', roof, true);
      path('M4 33L20 9H80L84 15H22L9 33Z', '#ffffff47');
      path('M80 9L96 34V45H87L75 9Z', '#29354448');
      if (!small) for (const x of [10, 74]) glass(x, 32, 16, 12);
      box(10, 57, 5, 31, '#a4947e');
      box(81, 57, 5, 31, '#a4947e');
    } else if (clinic && !emerald && !platinum) {
      path('M83 13Q94 20 96 46H87Q87 23 83 13', '#461e3945');
    }
    if (mart || (clinic && (platinum || emerald))) for (const x of [24, 72]) box(x, 22, 2, 18, '#ffffff2b');
    if (style === 'home') for (const x of [14, 78]) box(x, 62, 1.6, 20, '#58463960');
  }
  box(4, 46, 92, 8, '#27384d42');
  box(5, 47, 90, 3, plaster);
  if (clinic || mart) {
    box(31, 46, 38, 15, '#26455155', 3);
    box(32, 43, 36, 15, ink, 3);
    box(33, 44, 34, 12, plaster, 2);
    box(34, 51, 32, 4, '#e1d5bb');
    box(34, 55, 32, 3, roof);
    if (clinic) {
      // Round service badge, physically circular on non-square plots.
      ctx.save();
      ctx.translate(50, 39);
      ctx.scale(h / w, 1);
      box(-16, -16, 32, 32, ink, 16);
      box(-14, -14, 28, 28, '#fff6df', 14);
      path('M-11 0A11 11 0 0 1 11 0Z', roof);
      box(-12, -1.6, 24, 3.2, ink);
      box(-5, -5, 10, 10, ink, 5);
      box(-2.8, -2.8, 5.6, 5.6, plaster, 3);
      ctx.restore();
    } else {
      box(35, 29, 30, 20, ink, 2);
      box(36, 30, 28, 18, plaster, 1);
      // The M is geometry so no language or font can shift it.
      path('M42 46V32H46L50 38L54 32H58V46H54V38L50 44L46 38V46Z', roof);
      if (emerald) for (let x = 9; x < 90; x += 10) box(x, 49, 5, 6, plaster, 1);
    }
  } else if (hangar) {
    path('M21 35H42L50 25L58 35H79L65 46H55L50 53L45 46H35Z',plaster,true);
    path('M44 39L50 31L56 39L50 47Z','#edb654');
  } else if (style === 'gym') {
    path('M30 49L36 22H64L70 49V55H30Z', plaster, true);
    path('M50 25L60 30V40L50 49L40 40V30Z', roof, true);
    path('M50 29L55 35L50 42L45 35Z', '#ffefb5');
    box(29, 52, 42, 5, ink);
    box(30, 52, 40, 3, roof);
  } else if (style === 'cafe') {
    for (let x = 11; x < 88; x += 10) box(x, 47, 6, 11, plaster, 1);
  }
  ctx.restore();
}
