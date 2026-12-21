import { element } from './dom.js';

export function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id}`);
  return element as T;
}

export function sourceLink(url: string, label: string): HTMLAnchorElement {
  const link = element('a', 'reference-link', label);
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

export async function fetchAsset(url: string): Promise<Response> {
  const response = await fetch(new URL(url, import.meta.url));
  if (!response.ok) throw new Error(`Could not load ${url}: ${response.status}`);
  return response;
}

export async function fetchJson<T>(url: string): Promise<T> {
  return (await fetchAsset(url)).json() as Promise<T>;
}

export function onDetailActivation(control: HTMLButtonElement, open: () => void): void {
  control.setAttribute('aria-keyshortcuts', 'Enter');
  control.addEventListener('dblclick', open);
  control.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (!event.repeat) open();
  });
}

export function loadingError(container: HTMLElement, message: string, retry: () => void, retryLabel = '重试'): void {
  const button = element('button', 'subtle-button', retryLabel);
  button.type = 'button';
  button.addEventListener('click', retry);
  container.replaceChildren(element('span', '', message), button);
}
