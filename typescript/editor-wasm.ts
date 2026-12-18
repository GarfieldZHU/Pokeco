import type { Point } from './atlas-types.js';
import type {
  BuildingTypeDef,
  EditorBuilding,
  MapOverrideV1,
  PlacementCheckResult,
} from './map-override.js';
import type { RegionalSheet } from './regional.js';
import type { TownExterior } from './town-buildings.js';

interface EditorWasmExports {
  memory: WebAssembly.Memory;
  editor_alloc(len: number): number;
  editor_dealloc(ptr: number, len: number): void;
  editor_result_ptr(): number;
  editor_result_len(): number;
  editor_load_session(ptr: number, len: number): number;
  editor_apply_override(ptr: number, len: number): number;
  editor_check_placement(ptr: number, len: number): number;
  editor_terrain_at(col: number, row: number): number;
  editor_validate_override(ptr: number, len: number): number;
}

export interface AppliedMapState {
  sheet: RegionalSheet;
  towns: TownExterior[];
  buildings: EditorBuilding[];
  buildingTypes: BuildingTypeDef[];
}

export interface PlacementRequest {
  id?: string;
  center: Point;
  size: Point;
  allowedTerrains?: readonly string[];
  enabled?: boolean;
  ignoreId?: string;
}

/**
 * Thin TypeScript bridge to the dedicated `pokeco_editor.wasm` Rust engine.
 * Loaded ONLY by the Vector Map Editor — never imported by the online world map bundle.
 */
export class EditorWasmEngine {
  private readonly exports: EditorWasmExports;
  private readonly encoder = new TextEncoder();
  private readonly decoder = new TextDecoder();

  private constructor(exports: EditorWasmExports) {
    this.exports = exports;
  }

  static async fromBytes(bytes: BufferSource): Promise<EditorWasmEngine> {
    const { instance } = await WebAssembly.instantiate(bytes, {});
    return new EditorWasmEngine(instance.exports as unknown as EditorWasmExports);
  }

  static async fromUrl(url: string): Promise<EditorWasmEngine> {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Failed to load editor Wasm (${response.status}): ${url}`);
    return EditorWasmEngine.fromBytes(await response.arrayBuffer());
  }

  private withUtf8<T>(text: string, fn: (ptr: number, len: number) => T): T {
    const bytes = this.encoder.encode(text);
    const ptr = this.exports.editor_alloc(bytes.length);
    try {
      new Uint8Array(this.exports.memory.buffer, ptr, bytes.length).set(bytes);
      return fn(ptr, bytes.length);
    } finally {
      this.exports.editor_dealloc(ptr, bytes.length);
    }
  }

  private readResultText(): string {
    const ptr = this.exports.editor_result_ptr();
    const len = this.exports.editor_result_len();
    return this.decoder.decode(new Uint8Array(this.exports.memory.buffer, ptr, len));
  }

  loadSession(
    sheetId: string,
    sheet: RegionalSheet,
    towns: readonly TownExterior[],
    override: MapOverrideV1 | null,
  ): AppliedMapState {
    const payload = JSON.stringify({ sheetId, sheet, towns, override });
    const ok = this.withUtf8(payload, (ptr, len) => this.exports.editor_load_session(ptr, len));
    const text = this.readResultText();
    if (!ok) throw new Error(text || 'editor_load_session failed');
    return JSON.parse(text) as AppliedMapState;
  }

  applyOverride(override: MapOverrideV1): AppliedMapState {
    const payload = JSON.stringify(override);
    const ok = this.withUtf8(payload, (ptr, len) => this.exports.editor_apply_override(ptr, len));
    const text = this.readResultText();
    if (!ok) throw new Error(text || 'editor_apply_override failed');
    return JSON.parse(text) as AppliedMapState;
  }

  checkPlacement(request: PlacementRequest): PlacementCheckResult {
    const payload = JSON.stringify(request);
    const ok = this.withUtf8(payload, (ptr, len) => this.exports.editor_check_placement(ptr, len));
    const text = this.readResultText();
    if (!ok) throw new Error(text || 'editor_check_placement failed');
    return JSON.parse(text) as PlacementCheckResult;
  }

  terrainAt(col: number, row: number): string {
    const ok = this.exports.editor_terrain_at(Math.trunc(col), Math.trunc(row));
    const text = this.readResultText();
    if (!ok) throw new Error(text || 'editor_terrain_at failed');
    return text;
  }

  validateOverride(candidate: unknown): candidate is MapOverrideV1 {
    const payload = JSON.stringify(candidate);
    return this.withUtf8(payload, (ptr, len) => this.exports.editor_validate_override(ptr, len) === 1);
  }
}
