import { attachAtlas, type MountOptions } from './atlas-controller.js';
import { AtlasError, type AtlasController } from './atlas-types.js';
export { attachAtlasFrame } from './atlas-frame.js';
export type { AtlasFrame } from './atlas-frame.js';
export { createAtlasClient, loadGeometry } from './atlas-client.js';
export type { AtlasClient } from './atlas-client.js';
export type { MountOptions } from './atlas-controller.js';
export type { RouteRequest, RouteResult, RouteLeg, RouteMode, RoutingEdition } from './route-planning.js';
export { AtlasError } from './atlas-types.js';
export type { AtlasController, AtlasErrorCode, AtlasEvent, AtlasEventPayloads, AtlasFeature, AtlasLayer, AtlasManifestV1, AtlasState, AtlasTransfer,
  Bounds, Camera, EventSource, FeaturePlacement, FeatureRef, Overlay, OverlayFeature, OverlayGeometry,
  OverlayPatch, Point, RequestOptions, SpatialQuery, SpatialResult, ViewMetadata, ViewRef } from './atlas-types.js';

export async function mountAtlas(container: HTMLElement, options: MountOptions): Promise<AtlasController> {
  if (!container?.ownerDocument) throw new AtlasError('INVALID_ARGUMENT', 'A map container is required');
  const document = container.ownerDocument;
  const element = document.createElement('section');
  const canvas = document.createElement('canvas');
  const controls = document.createElement('div');
  const english = options.locale === 'en';
  element.setAttribute('aria-label', english ? 'Pokéco atlas' : 'Pokéco 地图');
  canvas.setAttribute('aria-label', english ? 'Interactive world map' : '互动世界地图');
  canvas.style.cssText = 'display:block;width:100%;height:var(--pokeco-map-height, min(60vh, 540px)); min-height:220px;touch-action:none';
  controls.dataset.locale = english ? 'en' : 'zh';
  controls.style.cssText = 'display:flex;flex-wrap:wrap;gap:.5rem;margin-block:.5rem';
  element.append(canvas, controls);
  container.append(element);
  try {
    const controller = await attachAtlas(canvas, { ...options, controls, disposeDOM: () => element.remove() });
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
