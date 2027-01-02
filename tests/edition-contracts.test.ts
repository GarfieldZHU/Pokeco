import { districtLots } from '../typescript/lumiose-districts.ts';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { moorDepth, moorPools } from '../typescript/icirrus.ts';
import type { Point } from '../typescript/atlas-types.ts';
import { BuildingRegistry } from '../typescript/building-controls.ts';
import { lightStrength } from '../typescript/map-lighting.ts';
import { distanceToLineSquared, roundRoute } from '../typescript/map-lines.ts';
import { townBuildingOpacity, townStreetWidth, type TownExterior } from '../typescript/town-buildings.ts';
import { localTimePeriod } from '../typescript/time-of-day.ts';
import { inside, landMode, streetAccess } from '../typescript/road-model.ts';

const read = <T>(name: string): T => JSON.parse(readFileSync(new URL('../data/world/' + name + '.json', import.meta.url), 'utf8'));
const inventory = read<{sources: Record<string,string>; towns: TownExterior[]}>('town-buildings');
const sheets = read<Record<string, unknown>>('world-sheets');
type Edition = {
  nodes: {id: string; layer?: string}[]; regions: string[]; places: {id: string; kind: string}[];
  ways: {feature: string; paths: {nodes: string[]; mode: string}[]}[];
};
type Layout = {size: Point; nodes: Record<string,Point>; layers: {terrain: string; polygon: Point[]}[]};
// Lower bounds, not snapshots. Add newly promoted regions here without
// changing the tests or the shared Johto/Kanto sheet model.
const promoted: Record<string, [settlements: number, roofs: number, landmark: string]> = {
  kalos: [16, 54, 'prism-tower'],
  unova: [15, 39, 'nuvema-juniper'],
  johto: [10, 76, 'bell-tower'], kanto: [10, 68, 'oak-lab'],
  hoenn: [16, 90, 'mauville-gym'], sinnoh: [17, 89, 'sunyshore-lighthouse'],
};
for (const sheetId of Object.keys(sheets)) {
  const edition = read<Edition>('editions/' + sheetId);
  const layout = read<Layout>('regional-layouts/' + sheetId);
  test(sheetId + ' terrain stays within cell boundaries and preserves nonzero area', () => {
    for (const {terrain, polygon} of layout.layers) {
      let twiceArea = 0;
      for (const [i, point] of polygon.entries()) {
        const previous = polygon.at(i - 1)!;
        assert.ok(point.every((n, axis) => Number.isInteger(n) && n >= 0 && n <= layout.size[axis]), terrain);
        twiceArea += previous[0]*point[1] - previous[1]*point[0];
      }
      assert.notEqual(twiceArea, 0, terrain);
    }
  });
  for (const region of edition.regions) {
    const local = (id: string) => id.startsWith(region + '/');
    const towns = inventory.towns.filter(t => t.sheetId === sheetId && local(t.townId));
    const settlements = edition.places.filter(p => local(p.id) && p.kind === 'settlement');
    test(region + ' routes have registered centers and a traversable surface', () => {
      const paths = edition.ways.filter(w => local(w.feature)).flatMap(w => w.paths);
      assert.ok(paths.some(p => landMode(p.mode)));
      for (const {nodes} of paths) {
        assert.ok(nodes.length >= 2);
        for (const id of nodes) {
          const node = edition.nodes.find(n => n.id === id);
          assert.ok(node, id);
          if (node.layer === "underwater" || node.layer === "interior") continue;
          assert.ok(layout.nodes[id]?.every((n,i) => Number.isInteger(n) && n >= 0 && n < layout.size[i]), id);
        }
      }
    });
    if (!promoted[region] && !towns.length) continue;
    test(region + ' exterior inventory covers each settlement with sourced, localized facades', () => {
      const [count, roofs, landmark] = promoted[region] ?? [0, 0, ''];
      assert.ok(settlements.length >= count);
      for (const {id} of settlements) {
        // #181 Both version-specific towns occupy one cell. Do not stack roofs.
        const deferred = id === 'unova/black-city' || id === 'unova/white-forest';
        assert.equal(towns.filter(t => t.townId === id).length, deferred ? 0 : 1, id);
      }
      const ids = new Set<string>();
      for (const town of towns) {
        assert.ok(town.buildings.length);
        for (const building of town.buildings) {
          assert.ok(!ids.has(building.id) && local(building.id), building.id);
          ids.add(building.id);
          assert.ok(inventory.sources[building.source]?.startsWith('https://'), building.id);
          for (const lang of ['en','zh','ja'] as const) assert.ok(building.names[lang]?.trim(), building.id);
          assert.ok(building.size.every(n => Number.isFinite(n) && n > 0));
          const anchor = layout.nodes[building.id];
          if (anchor) assert.deepEqual(building.center.map((v,i) => v + layout.nodes[town.townId][i]), anchor, building.id);
        }
      }
      assert.ok(ids.size >= roofs);
      if (landmark) assert.ok(ids.has(region + '/' + landmark));
    });
    test(region + ' category isolation, per-building lights and reset preserve anchors', () => {
      const registry = new BuildingRegistry([{id:sheetId, size:layout.size}], towns.map(t => ({
        ...t, center: [layout.nodes[t.townId][0] + .5, layout.nodes[t.townId][1] + .5] as Point,
      })));
      const before = registry.listBuildings(sheetId);
      const key = {sheetId, ref:before[0].ref};
      registry.updateBuildings([{op:'patch', key, changes:{style:{lights:[{at:[.2,.8]}]}}}]);
      assert.deepEqual(registry.listBuildings(sheetId)[0].style?.lights, [{at:[.2,.8]}]);
      const category = before[0].category;
      registry.setCategoryVisibility('world', category, false);
      assert.ok(!registry.visibleBuildings(sheetId,'world').some(b => b.category === category));
      assert.equal(registry.visibleBuildings(sheetId,'region:' + sheetId).length, before.length);
      registry.updateBuildings([{op:'patch',key,changes:{style:{lights:null}}}]);
      assert.equal(registry.listBuildings(sheetId)[0].style?.lights, null);
      registry.updateBuildings([{op:'reset', key}]);
      assert.deepEqual(registry.listBuildings(sheetId), before);
    });
  }
}
test('lighting transitions never change the LOD fade thresholds', () => {
  const fade = Array.from({length: 81}, (_,i) => townBuildingOpacity(6 + i/20));
  for (const [hour, power] of [[4,0],[10,0],[17,.56],[20,1],[0,1]]) {
    const values = fade.map(alpha => alpha * lightStrength(localTimePeriod(new Date(2026,0,1,hour))));
    assert.equal(values[0],0);
    assert.equal(values.at(-1),power);
    assert.ok(values.every((n,i) => !i || n >= values[i-1]));
  }
});

for (const town of inventory.towns.filter(t => t.sheetId === 'black-white' || t.sheetId === 'x-y')) {
  test(town.townId + ' connects every door to a street', () => {
    for (const {id, center, size} of town.buildings) {
      const door: Point = [center[0], center[1] + size[1] / 2];
      const access = streetAccess(town, id, door);
      assert.notEqual(access.kind, 'unverified', id);
      assert.deepEqual(access.path.at(-1), door, id);
    }
  });
}

// A settlement over open water needs an explicit landing or a floating layout.
// Read the topmost layer in the same cell-centre convention as the renderer.
const waterTowns = new Map([
  ['hoenn/sootopolis-city', 'lagoon'], ['hoenn/pacifidlog-town', 'shallows'],
]);
for (const sheetId of Object.keys(sheets)) {
  test(sheetId + ' settlement anchors have a supporting surface', () => {
    const edition = read<Edition>('editions/' + sheetId);
    const layout = read<Layout>('regional-layouts/' + sheetId);
    const surface = (x: number, y: number) =>
      layout.layers.findLast(l => inside([x + .5, y + .5], l.polygon))?.terrain ?? 'ocean';
    for (const {id} of edition.places.filter(p => p.kind === 'settlement')) {
      const terrain = surface(...layout.nodes[id]);
      if (waterTowns.has(id)) assert.equal(terrain, waterTowns.get(id), id);
      else assert.ok(!['lake','water','lagoon','shallows','deep_sea','ocean','waterfall'].includes(terrain), id);
    }
    if (sheetId !== 'x-y') return;
    const [x,y] = layout.nodes['kalos/anistar-city'];
    assert.equal(surface(x,y), 'city');
    for (let west = x; west >= x - 10; west--) assert.equal(surface(west,y),'city');
    for (let south = y; south <= y + 12; south++) assert.equal(surface(x + 1,south),'city');
    assert.equal(surface(x,y - 14),'city');
    for (const [dx,dy] of [[-7,-9],[6,-10],[13,0],[7,8]]) assert.equal(surface(x+dx,y+dy),'lake');
  });
}

test('Platinum businesses and homes retain their documented neighbourhoods (#210)', () => {
  const sites = new Map(inventory.towns.flatMap(t => t.buildings.map(b => [b.id, b.center] as const)));
  const at = (id: string) => sites.get('sinnoh/' + id)!;
  const mart = at('sandgem-mart');
  for (const name of ['lab','assistant','center']) {
    const [x,y] = at('sandgem-'+name);
    assert.ok(mart[0] > x && mart[1] < y);
  }
  const seals = at('solaceon-seals');
  assert.ok(['daycare','center','mart','news'].every(n => seals[0] > at('solaceon-'+n)[0]));
  const [x,y] = at('hearthome-center'), [u,v] = at('hearthome-bebe');
  assert.ok(y === v && Math.abs(x-u) <= 5);
});

test('Black/White service buildings share town access and preserve local relationships (#211)', () => {
  for (const city of ['nimbasa','icirrus','opelucid','mistralton']) {
    const prefix = 'unova/'+city+'-';
    const town = inventory.towns.find(t => t.townId === prefix+'city')!;
    const site = (name: string) => town.buildings.find(b => b.id === prefix+name)!;
    const center = site('center');
    assert.equal(center.kind,'center');
    assert.equal(town.buildings.filter(b => b.kind === 'center').length,1);
    const [x,y] = center.center;
    assert.ok(streetAccess(town,center.id,[x,y+center.size[1]/2]).path.length);
    if (city === 'opelucid') assert.ok(site('drayden').center[0] < x && site('drayden').center[1] < y);
    if (city === 'mistralton') assert.ok(site('move-house').center[0] > x && site('gym').center[1] < y);
  }
});

test('Platinum homes respect the museum, Mart and west-bank pier (#157)', () => {
  const sites = new Map(inventory.towns.flatMap(t => t.buildings.map(b => [b.id, b.center] as const)));
  const at = (id: string) => sites.get('sinnoh/' + id)!;
  const [east,south] = at('oreburgh-east-house');
  const [museumX,museumY] = at('oreburgh-museum');
  assert.ok(east > museumX && south > museumY && east > at('oreburgh-center')[0]);
  const [west,row] = at('oreburgh-mart-west-house');
  const [shopX,shopY] = at('oreburgh-mart');
  assert.ok(west < shopX && row === shopY);
  const [homeX,homeY] = at('canalave-sailor-house');
  const [gymX,gymY] = at('canalave-gym');
  assert.ok(homeX > gymX && homeX < at('canalave-mart')[0] && homeY > gymY);
});

test('the sailor spur reaches the rendered pier bend after corner rounding', () => {
  const city = inventory.towns.find(t => t.townId === 'sinnoh/canalave-city')!;
  const layout = read<Layout & {overrides:{feature:string;from:string;via:Point[];to:string}[]}>('regional-layouts/platinum');
  const port = layout.overrides.find(r => r.feature === 'sinnoh/canalave-port')!;
  const origin = layout.nodes[city.townId];
  const style = read<{maps: Record<string,{route:number}>}>('terrain-style');
  const line = roundRoute([layout.nodes[port.from],...port.via,layout.nodes[port.to]],style.maps['sheet:platinum'].route);
  const house = city.buildings.find(b => b.id === 'sinnoh/canalave-sailor-house')!;
  const [x,y] = house.center;
  const door = city.paths.find(p => p[0][0] === x && p[0][1] === y+house.size[1]/2)!;
  const next = (p: Point) => city.paths.find(path => path[0][0] === p[0] && path[0][1] === p[1])!.at(-1)!;
  const [u,v] = next(next(door.at(-1)!));
  const point: Point = [origin[0]+u,origin[1]+v];
  assert.ok(line.slice(1).some((end,i) => distanceToLineSquared(point,line[i],end) <= (townStreetWidth/2)**2));
});

test('X/Y Centrico Plaza keeps the tower entrance, three clinics and the boulevard order', () => {
  const town = inventory.towns.find(t => t.townId === 'kalos/lumiose-city')!;
  const facade = (id: string) => town.buildings.find(b => b.id === 'kalos/' + id)!;
  const tower = facade('prism-tower');
  assert.equal(tower.kind, 'gym');
  assert.deepEqual([tower.center[0], tower.center[1] + tower.size[1]/2], [0,0]);
  assert.equal(town.buildings.filter(b => b.kind === 'center').length, 3);
  assert.ok(facade('lumiose-museum').center[0] < facade('hotel-richissime').center[0]);
  assert.ok(facade('sycamore-lab').center[0] > facade('pr-video-studio').center[0]);
  assert.ok(facade('poke-ball-boutique').center[0] < 0);
  const aquacorde = inventory.towns.find(t => t.townId === 'kalos/aquacorde-town')!;
  assert.ok(!aquacorde.buildings.some(b => b.kind === 'center'));
  assert.ok(aquacorde.buildings.find(b => b.kind === 'shop')!.center[0] < 0);
});

test('Lumiose shops have walkable doors, distinct plots and a clear central plaza', () => {
  const town = inventory.towns.find(t => t.townId === 'kalos/lumiose-city')!;
  assert.ok(town.buildings.length >= 36);
  for (const [i, building] of town.buildings.entries()) {
    const { id, center: [x,y], size: [w,h] } = building;
    assert.equal(streetAccess(town,id,[x,y+h/2]).kind, 'street', id);
    if (id !== 'kalos/prism-tower') {
      const nearest = Math.hypot(Math.max(0,Math.abs(x)-w/2),Math.max(0,Math.abs(y+3)-h/2));
      assert.ok(nearest >= 5.35, id);
    }
    for (const other of town.buildings.slice(i+1)) {
      const [a,b] = other.center, [u,v] = other.size;
      assert.ok(Math.abs(a-x) >= (w+u)/2+.25 || Math.abs(b-y) >= (h+v)/2+.25, id+' / '+other.id);
    }
  }
});

test('BW seasonal pools remain on the Moor, clear of Route 8 and its north fork (#172)', () => {
  const layout = read<Layout>('regional-layouts/black-white');
  const marsh = layout.layers.find(l=>l.terrain==='marsh')!.polygon;
  const [x,y] = layout.nodes['unova/r8-moor'];
  // Route 8 elbows at the midpoint of each leg, with a separate northern spur.
  const [west,south] = layout.nodes['unova/icirrus-city'];
  const [east,north] = layout.nodes['unova/tubeline-west'];
  const left = Math.floor((west+x)/2), right = Math.floor((east+x)/2);
  const road: Point[] = [[west,south],[left,south],[left,y],[right,y],[right,north],[east,north]];
  const lines: Point[][] = [...road.slice(1).map((b,i)=>[road[i],b]),[[x,y],layout.nodes['unova/moor-of-icirrus']]];
  for (const [a,b,w,h] of moorPools) {
    assert.ok(moorDepth(a,b)>0);
    for (let u=a-2*w;u<=a+2*w;u+=.5) for (let v=b-2*h;v<=b+2*h;v+=.5) {
      if (moorDepth(u,v)<-.45) continue;
      assert.ok(inside([u,v],marsh));
      for (const [start,end] of lines)
        assert.ok(distanceToLineSquared([u-.5,v-.5],start,end)>1, 'Ice near '+[u,v]);
    }
  }
});

test('Platinum and BW reviewed plots clear mountain toes, including all four corners (#210 #211)', () => {
  for (const id of ['sinnoh/sandgem-town','sinnoh/solaceon-town','sinnoh/hearthome-city',
    'unova/nimbasa-city','unova/icirrus-city','unova/opelucid-city','unova/mistralton-city']) {
    const town = inventory.towns.find(t => t.townId===id)!;
    const layout = read<Layout>('regional-layouts/'+town.sheetId);
    const [u,v] = layout.nodes[id];
    for (const {id,center:[a,b],size:[w,h]} of town.buildings) {
      for (const x of [-w/2,0,w/2]) for (const y of [-h/2,0,h/2]) {
        const point:Point = [u+.5+a+x,v+.5+b+y];
        assert.equal(layout.layers.findLast(l=>inside(point,l.polygon))?.terrain,'land',id);
      }
    }
  }
});


test('Z-A lots stay inside the boulevard, separate and aligned to district anchors', () => {
  const scenes = read<{id:string; size:Point; places:{location:string; cell:Point}[]}[]>('scenes');
  const {places,size} = scenes.find(scene=>scene.id==='za-lumiose-districts')!;
  const {locations} = read<{regions:{id:string; locations:{id:string;point:Point}[]}[]}>('atlas')
    .regions.find(r=>r.id==='lumiose')!;
  for (const id of ['hotel-z','bleu-6-roof']) {
    const {point} = locations.find(p=>p.id===id)!;
    assert.deepEqual(point.map((x,i)=>Math.round(x*size[i])),places.find(p=>p.location==='lumiose/'+id)!.cell);
  }
  for (const [i,[x,y,w,h,id]] of districtLots.entries()) {
    const key = id+' '+x+','+y;
    assert.ok(Math.hypot(Math.abs(x-79)+w/2, Math.abs(y-h/2-58)+h/2)<53-1.95, key);
    for (const [a,b,u,v,other] of districtLots.slice(i+1)) {
      assert.ok(Math.abs(a-x)>=(w+u)/2+.14 || y<=b-v-.14 || b<=y-h-.14, key+' / '+other);
    }
  }
  for (const [place,id] of [['rouge-8','hotel-richissime'],['hotel-z','hotel-z'],
    ['centrico-plaza','prism-tower'],['gare-de-lumiose','gare'],['bleu-6-roof','block-2']]) {
    const [u,v] = places.find(p=>p.location==='lumiose/'+place)!.cell;
    assert.ok(districtLots.some(([x,y,w,h,asset]) => asset===id && Math.abs(u-x)<=w/2 &&
      v>=y-h && v<=y+1.5), place);
  }
});
