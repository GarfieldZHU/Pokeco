import type { AtlasNames } from '../typescript/atlas-types.ts';
import type { CsvRow } from './pokeapi-csv.ts';

export type ReviewedNames = Pick<Required<AtlasNames>, 'zh' | 'ja'> & { en?: string };

export function numericalCondition(slug: string): ReviewedNames | undefined {
  const minutes = /^time-minute-(\d{2})-to-(\d{2})$/.exec(slug);
  if (minutes) return { zh: `每小时 ${minutes[1]}–${minutes[2]} 分`, ja: `毎時 ${minutes[1]}〜${minutes[2]} 分` };
  const time = /^time-(\d{2})-(\d{2})-to-(\d{2})-(\d{2})$/.exec(slug);
  if (time) return { zh: `${time[1]}:${time[2]}–${time[3]}:${time[4]}`, ja: `${time[1]}:${time[2]}〜${time[3]}:${time[4]}` };
  const coins = /^coins-(\d+)$/.exec(slug);
  if (coins) return { zh: `${coins[1]} 枚代币`, ja: `コイン ${coins[1]} 枚` };
  const stars = /^max-den-rating-([1-5])-star$/.exec(slug);
  if (stars) return { zh: `极巨团体战 ${stars[1]} 星`, ja: `マックスレイド ★${stars[1]}` };
  const slot = /^friend-safari-slot-([1-3])$/.exec(slug);
  if (slot) return { zh: `朋友狩猎区第 ${slot[1]} 位`, ja: `フレンドサファリの第 ${slot[1]} 枠` };
  const marsh = /^great-marsh-daily-slot-(\d+)-of-32$/.exec(slug);
  if (marsh) return { zh: `大湿地当日出现概率 ${marsh[1]}/32`, ja: `大湿原の日替わり出現確率 ${marsh[1]}/32` };
  const block = /^johto-safari-blocks-(plains|forest|peak|water)-min-(\d+)$/.exec(slug);
  if (block) {
    const terrain = {
      plains: { zh: '平原', ja: '草原' }, forest: { zh: '森林', ja: '森' },
      peak: { zh: '山峰', ja: '岩場' }, water: { zh: '水边', ja: '水辺' },
    }[block[1] as 'plains' | 'forest' | 'peak' | 'water'];
    return { zh: `${terrain.zh}摆设至少 ${block[2]} 点`, ja: `${terrain.ja}のブロックポイント ${block[2]} 以上` };
  }
  const diglett = /^alolan-diglett-found-(\d+)$/.exec(slug);
  if (diglett) return { zh: `找到 ${diglett[1]} 只阿罗拉地鼠`, ja: `アローラディグダを ${diglett[1]} 匹発見` };
}

export function speciesCondition(slug: string, species: ReadonlyMap<string, AtlasNames>): ReviewedNames | undefined {
  const condition = /^(trade|starter)-(.+)$/.exec(slug);
  if (!condition) return;
  const galar = condition[2].endsWith('-galar');
  const key = galar ? condition[2].slice(0, -6) : condition[2];
  const names = species.get(key);
  if (!names?.zh || names.zh === names.en || !names.ja) return;
  if (condition[1] === 'starter') {
    return { zh: `选择${names.zh}作为最初的伙伴`, ja: `最初のパートナーに${names.ja}を選んだ` };
  }
  const zh = names.zh + (galar ? '（伽勒尔的样子）' : '');
  const ja = names.ja + (galar ? '（ガラルのすがた）' : '');
  return { zh: `交出${zh}进行交换`, ja: `${ja}を交換に出す` };
}

export function itemCondition(slug: string, items: ReadonlyMap<string, AtlasNames>): ReviewedNames | undefined {
  if (!slug.startsWith('item-')) return;
  const names = items.get(slug.slice('item-'.length));
  if (!names?.zh || !names.ja) return;
  return { zh: `背包中有${names.zh}`, ja: `${names.ja}をバッグに入れている` };
}

const areaTerms = new Map<string, [string, string]>([
  ['throne-room', ['王座之间', '玉座の間']],
  ['exterior-snowfall', ['室外 · 降雪', '屋外・雪']], ['exterior-blizzard', ['室外 · 暴风雪', '屋外・吹雪']],
  ['4f-small-room', ['4 层小房间', '4 階の小部屋']], ['1f-from-exterior', ['1 层室外入口', '屋外から入る1階']],
  ['b1f-left', ['地下 1 层左侧', '地下 1 階左側']], ['b1f-right', ['地下 1 层右侧', '地下 1 階右側']],
  ['main', ['主要区域', 'メインエリア']], ['outside', ['室外', '屋外']], ['inside', ['室内', '屋内']],
  ['entrance', ['入口', '入口']], ['hidden-grotto', ['隐藏洞穴', '隠し穴']], ['west-gate', ['西侧关口', '西ゲート']],
  ['pokemon-center', ['宝可梦中心', 'ポケモンセンター']], ['gym', ['道馆', 'ジム']],
  ['east', ['东侧', '東側']], ['west', ['西侧', '西側']], ['north', ['北侧', '北側']], ['south', ['南侧', '南側']],
  ['summit', ['山顶', '山頂']], ['roof', ['屋顶', '屋上']], ['underwater', ['水下', '水中']],
  ['waterfall', ['瀑布', '滝']], ['cave', ['洞穴', '洞窟']], ['forest', ['森林', '森']],
  ['all-areas', ['全部区域', '全エリア']], ['contest-hall', ['华丽大赛会场', 'コンテスト会場']],
]);

export function areaTerm(slug: string, english: string, parent: AtlasNames): ReviewedNames | undefined {
  if (!slug && english && english === parent.en && parent.zh && parent.ja) {
    return { zh: parent.zh, ja: parent.ja };
  }
  const room = /^(b?[1-9]\d*f)-([a-z])$/.exec(slug);
  if (room) {
    const level = floorNames(room[1])!;
    const code = room[2].toUpperCase();
    return { zh: level.zh + ' ' + code, ja: level.ja + ' ' + code };
  }
  const approach = /^1f-route-(207|211|216)$/.exec(slug);
  if (approach) return { zh: '1 层 · ' + approach[1] + ' 号道路', ja: '1 階 · ' + approach[1] + '番道路' };
  const term = areaTerms.get(slug);
  if (term) return { zh: term[0], ja: term[1] };
  const den = /^max-den-([a-z])$/.exec(slug);
  if (den) {
    const letter = den[1].toUpperCase();
    return { zh: '极巨巢穴 ' + letter, ja: 'ダイマックスの巣 ' + letter };
  }
  const area = /^area-([1-9]\d*)$/.exec(slug);
  if (area) return { zh: '区域 ' + area[1], ja: 'エリア ' + area[1] };
  return floorNames(slug);
}

export function floorNames(slug: string): ReviewedNames | undefined {
  const floor = /^(b?)([1-9]\d*)f$/.exec(slug);
  if (floor) return { zh: `${floor[1] ? '地下 ' : ''}${floor[2]} 层`, ja: `${floor[1] ? '地下 ' : ''}${floor[2]} 階` };
}

type Label = (row: CsvRow) => AtlasNames;
type Review = (row: CsvRow) => ReviewedNames | undefined;
type LocaleCounts = { dataset: number; reviewed: number; fallback: number };

export function resolveEncounterNames(rows: readonly CsvRow[], dataset: Label, review: Review) {
  const counts: { en: LocaleCounts; zh: LocaleCounts; ja: LocaleCounts } = {
    en: { dataset: 0, reviewed: 0, fallback: 0 },
    zh: { dataset: 0, reviewed: 0, fallback: 0 },
    ja: { dataset: 0, reviewed: 0, fallback: 0 },
  };
  const labels = new Map(rows.map(row => {
    const names = dataset(row);
    const choices = review(row);
    const result = { ...names, en: names.en || choices?.en || row.identifier.replaceAll('-', ' ') };
    counts.en[names.en ? 'dataset' : choices?.en ? 'reviewed' : 'fallback']++;
    for (const language of ['zh', 'ja'] as const) {
      if (names[language]) counts[language].dataset++;
      else if (choices) {
        result[language] = choices[language];
        counts[language].reviewed++;
      } else {
        if (language === 'zh') result.zh = result.en;
        counts[language].fallback++;
      }
    }
    return [row.id, result];
  }));
  return { labels, counts };
}
