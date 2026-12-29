import { TIME_MODES, isTimeMode, type TimeMode, type TimeState } from './time-of-day.js';

const names: Record<TimeMode, string> = { auto: '本地时间', morning: '朝', day: '昼', dusk: '夕', night: '夜' };
export function timeLabel(mode: TimeMode, translate: (key: string) => string): string { return translate(names[mode]); }

export type TimeControls = { refresh: (state: TimeState, translate: (key: string) => string) => void };

export function createTimeControls(root: HTMLElement, update: (mode: TimeMode, enabled: boolean) => void): TimeControls {
  const field = document.createElement('fieldset');
  field.className = 'lighting-fields';
  const toggle = document.createElement('label');
  const check = document.createElement('input');
  check.type = 'checkbox';
  check.dataset.lightingEnabled = '';
  const caption = document.createElement('span');
  toggle.append(check, caption);
  const mode = document.createElement('label');
  const modeLabel = document.createElement('span');
  const select = document.createElement('select');
  select.dataset.timeMode = '';
  const options = TIME_MODES.map(value => {
    const option = document.createElement('option');
    option.value = value;
    select.append(option);
    return option;
  });
  mode.append(modeLabel, select);
  const status = document.createElement('output');
  status.dataset.resolvedTime = '';
  status.setAttribute('aria-live', 'off');
  field.append(toggle, mode, status);
  root.append(field);
  const change = () => { if (isTimeMode(select.value)) update(select.value, check.checked); };
  check.addEventListener('change', change);
  select.addEventListener('change', () => { check.checked = true; change(); });
  return {
    refresh(state, translate) {
      check.checked = state.enabled;
      caption.textContent = translate('昼夜光照');
      modeLabel.textContent = translate('地图时段');
      select.value = state.mode;
      for (const option of options) option.textContent = timeLabel(option.value as TimeMode, translate);
      status.textContent = state.mode === 'auto' ? translate('本地时段') + ' · ' + timeLabel(state.resolved, translate) : '';
      status.hidden = !status.textContent;
    },
  };
}
