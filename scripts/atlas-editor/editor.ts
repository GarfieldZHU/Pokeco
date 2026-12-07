import { applyGeometryEdit, cellCoordinate, mapCoordinate, type EditorRelease, type GeometryEdit, type ScenePatch } from './model.js';
import type { Point } from '../../typescript/atlas-types.js';

type Coordinate = [number, number];
type Geometry = { getCoordinates(): Coordinate[] | Coordinate[][] };
type Feature = { getGeometry(): Geometry };
type Source = { clear(): void; addFeatures(features: Feature[]): void; getFeatures(): Feature[] };
type Interaction = { setActive(value: boolean): void; on(type: string, callback: (event: { feature: Feature }) => void): void };
type View = { fit(extent: number[], options: { padding: number[] }): void };
type MapWidget = { addInteraction(interaction: Interaction): void; removeInteraction(interaction: Interaction): void; setView(view: View): void };
type Constructor<T> = new (options: Record<string, unknown>) => T;
declare const ol: {
  Map: Constructor<MapWidget>; View: Constructor<View>; Feature: Constructor<Feature>;
  geom: { Polygon: new (rings: Coordinate[][]) => Geometry; LineString: new (points: Coordinate[]) => Geometry; Point: new (point: Coordinate) => Geometry };
  layer: { Vector: Constructor<unknown> }; source: { Vector: Constructor<Source> }; proj: { Projection: Constructor<unknown> };
  interaction: { Draw: Constructor<Interaction>; Modify: Constructor<Interaction>; Snap: Constructor<Interaction> };
};

const select = <T extends HTMLElement>(id: string) => document.getElementById(id)! as T;
const sceneChooser = select<HTMLSelectElement>('scene');
const geometryChooser = select<HTMLSelectElement>('geometry');
const coordinates = select<HTMLTextAreaElement>('cells');
const help = select('coordinate-help');
const status = select('status');
const drawButton = select<HTMLButtonElement>('draw');
const exportButton = select<HTMLButtonElement>('export');
const base = await fetch('./atlas.json').then(response => response.json() as Promise<EditorRelease>);
const overlays = new ol.source.Vector({});
const selection = new ol.source.Vector({});
const landmarks = new ol.source.Vector({});
const map = new ol.Map({ target: 'map', layers: [
  new ol.layer.Vector({ source: overlays, style: { 'fill-color': '#639a9570', 'stroke-color': '#9bd5cd', 'stroke-width': 2 } }),
  new ol.layer.Vector({ source: selection, style: { 'fill-color': '#cda76166', 'stroke-color': '#ffe194', 'stroke-width': 3 } }),
  new ol.layer.Vector({ source: landmarks, style: { 'circle-radius': 3, 'circle-fill-color': '#f2eee0' } }),
] });
const snap = new ol.interaction.Snap({ source: overlays });
snap.on('snap', () => { select('snap').textContent = 'Snapped to reference geometry.'; });
snap.on('unsnap', () => { select('snap').textContent = ''; });
const modify = new ol.interaction.Modify({ source: selection, pixelTolerance: 12 });
map.addInteraction(modify);
map.addInteraction(snap);
let draw: Interaction | undefined;
let sceneNumber = 0;
let current = base.scenes[0].scene;
const drafts = new Map(base.scenes.map(({ scene }) => [scene.id, new Map<string, GeometryEdit>()]));
let changes = drafts.get(current.id)!;

function chosen(): GeometryEdit {
  const [kind, raw] = geometryChooser.value.split('/');
  const ordinal = Number(raw);
  return kind === 'terrain' ? { kind, ordinal, points: current.layers[ordinal].polygon }
    : { kind: 'route', ordinal, points: current.routes[ordinal].points };
}

function paint(edit: GeometryEdit): Feature {
  const points = edit.points.map(point => mapCoordinate(point, edit.kind));
  const geometry = edit.kind === 'terrain' ? new ol.geom.Polygon([[...points, points[0]]]) : new ol.geom.LineString(points);
  return new ol.Feature({ geometry });
}

function sync(): void {
  const edit = chosen();
  overlays.clear();
  overlays.addFeatures([
    ...current.layers.flatMap(({ polygon }, ordinal) => geometryChooser.value === 'terrain/' + ordinal ? []
      : [paint({ kind: 'terrain', ordinal, points: polygon })]),
    ...current.routes.flatMap(({ points }, ordinal) => geometryChooser.value === 'route/' + ordinal ? []
      : [paint({ kind: 'route', ordinal, points })]),
  ]);
  selection.clear();
  selection.addFeatures([paint(edit)]);
  coordinates.value = '[\n' + edit.points.map(point => '  ' + JSON.stringify(point)).join(',\n') + '\n]';
  help.textContent = edit.kind === 'route' ? 'Use integer cell centers. Keep both end cells and use horizontal or vertical segments.'
    : 'Use integer cell boundaries. Submit an open ring of three or more vertices.';
  exportButton.disabled = changes.size === 0;
}

function useScene(): void {
  stopDraw();
  const { scene, view } = base.scenes[sceneNumber];
  changes = drafts.get(scene.id)!;
  current = [...changes.values()].reduce(applyGeometryEdit, scene);
  const [width, height] = scene.size;
  const extent = [0, -height, width, 0];
  const projection = new ol.proj.Projection({ code: 'POKECO_CELLS', units: 'pixels', extent });
  const camera = new ol.View({ projection, center: [width / 2, -height / 2], resolution: 1, enableRotation: false });
  map.setView(camera);
  camera.fit(extent, { padding: [16, 16, 16, 16] });
  const registration = view.coordinates;
  select('projection').textContent = registration ? `Schematic geometry · Registered to ${registration.sheetId} · ${registration.cell} world units per cell`
    : 'Schematic geometry · Independent scene cells';
  select('sources').replaceChildren(...scene.sources.map(url => {
    const li = document.createElement('li');
    const link = document.createElement('a');
    link.href = url;
    link.textContent = new URL(url).hostname + new URL(url).pathname.replaceAll('_', ' ');
    li.append(link);
    return li;
  }));
  geometryChooser.replaceChildren(
    ...scene.layers.map(({ terrain }, index) => new Option(terrain + ' ring ' + (index + 1), 'terrain/' + index)),
    ...scene.routes.map(({ kind }, index) => new Option(kind + ' way ' + (index + 1), 'route/' + index)),
  );
  landmarks.clear();
  landmarks.addFeatures(scene.places.map(({ cell }) => new ol.Feature({ geometry: new ol.geom.Point(mapCoordinate(cell, 'route')) })));
  status.textContent = '';
  sync();
}

function save(points: readonly Point[]): boolean {
  const edit = { ...chosen(), points };
  try {
    current = applyGeometryEdit(current, edit);
    changes.set(geometryChooser.value, edit);
    status.textContent = 'Geometry applied.';
    return true;
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : 'Invalid geometry.';
    return false;
  }
}

function saveMap(feature: Feature): void {
  const { kind } = chosen();
  const raw = feature.getGeometry().getCoordinates();
  const coordinates = kind === 'route' ? raw as Coordinate[] : (raw as Coordinate[][])[0].slice(0, -1);
  save(coordinates.map(point => cellCoordinate(point, kind)));
  sync();
}

function stopDraw(): void {
  if (!draw) return;
  map.removeInteraction(draw);
  draw = undefined;
  modify.setActive(true);
  drawButton.textContent = 'Draw replacement';
}

modify.on('modifyend', () => {
  // Modify uses the single feature currently in the selected vector source.
  const [feature] = selection.getFeatures();
  saveMap(feature);
});
drawButton.onclick = () => {
  if (draw) { stopDraw(); return; }
  modify.setActive(false);
  draw = new ol.interaction.Draw({ type: chosen().kind === 'terrain' ? 'Polygon' : 'LineString' });
  draw.on('drawend', ({ feature }) => {
    queueMicrotask(() => { stopDraw(); saveMap(feature); });
  });
  map.removeInteraction(snap);
  map.addInteraction(draw);
  map.addInteraction(snap);
  drawButton.textContent = 'Cancel drawing';
  status.textContent = 'Click to add vertices. Double-click to finish. Press Escape to cancel.';
};
document.addEventListener('keydown', event => { if (event.key === 'Escape') stopDraw(); });
select<HTMLButtonElement>('apply').onclick = () => {
  try {
    const points: Point[] = JSON.parse(coordinates.value);
    if (save(points)) sync();
  } catch { status.textContent = 'Enter a JSON array of coordinates.'; }
};
select<HTMLButtonElement>('clear').onclick = () => { changes.clear(); useScene(); };
exportButton.onclick = () => {
  const { view } = base.scenes[sceneNumber];
  const patch: ScenePatch = { release: base.release, sceneId: current.id, coordinates: view.coordinates ?? null, edits: [...changes.values()] };
  const download = document.createElement('a');
  download.download = current.id + '-patch.json';
  const url = URL.createObjectURL(new Blob([JSON.stringify(patch, null, 2) + '\n'], { type: 'application/json' }));
  download.href = url;
  download.click();
  setTimeout(() => URL.revokeObjectURL(url), 1_000);
};
sceneChooser.replaceChildren(...base.scenes.map(({ scene }, index) => new Option(scene.en, String(index))));
sceneChooser.onchange = () => {
  sceneNumber = Number(sceneChooser.value);
  useScene();
};
geometryChooser.onchange = () => { stopDraw(); sync(); };
select('release').textContent = `Release ${base.release.commit ?? base.release.assets.slice(7)}`;
useScene();
