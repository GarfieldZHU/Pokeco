export type TimePeriod = 'morning' | 'day' | 'dusk' | 'night';
export type TimeMode = 'auto' | TimePeriod;
export type TimeState = Readonly<{ mode: TimeMode; resolved: TimePeriod; enabled: boolean }>;
export const TIME_PERIODS = ['morning', 'day', 'dusk', 'night'] as const;
export const TIME_MODES = ['auto', ...TIME_PERIODS] as const;

export function isTimeMode(value: unknown): value is TimeMode {
  return TIME_MODES.includes(value as TimeMode);
}

export function localTimePeriod(date: Date): TimePeriod {
  const hour = date.getHours();
  return hour >= 4 && hour < 10 ? 'morning' : hour >= 10 && hour < 17 ? 'day'
    : hour >= 17 && hour < 20 ? 'dusk' : 'night';
}

/** Each atlas has its own clock. Only auto mode needs a timer. */
export class TimeClock {
  private listeners = new Set<(state: TimeState, previous: TimeState) => void>();
  subscribe(listener: (state: TimeState, previous: TimeState) => void) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  private state: TimeState;
  private timer?: ReturnType<typeof setInterval>;
  private visibilityListening = false;
  private readonly changed: (next: TimeState, previous: TimeState) => void;
  private readonly onVisibility = () => {
    if (typeof document !== 'undefined' && !document.hidden) this.refresh();
  };

  constructor(mode: TimeMode, enabled: boolean, changed: (next: TimeState, previous: TimeState) => void) {
    this.changed = changed;
    this.state = { mode, enabled, resolved: mode === 'auto' ? localTimePeriod(new Date()) : mode };
    this.watch();
  }

  get(): TimeState { return { ...this.state }; }

  activePeriod(): TimePeriod | undefined {
    return this.state.enabled && this.state.resolved !== 'day' ? this.state.resolved : undefined;
  }

  set(mode: TimeMode, enabled = this.state.enabled): void {
    this.commit({ mode, enabled, resolved: mode === 'auto' ? localTimePeriod(new Date()) : mode });
  }

  refresh(date = new Date()): void {
    if (this.state.mode === 'auto') this.commit({ ...this.state, resolved: localTimePeriod(date) });
  }

  private commit(next: TimeState): void {
    const previous = this.state;
    if (next.mode === previous.mode && next.resolved === previous.resolved && next.enabled === previous.enabled) return;
    this.state = next;
    if (previous.mode !== next.mode) this.watch();
    this.changed(this.get(), { ...previous });
    for (const listener of this.listeners) listener({ ...next }, { ...previous });
  }

  private watch(): void {
    this.stop();
    if (this.state.mode !== 'auto') return;
    this.timer = setInterval(() => this.refresh(), 60_000);
    if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
      document.addEventListener('visibilitychange', this.onVisibility);
      this.visibilityListening = true;
    }
  }

  destroy(): void { this.stop(); this.listeners.clear(); }

  private stop(): void {
    if (this.timer !== undefined) clearInterval(this.timer);
    this.timer = undefined;
    if (this.visibilityListening) {
      document.removeEventListener('visibilitychange', this.onVisibility);
      this.visibilityListening = false;
    }
  }
}
