import test from 'node:test';
import assert from 'node:assert/strict';
import { areaTerm, resolveEncounterNames } from '../scripts/encounter-terminology.ts';

const parent = { en: 'Eterna City', zh: '百代市', ja: 'ハクタイシティ' };

test('unnamed areas reuse only identical parent labels', () => {
  assert.equal(areaTerm('', parent.en, parent)?.ja, parent.ja);
  assert.equal(areaTerm('', 'Eterna City Condominiums', parent), undefined);
  assert.equal(areaTerm('unknown-area-53', parent.en, parent), undefined);
});

test('encounter areas preserve distinct den, zone and floor identities', () => {
  const labels = Array.from('abcdefghijklmnopq', letter => areaTerm('max-den-' + letter, '', parent));
  for (const locale of ['zh', 'ja'] as const) {
    assert.equal(new Set(labels.map(value => value![locale])).size, labels.length);
    assert.notEqual(areaTerm('area-2', '', parent)?.[locale], areaTerm('2f', '', parent)?.[locale]);
  }
  assert.equal(areaTerm('max-den-a-extra', '', parent), undefined);
});

test('upstream labels override translations independently in each language', () => {
  const { labels, counts } = resolveEncounterNames([{id:'1', identifier:'sample'}],
    () => ({en: 'Upstream', zh: '', ja: '原文'}), () => ({en:'Edited', zh:'补译', ja:'補訳'}));
  assert.deepEqual(labels.get('1'), {en:'Upstream', zh:'补译', ja:'原文'});
  assert.equal(counts.en.dataset, 1);
  assert.equal(counts.zh.reviewed, 1);
  assert.equal(counts.ja.dataset, 1);
});

test('Sinnoh lettered floors and mountain approaches never collapse into the parent', () => {
  for (const locale of ['zh','ja'] as const) {
    assert.match(areaTerm('b3f-c','',parent)![locale], /3.*C$/);
    assert.match(areaTerm('1f-route-216','',parent)![locale], /216/);
    assert.notEqual(areaTerm('exterior-snowfall','',parent)![locale], areaTerm('exterior-blizzard','',parent)![locale]);
  }
  assert.equal(areaTerm('b1f-unknown','',parent), undefined);
});

test('area directions retain the exact road number and localized compass order', () => {
  const route = { ...parent, en: 'Route 27 east segment' };
  assert.deepEqual(areaTerm('', 'Road 27', route), { zh: '27 号道路', ja: '27番道路' });
  assert.equal(areaTerm('', 'Road 2', route), undefined);
  assert.equal(areaTerm('', 'Road 27 west', route), undefined);
  assert.deepEqual(areaTerm('south-east-of-route-129', '', parent),
    { zh: '129 号道路东南侧', ja: '129番道路の南東側' });
  assert.equal(areaTerm('near-of-route-129', '', parent), undefined);
  const slug = 'east-towards-eterna-city';
  assert.equal(areaTerm(slug, '', parent), undefined);
  assert.deepEqual(areaTerm(slug, '', parent, id => id === 'eterna-city' ? parent : undefined),
    { zh: '东段 · 往百代市', ja: '東側 · ハクタイシティ方面' });
});

test('subareas distinguish tide, pillar order, rooms and basements', () => {
  for (const locale of ['zh', 'ja'] as const) {
    const terms = ['low-tide', 'high-tide', 'pillar-1', 'pillar-2', 'pillar-3', 'between-pillars-1-and-2',
      'between-pillars-2-and-3', 'bf1', 'room-1', 'b2f-left', 'b2f-right'];
    const labels = terms.map(id => areaTerm(id, '', parent)?.[locale]);
    assert.ok(labels.every(Boolean));
    assert.equal(new Set(labels).size, terms.length);
  }
  assert.equal(areaTerm('pillar-4', '', parent), undefined);
});
