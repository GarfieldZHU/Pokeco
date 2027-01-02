import type { MapController } from './atlas-controller.js';

declare global {
  interface Window {
    pokecoTestMap?: () => MapController | undefined;
  }
}

/** The demo's automation entry point. The published SDK remains independent. */
export function exposeDemoDiagnostics(getMap: () => MapController | undefined): void {
  if (navigator.webdriver) window.pokecoTestMap = getMap;
  if (new URLSearchParams(location.search).get("debug") === "overlay")
    void import("./debug-overlay.js").then(module => module.inspectAtlas(getMap));
}
