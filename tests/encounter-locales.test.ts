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
