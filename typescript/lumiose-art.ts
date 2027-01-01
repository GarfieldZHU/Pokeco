// Original orthographic elevations. All coordinates are inside the cached 100 × 100 stamp.
export function paintLumiose(c: CanvasRenderingContext2D, id: string, roof: string, level: number) {
  const ink = '#364e62', ivory = '#fff5d9';
  const path = (d: string, fill: string, edge = ink, width = 1.6) => {
    const p = new Path2D(d);
    c.fillStyle = fill;
    c.fill(p);
    c.strokeStyle = edge;
    c.lineWidth = width;
    c.stroke(p);
  };
  function box(x:number,y:number,w:number,h:number,color:string) {
    c.fillStyle=color;
    c.fillRect(x,y,w,h);
  }
  c.lineJoin='round';
  c.lineCap='round';
  path('M5 91Q50 79 97 89Q89 101 12 97Z','#253e4852','transparent');
  // A narrow limestone step reaches the exact bottom midpoint at every LOD.
  box(33,92,34,8,ink);
  box(34,93,32,6,ivory);
  box(34,96,32,1,'#96856e');
  if (id === 'kalos/prism-tower') {
    // Flared crown, two glass faces, central rib and a splayed four-foot podium.
    // Foreshorten the base less than the shaft. Thicken ribs at icon LOD.
    c.translate(6,0);
    c.scale(.88,1);
    path('M49 22L50 2L51 22Z',ivory,ink,2.4);
    path('M14 91L24 72H76L86 91L50 97Z','#a1bed3');
    path('M23 80L50 75L77 80V89L50 93L23 89Z',ink);
    path('M28 78Q42 51 37 22L50 13L63 22Q58 51 72 78L50 84Z',roof);
    path('M50 17L62 22Q58 52 71 77L50 81Z','#32638e','transparent');
    if (level >= 64) {
      for (const sign of [-1,1]) {
        c.save();
        c.translate(50,0);
        c.scale(sign,1);
        path('M0 27L11 36L0 46L12 56L0 67L19 76M11 27L0 36L11 46L0 56L15 67L0 77','transparent','#bbecf6',1.25);
        c.restore();
      }
    }
    path('M30 14L38 16L40 23L46 21L47 10L53 10L54 21L60 23L62 16L70 14L62 34Q59 23 52 28L52 68L57 77H43L48 68V28Q41 23 38 34Z','#ebfaf7');
    path('M38 33Q37 66 14 91L26 92Q40 65 38 33M62 33Q63 66 86 91L74 92Q60 65 62 33','#e8f2ec','#587f97',1);
    path('M20 76L50 79L80 76L76 82L50 85L24 82Z','#cce5ed');
    path('M33 94Q50 73 67 94L59 95Q50 84 41 95Z',ivory);
    if (level >= 128) {
      path('M39 31L37 53L32 67M61 31L63 53L68 67','transparent','#ebffff',1.1);
      path('M24 78L50 81L76 78','transparent','#759cad',1);
      for (const x of [31,36,64,69]) box(x,84,2,3,'#bdf4ff');
      box(49.5,3,1,6,'#fff9dc');
    }
    path('M45 96V92Q50 87 55 92V96Z','#ffc774',ink,1);
    box(49.5,91,1,5,ink);
    return;
  }
  if (id === 'kalos/laverre-gym') {
    path('M12 92Q35 70 21 34H74Q64 71 90 92L64 87L50 96L30 87Z','#896037');
    for (const [x,y] of [[25,36],[72,35],[50,23],[46,43]]) {
      c.fillStyle=ink;
      c.beginPath(); c.arc(x,y,22,0,Math.PI*2); c.fill();
      c.fillStyle=roof;
      c.beginPath(); c.arc(x,y-1,20,0,Math.PI*2); c.fill();
      c.fillStyle='#b9ca66';
      c.beginPath(); c.arc(x-5,y-8,10,0,Math.PI*2); c.fill();
    }
    path('M32 94V75Q50 50 68 75V94Z','#f0c491');
    path('M40 95V77Q50 65 60 77V95Z','#78404c');
    return;
  }
  if (id === 'kalos/snowbelle-gym') {
    path('M6 68L15 27L37 37L50 6L68 38L86 21L96 74L81 92H19Z',roof);
    path('M6 68L16 27L26 56L50 6L65 58L86 21L70 73L50 52L30 73Z','#e0f4ff');
    path('M21 93L50 53L79 93Z',ivory);
    path('M38 94V76H62V94Z','#32648b');
    return;
  }
  const station = id === 'kalos/lumiose-station', hotel = id === 'kalos/hotel-richissime';
  const museum = id === 'kalos/lumiose-museum', lab = id === 'kalos/sycamore-lab';
  const cafe = id === 'kalos/cafe-soleil' || id === 'kalos/lumiose-galette';
  path('M9 38L22 24H94V80L82 93H9Z','#b19c82');
  path('M9 38H82V93H9Z','#efd6a4');
  path(station ? 'M4 41Q15 1 55 6Q88 5 96 29L84 43Z'
    : 'M4 41L17 12L27 6H84L96 29L84 43Z',roof);
  path('M4 41H85L96 29V36L84 48H4Z',ivory);
  if (museum) {
    path('M7 46L46 22L85 46Z',ivory);
    path('M26 41L46 29L66 41Z','#b49c78');
  } else if (lab) {
    path('M28 38V29A19 19 0 0 1 66 29V38Z','#80c5cd');
    path('M47 11V37M31 24H63','transparent',ivory);
  } else if (hotel) {
    for (const x of [10,66]) path('M'+x+' 36V19l9 -15l9 15v17Z','#556383');
  } else if (station) {
    path('M36 27a11 11 0 1 0 22 0a11 11 0 1 0 -22 0',ivory);
    path('M47 19V27L53 29','transparent');
  }
  for (const x of [15,28,56,69]) {
    box(x,51,8,35,ink);
    box(x+1,53,4,30,'#80adc1');
    if (museum) box(x-4,49,5,40,ivory);
  }
  if (!museum) box(9,66,73,3,ivory);
  path('M40 94V77Q49 64 58 77V94Z',ink);
  box(45,77,8,15,'#d7b273');
  if (id === 'kalos/poke-ball-boutique' || id === 'kalos/aquacorde-ball-shop') {
    path('M31 30a16 16 0 1 0 32 0Z',ivory);
    path('M31 30a16 16 0 1 1 32 0Z','#db5845');
    path('M42 30a5 5 0 1 0 10 0a5 5 0 1 0 -10 0',ivory);
  }
  if (cafe || id === 'kalos/boutique-couture') for (let i=0;i<11;i++) box(8+i*7,62,7,11,i%2 ? ivory : roof);
}
