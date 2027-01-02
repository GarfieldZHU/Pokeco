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
  if (id==='kalos/hotel-z' || id==='kalos/quasartico') {
    const hotel = id==='kalos/hotel-z';
    path('M9 29L25 12H91V81L79 94H9Z',hotel?'#c0936c':'#477483');
    path('M9 29H79V94H9Z',hotel?'#f1c990':'#a9d4da');
    path('M4 30L17 10L32 4H85L96 20L81 30Z',hotel?'#684859':'#46647a');
    for (const y of [34,51,68]) {
      for (const x of [14,29,46,63]) {
        box(x,y,10,12,ink); box(x+1,y+1,8,9,hotel?'#ffdda1':'#5bafc1');
      }
      box(7,y+12,74,3,ivory);
    }
    path('M38 94V75H62V94Z',ink);
    path('M26 79L34 70H69L76 79Z',hotel?'#b4473e':'#39788f');
    if (hotel) path('M32 11H59V16L42 29H59V34H32V29L49 16H32Z','#ffdf86');
    else path('M48 2L63 17L48 32L33 17Z','#9df0df');
    return;
  }
  // Boulevard shops share a stone party wall and slate mansard. Keep the
  // storefront emblem at icon scale, add dormers and glazing only up close.
  const block = id.startsWith('kalos/block-');
  const press = id === 'kalos/looker-bureau' || id === 'kalos/lumiose-press', trial = id === 'kalos/battle-institute';
  const studio = id === 'kalos/pr-video-studio';
  const shop = id.startsWith('kalos/cafe-') || ['kalos/lysandre-cafe','kalos/shutterbug-cafe',
    'kalos/juice-shoppe','kalos/coiffure-clips','kalos/stone-emporium','kalos/loto-id',
    'kalos/restaurant-le-nah','kalos/friseur-furfrou','kalos/restaurant-le-wow','kalos/boutique-couture','kalos/lumiose-galette'].includes(id);
  if (block || shop || press || trial || studio) {
    const slate = block ? roof : trial ? '#436580' : press ? '#49566c' : '#59617b';
    path('M8 39L22 22H95V80L82 93H8Z','#bda283');
    path('M8 38H82V93H8Z','#f6dbac');
    path('M82 41L95 27V80L82 93Z','#b69579');
    if (level >= 64) {
      path('M67 21V5H77V20Z','#c3957a');
      box(65,4,14,4,ink);
      for (const y of [45,66]) path('M86 '+y+'l6 -6v13l-6 6Z','#477284');
    }
    path('M3 39L14 16L27 8H84L97 28L84 42Z',slate);
    path('M14 16L27 8H84L76 16Z','#96a1ad');
    path('M76 16L84 8L97 28L84 42Z','#394457');
    path('M3 39H84L97 28V34L84 45H3Z',ivory);
    for (const x of [14,62]) {
      path('M'+x+' 36V26l7 -7l7 7v10Z',ivory);
      box(x+4,27,6,8,'#45708a');
    }
    box(10,46,70,41,roof);
    for (const x of [14,33,52,67]) {
      box(x,46,10,15,ivory); box(x+1,47,8,12,ink);
      box(x+2,48,6,9,'#89b5be');
      if (level>=64) box(x+4,48,1,10,ivory);
    }
    box(8,60,74,4,ivory);
    for (const x of [14,61]) {
      box(x,68,17,22,ink); box(x+2,69,13,18,'#729ca9');
      if (level>=64) {
        path('M'+(x+2)+' 83l12 -13h-12Z','#aad4d6','transparent');
        box(x+8,70,1,17,ivory);
        box(x,85,17,3,'#efc784');
      }
    }
    box(38,67,21,27,ivory); box(40,69,17,25,ink);
    box(43,72,11,17,'#eeb974'); box(48,72,1,20,ink);
    if (shop) {
      for (let i=0;i<11;i++) {
        const x=7+7*i;
        path('M'+x+' 62h7v10q-3.5 5 -7 0Z',i%2 ? ivory : roof,ink,.7);
      }
    } else {
      path('M5 63H85L81 69H9Z',ivory);
      for (const x of [9,32,58,77]) box(x,69,4,24,ivory);
    }
    path('M31 39V23Q47 4 63 23V39Z',roof);
    if (block) {
      if (id.endsWith('1') || id.endsWith('3')) {
        path('M3 39L21 10H76L84 41Z',roof);
        for (const x of [15,39,63]) box(x,20,10,14,ivory);
      }
      return;
    }
    if (trial) {
      path('M4 44L47 8L87 44L74 41L47 20L16 43Z',ivory);
      path('M6 39H84V45H6Z',roof);
    } else if (press) {
      path('M7 25H87V43H7Z',ivory);
      for (const x of [10,20,65,75]) box(x,28,7,12,slate);
      path('M28 43V11H65V43Z',roof);
      box(25,8,43,6,ivory);
    } else if (studio) {
      path('M16 37Q44 -28 78 37Z','#978bb6');
      path('M39 9L47 2L56 9L47 16Z',ivory);
    } else if (id==='kalos/lysandre-cafe' || id==='kalos/cafe-ultimo' || id==='kalos/restaurant-le-wow') {
      path('M3 40L20 8L33 3H78L96 28L84 41Z',roof);
      path('M78 4L96 28L84 41L67 11Z','#35293d66','transparent');
      path('M6 37H83L95 25M20 10H67','transparent',ivory,2);
      path('M30 39Q45 -10 64 39Z',roof);
    } else if (id==='kalos/juice-shoppe' || id==='kalos/cafe-introversion') {
      path('M4 39L14 17H81L94 30L84 42Z',roof);
      for (const x of [15,66]) box(x,21,11,14,ivory);
    }
    if (studio || id==='kalos/shutterbug-cafe' || id==='kalos/cafe-action') {
      path('M36 23H57V36H36ZM57 28L63 24V36L57 32Z',ivory);
      path('M42 30a5 5 0 1 0 10 0a5 5 0 1 0 -10 0','#669ab7');
    } else if (trial || id==='kalos/stone-emporium' || id==='kalos/boutique-couture') {
      path('M47 15L59 25L47 38L35 25Z',ivory);
      path('M47 20L54 25L47 33L40 25Z',trial?'#e78247':'#63bec6');
    } else if (press || id==='kalos/loto-id') {
      path('M36 19H58V36H36Z',ivory);
      for (const y of [23,28,32]) box(39,y,15,2,ink);
    } else if (id==='kalos/juice-shoppe') {
      path('M39 20H55L51 36H42ZM47 23L51 14H57',ivory);
      box(43,25,8,7,'#e69335');
    } else if (id==='kalos/coiffure-clips') {
      path('M39 19L55 34M55 19L39 34','transparent',ivory,4);
    } else if (id==='kalos/lysandre-cafe') {
      path('M35 35L34 20L44 28L48 14L52 28L60 20L59 35Z','#ffbb58');
    } else {
      path('M53 23Q66 21 56 31H52M36 23H55Q55 37 46 36Q36 36 36 23Z',ivory);
    }
    return;
  }
  const station = id === 'kalos/lumiose-station', hotel = id === 'kalos/hotel-richissime';
  const museum = id === 'kalos/lumiose-museum', lab = id === 'kalos/sycamore-lab';
  path('M9 38L22 24H94V80L82 93H9Z','#b19c82');
  path('M9 38H82V93H9Z','#efd6a4');
  path(station ? 'M4 41Q15 1 55 6Q88 5 96 29L84 43Z'
    : 'M4 41L17 12L27 6H84L96 29L84 43Z',roof);
  path('M4 41H85L96 29V36L84 48H4Z',ivory);
  path('M82 9L96 29L84 43L74 16Z','#24344765','transparent');
  if (level >= 64 && !station) {
    path('M17 12L27 6H84L74 13Z','#ffffff55','transparent');
    for (const x of [16,67]) {
      path('M'+x+' 36V25l6 -7l6 7v11Z',ivory);
      box(x+3,26,6,9,'#497087');
    }
  }
  if (museum) {
    path('M7 46L46 22L85 46Z',ivory);
    path('M26 41L46 29L66 41Z','#b49c78');
  } else if (lab) {
    path('M28 38V29A19 19 0 0 1 66 29V38Z','#80c5cd');
    path('M47 11V37M31 24H63','transparent',ivory);
  } else if (hotel) {
    path('M26 41V20L47 7L67 20V41Z','#8097ad');
    path('M37 39V24Q47 11 57 24V39Z',ivory);
    box(42,24,10,15,ink);
    for (const x of [10,66]) path('M'+x+' 36V19l9 -15l9 15v17Z','#556383');
  } else if (station) {
    path('M36 27a11 11 0 1 0 22 0a11 11 0 1 0 -22 0',ivory);
    path('M47 19V27L53 29','transparent');
  }
  for (const x of [15,28,56,69]) {
    box(x,51,8,35,ink);
    box(x+1,53,4,30,'#80adc1');
    if (level>=64) for (const y of [58,74,80]) box(x,y,8,1,ivory);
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
}
