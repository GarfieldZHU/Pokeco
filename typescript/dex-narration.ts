import type { AtlasLocale } from './atlas-types.js';
import { element } from './dom.js';
import { mapCopy } from './map-copy.js';

type Entry = { text: string; locale?: string };
type State = 'idle' | 'starting' | 'playing' | 'stopped' | 'unavailable' | 'failed';
const defaults: Record<State, string> = {
  idle: '', starting: '正在准备朗读…', playing: '正在朗读图鉴条目。', stopped: '已停止朗读。',
  unavailable: '此设备没有适合此条目的本地语音。', failed: '图鉴朗读失败。请重试。',
};

export function entryVoice(voices: readonly SpeechSynthesisVoice[], entryLocale: string): SpeechSynthesisVoice | undefined {
  const normalize = (tag: string) => tag.toLowerCase().replaceAll('_', '-');
  const requested = normalize(entryLocale);
  const local = voices.filter(voice => voice.localService);
  const exact = local.find(voice => normalize(voice.lang) === requested);
  if (exact) return exact;
  const main = requested.split('-')[0];
  if (main === 'zh') {
    const traditional = ['zh-hant', 'zh-tw'].includes(requested);
    const suitable = traditional ? ['zh-tw', 'zh-hant'] : ['zh-cn', 'zh-sg', 'zh-hans', 'cmn-cn'];
    return local.find(voice => suitable.includes(normalize(voice.lang)));
  }
  return local.find(voice => normalize(voice.lang).split('-')[0] === main);
}

export function makeEntryNarration(entry: Entry, initialLanguage: AtlasLocale) {
  const root = element('div', 'dex-narration');
  const button = element('button', 'subtle-button');
  button.type = 'button';
  button.id = 'dex-entry-narration';
  button.setAttribute('aria-describedby', 'dex-narration-status');
  const status = element('p', 'dex-narration-status');
  status.id = 'dex-narration-status';
  status.setAttribute('role', 'status');
  root.append(button, status);
  let language = initialLanguage;
  let state: State = 'idle';
  let current: SpeechSynthesisUtterance | undefined;

  function render(next: State): void {
    state = next;
    button.textContent = mapCopy(current ? '停止朗读' : '朗读图鉴条目', language);
    status.textContent = defaults[state] ? mapCopy(defaults[state], language) : '';
  }

  function stop(): void {
    if (!current) return;
    current = undefined;
    window.speechSynthesis.cancel();
    render('stopped');
  }

  button.addEventListener('click', () => {
    if (current) { stop(); return; }
    const synth = window.speechSynthesis;
    const create = window.SpeechSynthesisUtterance;
    const voice = synth && create && entry.locale ? entryVoice(synth.getVoices(), entry.locale) : undefined;
    if (!voice) { render('unavailable'); return; }
    const request = new create(entry.text);
    request.lang = voice.lang;
    request.voice = voice;
    request.onstart = () => { if (current === request) render('playing'); };
    request.onend = () => {
      if (current !== request) return;
      current = undefined;
      render('idle');
    };
    request.onerror = () => {
      if (current !== request) return;
      current = undefined;
      render('failed');
    };
    current = request;
    render('starting');
    try { synth.speak(request); } catch { current = undefined; render('failed'); }
  });
  render('idle');
  return { root, stop, setLanguage(next: AtlasLocale) {
    if (language === next) return;
    language = next;
    stop();
    render(state);
  } };
}
