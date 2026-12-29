import { TimeClock, isTimeMode, type TimeMode } from './time-of-day.js';
import { encounterLink, dexResearchLink } from './encounter-data.js';

function preference() {
  let mode: TimeMode = 'day', enabled = false;
  try {
    const saved = JSON.parse(localStorage.getItem('pokeco-map-time') ?? 'null');
    if (isTimeMode(saved?.mode)) mode = saved.mode;
    if (typeof saved?.enabled === 'boolean') enabled = saved.enabled;
  } catch { /* Optional storage. */ }
  const params = new URLSearchParams(location.search);
  const time = params.get('time') ?? params.get('light');
  if (isTimeMode(time)) { mode = time; enabled = true; }
  if (time === 'off') enabled = false;
  if (['0','1'].includes(params.get('lighting') ?? '')) enabled = params.get('lighting') === '1';
  return { mode, enabled };
}

const initial = preference();
export let restoringTime = false;
export const demoClock = new TimeClock(initial.mode, initial.enabled, ({mode,enabled}, old) => {
  if (restoringTime || (mode === old.mode && enabled === old.enabled)) return;
  try { localStorage.setItem('pokeco-map-time', JSON.stringify({mode,enabled})); } catch { /* Optional storage. */ }
});

export function restoreTime() {
  const link = encounterLink(location.hash) ?? dexResearchLink(location.hash).link;
  if (!link.time && link.lighting === undefined) return;
  restoringTime = true;
  try { demoClock.set(link.time ?? demoClock.get().mode, link.lighting ?? true); }
  finally { restoringTime = false; }
}
