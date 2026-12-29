import { EditorWasmEngine } from '../../typescript/editor-wasm.ts';
import {
  BUILTIN_BUILDING_TYPES,
  ROUTE_MODES,
  type BuildingOverride,
  type BuildingTypeDef,
  type EditorBuilding,
  type MapOverrideV1,
  type PlaceOverride,
  type RouteOverride,
} from '../../typescript/map-override.ts';
import type { Point } from '../../typescript/atlas-types.js';
import type { Mode, RegionalSheet } from '../../typescript/regional.js';
import type { TownExterior } from '../../typescript/town-buildings.js';

type Tool = 'select' | 'place' | 'route' | 'building';
type Selection =
  | { kind: 'place'; id: string }
  | { kind: 'route'; index: number; vertex?: number }
  | { kind: 'building'; id: string }
  | null;

const TERRAIN_COLORS: Record<string, string> = {
  ocean: '#1a3a4c', deep_sea: '#152e45', shallows: '#2f7c82', water: '#2b6778',
  lake: '#2b6d82', lagoon: '#3b8896', land: '#6e8c5b', forest: '#426b48',
  city: '#8a8d72', sand: '#b8a675', foothill: '#7b7c54', marsh: '#58785c',
  waterfall: '#68cbd4', basin: '#546b5c', cliff: '#6b5b49', mountain: '#7a6c59', snow: '#b5c8cc', volcanic: '#825243',
};
const ROUTE_COLORS: Record<Mode, string> = {
  walk: '#e8c47a', surf: '#5ed2d0', cave: '#9c8ca8', rail: '#79a8e6', ferry: '#6ec4e8',
  trail: '#e08e5a', bike: '#e67c7c', cable_car: '#c09be6', portal: '#e68ad8',
};

const byId = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const canvas = byId<HTMLCanvasElement>('editor-canvas');
const ctx = canvas.getContext('2d')!;
const sheetSelect = byId<HTMLSelectElement>('sheet-select');
const collisionToggle = byId<HTMLInputElement>('collision-toggle');
const buildingTypeSelect = byId<HTMLSelectElement>('building-type-select');
const cursorInfo = byId('cursor-info');
const collisionInfo = byId('collision-info');
const statusInfo = byId('status-info');
const selectionBody = byId('selection-body');
const overrideSummary = byId('override-summary');
const btnUndo = byId<HTMLButtonElement>('btn-undo');
const btnRedo = byId<HTMLButtonElement>('btn-redo');

let engine!: EditorWasmEngine;
let currentSheetId = '';
let rawSheet!: RegionalSheet;
let rawTowns: TownExterior[] = [];
let sheet!: RegionalSheet;
let buildings: EditorBuilding[] = [];
let buildingTypes: BuildingTypeDef[] = [...BUILTIN_BUILDING_TYPES];
let override!: MapOverrideV1;
let undoStack: MapOverrideV1[] = [];
let redoStack: MapOverrideV1[] = [];

let tool: Tool = 'select';
let selection: Selection = null;
let hoverCell: Point | null = null;
let draftRoute: Point[] = [];
let dragging: { kind: 'pan' | 'place' | 'vertex' | 'building'; startX: number; startY: number; origCam?: Point } | null = null;
let camX = 0, camY = 0, zoom = 2.5;

const screenToCell = (sx: number, sy: number): Point => [(sx - camX) / zoom, (sy - camY) / zoom];
const cellToScreen = (cx: number, cy: number): Point => [camX + cx * zoom, camY + cy * zoom];

function emptyOverride(sheetId: string): MapOverrideV1 {
  return { schemaVersion: 1, sheetId, buildingTypes: [], places: [], routes: [], buildings: [] };
}

function pushUndo(): void {
  undoStack.push(structuredClone(override));
  if (undoStack.length > 60) undoStack.shift();
  redoStack = [];
  btnUndo.disabled = undoStack.length === 0;
  btnRedo.disabled = true;
}

function recompute(): void {
  const applied = engine.applyOverride(override);
  sheet = applied.sheet;
  buildings = applied.buildings;
  buildingTypes = applied.buildingTypes;
  syncBuildingTypes();
  syncSummary();
  renderInspector();
  draw();
}

function syncBuildingTypes(): void {
  const prev = buildingTypeSelect.value;
  buildingTypeSelect.replaceChildren(
    ...buildingTypes.map(t => new Option(`${t.names.zh} (${t.id})`, t.id)),
  );
  if (buildingTypes.some(t => t.id === prev)) buildingTypeSelect.value = prev;
}

function syncSummary(): void {
  const p = override.places?.length ?? 0;
  const r = override.routes?.length ?? 0;
  const b = override.buildings?.length ?? 0;
  const t = override.buildingTypes?.length ?? 0;
  overrideSummary.textContent = (p + r + b + t) === 0
    ? '尚无增量改动（完全使用原始数据）。'
    : `增量记录：地点 ${p} · 线路 ${r} · 建筑 ${b} · 自定义建筑类型 ${t}`;
}

function upsertPlacePatch(patch: PlaceOverride): void {
  const list = [...(override.places ?? []).filter(item => item.id !== patch.id), patch];
  override = { ...override, places: list };
}

function upsertRoutePatch(patch: RouteOverride): void {
  const list = [...(override.routes ?? []).filter(item => !(item.id === patch.id && item.segmentIndex === patch.segmentIndex)), patch];
  override = { ...override, routes: list };
}

function upsertBuildingPatch(patch: BuildingOverride): void {
  const list = [...(override.buildings ?? []).filter(item => item.id !== patch.id), patch];
  override = { ...override, buildings: list };
}

function selectedBuildingType(): BuildingTypeDef {
  return buildingTypes.find(t => t.id === buildingTypeSelect.value) ?? buildingTypes[0];
}

function draw(): void {
  const dpr = window.devicePixelRatio || 1;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.fillStyle = '#0f2532';
  ctx.fillRect(0, 0, w, h);
  if (!sheet) { ctx.restore(); return; }

  ctx.translate(camX, camY);
  ctx.scale(zoom, zoom);

  // 1. Vector terrain layers
  for (const layer of sheet.layers) {
    if (layer.polygon.length < 3) continue;
    ctx.beginPath();
    ctx.moveTo(layer.polygon[0][0], layer.polygon[0][1]);
    for (let i = 1; i < layer.polygon.length; i++) ctx.lineTo(layer.polygon[i][0], layer.polygon[i][1]);
    ctx.closePath();
    ctx.fillStyle = TERRAIN_COLORS[layer.terrain] ?? '#607860';
    ctx.fill();
  }

  // 2. Cell grid at zoomed-in scale
  if (zoom >= 6) {
    ctx.strokeStyle = 'rgba(255,255,255,0.09)';
    ctx.lineWidth = 1 / zoom;
    const minX = Math.max(0, Math.floor(-camX / zoom));
    const maxX = Math.min(sheet.size[0], Math.ceil((w - camX) / zoom));
    const minY = Math.max(0, Math.floor(-camY / zoom));
    const maxY = Math.min(sheet.size[1], Math.ceil((h - camY) / zoom));
    ctx.beginPath();
    for (let x = minX; x <= maxX; x++) { ctx.moveTo(x, minY); ctx.lineTo(x, maxY); }
    for (let y = minY; y <= maxY; y++) { ctx.moveTo(minX, y); ctx.lineTo(maxX, y); }
    ctx.stroke();
  }

  // 3. Routes
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [index, seg] of sheet.segments.entries()) {
    if (seg.points.length < 2) continue;
    const isSel = selection?.kind === 'route' && selection.index === index;
    ctx.beginPath();
    ctx.moveTo(seg.points[0][0] + 0.5, seg.points[0][1] + 0.5);
    for (let i = 1; i < seg.points.length; i++) ctx.lineTo(seg.points[i][0] + 0.5, seg.points[i][1] + 0.5);
    ctx.strokeStyle = isSel ? '#fff3a8' : (ROUTE_COLORS[seg.mode] ?? '#d8c394');
    ctx.lineWidth = (isSel ? 3.5 : 2) / Math.sqrt(zoom);
    ctx.stroke();
    if (isSel && selection?.kind === 'route') {
      const selVertex = selection.vertex;
      for (const [vi, [px, py]] of seg.points.entries()) {
        ctx.fillStyle = selVertex === vi ? '#ff6b6b' : '#fff';
        ctx.beginPath();
        ctx.arc(px + 0.5, py + 0.5, 4.5 / zoom, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  // Draft new route preview
  if (tool === 'route' && draftRoute.length) {
    ctx.beginPath();
    ctx.moveTo(draftRoute[0][0] + 0.5, draftRoute[0][1] + 0.5);
    for (let i = 1; i < draftRoute.length; i++) ctx.lineTo(draftRoute[i][0] + 0.5, draftRoute[i][1] + 0.5);
    if (hoverCell) ctx.lineTo(Math.floor(hoverCell[0]) + 0.5, Math.floor(hoverCell[1]) + 0.5);
    ctx.strokeStyle = '#38f0d0';
    ctx.lineWidth = 2.5 / zoom;
    ctx.setLineDash([4 / zoom, 4 / zoom]);
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // 4. Buildings
  for (const b of buildings) {
    const isSel = selection?.kind === 'building' && selection.id === b.id;
    const typeDef = buildingTypes.find(t => t.id === b.category);
    const fill = b.roofColor ?? typeDef?.defaultColor ?? '#aa634c';
    const x = b.center[0] - b.size[0] / 2;
    const y = b.center[1] - b.size[1] / 2;
    ctx.fillStyle = fill;
    ctx.fillRect(x, y, b.size[0], b.size[1]);
    ctx.strokeStyle = isSel ? '#ffe878' : '#1b2b34';
    ctx.lineWidth = (isSel ? 2.6 : 1.1) / zoom;
    ctx.strokeRect(x, y, b.size[0], b.size[1]);
  }

  // 5. Red-Alert style live footprint collision grid when placing or dragging a building
  if (hoverCell && (tool === 'building' || (dragging?.kind === 'building' && selection?.kind === 'building'))) {
    const typeDef = selectedBuildingType();
    const activeId = dragging?.kind === 'building' && selection?.kind === 'building' ? selection.id : undefined;
    const active = activeId ? buildings.find(b => b.id === activeId) : undefined;
    const size: Point = active ? active.size : typeDef.defaultSize;
    const cx = Math.round(hoverCell[0] * 2) / 2;
    const cy = Math.round(hoverCell[1] * 2) / 2;
    const check = engine.checkPlacement({
      id: active?.id,
      center: [cx, cy],
      size,
      allowedTerrains: typeDef.allowedTerrains,
      enabled: collisionToggle.checked,
      ignoreId: active?.id,
    });
    for (const cell of check.cells) {
      const blocked = cell.status !== 'ok';
      ctx.fillStyle = blocked ? 'rgba(235, 64, 64, 0.52)' : 'rgba(64, 224, 144, 0.45)';
      ctx.fillRect(cell.x, cell.y, 1, 1);
      ctx.strokeStyle = blocked ? '#ff8b8b' : '#7ef7c2';
      ctx.lineWidth = 1 / zoom;
      ctx.strokeRect(cell.x, cell.y, 1, 1);
    }
    collisionInfo.className = check.valid ? 'valid' : 'blocked';
    collisionInfo.textContent = check.valid
      ? (collisionToggle.checked ? '✓ 可放置（地形与建筑无冲突）' : '⚠ 碰撞检测已关闭（自由放置）')
      : `✕ 禁止放置：${check.reasons.join(' / ')}`;
  } else {
    collisionInfo.className = '';
    collisionInfo.textContent = '';
  }

  // 6. Places
  for (const place of sheet.places) {
    const isSel = selection?.kind === 'place' && selection.id === place.id;
    ctx.fillStyle = isSel ? '#ffe878' : place.kind === 'settlement' ? '#ff9f6e' : '#e6f2f5';
    ctx.beginPath();
    ctx.arc(place.cell[0] + 0.5, place.cell[1] + 0.5, (isSel ? 5 : 3.2) / zoom, 0, Math.PI * 2);
    ctx.fill();
    if (zoom >= 3.5 || isSel) {
      ctx.font = `${Math.max(9, 11) / zoom}px sans-serif`;
      ctx.fillStyle = '#ffffff';
      ctx.fillText(place.name, place.cell[0] + 1.1, place.cell[1] + 0.7);
    }
  }

  ctx.restore();
}

function renderInspector(): void {
  if (!selection) {
    selectionBody.className = 'empty';
    selectionBody.textContent = '点击画布中的地点、线路或建筑以编辑属性。';
    return;
  }
  selectionBody.className = 'prop-grid';
  const current = selection;
  if (current.kind === 'place') {
    const place = sheet.places.find(p => p.id === current.id);
    if (!place) { selection = null; renderInspector(); return; }
    selectionBody.replaceChildren();
    const mk = (label: string, input: HTMLElement) => { const l = document.createElement('label'); l.append(label, input); return l; };
    const zh = Object.assign(document.createElement('input'), { value: place.name });
    const en = Object.assign(document.createElement('input'), { value: place.en });
    const cx = Object.assign(document.createElement('input'), { type: 'number', value: String(place.cell[0]) });
    const cy = Object.assign(document.createElement('input'), { type: 'number', value: String(place.cell[1]) });
    const apply = () => {
      pushUndo();
      upsertPlacePatch({ op: 'move', id: place.id, cell: [Number(cx.value), Number(cy.value)], names: { zh: zh.value, en: en.value } });
      recompute();
    };
    for (const el of [zh, en, cx, cy]) el.addEventListener('change', apply);
    const del = Object.assign(document.createElement('button'), { textContent: '删除此地点（增量）', className: 'danger', type: 'button' });
    del.addEventListener('click', () => { pushUndo(); upsertPlacePatch({ op: 'remove', id: place.id }); selection = null; recompute(); });
    selectionBody.append(mk(`ID: ${place.id} · 中文名`, zh), mk('英文名', en), mk('格 X', cx), mk('格 Y', cy), del);
  } else if (current.kind === 'route') {
    const seg = sheet.segments[current.index];
    if (!seg) { selection = null; renderInspector(); return; }
    selectionBody.replaceChildren();
    const modeSel = document.createElement('select');
    for (const m of ROUTE_MODES) modeSel.append(new Option(m, m));
    modeSel.value = seg.mode;
    modeSel.addEventListener('change', () => {
      pushUndo();
      upsertRoutePatch({ op: 'update', id: seg.feature, segmentIndex: selection!.kind === 'route' ? selection!.index : 0, mode: modeSel.value as Mode, points: seg.points });
      recompute();
    });
    const info = Object.assign(document.createElement('p'), { className: 'muted', textContent: `要素: ${seg.feature} · 拐点数: ${seg.points.length}（拖拽画布白色圆点可调整拐点）` });
    const del = Object.assign(document.createElement('button'), { textContent: '删除此线路（增量）', className: 'danger', type: 'button' });
    del.addEventListener('click', () => {
      pushUndo();
      upsertRoutePatch({ op: 'remove', id: seg.feature, segmentIndex: selection!.kind === 'route' ? selection!.index : 0 });
      selection = null;
      recompute();
    });
    const wrap = document.createElement('label');
    wrap.append('线路类型 (mode)', modeSel);
    selectionBody.append(info, wrap, del);
  } else if (current.kind === 'building') {
    const b = buildings.find(item => item.id === current.id);
    if (!b) { selection = null; renderInspector(); return; }
    selectionBody.replaceChildren();
    const mk = (label: string, input: HTMLElement) => { const l = document.createElement('label'); l.append(label, input); return l; };
    const cat = document.createElement('select');
    for (const t of buildingTypes) cat.append(new Option(`${t.names.zh} (${t.id})`, t.id));
    cat.value = b.category;
    const zh = Object.assign(document.createElement('input'), { value: b.names.zh });
    const en = Object.assign(document.createElement('input'), { value: b.names.en });
    const bw = Object.assign(document.createElement('input'), { type: 'number', min: '1', max: '16', step: '0.5', value: String(b.size[0]) });
    const bh = Object.assign(document.createElement('input'), { type: 'number', min: '1', max: '16', step: '0.5', value: String(b.size[1]) });
    const color = Object.assign(document.createElement('input'), { type: 'color', value: b.roofColor ?? buildingTypes.find(t => t.id === b.category)?.defaultColor ?? '#aa634c' });
    const apply = () => {
      const nextSize: Point = [Number(bw.value), Number(bh.value)];
      const typeDef = buildingTypes.find(t => t.id === cat.value);
      const check = engine.checkPlacement({ id: b.id, center: b.center, size: nextSize, allowedTerrains: typeDef?.allowedTerrains, enabled: collisionToggle.checked, ignoreId: b.id });
      if (!check.valid) { statusInfo.textContent = '碰撞检测阻止修改：' + check.reasons.join(' / '); return; }
      pushUndo();
      upsertBuildingPatch({ op: b.builtIn ? 'update' : 'add', id: b.id, townId: b.townId, category: cat.value, names: { zh: zh.value, en: en.value }, center: b.center, size: nextSize, roofColor: color.value });
      recompute();
    };
    for (const el of [cat, zh, en, bw, bh, color]) el.addEventListener('change', apply);
    const del = Object.assign(document.createElement('button'), { textContent: '移除建筑（增量）', className: 'danger', type: 'button' });
    del.addEventListener('click', () => { pushUndo(); upsertBuildingPatch({ op: 'remove', id: b.id }); selection = null; recompute(); });
    selectionBody.append(mk(`建筑 ID: ${b.id} · 类型`, cat), mk('中文名', zh), mk('英文名', en), mk('宽 (格)', bw), mk('高 (格)', bh), mk('屋顶色', color), del);
  }
}

function hitTest(cx: number, cy: number): Selection {
  const b = buildings.find(item => Math.abs(cx - item.center[0]) <= item.size[0] / 2 && Math.abs(cy - item.center[1]) <= item.size[1] / 2);
  if (b) return { kind: 'building', id: b.id };
  const p = sheet.places.find(item => Math.hypot(cx - (item.cell[0] + 0.5), cy - (item.cell[1] + 0.5)) <= Math.max(1.2, 8 / zoom));
  if (p) return { kind: 'place', id: p.id };
  for (const [index, seg] of sheet.segments.entries()) {
    for (const [vi, [px, py]] of seg.points.entries()) {
      if (Math.hypot(cx - (px + 0.5), cy - (py + 0.5)) <= Math.max(1.2, 8 / zoom)) return { kind: 'route', index, vertex: vi };
    }
    for (let i = 1; i < seg.points.length; i++) {
      const [ax, ay] = [seg.points[i - 1][0] + 0.5, seg.points[i - 1][1] + 0.5];
      const [bx, by] = [seg.points[i][0] + 0.5, seg.points[i][1] + 0.5];
      const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((cx - ax) * dx + (cy - ay) * dy) / l2)) : 0;
      if (Math.hypot(cx - (ax + t * dx), cy - (ay + t * dy)) <= Math.max(0.9, 6 / zoom)) return { kind: 'route', index };
    }
  }
  return null;
}

canvas.addEventListener('wheel', event => {
  event.preventDefault();
  const rect = canvas.getBoundingClientRect();
  const sx = event.clientX - rect.left, sy = event.clientY - rect.top;
  const [beforeX, beforeY] = screenToCell(sx, sy);
  zoom = Math.max(0.6, Math.min(36, zoom * (event.deltaY < 0 ? 1.15 : 0.87)));
  camX = sx - beforeX * zoom;
  camY = sy - beforeY * zoom;
  draw();
}, { passive: false });

canvas.addEventListener('pointermove', event => {
  const rect = canvas.getBoundingClientRect();
  const sx = event.clientX - rect.left, sy = event.clientY - rect.top;
  const [cx, cy] = screenToCell(sx, sy);
  hoverCell = [cx, cy];
  const col = Math.floor(cx), row = Math.floor(cy);
  cursorInfo.textContent = `格坐标: [${col}, ${row}] · 地形: ${engine.terrainAt(col, row)}`;

  if (dragging?.kind === 'pan' && dragging.origCam) {
    camX = dragging.origCam[0] + (sx - dragging.startX);
    camY = dragging.origCam[1] + (sy - dragging.startY);
  } else if (dragging?.kind === 'place' && selection?.kind === 'place') {
    upsertPlacePatch({ op: 'move', id: selection.id, cell: [col, row] });
    recompute();
    return;
  } else if (dragging?.kind === 'vertex' && selection?.kind === 'route' && selection.vertex !== undefined) {
    const seg = sheet.segments[selection.index];
    const targetVertex = selection.vertex;
    const nextPoints = seg.points.map((pt, i) => i === targetVertex ? [col, row] as Point : pt);
    upsertRoutePatch({ op: 'update', id: seg.feature, segmentIndex: selection.index, mode: seg.mode, points: nextPoints });
    recompute();
    return;
  } else if (dragging?.kind === 'building' && selection?.kind === 'building') {
    const buildingId = selection.id;
    const b = buildings.find(item => item.id === buildingId);
    if (b) {
      const nextCenter: Point = [Math.round(cx * 2) / 2, Math.round(cy * 2) / 2];
      const typeDef = buildingTypes.find(t => t.id === b.category);
      const check = engine.checkPlacement({ id: b.id, center: nextCenter, size: b.size, allowedTerrains: typeDef?.allowedTerrains, enabled: collisionToggle.checked, ignoreId: b.id });
      if (check.valid) {
        upsertBuildingPatch({ op: b.builtIn ? 'move' : 'add', id: b.id, townId: b.townId, category: b.category, names: b.names, center: nextCenter, size: b.size, roofColor: b.roofColor });
        recompute();
        return;
      }
    }
  }
  draw();
});

canvas.addEventListener('pointerdown', event => {
  const rect = canvas.getBoundingClientRect();
  const sx = event.clientX - rect.left, sy = event.clientY - rect.top;
  const [cx, cy] = screenToCell(sx, sy);
  const col = Math.floor(cx), row = Math.floor(cy);

  if (event.button === 2 || event.button === 1) {
    if (tool === 'route' && draftRoute.length >= 2) {
      pushUndo();
      upsertRoutePatch({ op: 'add', id: `${currentSheetId}/custom-route-${Date.now()}`, mode: 'walk', points: draftRoute });
      draftRoute = [];
      recompute();
      return;
    }
    dragging = { kind: 'pan', startX: sx, startY: sy, origCam: [camX, camY] };
    return;
  }

  if (tool === 'place') {
    pushUndo();
    const id = `${currentSheetId}/custom-place-${Date.now().toString(36)}`;
    upsertPlacePatch({ op: 'add', id, cell: [col, row], kind: 'landmark', names: { zh: '自定义地点', en: 'Custom Place' } });
    selection = { kind: 'place', id };
    recompute();
    return;
  }
  if (tool === 'route') {
    const prev = draftRoute.at(-1);
    if (prev && prev[0] === col && prev[1] === row) return;
    if (prev && prev[0] !== col && prev[1] !== row) {
      draftRoute.push([col, prev[1]]);
    }
    draftRoute.push([col, row]);
    statusInfo.textContent = `绘制线路中（已选 ${draftRoute.length} 点，右键或双击结束）`;
    draw();
    return;
  }
  if (tool === 'building') {
    const typeDef = selectedBuildingType();
    const center: Point = [Math.round(cx * 2) / 2, Math.round(cy * 2) / 2];
    const check = engine.checkPlacement({ center, size: typeDef.defaultSize, allowedTerrains: typeDef.allowedTerrains, enabled: collisionToggle.checked });
    if (!check.valid) {
      statusInfo.textContent = `无法放置：${check.reasons.join(' / ')}`;
      return;
    }
    pushUndo();
    const id = `${currentSheetId}/custom-${typeDef.id}-${Date.now().toString(36)}`;
    upsertBuildingPatch({ op: 'add', id, category: typeDef.id, names: { ...typeDef.names }, center, size: typeDef.defaultSize, roofColor: typeDef.defaultColor });
    selection = { kind: 'building', id };
    recompute();
    return;
  }

  const hit = hitTest(cx, cy);
  selection = hit;
  renderInspector();
  if (!hit) {
    dragging = { kind: 'pan', startX: sx, startY: sy, origCam: [camX, camY] };
  } else if (hit.kind === 'place') {
    pushUndo();
    dragging = { kind: 'place', startX: sx, startY: sy };
  } else if (hit.kind === 'route' && hit.vertex !== undefined) {
    pushUndo();
    dragging = { kind: 'vertex', startX: sx, startY: sy };
  } else if (hit.kind === 'building') {
    pushUndo();
    dragging = { kind: 'building', startX: sx, startY: sy };
  }
  draw();
});

window.addEventListener('pointerup', () => { dragging = null; });
canvas.addEventListener('contextmenu', e => e.preventDefault());
canvas.addEventListener('dblclick', () => {
  if (tool === 'route' && draftRoute.length >= 2) {
    pushUndo();
    upsertRoutePatch({ op: 'add', id: `${currentSheetId}/custom-route-${Date.now().toString(36)}`, mode: 'walk', points: draftRoute });
    draftRoute = [];
    recompute();
  }
});
window.addEventListener('keydown', event => {
  if (event.key === 'Escape') { draftRoute = []; draw(); }
});

// Tool switching
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-tool]')) {
  button.addEventListener('click', () => {
    tool = button.dataset.tool as Tool;
    draftRoute = [];
    for (const other of document.querySelectorAll<HTMLButtonElement>('[data-tool]')) {
      other.setAttribute('aria-pressed', String(other === button));
    }
    draw();
  });
}

// Add custom building type form
const newTypeForm = byId<HTMLFormElement>('new-type-form');
byId('btn-new-type').addEventListener('click', () => { newTypeForm.hidden = !newTypeForm.hidden; });
byId('btn-cancel-type').addEventListener('click', () => { newTypeForm.hidden = true; });
newTypeForm.addEventListener('submit', event => {
  event.preventDefault();
  const id = byId<HTMLInputElement>('nt-id').value.trim();
  const zh = byId<HTMLInputElement>('nt-zh').value.trim();
  const en = byId<HTMLInputElement>('nt-en').value.trim();
  const w = Number(byId<HTMLInputElement>('nt-w').value);
  const h = Number(byId<HTMLInputElement>('nt-h').value);
  const defaultColor = byId<HTMLInputElement>('nt-color').value;
  if (!/^[a-z0-9-]+$/.test(id)) { statusInfo.textContent = '类型 ID 仅支持小写字母、数字和连字符。'; return; }
  pushUndo();
  const list = [...(override.buildingTypes ?? []).filter(t => t.id !== id), { id, names: { zh, en }, defaultSize: [w, h] as Point, defaultColor, roofKind: 'house' as const }];
  override = { ...override, buildingTypes: list };
  newTypeForm.reset();
  newTypeForm.hidden = true;
  recompute();
  buildingTypeSelect.value = id;
});

// Undo / Redo / Reset / Import / Export / Save
btnUndo.addEventListener('click', () => {
  const prev = undoStack.pop();
  if (!prev) return;
  redoStack.push(structuredClone(override));
  override = prev;
  btnUndo.disabled = undoStack.length === 0;
  btnRedo.disabled = false;
  recompute();
});
btnRedo.addEventListener('click', () => {
  const next = redoStack.pop();
  if (!next) return;
  undoStack.push(structuredClone(override));
  override = next;
  btnUndo.disabled = false;
  btnRedo.disabled = redoStack.length === 0;
  recompute();
});
byId('btn-reset').addEventListener('click', () => {
  pushUndo();
  override = emptyOverride(currentSheetId);
  selection = null;
  recompute();
  statusInfo.textContent = '已重置为原始内置数据（未写入磁盘）。';
});
byId('btn-export').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify({ ...override, updatedAt: new Date().toISOString() }, null, 2) + '\n'], { type: 'application/json' });
  const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `${currentSheetId}.override.json` });
  link.click();
  URL.revokeObjectURL(link.href);
});
const fileImport = byId<HTMLInputElement>('file-import');
byId('btn-import').addEventListener('click', () => fileImport.click());
fileImport.addEventListener('change', async () => {
  const file = fileImport.files?.[0];
  if (!file) return;
  const parsed = JSON.parse(await file.text());
  if (!engine.validateOverride(parsed) || parsed.sheetId !== currentSheetId) {
    statusInfo.textContent = `导入失败：文件不是有效的 ${currentSheetId} MapOverrideV1 增量文件。`;
    return;
  }
  pushUndo();
  override = parsed;
  recompute();
  statusInfo.textContent = `已导入增量文件 ${file.name}。`;
});
byId('btn-save').addEventListener('click', async () => {
  const res = await fetch(`/api/override/${currentSheetId}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(override),
  });
  const data = await res.json();
  statusInfo.textContent = res.ok ? `已保存至 ${data.saved}（原始 data/world/ 未修改）` : `保存失败：${data.error}`;
});

async function loadSheet(id: string): Promise<void> {
  const res = await fetch(`/api/sheet/${id}`);
  const data = await res.json() as { sheet: RegionalSheet; towns: TownExterior[]; override: MapOverrideV1 | null };
  currentSheetId = id;
  rawSheet = data.sheet;
  rawTowns = data.towns;
  override = data.override ?? emptyOverride(id);
  undoStack = []; redoStack = [];
  btnUndo.disabled = btnRedo.disabled = true;
  selection = null; draftRoute = [];
  zoom = Math.min(canvas.clientWidth / rawSheet.size[0], canvas.clientHeight / rawSheet.size[1]) * 0.92;
  camX = (canvas.clientWidth - rawSheet.size[0] * zoom) / 2;
  camY = (canvas.clientHeight - rawSheet.size[1] * zoom) / 2;
  const applied = engine.loadSession(id, rawSheet, rawTowns, override);
  sheet = applied.sheet;
  buildings = applied.buildings;
  buildingTypes = applied.buildingTypes;
  syncBuildingTypes();
  syncSummary();
  renderInspector();
  draw();
  statusInfo.textContent = `已载入 ${id}（${rawSheet.size[0]}×${rawSheet.size[1]} 格 · Rust Wasm 引擎）`;
}

sheetSelect.addEventListener('change', () => void loadSheet(sheetSelect.value));
window.addEventListener('resize', draw);

engine = await EditorWasmEngine.fromUrl('/editor.wasm');
const { sheets } = await fetch('/api/sheets').then(r => r.json()) as { sheets: Array<{ id: string; edition: string }> };
sheetSelect.replaceChildren(...sheets.map(s => new Option(`${s.id} · ${s.edition}`, s.id)));
if (sheets.length) await loadSheet(sheets[0].id);
