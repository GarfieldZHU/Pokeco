import { localeTags, localizedName } from './map-locale.js';
import { attachAtlas, type MountOptions } from './atlas-controller.js';
import { AtlasError, type AtlasController, type AtlasLocale } from './atlas-types.js';
export { attachAtlasFrame } from './atlas-frame.js';
export type { AtlasFrame } from './atlas-frame.js';
export { createAtlasClient, loadGeometry } from './atlas-client.js';
export type { AtlasClient } from './atlas-client.js';
export type { RoadStyle, RoadFinish, RoadMaterial } from './road-model.js';
export type { MountOptions } from './atlas-controller.js';
export { encounterTime, encounterTimeConditions, periodMask } from './encounter-time.js';
export type { Encounter, EncounterIndex, EncounterOption, EncounterLocation } from './encounter-data.js';
export type { EncounterTime, EncounterTimeEvidence } from './encounter-time.js';
export type { TimeMode, TimeState, TimePeriod } from './time-of-day.js';
export type { TerrainEffectsOptions } from './terrain-effects.js';
export type { RouteRequest, RouteResult, RouteLeg, RouteMode, RoutingEdition } from './route-planning.js';
export { AtlasError } from './atlas-types.js';
export type { AtlasController, AtlasErrorCode, AtlasEvent, AtlasEventPayloads, AtlasFeature, AtlasLayer, AtlasLocale, AtlasLocaleInput, AtlasLocaleOptions, AtlasNames, AtlasManifestV1, AtlasState, AtlasTransfer,
  Bounds, BuildingCategory, BuildingCategoryId, BuildingChange, BuildingKey, Camera, EventSource, Exterior, ExteriorStyle, ExteriorLight,
  FeaturePlacement, FeatureRef, Overlay, OverlayFeature, OverlayGeometry,
  OverlayPatch, Point, RequestOptions, SpatialQuery, SpatialResult, SurfaceCoordinates, SurfaceDetail, ViewMetadata, ViewRef } from './atlas-types.js';

export async function mountAtlas(container: HTMLElement, options: MountOptions): Promise<AtlasController> {
  if (!container?.ownerDocument) throw new AtlasError('INVALID_ARGUMENT', 'A map container is required');
  const document = container.ownerDocument;
  const element = document.createElement('section');
  const canvas = document.createElement('canvas');
  if (options.renderer === 'webgl2') element.style.position = 'relative';
  const controls = document.createElement('div');
  const updateLanguage = (locale: AtlasLocale) => {
    element.lang = localeTags[locale];
    element.setAttribute('aria-label', localizedName({ zh: 'Pokéco 地图', en: 'Pokéco atlas', ja: 'Pokéco 地図' }, locale));
    canvas.setAttribute('aria-label', localizedName({ zh: '互动世界地图', en: 'Interactive world map', ja: 'インタラクティブ世界地図' }, locale));
  };
  canvas.style.cssText = 'display:block;width:100%;height:var(--pokeco-map-height, min(60vh, 540px)); min-height:220px;touch-action:none';
  controls.style.cssText = 'display:flex;flex-wrap:wrap;gap:.5rem;margin-block:.5rem';
  element.append(canvas, controls);
  container.append(element);
  try {
    const controller = await attachAtlas(canvas, { ...options, controls, updateLanguage, disposeDOM: () => element.remove() });
    try {
      if (options.initialView) await controller.setView(options.initialView, options);
    } catch (error) {
      controller.destroy();
      throw error;
    }
    return controller;
  } catch (error) {
    element.remove();
    throw error;
  }
}

export type { WyndonStage } from './wyndon.js';
