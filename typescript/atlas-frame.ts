import { AtlasError, type AtlasController, type AtlasErrorCode, type AtlasEvent, type AtlasEventPayloads } from './atlas-types.js';

const CHANNEL = 'pokeco-atlas';
const LIMIT = 65536;
const TIMEOUT = 8000;
const METHODS = ['getState', 'getTimeOfDay', 'setTimeOfDay', 'setLightingEnabled', 'getTerrainEffects', 'setTerrainEffects', 'setRoadStyle', 'getLocale', 'setLocale', 'setView', 'goBack', 'setCamera', 'fitBounds', 'focusTownExterior', 'focusSurfaceDetail', 'focusFeature', 'setSelection',
  'setLayerVisibility', 'listLayers', 'listBuildingCategories', 'setBuildingCategoryVisibility', 'listBuildings', 'updateBuildings', 'followTransfer', 'setOverlay', 'updateOverlay', 'removeOverlay', 'queryRenderedFeatures'] as const;
const EVENTS = ['localechange', 'timechange', 'viewchange', 'selectionchange', 'cameraidle', 'layerchange', 'buildingchange', 'featureactivate', 'error'] as const;
type Method = typeof METHODS[number];
type EventName = typeof EVENTS[number];
type Arguments<K extends Method> = Parameters<AtlasController[K]>;
type Result<K extends Method> = Awaited<ReturnType<AtlasController[K]>>;
type BridgeMessage = {
  channel: typeof CHANNEL;
  version: 1;
  session: string;
  kind: 'hello' | 'ready' | 'call' | 'reply' | 'event' | 'close';
  id?: number;
  method?: Method;
  args?: unknown[];
  value?: unknown;
  error?: { code: AtlasErrorCode; message: string };
};

export interface AtlasFrame {
  request<K extends Method>(method: K, ...args: Arguments<K>): Promise<Result<K>>;
  on<K extends EventName>(event: K, listener: (detail: AtlasEvent<K>) => void): () => void;
  destroy(): void;
}

export function exactFrameOrigin(input: string): string {
  try {
    const url = new URL(input);
    if ((url.protocol === 'https:' || url.protocol === 'http:') && url.origin === input) return url.origin;
  } catch {
    // Report a stable API error for invalid origins.
  }
  throw new AtlasError('INVALID_ARGUMENT', 'An exact HTTP(S) iframe origin is required');
}

export function atlasFrameMessage(event: MessageEvent, origin: string, source: Window): BridgeMessage | undefined {
  if (event.origin !== origin || event.source !== source) return;
  const message = event.data as BridgeMessage | undefined;
  if (!message || message.channel !== CHANNEL || message.version !== 1
    || typeof message.session !== 'string' || !/^[a-f0-9-]{36}$/.test(message.session)
    || !['hello', 'ready', 'call', 'reply', 'event', 'close'].includes(message.kind)) return;
  try { if (JSON.stringify(message).length <= LIMIT) return message; } catch { /* Unsupported message value. */ }
}

function packet(session: string, kind: BridgeMessage['kind'], fields: Partial<BridgeMessage> = {}): BridgeMessage {
  return { channel: CHANNEL, version: 1, session, kind, ...fields };
}

export function exposeAtlasFrame(controller: AtlasController, parentOrigin: string): () => void {
  const origin = exactFrameOrigin(parentOrigin);
  const parent = window.parent;
  if (parent === window) return () => {};
  const lifetime = new AbortController();
  let session: string | undefined;
  let lastRequest = 0;
  function send(message: BridgeMessage): void { parent.postMessage(message, origin); }
  const unsubscribe = EVENTS.map(event => controller.on(event, detail => {
    if (session) send(packet(session, 'event', { value: detail }));
  }));
  window.addEventListener('message', async event => {
    const message = atlasFrameMessage(event, origin, parent);
    if (!message) return;
    if (message.kind === 'hello') {
      if (session !== message.session) lastRequest = 0;
      session = message.session;
      send(packet(session, 'ready'));
      return;
    }
    if (!session || session !== message.session) return;
    if (message.kind === 'close') { session = undefined; return; }
    if (message.kind !== 'call' || !message.method || !METHODS.includes(message.method)
      || !Number.isSafeInteger(message.id) || message.id! <= lastRequest
      || !Array.isArray(message.args) || message.args.length > 2) return;
    const id = message.id!;
    lastRequest = id;
    const selected = session;
    try {
      // Only allowlisted controller methods are callable. Each validates its own argument domain.
      const method = controller[message.method] as (...args: unknown[]) => unknown;
      const value = await method.apply(controller, message.args);
      if (session === selected && !lifetime.signal.aborted) send(packet(selected, 'reply', { id, value }));
    } catch (error) {
      const failure = error instanceof AtlasError
        ? { code: error.code, message: error.message }
        : { code: 'INVALID_ARGUMENT' as const, message: 'Could not execute atlas frame command' };
      if (session === selected && !lifetime.signal.aborted) send(packet(selected, 'reply', { id, error: failure }));
    }
  }, { signal: lifetime.signal });
  return () => {
    if (session) send(packet(session, 'close'));
    session = undefined;
    lifetime.abort();
    for (const close of unsubscribe) close();
  };
}

export async function attachAtlasFrame(iframe: HTMLIFrameElement, options: { origin: string }): Promise<AtlasFrame> {
  const origin = exactFrameOrigin(options.origin);
  const child = iframe?.contentWindow;
  if (!child) throw new AtlasError('INVALID_ARGUMENT', 'The iframe must be attached');
  const session = crypto.randomUUID();
  const life = new AbortController();
  const listeners = new Map<EventName, Set<(event: AtlasEvent<EventName>) => void>>();
  const calls = new Map<number, { resolve(value: unknown): void; reject(error: AtlasError): void; timer: ReturnType<typeof setTimeout> }>();
  let id = 0;
  let connected = false;
  const send = (kind: BridgeMessage['kind'], fields?: Partial<BridgeMessage>) =>
    child.postMessage(packet(session, kind, fields), origin);
  function destroy(): void {
    if (life.signal.aborted) return;
    if (connected) send('close');
    life.abort();
    listeners.clear();
    for (const call of calls.values()) {
      clearTimeout(call.timer);
      call.reject(new AtlasError('DISPOSED', 'Atlas frame disconnected'));
    }
    calls.clear();
  }

  await new Promise<void>((resolve, reject) => {
    const hello = setInterval(() => send('hello'), 250);
    const timeout = setTimeout(() => {
      clearInterval(hello);
      destroy();
      reject(new AtlasError('ASSET_UNAVAILABLE', 'The atlas frame did not complete discovery'));
    }, TIMEOUT);
    iframe.addEventListener('load', () => {
      if (connected) destroy();
      else send('hello');
    }, { signal: life.signal });
    window.addEventListener('message', event => {
      const message = atlasFrameMessage(event, origin, child);
      if (!message || message.session !== session) return;
      if (message.kind === 'ready' && !connected) {
        clearInterval(hello);
        clearTimeout(timeout);
        connected = true;
        resolve();
      } else if (message.kind === 'close' && connected) destroy();
      else if (message.kind === 'reply' && connected) {
        const pending = calls.get(message.id!);
        if (!pending) return;
        calls.delete(message.id!);
        clearTimeout(pending.timer);
        if (message.error) pending.reject(new AtlasError(message.error.code, message.error.message));
        else pending.resolve(message.value);
      } else if (message.kind === 'event' && connected) {
        const detail = message.value as AtlasEvent<EventName>;
        if (!detail || !EVENTS.includes(detail.type)) return;
        for (const listener of listeners.get(detail.type) ?? []) {
          try { listener(structuredClone(detail)); } catch (error) { console.error(error); }
        }
      }
    }, { signal: life.signal });
    send('hello');
  });

  return {
    async request<K extends Method>(method: K, ...args: Arguments<K>): Promise<Result<K>> {
      if (life.signal.aborted) throw new AtlasError('DISPOSED', 'Atlas frame disconnected');
      if (!METHODS.includes(method) || JSON.stringify(args).length > LIMIT - 512) {
        throw new AtlasError('INVALID_ARGUMENT', 'Invalid atlas frame command');
      }
      const requestId = ++id;
      return new Promise<Result<K>>((resolve, reject) => {
        const timer = setTimeout(() => {
          calls.delete(requestId);
          reject(new AtlasError('ASSET_UNAVAILABLE', 'Atlas frame request timed out'));
        }, TIMEOUT);
        calls.set(requestId, { resolve: value => resolve(value as Result<K>), reject, timer });
        try {
          send('call', { id: requestId, method, args });
        } catch {
          calls.delete(requestId);
          clearTimeout(timer);
          reject(new AtlasError('INVALID_ARGUMENT', 'Atlas frame arguments must be structured-clone data'));
        }
      });
    },
    on(type, listener) {
      if (life.signal.aborted) throw new AtlasError('DISPOSED', 'Atlas frame disconnected');
      const set = listeners.get(type) ?? new Set();
      const callback = listener as (event: AtlasEvent<EventName>) => void;
      listeners.set(type, set);
      set.add(callback);
      return () => { set.delete(callback); };
    },
    destroy,
  };
}
