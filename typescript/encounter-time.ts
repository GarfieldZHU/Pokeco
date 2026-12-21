import type { Encounter, EncounterOption } from './encounter-data.js';
import type { TimePeriod } from './time-of-day.js';

const ALL_PERIODS = 15;
export type EncounterTimeEvidence = 'restricted' | 'unrestricted' | 'detailed';
export type EncounterTime = { mask: number; evidence: EncounterTimeEvidence };
const coarse: Record<string, number> = { 'time-morning': 1, 'time-day': 2 | 4, 'time-dusk': 4, 'time-night': 8 };

export function periodMask(period: TimePeriod): number {
  return { morning: 1, day: 2, dusk: 4, night: 8 }[period];
}

/** Dusk shares the source day bucket unless that version has an explicit dusk record. */
export function encounterTime(row: Encounter, conditions: ReadonlyMap<number, string>, explicitDusk = false): EncounterTime {
  const times = row.slice(9).map(id => conditions.get(id)).filter(slug => slug?.startsWith('time-'));
  if (!times.length) return { mask: ALL_PERIODS, evidence: 'unrestricted' };
  let mask = 0;
  for (const slug of times) {
    if (!slug || !(slug in coarse)) return { mask: ALL_PERIODS, evidence: 'detailed' };
    mask |= slug === 'time-day' && explicitDusk ? 2 : coarse[slug];
  }
  return { mask, evidence: 'restricted' };
}

export function encounterTimeConditions(conditions: readonly EncounterOption[]): ReadonlyMap<number, string> {
  return new Map(conditions.filter(option => option.slug?.startsWith('time-')).map(option => [option.id, option.slug!]));
}
