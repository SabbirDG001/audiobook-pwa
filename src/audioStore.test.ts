import { beforeEach, expect, test, vi } from 'vitest';
import { audioStore, createDownloader, type Job } from './audioStore';
import type { Book, Part } from './types';

const part = (id: string, size = 4): Part => ({ id, name: `${id}.mp3`, size, mimeType: 'audio/mpeg' });
const book = (id: string, ...parts: Part[]): Book => ({ id, title: id, genre: '', parts, sourceIds: ['s'] });
let fetcher: ReturnType<typeof vi.fn<typeof fetch>>;
beforeEach(async () => {
  await audioStore.remove([...await audioStore.savedIds()]);
  fetcher = vi.fn<typeof fetch>(async () => new Response('abcd')); vi.stubGlobal('fetch', fetcher);
});

test('saves a part and gives it back with its type', async () => {
  const seen: number[] = []; await audioStore.save(part('p1'), n => seen.push(n));
  const blob = await audioStore.blob('p1');
  expect(await blob!.text()).toBe('abcd'); expect(blob!.type).toBe('audio/mpeg'); expect(seen.at(-1)).toBe(4);
  expect([...await audioStore.savedIds()]).toEqual(['p1']);
  await audioStore.remove(['p1']); expect(await audioStore.blob('p1')).toBeNull();
});
test('a short download is refused and not kept', async () => {
  await expect(audioStore.save(part('p1', 10))).rejects.toMatchObject({ reason: 'incomplete' });
  expect((await audioStore.savedIds()).size).toBe(0);
});
test('a download that goes silent is dropped after a minute', async () => {
  vi.useFakeTimers();
  try {
    fetcher.mockImplementation(async (_u, init) => new Response(new ReadableStream({ start(c) { init!.signal!.addEventListener('abort', () => c.error(new DOMException('x', 'AbortError'))); } })));
    const failed = expect(audioStore.save(part('p1'))).rejects.toMatchObject({ reason: 'network', retryable: true });
    await vi.advanceTimersByTimeAsync(60_000); await failed;
  } finally { vi.useRealTimers(); }
});

function start(over: { online?: () => boolean } = {}) {
  let jobs: Job[] = [], back = () => {}; const saved: string[] = [];
  const d = createDownloader({ store: audioStore, wait: async () => {}, online: over.online ?? (() => true), onOnline: fn => { back = fn; }, onSaved: id => saved.push(id) });
  d.subscribe(j => { jobs = j; });
  return { d, saved, jobs: () => jobs, back: () => back() };
}
const until = (fn: () => void) => vi.waitFor(fn, { timeout: 1000, interval: 2 });

test('downloads one part at a time and skips saved ones', async () => {
  await audioStore.save(part('a')); fetcher.mockClear();
  let now = 0, most = 0;
  fetcher.mockImplementation(async () => { most = Math.max(most, ++now); await new Promise(r => setTimeout(r, 2)); now--; return new Response('abcd'); });
  const s = start(); s.d.add(book('x', part('a'), part('b'), part('c'))); s.d.add(book('y', part('d')));
  await until(() => expect(s.jobs()).toEqual([]));
  expect(s.saved).toEqual(['b', 'c', 'd']); expect(most).toBe(1);
});
test('stop cancels the request and the rest of the book', async () => {
  let signal: AbortSignal | undefined;
  fetcher.mockImplementation((_u, init) => new Promise((_r, no) => { signal = init!.signal!; signal.addEventListener('abort', () => no(new DOMException('x', 'AbortError'))); }));
  const s = start(); s.d.add(book('x', part('a'), part('b')));
  await until(() => expect(signal).toBeDefined()); s.d.stop('x');
  await until(() => expect(s.jobs()).toEqual([]));
  expect(signal!.aborted).toBe(true); expect(fetcher).toHaveBeenCalledTimes(1);
});
test('a full phone keeps earlier parts and says what to do', async () => {
  const real = audioStore.save, save = vi.spyOn(audioStore, 'save').mockImplementationOnce(real).mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'));
  const s = start(); s.d.add(book('x', part('a'), part('b'), part('c')));
  await until(() => expect(s.jobs()[0]).toMatchObject({ state: 'failed', message: 'Your phone is out of space. Remove a download, then try again.' }));
  expect([...await audioStore.savedIds()]).toEqual(['a']); expect(save).toHaveBeenCalledTimes(2); save.mockRestore();
  s.d.retry('x'); await until(() => expect(s.jobs()).toEqual([])); expect(s.saved).toEqual(['a', 'b', 'c']);
});
test('one failed book does not hold up the next', async () => {
  fetcher.mockImplementation(async u => String(u).includes('/bad?') ? new Response(JSON.stringify({ error: { errors: [{ reason: 'downloadQuotaExceeded' }] } }), { status: 403 }) : new Response('abcd'));
  const s = start(); s.d.add(book('x', part('bad'))); s.d.add(book('y', part('d')));
  await until(() => expect(s.saved).toEqual(['d']));
  expect(s.jobs()).toMatchObject([{ bookId: 'x', state: 'failed', message: 'Google’s download limit for this file is used up. Try again tomorrow.' }]);
});
test('losing the internet pauses, and coming back resumes', async () => {
  let online = false; fetcher.mockImplementation(async () => { if (!online) throw new TypeError('x'); return new Response('abcd'); });
  const s = start({ online: () => online }); s.d.add(book('x', part('a')));
  await until(() => expect(s.jobs()[0]?.state).toBe('paused'));
  online = true; s.back(); await until(() => expect(s.saved).toEqual(['a']));
});
test('a part stopped while it is being written is not kept', async () => {
  const cache = await caches.open('audiobook-pwa-audio'), stop = new AbortController(), put = cache.put.bind(cache);
  const spy = vi.spyOn(cache, 'put').mockImplementationOnce(async (k, r) => { stop.abort(); await put(k, r); });
  await expect(audioStore.save(part('p1'), undefined, stop.signal)).rejects.toThrow(); spy.mockRestore();
  expect((await audioStore.savedIds()).size).toBe(0);
});
test('stopping while waiting to try again lets the next book start', async () => {
  let waiting = false; const saved: string[] = [];
  fetcher.mockImplementation(async u => { if (String(u).includes('/bad?')) throw new TypeError('x'); return new Response('abcd'); });
  const d = createDownloader({ store: audioStore, wait: () => { waiting = true; return new Promise(() => {}); }, online: () => true, onOnline: () => {}, onSaved: id => saved.push(id) });
  d.add(book('x', part('bad'))); await until(() => expect(waiting).toBe(true)); d.stop('x'); d.add(book('y', part('d')));
  await until(() => expect(saved).toEqual(['d']));
});
