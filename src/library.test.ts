import { describe, expect, test } from 'vitest';
import { downloadProgress, filterBooks, fixProgress, mergeScan, partFill, refreshBooks, removeSource, type Filter } from './library';
import type { Download } from './audioStore';
import type { Book, Progress } from './types';

const book = (id: string, over: Partial<Book> = {}): Book => ({ id, title: id, genre: '', sourceIds: ['s'], parts: ['1', '2', '3'].map(n => ({ id: id + n, name: n, size: 100, mimeType: 'audio/mpeg' })), ...over });
const progress = (over: Partial<Progress> = {}): Progress => ({ bookId: 'a', partId: 'a2', partIndex: 1, seconds: 30, done: false, updatedAt: 1, ...over });
const none = new Set<string>();
const ids = (l: Book[]) => l.map(b => b.id);

describe('two links to the same book', () => {
  const both = mergeScan([book('a', { sourceIds: ['s'] })], 't', [book('a', { sourceIds: ['t'] })], none);
  test('show it once', () => { expect(ids(both)).toEqual(['a']); expect(both[0]!.sourceIds.sort()).toEqual(['s', 't']); });
  test('keep it when one link goes', () => expect(removeSource(both, 's', none)[0]!.sourceIds).toEqual(['t']));
});
test('a rescan updates books and does not repeat the source', () => {
  const [b] = mergeScan([book('a')], 's', [book('a', { title: 'New' })], none);
  expect(b).toMatchObject({ title: 'New', sourceIds: ['s'] });
});
test('a book gone from Drive is dropped, unless a part is saved', () => {
  expect(ids(mergeScan([book('a'), book('b')], 's', [], new Set(['b2'])))).toEqual(['b']);
});
test('a part gone from Drive stays while it is saved', () => {
  const fresh = book('a'); fresh.parts = fresh.parts.slice(0, 2);
  expect(mergeScan([book('a')], 's', [fresh], new Set(['a3']))[0]!.parts.map(p => p.id)).toEqual(['a1', 'a2', 'a3']);
  expect(mergeScan([book('a')], 's', [fresh], none)[0]!.parts.map(p => p.id)).toEqual(['a1', 'a2']);
});
test('removing a link keeps the downloaded parts only', () => {
  const left = removeSource([book('a'), book('b')], 's', new Set(['a2']));
  expect(ids(left)).toEqual(['a']); expect(left[0]!.sourceIds).toEqual([]); expect(left[0]!.parts.map(p => p.id)).toEqual(['a2']);
});
test('a failed rescan changes nothing', async () => {
  const before = [book('a')];
  await expect(refreshBooks(() => before, 's', async () => { throw new Error('offline'); }, async () => none)).rejects.toThrow('offline');
  expect(before).toEqual([book('a')]);
});
test('a rescan keeps changes made while it was running', async () => {
  let now = [book('a')];
  const after = await refreshBooks(() => now, 's', async () => { now = [...now, book('z', { sourceIds: ['t'] })]; return [book('a')]; }, async () => none);
  expect(ids(after)).toEqual(['a', 'z']);
});
test('a genre found by one link is not lost to another link without one', () => {
  expect(mergeScan([book('a', { genre: 'Horror' })], 't', [book('a', { sourceIds: ['t'] })], none)[0]!.genre).toBe('Horror');
});

describe('fixProgress', () => {
  test('follows the part when others are added before it', () => {
    const b = book('a'); b.parts.unshift({ id: 'new', name: '0', size: 1, mimeType: 'audio/mpeg' });
    expect(fixProgress(progress(), b)).toMatchObject({ partId: 'a2', partIndex: 2, seconds: 30 });
  });
  test('starts the nearest part again when its own is gone', () => {
    const b = book('a'); b.parts = b.parts.slice(0, 1);
    expect(fixProgress(progress({ partId: 'gone', partIndex: 2 }), b)).toMatchObject({ partId: 'a1', partIndex: 0, seconds: 0 });
  });
});

describe('filterBooks', () => {
  const books = [book('Dracula', { genre: 'Horror' }), book('গল্পগুচ্ছ', { genre: 'গল্প' }), book('Emma', { genre: 'Romance', sourceIds: ['t'] })];
  const ctx = { progress: new Map([['Dracula', progress({ bookId: 'Dracula' })], ['Emma', progress({ bookId: 'Emma', done: true })]]), favourites: new Set(['Emma', 'Dracula']), savedIds: new Set(['Emma1']) };
  const run = (f: Partial<Filter>) => ids(filterBooks(books, { query: '', status: 'all', genre: '', sourceId: '', ...f }, ctx));
  test.each<[Partial<Filter>, string[]]>([
    [{}, ['Dracula', 'গল্পগুচ্ছ', 'Emma']], [{ query: '  dRAC ' }, ['Dracula']], [{ query: 'গুচ্ছ' }, ['গল্পগুচ্ছ']],
    [{ status: 'progress' }, ['Dracula']], [{ status: 'finished' }, ['Emma']], [{ status: 'downloaded' }, ['Emma']],
    [{ status: 'favourites', genre: 'Horror' }, ['Dracula']], [{ sourceId: 't' }, ['Emma']], [{ sourceId: 't', genre: 'Horror' }, []],
  ])('%o', (f, want) => expect(run(f)).toEqual(want));
});

describe('partFill', () => {
  const b = book('a'); b.parts[0]!.size = 50;
  test('uses size until every length is known', () => {
    expect(partFill(b, undefined, new Map([['a1', 10]])).map(p => p.weight)).toEqual([50, 100, 100]);
    expect(partFill(b, undefined, new Map([['a1', 10], ['a2', 20], ['a3', 30]])).map(p => p.weight)).toEqual([10, 20, 30]);
  });
  test('fills up to where you are', () => expect(partFill(b, progress(), new Map([['a2', 60]])).map(p => p.percent)).toEqual([100, 50, 0]));
  test('shows no guess for the current part when its length is unknown', () => expect(partFill(b, progress(), new Map()).map(p => p.percent)).toEqual([100, 0, 0]));
  test('a finished book is full', () => expect(partFill(b, progress({ done: true }), new Map()).map(p => p.percent)).toEqual([100, 100, 100]));
});

describe('files replaced in Drive', () => {
  const part = (id: string, name: string) => ({ id, name, size: 1, mimeType: 'audio/mpeg' });
  const of = (...l: [string, string][]) => book('a', { parts: l.map(x => part(...x)) });
  const merged = (before: Book, now: Book, saved: string[]) => mergeScan([before], 's', [now], new Set(saved))[0]!.parts.map(p => p.id);
  test('a saved WAV gives way to its new MP3', () => expect(merged(of(['w1', 'Part 1.wav'], ['w2', 'Part 2.wav']), of(['m1', 'Part 1.mp3'], ['m2', 'Part 2.mp3']), ['w1', 'w2'])).toEqual(['m1', 'm2']));
  test('also when both were there for a while', () => expect(merged(of(['m1', 'Part 1.mp3'], ['w1', 'Part 1.wav'], ['m2', 'Part 2.mp3'], ['w2', 'Part 2.wav']), of(['m1', 'Part 1.mp3'], ['m2', 'Part 2.mp3']), ['w1', 'w2'])).toEqual(['m1', 'm2']));
  const discs = of(['a1', '1.mp3'], ['a2', '2.mp3'], ['c1', '1.mp3'], ['c2', '2.mp3']);
  test('discs keep their order when a track is replaced', () => expect(merged(discs, of(['a1', '1.mp3'], ['n2', '2.mp3'], ['c1', '1.mp3'], ['c2', '2.mp3']), ['a1', 'a2', 'c1', 'c2'])).toEqual(['a1', 'n2', 'c1', 'c2']));
  test('a saved track that is gone stays in its place', () => {
    const now = of(['a1', '1.mp3'], ['c1', '1.mp3'], ['c2', '2.mp3']);
    expect(merged(discs, now, ['a2'])).toEqual(['a1', 'a2', 'c1', 'c2']);
    expect(mergeScan([discs], 's', [now], new Set(['a2']))[0]!.parts.filter(p => p.gone).map(p => p.id)).toEqual(['a2']);
  });
});

describe('downloadProgress', () => {
  const item = (partId: string, over: Partial<Download> = {}): Download => ({ bookId: 'a', partId, size: 100, bytes: 0, speed: 0, state: 'waiting', ...over });
  test('nothing asked for is nothing to show', () => expect(downloadProgress([book('a')], [], none)).toBeNull());
  test('counts saved parts and the part on its way', () => {
    expect(downloadProgress([book('a')], [item('a2', { state: 'saving', bytes: 50, speed: 10 }), item('a3')], new Set(['a1']))).toMatchObject({ state: 'saving', percent: 50, speed: 10, secondsLeft: 15 });
  });
  test('one part on its own counts from zero to a hundred', () => expect(downloadProgress([book('a')], [item('a2', { bytes: 40 })], none)!.percent).toBe(40));
  test.each<[Download['state'][], string]>([[['held', 'waiting'], 'waiting'], [['held', 'held'], 'held'], [['held', 'failed'], 'failed'], [['offline', 'held'], 'offline']])('%s shows as %s', (states, shown) =>
    expect(downloadProgress([book('a')], states.map((state, i) => item(`a${i + 1}`, { state })), none)!.state).toBe(shown));
  test('time left leaves out paused parts', () => expect(downloadProgress([book('a')], [item('a1', { state: 'saving', bytes: 0, speed: 10 }), item('a2', { state: 'held' })], none)!.secondsLeft).toBe(10));
});
