import type { AtlasLocale } from './atlas-types.js';
import { element } from './dom.js';
import { mapCopy } from './map-copy.js';

type Entry = { text: string; locale?: string };
type State = 'idle' | 'starting' | 'playing' | 'stopped' | 'unavailable' | 'failed';
const defaults: Record<State, string> = {
  idle: '', starting: '正在准备朗读…', playing: '正在朗读图鉴条目。', stopped: '已停止朗读。',
  unavailable: '此设备没有适合此条目的本地语音。', failed: '图鉴朗读失败。请重试。',
};

// Robotic / novelty local voices (e.g. Apple Eloquence) that read CJK text choppily character-by-character.
const LOW_QUALITY_VOICES = /^(eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley|albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox)\b/i;
const PREFERRED_VOICES = /(enhanced|premium|natural|neural|siri|tingting|ting-ting|meijia|sinji|kyoko|o-ren|hattori|samantha|daniel|karen|moira|tessa|xiaoxiao|yunxi|huihui|yaoyao)/i;

function voiceScore(voice: SpeechSynthesisVoice): number {
  let score = 0;
  if (voice.default) score += 20;
  if (PREFERRED_VOICES.test(voice.name)) score += 30;
  if (LOW_QUALITY_VOICES.test(voice.name)) score -= 50;
  return score;
}

export function normalizeNarrationText(text: string, entryLocale?: string): string {
  const cleaned = text.replace(/\s+/g, ' ').trim();
  const main = entryLocale?.toLowerCase().replaceAll('_', '-').split('-')[0];
  if (main === 'zh' || main === 'ja') {
    // Remove stray spaces introduced by replacing line/page breaks between CJK characters.
    return cleaned.replace(
      /([\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}，。！？、；：「」『』（）])\s+(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}])/gu,
      '$1',
    );
  }
  return cleaned;
}

export function entryVoice(voices: readonly SpeechSynthesisVoice[], entryLocale: string): SpeechSynthesisVoice | undefined {
  const normalize = (tag: string) => tag.toLowerCase().replaceAll('_', '-');
  const requested = normalize(entryLocale);
  const local = voices.filter(voice => voice.localService);
  const pickBest = (candidates: readonly SpeechSynthesisVoice[]) => {
    if (!candidates.length) return undefined;
    return [...candidates].sort((a, b) => voiceScore(b) - voiceScore(a))[0];
  };
  const exact = local.filter(voice => normalize(voice.lang) === requested);
  if (exact.length) return pickBest(exact);
  const main = requested.split('-')[0];
  if (main === 'zh') {
    const traditional = ['zh-hant', 'zh-tw'].includes(requested);
    const suitable = traditional ? ['zh-tw', 'zh-hant'] : ['zh-cn', 'zh-sg', 'zh-hans', 'cmn-cn'];
    return pickBest(local.filter(voice => suitable.includes(normalize(voice.lang))));
  }
  return pickBest(local.filter(voice => normalize(voice.lang).split('-')[0] === main));
}

export function makeEntryNarration(entry: Entry, initialLanguage: AtlasLocale) {
  // Warm up the browser's async local voice list without producing audio.
  window.speechSynthesis?.getVoices?.();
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
    const request = new create(normalizeNarrationText(entry.text, entry.locale));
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
