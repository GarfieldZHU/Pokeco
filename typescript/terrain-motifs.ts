// Original contours in a 12×12 design grid. The browser samples them for the current pixel scale.
export const TERRAIN_MOTIFS = {
  grass: {
    body: 'M6 11 Q6 6 2 3 Q5 3 7 8 Q7 3 10 1 Q9 7 8 11Z M2 10Q0 7 0 6Q3 7 4 11Z',
    light: 'M4 9Q5 7 5 6 M8 7L9 5',
  },
  trees: {
    body: 'M1 7 Q0 5 3 4 Q2 1 5 1 Q8 -1 10 3 Q13 5 11 8 Q9 9 7 8 L7 11 L5 11 L5 8 Q2 10 1 7Z',
    light: 'M3 5 Q4 2 7 2 M7 4 Q9 4 10 5',
  },
  relief: {
    line: 'M0 10Q3 10 5 7Q8 3 12 3 M3 12Q6 11 8 8Q10 6 12 6',
    light: 'M0 6Q1 6 4 3Q6 1 9 0',
  },
  waterfall: {
    line: 'M1 2Q5 0 11 2 M3 3L2 9 M6 2V8 M9 4L10 9',
    light: 'M0 10Q3 8 6 10T12 10 M4 3V7',
  },
  ripples: {
    line: 'M0 5C3 5 3 3 6 3S9 5 12 5 M2 9C5 9 5 7 8 7Q10 7 11 8',
    light: 'M2 4Q4 2 6 2',
  },
  pebbles: {
    body: 'M0 7Q2 4 5 6Q6 7 4 9Q1 10 0 7Z M6 3Q8 0 11 2Q13 4 10 5Q7 6 6 3Z M8 9Q9 7 11 8Q12 9 11 10Q9 11 8 9Z',
    light: 'M2 7L4 7 M8 3L10 3',
  },
  blocks: {
    line: 'M0 2H6V5H0 M6 3H12V7H6 M0 7H6V10H0 M6 9H11 M5 11H10',
    light: 'M1 3H4 M8 4H10',
  },
  snow: {
    line: 'M0 5Q2 5 4 4Q6 3 8 4 M4 9Q7 7 12 8 M1 10L2 10',
    light: 'M6 4L8 4 M8 8L11 8 M2 1L3 1',
  },
  dunes: {
    line: 'M0 8Q4 8 6 5Q8 2 12 3 M2 11Q6 11 8 8Q10 6 12 6',
    light: 'M3 7Q5 6 6 4 M8 8L10 7',
  },
  reeds: {
    body: 'M5 8Q4 5 2 3Q5 3 6 6L6 2Q8 5 7 8L8 8Q9 5 11 5Q10 7 9 9Z',
    line: 'M0 10Q3 11 5 10 M7 11Q9 12 12 11',
    light: 'M1 9L3 9',
  },
  crystals: {
    body: 'M1 10L0 7L3 4L5 8L6 3L9 0L11 4L10 10L6 12Z',
    light: 'M6 11L8 3L9 2 M2 8L3 5 M8 7L10 4',
  },
  deep: {
    line: 'M0 7C4 7 4 4 8 4Q10 4 12 5 M2 10Q5 8 8 8',
    light: 'M4 6Q6 4 8 4',
  },
} satisfies Record<string, { body?: string; line?: string; light: string }>;

export type TerrainMotif = keyof typeof TERRAIN_MOTIFS;
export const MOTIF_TILE = 64;
const placements = [[5, 8, .49], [21, 3, .64], [43, 10, .88], [55, 22, .50], [9, 27, .82],
  [28, 24, .56], [38, 39, .69], [3, 48, .58], [22, 49, .96], [51, 49, .77], [12, 37, .32], [36, 56, .4]] as const;
const strokes = new Map<TerrainMotif, { body?: Path2D; line?: Path2D; light: Path2D }>();

export function paintTerrainMotif(ctx: CanvasRenderingContext2D, texture: TerrainMotif, ink: string): void {
  let shape = strokes.get(texture);
  if (!shape) {
    const design: { body?: string; line?: string; light: string } = TERRAIN_MOTIFS[texture];
    shape = { body: design.body && new Path2D(design.body) || undefined,
      line: design.line && new Path2D(design.line) || undefined, light: new Path2D(design.light) };
    strokes.set(texture, shape);
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [index, [x, y, size]] of placements.entries()) {
    if (texture === 'deep' && index % 2) continue;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(size, size);
    ctx.globalAlpha *= index % 3 === 0 ? .68 : 1;
    ctx.fillStyle = ink;
    ctx.strokeStyle = ink;
    ctx.lineWidth = 1.05;
    if (shape.body) ctx.fill(shape.body);
    if (shape.line) ctx.stroke(shape.line);
    ctx.strokeStyle = '#fff9db42';
    ctx.lineWidth = .8;
    ctx.stroke(shape.light);
    ctx.restore();
  }
}

export function terrainTextureResolution(viewScale: number): 1 | 2 | 4 {
  return viewScale > 1.6 ? 4 : viewScale > 0.8 ? 2 : 1;
}
