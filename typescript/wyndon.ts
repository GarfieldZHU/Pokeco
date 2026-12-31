import type { RegionalSheet } from './regional.js';
import type { AtlasNames } from './atlas-types.js';

export type WyndonStage = 'locked' | 'key' | 'postgame';

// The canonical tower ID also indexes encounter records. Only display names
// and monorail access change between story stages.
export function towerNames(stage: WyndonStage): Record<string, Required<AtlasNames>> {
  return stage === 'postgame' ? {
    'galar/tower-platform': { zh: '对战塔站', en: 'Battle Tower Platform', ja: 'バトルタワー駅' },
  } : {
    'galar/battle-tower': { zh: '洛兹大厦', en: 'Rose Tower', ja: 'ローズタワー' },
    'galar/wyndon-tower-approach': { zh: '宫门市洛兹大厦入口', en: 'Rose Tower Approach', ja: 'ローズタワーへの道' },
  };
}

export function towerSheet(sheet: RegionalSheet, stage: WyndonStage): RegionalSheet {
  const names = towerNames(stage);
  return { ...sheet, places: sheet.places.map(place => {
    const row = names[place.id];
    return row ? { ...place, name: row.zh, en: row.en } : place;
  }) };
}

export function stagePicker(locale: string, stage?: WyndonStage) {
  const titles = locale === 'zh' ? ['宫门市 · 图集默认','剧情 · 未取得钥匙','剧情 · 已取得钥匙','通关后 · 对战塔']
    : locale === 'ja' ? ['シュートシティ · 標準','カギ入手前','カギ入手後','クリア後 · バトルタワー']
    : ['Wyndon · Atlas default','Before the key','Monorail key obtained','Postgame · Battle Tower'];
  const select = document.createElement('select');
  select.className = 'region-search';
  select.id = 'wyndon-stage';
  select.setAttribute('aria-label',titles[0]);
  ['', 'locked', 'key', 'postgame'].forEach((value,i) => select.append(new Option(titles[i],value)));
  select.value = stage ?? '';
  select.addEventListener('change', () => {
    const url = new URL(location.href);
    url.searchParams.set('wyndon',select.value || 'default');
    url.hash = 'map';
    location.assign(url);
  });
  return select;
}
