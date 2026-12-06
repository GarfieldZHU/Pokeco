import type { AtlasLocale, AtlasLocaleInput, AtlasLocaleOptions, AtlasNames, ViewRef } from './atlas-types.js';

export const localeTags: Record<AtlasLocale, string> = { zh: 'zh-CN', en: 'en', ja: 'ja' };

export function canonicalLocale(value: unknown): AtlasLocale | undefined {
  return value === 'zh-CN' ? 'zh' : value === 'zh' || value === 'en' || value === 'ja' ? value : undefined;
}

export function resolveLocale(options: AtlasLocaleOptions, view: ViewRef, layer = 'ui'): AtlasLocale {
  const exact = view.kind === 'region' ? 'region/' + view.sheetId : view.kind === 'scene' ? 'scene/' + view.sceneId : 'world';
  const parent = layer.startsWith('route:') ? 'routes' : (layer.startsWith('terrain:') ? 'terrain' : layer);
  return canonicalLocale(options.layerLocales?.[layer] ?? options.layerLocales?.[parent]
    ?? options.viewLocales?.[exact] ?? options.viewLocales?.[view.kind] ?? options.locale) ?? 'zh';
}

export function localizedName(names: AtlasNames | { name: string; en: string }, locale: AtlasLocale, japanese?: string): string {
  if (locale === 'ja') return japanese ?? ('ja' in names ? names.ja : undefined) ?? names.en;
  if (locale === 'en') return names.en;
  return 'zh' in names ? names.zh : names.name;
}

export function normalizeMapSearch(value: string): string {
  return value.normalize('NFKC').toLowerCase().replace(/[ぁ-ゖ]/g, char => String.fromCharCode(char.charCodeAt(0) + 0x60)).trim();
}

export function validLocaleOptions(options: unknown): options is AtlasLocaleInput | AtlasLocaleOptions {
  if (canonicalLocale(options)) return true;
  if (!options || typeof options !== 'object' || Array.isArray(options)) return false;
  const value = options as AtlasLocaleOptions;
  const overrides = (items: unknown, keys: RegExp) => items === undefined || (items && typeof items === 'object' && !Array.isArray(items)
    && Object.entries(items).every(([id, language]) => keys.test(id) && Boolean(canonicalLocale(language))));
  return (value.locale === undefined || Boolean(canonicalLocale(value.locale)))
    && Boolean(overrides(value.viewLocales, /^(?:world|(?:region|scene)(?:\/[a-z0-9][a-z0-9-]{0,95})?)$/)
      && overrides(value.layerLocales, /^(?:ui|regions|places|routes|scenes|terrain|annotations|buildings|route:[a-z][a-z0-9_-]*|terrain:[a-z][a-z0-9_-]*)$/));
}
