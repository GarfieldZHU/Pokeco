import type { AtlasLocale } from './atlas-types.js';
import { mapCopy } from './map-copy.js';

const REPO_OWNER = 'GarfieldZHU';
const REPO_NAME = 'Pokeco';
const REPO_URL = `https://github.com/${REPO_OWNER}/${REPO_NAME}`;
const STAR_API_URL = `https://api.github.com/user/starred/${REPO_OWNER}/${REPO_NAME}`;

const KEY_STARRED = 'pokeco-github-starred';
const KEY_DISMISSED = 'pokeco-github-star-dismissed';
const KEY_SEEN = 'pokeco-github-star-seen';
const TOKEN_KEYS = ['pokeco-github-oauth', 'pokeco-github-token', 'github_oauth_token', 'gh_token'] as const;

const DISMISS_COOLDOWN_MS = 7 * 24 * 60 * 60 * 1000;
const FIRST_VISIT_DELAY_MS = 2200;
const LONG_BROWSE_DELAY_MS = 45000;
const AUTO_HIDE_MS = 12000;

interface StoredToken {
  storage: Storage;
  key: string;
  token: string;
}

function readStorage(storage: Storage, key: string): string | null {
  try { return storage.getItem(key); } catch { return null; }
}

function writeStorage(storage: Storage, key: string, value: string): void {
  try { storage.setItem(key, value); } catch { /* Storage is optional. */ }
}

function removeStorage(storage: Storage, key: string): void {
  try { storage.removeItem(key); } catch { /* Storage is optional. */ }
}

function captureTokenFromQuery(): void {
  try {
    const url = new URL(location.href);
    const token = url.searchParams.get('github_token')?.trim();
    if (!token) return;
    writeStorage(localStorage, TOKEN_KEYS[0], token);
    url.searchParams.delete('github_token');
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  } catch { /* Ignore URL restrictions. */ }
}

function findLocalOAuthToken(): StoredToken | undefined {
  for (const storage of [localStorage, sessionStorage]) {
    for (const key of TOKEN_KEYS) {
      const value = readStorage(storage, key)?.trim();
      if (value) return { storage, key, token: value };
    }
  }
  return undefined;
}

function authHeaders(token: string): HeadersInit {
  return {
    Authorization: `Bearer ${token}`,
    Accept: 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

async function isAlreadyStarred(token: string): Promise<boolean> {
  try {
    const response = await fetch(STAR_API_URL, { method: 'GET', headers: authHeaders(token) });
    return response.status === 204;
  } catch {
    return false;
  }
}

async function starRepoWithOAuth(stored: StoredToken): Promise<'starred' | 'fallback'> {
  try {
    const response = await fetch(STAR_API_URL, {
      method: 'PUT',
      headers: { ...authHeaders(stored.token), 'Content-Length': '0' },
    });
    if (response.status === 204 || response.status === 200 || response.status === 304) return 'starred';
    if (response.status === 401 || response.status === 403) removeStorage(stored.storage, stored.key);
    return 'fallback';
  } catch {
    return 'fallback';
  }
}

function openRepository(): void {
  const popup = window.open(REPO_URL, '_blank', 'noopener,noreferrer');
  if (!popup) location.assign(REPO_URL);
}

function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function initGitHubStar(getLocale: () => AtlasLocale): void {
  if (document.documentElement.dataset.embed) return;
  const container = document.getElementById('github-action');
  const popover = document.getElementById('github-star-popover');
  const starButton = document.getElementById('github-star-button');
  const starLabel = document.getElementById('github-star-label');
  const dismissButton = document.getElementById('github-star-dismiss');
  if (!container || !popover || !(starButton instanceof HTMLButtonElement) || !starLabel || !(dismissButton instanceof HTMLButtonElement)) {
    return;
  }

  captureTokenFromQuery();

  if (readStorage(localStorage, KEY_STARRED) === '1') return;
  const dismissedAt = Number(readStorage(localStorage, KEY_DISMISSED) ?? '0');
  if (Number.isFinite(dismissedAt) && dismissedAt > 0 && Date.now() - dismissedAt < DISMISS_COOLDOWN_MS) return;

  let showTimer = 0;
  let hideTimer = 0;
  let busy = false;
  let closed = false;

  const clearHideTimer = () => {
    if (hideTimer) {
      window.clearTimeout(hideTimer);
      hideTimer = 0;
    }
  };

  const hidePopover = (rememberDismiss: boolean) => {
    clearHideTimer();
    if (showTimer) {
      window.clearTimeout(showTimer);
      showTimer = 0;
    }
    closed = true;
    popover.classList.remove('is-visible');
    if (rememberDismiss) writeStorage(localStorage, KEY_DISMISSED, String(Date.now()));
    const delay = prefersReducedMotion() ? 0 : 200;
    window.setTimeout(() => {
      if (!popover.classList.contains('is-visible')) popover.hidden = true;
    }, delay);
  };

  const scheduleAutoHide = (ms = AUTO_HIDE_MS) => {
    clearHideTimer();
    hideTimer = window.setTimeout(() => {
      if (!busy && !popover.matches(':hover') && !popover.contains(document.activeElement)) {
        hidePopover(false);
      }
    }, ms);
  };

  const showPopover = () => {
    if (closed || !popover.hidden || document.visibilityState === 'hidden') return;
    writeStorage(localStorage, KEY_SEEN, '1');
    popover.hidden = false;
    requestAnimationFrame(() => popover.classList.add('is-visible'));
    scheduleAutoHide();
  };

  popover.addEventListener('pointerenter', clearHideTimer);
  popover.addEventListener('pointerleave', () => { if (!busy && !closed) scheduleAutoHide(5000); });
  popover.addEventListener('focusin', clearHideTimer);
  popover.addEventListener('focusout', () => { if (!busy && !closed) scheduleAutoHide(5000); });

  dismissButton.addEventListener('click', () => hidePopover(true));

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !popover.hidden) hidePopover(true);
  });

  document.addEventListener('pointerdown', event => {
    if (popover.hidden || busy) return;
    if (event.target instanceof Node && !container.contains(event.target)) hidePopover(false);
  });

  starButton.addEventListener('click', async () => {
    if (busy) return;
    busy = true;
    clearHideTimer();
    starButton.disabled = true;
    starButton.classList.remove('is-starring', 'is-starred');
    void starButton.offsetWidth;
    starButton.classList.add('is-starring', 'is-starred');
    starButton.setAttribute('aria-pressed', 'true');

    const stored = findLocalOAuthToken();
    const animDelay = prefersReducedMotion() ? 80 : 480;

    if (stored) {
      const [result] = await Promise.all([
        starRepoWithOAuth(stored),
        new Promise<void>(resolve => window.setTimeout(resolve, animDelay)),
      ]);
      if (result === 'starred') {
        writeStorage(localStorage, KEY_STARRED, '1');
        starLabel.dataset.mapText = '已点亮 Star';
        starLabel.textContent = mapCopy('已点亮 Star', getLocale());
        window.setTimeout(() => hidePopover(false), prefersReducedMotion() ? 600 : 1600);
        return;
      }
      openRepository();
      hidePopover(true);
      return;
    }

    writeStorage(localStorage, KEY_STARRED, '1');
    window.setTimeout(() => {
      openRepository();
      hidePopover(false);
    }, animDelay);
  });

  const firstVisit = readStorage(localStorage, KEY_SEEN) !== '1';
  const delay = firstVisit ? FIRST_VISIT_DELAY_MS : LONG_BROWSE_DELAY_MS;

  showTimer = window.setTimeout(async () => {
    showTimer = 0;
    if (closed) return;
    const stored = findLocalOAuthToken();
    if (stored && await isAlreadyStarred(stored.token)) {
      writeStorage(localStorage, KEY_STARRED, '1');
      return;
    }
    showPopover();
  }, delay);
}
