import assert from 'node:assert/strict';
import test from 'node:test';
import { localizedName, normalizeMapSearch, resolveLocale, validLocaleOptions } from '../typescript/map-locale.ts';
import { hasMapCopy, mapCopy } from '../typescript/map-copy.ts';
import { readFile } from 'node:fs/promises';

test('language overrides resolve from a specific layer and view without changing fallbacks', () => {
  const options = { locale: 'zh-CN', viewLocales: { scene: 'ja', 'scene/a': 'en' }, layerLocales: { routes: 'en', 'route:dive': 'ja' } } as const;
  assert.ok(validLocaleOptions(options));
  assert.equal(resolveLocale(options, { kind: 'world' }), 'zh');
  assert.equal(resolveLocale(options, { kind: 'scene', sceneId: 'a' }), 'en');
  assert.equal(resolveLocale(options, { kind: 'scene', sceneId: 'b' }), 'ja');
  assert.equal(resolveLocale(options, { kind: 'world' }, 'route:walk'), 'en');
  assert.equal(resolveLocale(options, { kind: 'scene', sceneId: 'a' }, 'route:dive'), 'ja');
  assert.equal(localizedName({ zh: '地方', en: 'Region' }, 'ja'), 'Region');
  assert.equal(normalizeMapSearch(' はなだしてぃ '), 'ハナダシティ');
  assert.equal(normalizeMapSearch(' Ｒｏｕｔｅ　１２４ '), 'route 124');
  assert.ok(!validLocaleOptions({ locale: 'fr' }));
  assert.ok(!validLocaleOptions({ viewLocales: { 'scene/../foo': 'en' } }));
});

test('static map text and accessible labels are registered in the three-language dictionary', async () => {
  const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');
  const endpoints = [...html.matchAll(/data-map-(?:text|aria|title)="([^"]+)"/g)];
  assert.ok(endpoints.length >= 60);
  for (const [, key] of endpoints) {
    assert.ok(hasMapCopy(key), key);
    for (const locale of ['zh', 'en', 'ja'] as const) assert.ok(mapCopy(key, locale).trim(), key);
  }
});

test('map and ecology controls reference known translation keys', async () => {
  for (const path of ['atlas-app.ts', 'encounters.ts']) {
    const source = await readFile(new URL('../typescript/' + path, import.meta.url), 'utf8');
    for (const [, key] of source.matchAll(/\bt\('([^']*\p{Script=Han}[^']*)'/gu)) {
      assert.ok(hasMapCopy(key), `${path}: ${key}`);
    }
  }
});
