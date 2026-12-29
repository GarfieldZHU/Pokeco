import type { Encounter, EncounterOption } from './encounter-data.js';
import type { TimePeriod } from './time-of-day.js';

const ALL_PERIODS = 15;
export type EncounterTimeEvidence = 'restricted' | 'unrestricted' | 'detailed' | 'unknown';
export type EncounterTime = { mask: number; evidence: EncounterTimeEvidence };
const coarse: Record<string, number> = { 'time-morning': 1, 'time-day': 2 | 4, 'time-dusk': 4, 'time-night': 8 };
const hours: Record<string, number> = {
  'time-04-00-to-19-59': 1 | 2 | 4,
  'time-20-00-to-21-59': 8,
  'time-21-00-to-03-59': 8,
};

export function periodMask(period: TimePeriod): number {
  return { morning: 1, day: 2, dusk: 4, night: 8 }[period];
}

// PKHeX stores excluded periods in day, night, dusk, dawn order.
// Keep the raw condition ID and translate only its display availability.
function scarletVioletMask(slug: string): number | undefined {
  const match = /^time-pkhex-sv-mask-([0-9]|1[0-5])$/.exec(slug);
  if (!match) return;
  const available = 15 ^ Number(match[1]);
  return ((available & 8) >> 3) | ((available & 1) << 1) | (available & 4) | ((available & 2) << 2);
}

/** Match any overlap with a period. Exact hour/minute restrictions remain visible. */
export function encounterTime(row: Encounter, conditions: ReadonlyMap<number, string>, explicitDusk = false): EncounterTime {
  let mask = 0;
  let evidence: EncounterTimeEvidence = 'unrestricted';
  for (let i = 9; i < row.length; i++) {
    const slug = conditions.get(row[i]);
    if (!slug?.startsWith('time-')) continue;
    if (Object.hasOwn(coarse, slug)) {
      mask |= slug === 'time-day' && explicitDusk ? 2 : coarse[slug];
    } else if (Object.hasOwn(hours, slug) || slug.startsWith('time-minute-')) {
      mask |= hours[slug] ?? ALL_PERIODS;
      evidence = 'detailed';
    } else {
      const sv = scarletVioletMask(slug);
      if (!sv) return { mask: ALL_PERIODS, evidence: 'unknown' };
      mask |= sv;
    }
    if (evidence === 'unrestricted') evidence = 'restricted';
  }
  return { mask: mask || ALL_PERIODS, evidence };
}

export function encounterTimeConditions(conditions: readonly EncounterOption[]): ReadonlyMap<number, string> {
  return new Map(conditions.filter(option => option.slug?.startsWith('time-')).map(option => [option.id, option.slug!]));
}
