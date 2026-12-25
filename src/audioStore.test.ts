import { beforeEach, expect, test, vi } from 'vitest';
import { audioStore, createDownloader, type Download } from './audioStore';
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

const slow = (): ((init?: RequestInit) => Response) => init => {
  const from = +(new Headers(init?.headers).get('range')?.match(/\d+/)?.[0] ?? 0), rest = 'abcd'.slice(from);
  return new Response(new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(rest.slice(0, 2))); if (rest.length <= 2) c.close(); init!.signal!.addEventListener('abort', () => { try { c.error(new DOMException('x', 'AbortError')); } catch { /* closed */ } }); } }), { status: from ? 206 : 200 });
};
function start(over: { online?: () => boolean; wait?: () => Promise<void> } = {}) {
  let list: Download[] = [], back = () => {}; const saved: string[] = [];
  const d = createDownloader({ store: audioStore, wait: over.wait ?? (async () => {}), online: over.online ?? (() => true), onOnline: fn => { back = fn; }, onSaved: id => saved.push(id) });
  d.subscribe(l => { list = l; });
  return { d, saved, list: () => list, states: () => list.map(x => `${x.partId} ${x.state}`), back: () => back() };
}
const until = (fn: () => void) => vi.waitFor(fn, { timeout: 2000, interval: 2 });
const all = () => true, only = (id: string) => (x: Download) => x.partId === id;

test('downloads one part at a time and skips saved ones', async () => {
  await audioStore.save(part('a')); fetcher.mockClear();
  let now = 0, most = 0;
  fetcher.mockImplementation(async () => { most = Math.max(most, ++now); await new Promise(r => setTimeout(r, 2)); now--; return new Response('abcd'); });
  const s = start(); s.d.add(book('x', part('a'), part('b'), part('c'))); s.d.add(book('y', part('d')));
  await until(() => expect(s.list()).toEqual([]));
  expect(s.saved).toEqual(['b', 'c', 'd']); expect(most).toBe(1);
});
test('the same part is not queued twice', () => { const s = start({ online: () => false }), b = book('x', part('a')); s.d.add(b); s.d.add(b); expect(s.list()).toHaveLength(1); });
test('cancel stops the request and forgets the parts', async () => {
  fetcher.mockImplementation(async (_u, init) => slow()(init));
  const s = start(); s.d.add(book('x', part('a'), part('b')));
  await until(() => expect(s.states()).toEqual(['a saving', 'b waiting'])); s.d.cancel(all);
  expect(s.list()).toEqual([]); await new Promise(r => setTimeout(r, 10)); expect(fetcher).toHaveBeenCalledTimes(1); expect((await audioStore.savedIds()).size).toBe(0);
});
test('cancel one part keeps the others', async () => {
  const s = start({ online: () => false }); s.d.add(book('x', part('a'), part('b'))); s.d.cancel(only('a')); expect(s.list().map(x => x.partId)).toEqual(['b']);
});
test('a paused part goes on from where it stopped', async () => {
  fetcher.mockImplementation(async (_u, init) => slow()(init));
  const s = start(); s.d.add(book('x', part('a')));
  await until(() => expect(fetcher).toHaveBeenCalledTimes(1)); await new Promise(r => setTimeout(r, 20)); s.d.pause(all); expect(s.list()[0]).toMatchObject({ state: 'held', bytes: 2 });
  await new Promise(r => setTimeout(r, 10)); expect(s.states()).toEqual(['a held']);
  s.d.resume(all); await until(() => expect(s.saved).toEqual(['a']));
  expect(new Headers(fetcher.mock.calls[1]![1]!.headers).get('range')).toBe('bytes=2-'); expect(await (await audioStore.blob('a'))!.text()).toBe('abcd');
});
test('starts over when Google ignores the place asked for', async () => {
  const got = [new TextEncoder().encode('zz')]; await audioStore.save(part('a'), undefined, undefined, got);
  expect(await (await audioStore.blob('a'))!.text()).toBe('abcd');
});
test('pausing one part lets the next one go', async () => {
  fetcher.mockImplementation(async (u, init) => String(u).includes('/a?') ? slow()(init) : new Response('abcd'));
  const s = start(); s.d.add(book('x', part('a'), part('b')));
  await until(() => expect(s.states()[0]).toBe('a saving')); s.d.pause(only('a'));
  await until(() => expect(s.saved).toEqual(['b'])); expect(s.states()).toEqual(['a held']);
});
test('pause and resume straight away still finishes', async () => {
  fetcher.mockImplementation(async (_u, init) => slow()(init));
  const s = start(); s.d.add(book('x', part('a'))); await until(() => expect(fetcher).toHaveBeenCalled()); await new Promise(r => setTimeout(r, 20));
  s.d.pause(all); s.d.resume(all); await until(() => expect(s.saved).toEqual(['a']));
});
test('parts can be added paused', async () => { const s = start(); s.d.add(book('x', part('a')), undefined, true); await new Promise(r => setTimeout(r, 10)); expect(s.states()).toEqual(['a held']); expect(fetcher).not.toHaveBeenCalled(); });
test('shows bytes and speed while saving', async () => {
  fetcher.mockImplementation(async (_u, init) => slow()(init));
  const s = start(); s.d.add(book('x', part('a')));
  await until(() => { expect(s.list()[0]!.bytes).toBe(2); expect(s.list()[0]!.speed).toBeGreaterThan(0); }); s.d.cancel(all);
});
test('a full phone keeps earlier parts, stops everything and says what to do', async () => {
  const real = audioStore.save, save = vi.spyOn(audioStore, 'save').mockImplementationOnce(real).mockRejectedValueOnce(new DOMException('full', 'QuotaExceededError'));
  const s = start(); s.d.add(book('x', part('a'), part('b'), part('c'))); s.d.add(book('y', part('d')));
  await until(() => expect(s.states()).toEqual(['b failed', 'c failed', 'd failed']));
  expect(s.list()[0]!.message).toBe('Your phone is out of space. Delete a download, then try again.');
  expect([...await audioStore.savedIds()]).toEqual(['a']); expect(save).toHaveBeenCalledTimes(2); save.mockRestore();
  s.d.resume(all); await until(() => expect(s.saved).toEqual(['a', 'b', 'c', 'd']));
});
test('one refused part does not hold up the next', async () => {
  fetcher.mockImplementation(async u => String(u).includes('/bad?') ? new Response(JSON.stringify({ error: { errors: [{ reason: 'downloadQuotaExceeded' }] } }), { status: 403 }) : new Response('abcd'));
  const s = start(); s.d.add(book('x', part('bad'), part('c'))); s.d.add(book('y', part('d')));
  await until(() => expect(s.saved).toEqual(['c', 'd']));
  expect(s.list()).toMatchObject([{ partId: 'bad', state: 'failed', message: 'Google’s download limit for this file is used up. Try again tomorrow.' }]);
});
test('losing the internet waits, and coming back goes on without what was paused', async () => {
  let online = false; const s = start({ online: () => online }); s.d.add(book('x', part('a'), part('b')));
  await until(() => expect(s.states()).toEqual(['a offline', 'b offline'])); s.d.pause(only('b'));
  online = true; s.back(); await until(() => expect(s.saved).toEqual(['a'])); expect(s.states()).toEqual(['b held']);
});
test('a part stopped while it is being written is not kept', async () => {
  const cache = await caches.open('audiobook-pwa-audio'), stop = new AbortController(), put = cache.put.bind(cache);
  const spy = vi.spyOn(cache, 'put').mockImplementationOnce(async (k, r) => { stop.abort(); await put(k, r); });
  await expect(audioStore.save(part('p1'), undefined, stop.signal)).rejects.toThrow(); spy.mockRestore();
  expect((await audioStore.savedIds()).size).toBe(0);
});
test('stopping while waiting to try again lets the next book start', async () => {
  let waiting = false; fetcher.mockImplementation(async u => { if (String(u).includes('/bad?')) throw new TypeError('x'); return new Response('abcd'); });
  const s = start({ wait: () => { waiting = true; return new Promise(() => {}); } });
  s.d.add(book('x', part('bad'))); await until(() => expect(waiting).toBe(true)); s.d.cancel(all); s.d.add(book('y', part('d')));
  await until(() => expect(s.saved).toEqual(['d']));
});
