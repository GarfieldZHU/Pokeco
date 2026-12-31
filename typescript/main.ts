import { restoreTime } from './demo-clock.js';
import { canonicalLocale } from './map-locale.js';
import type { AtlasLocale } from './atlas-types.js';
import { createBundledClient } from './atlas-client.js';
import { byId, loadingError } from './app-dom.js';
import { createAtlasApp } from './atlas-app.js';
import { speciesIdFromHash } from './pokedex-data.js';
import type { createPokedexApp } from './pokedex-app.js';
import { initGitHubStar } from './github-star.js';
import { exposeDemoDiagnostics } from './demo-diagnostics.js';

const mapView = byId('map-view');
const dexView = byId('dex-view');
const mapNav = byId('map-nav');
const dexNav = byId('dex-nav');
let view: 'map' | 'dex' = 'map';

const languageParam = canonicalLocale(new URLSearchParams(location.search).get('lang'));
let language: AtlasLocale = languageParam ?? 'zh';
if (!languageParam) {
  try { language = canonicalLocale(localStorage.getItem('pokeco-map-language')) ?? 'zh'; } catch { /* Storage is optional. */ }
}

const edition = new URLSearchParams(location.search).get('unova');
const stage = new URLSearchParams(location.search).get('wyndon');
const atlasClient = createBundledClient(edition === 'black' || edition === 'black-market' || edition === 'white' ? edition : undefined,
  stage === 'locked' || stage === 'key' || stage === 'postgame' ? stage : undefined);
let dex: ReturnType<typeof createPokedexApp> | undefined;
let routeRevision = 0;
const atlas = createAtlasApp(atlasClient, language, next => {
  language = next;
  dex?.setLanguage(next);
});

async function enterDex(speciesId: number | undefined, changingToDex: boolean, revision: number): Promise<void> {
  try {
    if (!dex) {
      const { createPokedexApp } = await import('./pokedex-app.js');
      if (revision !== routeRevision || view !== 'dex') return;
      dex ??= createPokedexApp(atlasClient, language);
    }
    if (revision === routeRevision) dex.enter(speciesId, changingToDex);
  } catch (error) {
    if (revision === routeRevision) {
      console.error(error);
      loadingError(byId('dex-notice'), '全国图鉴载入失败。', updateView);
    }
  }
}

function updateView(): void {
  restoreTime();
  const revision = ++routeRevision;
  const speciesId = speciesIdFromHash(location.hash);
  const ecologicalMap = location.hash.startsWith('#map/ecology');
  const changingToDex = view !== 'dex';
  if (location.hash === '#map' || ecologicalMap || !location.hash) view = 'map';
  if (location.hash === '#pokedex' || speciesId !== undefined) view = 'dex';
  mapView.hidden = view !== 'map';
  dexView.hidden = view !== 'dex';
  mapNav.removeAttribute('aria-current');
  dexNav.removeAttribute('aria-current');
  if (view === 'dex') {
    atlas.cancelRegionalRequest();
    dexNav.setAttribute('aria-current', 'page');
    void enterDex(speciesId, changingToDex, revision);
  } else {
    dex?.leave();
    mapNav.setAttribute('aria-current', 'page');
    atlas.enter(ecologicalMap);
  }
}

window.addEventListener('hashchange', updateView);
exposeDemoDiagnostics(atlas.getMap);
updateView();
initGitHubStar(atlas.getLanguage);
