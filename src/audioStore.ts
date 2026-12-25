import { DriveError, fetchMedia, sleep, withRetry } from './drive';
import type { Book, Part } from './types';

const CACHE = 'audiobook-pwa-audio', SILENCE_MS = 60_000;
const open = () => caches.open(CACHE);
const keyOf = (id: string) => `audio/${id}`;

/** Downloads one part whole. Used for saving and for getting the next part ready. */
export async function fetchPart(part: Part, onBytes?: (n: number) => void, signal?: AbortSignal): Promise<Blob> {
  const stop = new AbortController(), cancel = () => stop.abort();
  if (signal?.aborted) cancel();
  signal?.addEventListener('abort', cancel);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const heard = () => { clearTimeout(timer); timer = setTimeout(cancel, SILENCE_MS); };
  try {
    heard();
    const res = await fetchMedia(part, stop.signal), reader = res.body!.getReader(), chunks: Uint8Array<ArrayBuffer>[] = [];
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      heard(); chunks.push(value); bytes += value.length; onBytes?.(bytes);
    }
    if (part.size && bytes !== part.size) throw new DriveError(200, 'incomplete');
    return new Blob(chunks, { type: part.mimeType });
  } catch (e) {
    if (e instanceof DriveError || signal?.aborted) throw e;
    throw new DriveError(0, 'network');
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', cancel); }
}

export const audioStore = {
  async savedIds(): Promise<Set<string>> { return new Set((await (await open()).keys()).map(r => r.url.split('/').pop()!)); },
  async blob(partId: string): Promise<Blob | null> { return (await (await (await open()).match(keyOf(partId)))?.blob()) ?? null; },
  async save(part: Part, onBytes?: (n: number) => void, signal?: AbortSignal) {
    const blob = await fetchPart(part, onBytes, signal);
    await (await open()).put(keyOf(part.id), new Response(blob, { headers: { 'content-type': part.mimeType } }));
    if (signal?.aborted) { await audioStore.remove([part.id]); signal.throwIfAborted(); }
  },
  async remove(partIds: string[]) { const c = await open(); await Promise.all(partIds.map(id => c.delete(keyOf(id)))); },
  async usage() { const e = await navigator.storage?.estimate?.().catch(() => undefined); return { used: e?.usage ?? 0, available: e?.quota ?? 0 }; },
};

/** One per book. `partId` and `bytes` describe the part being saved now. */
export type Job = { bookId: string; partId: string; bytes: number; total: number; state: 'waiting' | 'saving' | 'paused' | 'failed'; message?: string };
type Entry = { job: Job; parts: Part[]; stop: AbortController };
type Deps = {
  store: Pick<typeof audioStore, 'save' | 'savedIds'>; onSaved: (partId: string) => void;
  online?: () => boolean; onOnline?: (fn: () => void) => void; wait?: (ms: number) => Promise<void>;
};

export function createDownloader({ store, onSaved, online = () => navigator.onLine, onOnline = fn => addEventListener('online', fn), wait = sleep }: Deps) {
  let entries: Entry[] = [], running = false;
  const listeners = new Set<(jobs: Job[]) => void>();
  const tell = () => { const jobs = entries.map(e => ({ ...e.job })); listeners.forEach(fn => fn(jobs)); };
  const update = (e: Entry, change: Partial<Job>) => { Object.assign(e.job, change); tell(); };
  const drop = (e: Entry) => { entries = entries.filter(x => x !== e); tell(); };

  async function saveBook(e: Entry) {
    const saved = await store.savedIds(), { signal } = e.stop;
    const waitOrStop = (ms: number) => new Promise<void>((ok, no) => { signal.addEventListener('abort', () => no(signal.reason), { once: true }); void wait(ms).then(ok); });
    while (e.parts.length && !e.stop.signal.aborted) {
      const part = e.parts[0]!;
      if (!saved.has(part.id)) {
        update(e, { state: 'saving', partId: part.id, bytes: 0, total: part.size, message: undefined });
        let shown = 0;
        await withRetry(() => {
          e.stop.signal.throwIfAborted(); shown = 0;
          return store.save(part, n => { if (n - shown > 250_000) { shown = n; update(e, { bytes: n }); } }, e.stop.signal);
        }, waitOrStop);
        onSaved(part.id);
      }
      e.parts.shift();
    }
  }
  async function run() {
    if (running) return;
    running = true;
    let lock: WakeLockSentinel | undefined;
    try { lock = await navigator.wakeLock?.request('screen'); } catch { /* not allowed right now */ }
    for (let e; (e = entries.find(x => x.job.state === 'waiting'));) {
      try { await saveBook(e); drop(e); }
      catch (err) {
        if (e.stop.signal.aborted) drop(e);
        else if (!online()) update(e, { state: 'paused' });
        else update(e, { state: 'failed', message: err instanceof DriveError ? err.help : (err as Error).name === 'QuotaExceededError' ? 'Your phone is out of space. Remove a download, then try again.' : 'The download could not be saved. Try again.' });
      }
    }
    running = false;
    lock?.release().catch(() => {});
  }
  const resume = (match: (j: Job) => boolean) => { for (const e of entries) if (match(e.job)) e.job.state = 'waiting'; tell(); void run(); };
  onOnline(() => resume(j => j.state === 'paused'));

  return {
    add(book: Book, parts: Part[] = book.parts) {
      const old = entries.find(e => e.job.bookId === book.id);
      if (old) { old.parts.push(...parts.filter(p => !old.parts.some(q => q.id === p.id))); return resume(j => j === old.job && j.state === 'failed'); }
      entries.push({ job: { bookId: book.id, partId: parts[0]?.id ?? '', bytes: 0, total: 0, state: 'waiting' }, parts: [...parts], stop: new AbortController() });
      tell(); void run();
    },
    stop(bookId: string) { const e = entries.find(x => x.job.bookId === bookId); if (e) { e.stop.abort(); drop(e); } },
    retry(bookId: string) { resume(j => j.bookId === bookId && j.state === 'failed'); },
    subscribe(fn: (jobs: Job[]) => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  };
}
