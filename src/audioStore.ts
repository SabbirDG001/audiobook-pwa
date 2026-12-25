import { DriveError, fetchMedia, sleep, withRetry } from './drive';
import type { Book, Part } from './types';

const CACHE = 'audiobook-pwa-audio', SILENCE_MS = 60_000;
const open = () => caches.open(CACHE);
const keyOf = (id: string) => `audio/${id}`;

type Chunks = Uint8Array<ArrayBuffer>[];
const sizeOf = (chunks: Chunks) => chunks.reduce((n, c) => n + c.length, 0);

/** Downloads one part whole, for saving and for getting the next part ready. What arrives goes into `got`, so a later call can go on from there. */
export async function fetchPart(part: Part, onBytes?: (n: number) => void, signal?: AbortSignal, got: Chunks = []): Promise<Blob> {
  const stop = new AbortController(), cancel = () => stop.abort();
  if (signal?.aborted) cancel();
  signal?.addEventListener('abort', cancel);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const heard = () => { clearTimeout(timer); timer = setTimeout(cancel, SILENCE_MS); };
  try {
    heard();
    let bytes = sizeOf(got);
    if (!bytes || bytes !== part.size) {
      const res = await fetchMedia(part, stop.signal, bytes), reader = res.body!.getReader();
      if (res.status !== 206) got.length = bytes = 0;
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        heard(); got.push(value); bytes += value.length; onBytes?.(bytes);
      }
    }
    if (part.size && bytes !== part.size) { if (bytes > part.size) got.length = 0; throw new DriveError(200, 'incomplete'); }
    return new Blob(got, { type: part.mimeType });
  } catch (e) {
    if (e instanceof DriveError || signal?.aborted) throw e;
    throw new DriveError(0, 'network');
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', cancel); }
}

export const audioStore = {
  async savedIds(): Promise<Set<string>> { return new Set((await (await open()).keys()).map(r => r.url.split('/').pop()!)); },
  async blob(partId: string): Promise<Blob | null> { return (await (await (await open()).match(keyOf(partId)))?.blob()) ?? null; },
  async save(part: Part, onBytes?: (n: number) => void, signal?: AbortSignal, got?: Chunks) {
    const blob = await fetchPart(part, onBytes, signal, got);
    await (await open()).put(keyOf(part.id), new Response(blob, { headers: { 'content-type': part.mimeType } }));
    if (signal?.aborted) { await audioStore.remove([part.id]); signal.throwIfAborted(); }
  },
  async remove(partIds: string[]) { const c = await open(); await Promise.all(partIds.map(id => c.delete(keyOf(id)))); },
  async usage() { const e = await navigator.storage?.estimate?.().catch(() => undefined); return { used: e?.usage ?? 0, available: e?.quota ?? 0 }; },
};

/** One per part. `held` was paused by the person, `offline` waits for the internet. Speed is in bytes a second. */
export type Download = { bookId: string; partId: string; size: number; bytes: number; speed: number; state: 'waiting' | 'saving' | 'held' | 'offline' | 'failed'; message?: string };
export type Match = (d: Download) => boolean;
type Entry = { d: Download; part: Part; stop: AbortController; got: Chunks };
type Deps = {
  store: Pick<typeof audioStore, 'save' | 'savedIds'>; onSaved: (partId: string) => void;
  online?: () => boolean; onOnline?: (fn: () => void) => void; wait?: (ms: number) => Promise<void>;
};
const TELL_EVERY = 500, SPEED_OVER = 8;

/** Saves parts one at a time, in the order they were asked for. */
export function createDownloader({ store, onSaved, online = () => navigator.onLine, onOnline = fn => addEventListener('online', fn), wait = sleep }: Deps) {
  let entries: Entry[] = [], running = false;
  const listeners = new Set<(list: Download[]) => void>();
  const tell = () => { const list = entries.map(e => ({ ...e.d })); listeners.forEach(fn => fn(list)); };
  const mark = (match: Match, change: Partial<Download>) => { for (const e of entries) if (match(e.d)) Object.assign(e.d, { speed: 0, message: undefined }, change); tell(); };
  /** Stops the request of matching parts. A new signal is ready for the next try. */
  const halt = (match: Match) => { for (const e of entries) if (match(e.d)) { e.stop.abort(); e.stop = new AbortController(); } };

  async function save(e: Entry) {
    const { d, part } = e, { signal } = e.stop, seen: [number, number][] = [];
    if ((await store.savedIds()).has(part.id) || signal.aborted) return signal.throwIfAborted();
    mark(x => x === d, { state: 'saving' });
    // Speed is measured over the last few seconds, so that it does not jump about.
    const timer = setInterval(() => {
      seen.push([Date.now(), d.bytes]); if (seen.length > SPEED_OVER) seen.shift();
      const [from, before] = seen[0]!, seconds = (Date.now() - from) / 1000;
      d.speed = seconds ? Math.max(0, d.bytes - before) / seconds : 0;
      tell();
    }, TELL_EVERY);
    seen.push([Date.now(), d.bytes]);
    const waitOrStop = (ms: number) => new Promise<void>((ok, no) => { signal.addEventListener('abort', () => no(signal.reason), { once: true }); void wait(ms).then(ok); });
    try {
      await withRetry(() => { signal.throwIfAborted(); return store.save(part, n => { if (!signal.aborted) d.bytes = n; }, signal, e.got); }, waitOrStop);
      onSaved(part.id);
    } finally { clearInterval(timer); }
  }
  function failed(d: Download, err: unknown) {
    const drive = err instanceof DriveError ? err : undefined, full = (err as Error).name === 'QuotaExceededError';
    // A full phone stops everything and a bad connection the whole book. Else only this part is at fault.
    const also: Match = x => x === d || (x.state === 'waiting' && (full || (!!drive?.retryable && x.bookId === d.bookId)));
    mark(also, { state: 'failed', message: drive ? drive.help : full ? 'Your phone is out of space. Delete a download, then try again.' : 'The download could not be saved. Try again.' });
  }
  async function run() {
    if (running) return;
    running = true;
    let lock: WakeLockSentinel | undefined;
    try { lock = await navigator.wakeLock?.request('screen'); } catch { /* not allowed right now */ }
    for (let e; (e = entries.find(x => x.d.state === 'waiting'));) {
      const { d } = e, { signal } = e.stop, waits: Match = x => x === d || x.state === 'waiting';
      if (!online()) { mark(waits, { state: 'offline' }); break; }
      try { await save(e); entries = entries.filter(x => x !== e); tell(); }
      catch (err) {
        if (signal.aborted) continue; // Paused or cancelled: its state is already right.
        if (!online()) mark(waits, { state: 'offline' }); else failed(d, err);
      }
    }
    running = false;
    lock?.release().catch(() => {});
  }
  const wake = (match: Match) => { mark(match, { state: 'waiting' }); void run(); };
  onOnline(() => wake(d => d.state === 'offline'));

  return {
    add(book: Book, parts: Part[] = book.parts, held = false) {
      const known = new Set(entries.map(e => e.d.partId));
      for (const part of parts) if (!known.has(part.id)) entries.push({ d: { bookId: book.id, partId: part.id, size: part.size, bytes: 0, speed: 0, state: held ? 'held' : 'waiting' }, part, stop: new AbortController(), got: [] });
      if (held) tell(); else wake(d => d.bookId === book.id && d.state === 'failed' && parts.some(p => p.id === d.partId));
    },
    pause(match: Match) { const active: Match = d => match(d) && d.state !== 'held' && d.state !== 'failed'; halt(active); mark(active, { state: 'held' }); },
    /** Also tries failed parts again. */
    resume(match: Match) { wake(d => match(d) && (d.state === 'held' || d.state === 'failed')); },
    cancel(match: Match) { halt(match); entries = entries.filter(e => !match(e.d)); tell(); },
    subscribe(fn: (list: Download[]) => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  };
}
