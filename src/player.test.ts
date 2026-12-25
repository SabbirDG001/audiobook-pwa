import { beforeEach, describe, expect, test, vi } from 'vitest';
import { mediaUrl } from './drive';
import { createPlayer } from './player';
import type { Book, Part, Progress } from './types';

/** Behaves like a browser audio tag for the parts the player uses. */
class FakeAudio extends EventTarget {
  sources: string[] = []; plays: string[] = []; loads = 0; currentTime = 0; duration = NaN; paused = true; ended = false; preload = ''; playbackRate = 1; defaultPlaybackRate = 1;
  get src() { return this.sources.at(-1) ?? ''; }
  set src(v: string) { this.sources.push(v); this.currentTime = 0; this.duration = NaN; this.ended = false; this.paused = true; this.playbackRate = this.defaultPlaybackRate; }
  removeAttribute() { this.sources.push(''); }
  load() { this.loads++; }
  async play() { this.plays.push(this.src); this.paused = false; this.emit('play'); }
  pause() { if (!this.paused) { this.paused = true; this.emit('pause'); } }
  emit(type: string) { this.dispatchEvent(new Event(type)); }
  begin(duration: number) { this.duration = duration; this.emit('loadedmetadata'); this.emit('playing'); }
  at(t: number) { this.currentTime = t; this.emit('timeupdate'); }
  finish() { this.currentTime = this.duration; this.ended = true; this.paused = true; this.emit('pause'); this.emit('ended'); }
}
const part = (id: string, over: Partial<Part> = {}): Part => ({ id, name: id, size: 1, mimeType: 'audio/mpeg', ...over });
const book: Book = { id: 'b', title: 'Dracula', genre: '', sourceIds: ['s'], parts: [part('p1'), part('p2'), part('p3')] };
const tick = () => new Promise(r => setTimeout(r));

let audio: FakeAudio, saved: Set<string>, progress: Progress[], fetchPart: ReturnType<typeof vi.fn<(p: Part, s: AbortSignal) => Promise<Blob>>>;
const make = (canPlay?: (p: Part) => boolean) => createPlayer({ canPlay, audio: audio as unknown as HTMLAudioElement, blob: async id => saved.has(id) ? new Blob([id]) : null, fetchPart, onProgress: p => progress.push(p), onDuration: () => {} });
beforeEach(() => { audio = new FakeAudio(); saved = new Set(); progress = []; fetchPart = vi.fn(async p => new Blob([p.id])); });

describe('starting', () => {
  test('play starts in the same tick once prepared', async () => {
    saved.add('p1'); const p = make(); await p.prepare(book, 0, 0);
    p.play(); expect(audio.plays).toHaveLength(1); expect(audio.src).toMatch(/^blob:/);
  });
  test('an unsaved part streams', async () => { const p = make(); await p.prepare(book, 0, 0); p.play(); expect(audio.plays).toEqual([mediaUrl('p1')]); });
  test('preparing does not load a stream before it is wanted', async () => { await make().prepare(book, 0, 0); expect(audio.preload).toBe('none'); });
  test('continues from the saved second', async () => { const p = make(); await p.prepare(book, 1, 42); p.play(); audio.begin(100); expect(audio.currentTime).toBe(42); });
  test('a tap on another part unlocks audio at once, then plays the saved copy', async () => {
    saved.add('p2'); const p = make(); p.start(book, 1, 0);
    expect(audio.loads).toBe(1); await tick(); expect(audio.plays.at(-1)).toMatch(/^blob:/);
  });
  test('play before preparing has finished still plays', async () => { const p = make(), ready = p.prepare(book, 0, 0); p.play(); await ready; expect(audio.plays).toEqual([mediaUrl('p1')]); });
  test('the last of two quick taps wins', async () => { const p = make(); p.start(book, 0, 0); p.start(book, 2, 0); await tick(); expect(audio.plays).toEqual([mediaUrl('p3')]); });
  test('a part with a resource key is fetched whole', async () => {
    const locked = { ...book, parts: [part('p1', { resourceKey: 'K' })] }, p = make(); p.start(locked, 0, 0); await tick();
    expect(fetchPart).toHaveBeenCalledTimes(1); expect(audio.src).toMatch(/^blob:/);
  });
});

describe('next part', () => {
  const playing = async () => { const p = make(); await p.prepare(book, 0, 0); p.play(); audio.begin(600); await tick(); return p; };
  test('a saved next part is ready from the start and follows in the same tick', async () => {
    saved.add('p2'); const p = await playing(); const before = audio.plays.length;
    audio.finish(); expect(audio.plays).toHaveLength(before + 1); expect(audio.src).toMatch(/^blob:/); expect(p.getState()).toMatchObject({ index: 1, playing: true });
  });
  test('an unsaved next part is fetched in the last three minutes', async () => {
    await playing(); audio.at(419); await tick(); expect(fetchPart).not.toHaveBeenCalled();
    audio.at(420); await tick(); audio.at(421); await tick(); expect(fetchPart).toHaveBeenCalledTimes(1);
    audio.finish(); expect(audio.src).toMatch(/^blob:/);
  });
  test('streams when the fetch is not finished', async () => {
    fetchPart.mockImplementation(() => new Promise(() => {})); await playing(); audio.at(500); await tick();
    audio.finish(); expect(audio.plays.at(-1)).toBe(mediaUrl('p2'));
  });
  test('tries the fetch again after it failed', async () => {
    fetchPart.mockRejectedValueOnce(new Error('offline')); await playing();
    audio.at(430); await tick(); audio.at(440); await tick(); expect(fetchPart).toHaveBeenCalledTimes(1);
    audio.at(461); await tick(); expect(fetchPart).toHaveBeenCalledTimes(2);
  });
  test('changing part stops the fetch and frees old audio', async () => {
    let signal: AbortSignal | undefined; fetchPart.mockImplementation((_p, s) => { signal = s; return new Promise(() => {}); });
    saved.add('p1'); const free = vi.spyOn(URL, 'revokeObjectURL'), p = await playing(), first = audio.src; audio.at(500); await tick();
    p.go(2); await tick(); expect(signal!.aborted).toBe(true); expect(free).toHaveBeenCalledWith(first); expect(audio.plays.at(-1)).toBe(mediaUrl('p3'));
  });
  test('the last part finishes the book', async () => {
    const p = make(); await p.prepare(book, 2, 0); p.play(); audio.begin(60); audio.finish();
    expect(progress.at(-1)).toMatchObject({ partId: 'p3', done: true }); expect(p.getState().playing).toBe(false);
  });
});

describe('listening', () => {
  const playing = async () => { const p = make(); await p.prepare(book, 0, 0); p.play(); audio.begin(600); await tick(); return p; };
  test('speed stays after the part changes', async () => { const p = await playing(); p.setSpeed(1.5); expect(audio.playbackRate).toBe(1.5); audio.finish(); expect(audio.playbackRate).toBe(1.5); });
  test('skip stays inside the part', async () => { const p = await playing(); audio.at(10); p.skip(-15); expect(audio.currentTime).toBe(0); p.seek(595); p.skip(15); expect(audio.currentTime).toBe(599); });
  test('saves progress every five seconds and on pause', async () => {
    const p = await playing(); progress = [];
    audio.at(3); expect(progress).toHaveLength(0); audio.at(5); expect(progress).toHaveLength(1);
    audio.at(7); p.pause(); expect(progress.at(-1)).toMatchObject({ bookId: 'b', partId: 'p1', partIndex: 0, seconds: 7, done: false });
  });
  test('sleep at the end of the part stops at the start of the next', async () => {
    const p = await playing(); p.setSleep({ kind: 'part' }); const plays = audio.plays.length; audio.finish(); await tick();
    expect(audio.plays).toHaveLength(plays); expect(progress.at(-1)).toMatchObject({ partId: 'p2', seconds: 0, done: false });
    expect(p.getState()).toMatchObject({ playing: false, index: 1, sleep: { kind: 'off' } });
  });
  test('a timed sleep counts listening time, not seeking', async () => {
    const p = await playing(); p.setSleep({ kind: 'time', left: 3 });
    audio.at(1); audio.at(2); p.seek(300); audio.at(300); expect(audio.paused).toBe(false); audio.at(301); expect(audio.paused).toBe(true);
    expect(p.getState().sleep).toEqual({ kind: 'off' });
  });
  test('a timed sleep uses real minutes at double speed', async () => { const p = await playing(); p.setSpeed(2); p.setSleep({ kind: 'time', left: 2 }); audio.at(1); audio.at(2); expect(audio.paused).toBe(false); audio.at(4); expect(audio.paused).toBe(true); });
  test('a failed stream keeps the place and play tries again', async () => {
    const p = await playing(); audio.at(50); audio.emit('error'); await tick();
    expect(p.getState()).toMatchObject({ playing: false, seconds: 50, error: 'This part could not be played. Check your internet and try again.' });
    p.play(); await tick(); audio.begin(600); expect(audio.currentTime).toBe(50); expect(p.getState().error).toBeUndefined();
  });
  test('a late pause event from the old part does not stop the new one', async () => {
    const p = await playing(); p.start(book, 2, 0); await tick(); audio.emit('pause'); expect(p.getState().playing).toBe(true);
  });
  test('a rescan that adds a part keeps the current one', async () => {
    const p = await playing(); p.updateBook({ ...book, parts: [part('p0'), ...book.parts] }); expect(p.getState().index).toBe(1);
    audio.finish(); expect(audio.src).toBe(mediaUrl('p2'));
  });
});

describe('after the review', () => {
  test('says when the current part has left the book', async () => {
    const p = make(); await p.prepare(book, 2, 5);
    expect(p.updateBook({ ...book, parts: book.parts.slice(0, 2) })).toBe(false);
    expect(p.updateBook({ ...book, parts: book.parts.slice(1) })).toBe(true); expect(p.getState().index).toBe(1);
  });
  test('a paused stream changes to the saved copy at the same second', async () => {
    const p = make(); await p.prepare(book, 0, 42); saved.add('p1'); p.partSaved('p1'); await tick();
    p.play(); expect(audio.src).toMatch(/^blob:/); audio.begin(100); expect(audio.currentTime).toBe(42);
  });
  test('a playing stream is left alone when its part is saved', async () => {
    const p = make(); await p.prepare(book, 0, 0); p.play(); audio.begin(100); saved.add('p1'); p.partSaved('p1'); await tick();
    expect(audio.src).toBe(mediaUrl('p1')); expect(p.getState().playing).toBe(true);
  });
  test('a stream that breaks continues from the saved copy', async () => {
    const p = make(); await p.prepare(book, 0, 0); p.play(); audio.begin(100); audio.at(33); saved.add('p1');
    audio.emit('error'); await tick();
    expect(audio.plays.at(-1)).toMatch(/^blob:/); audio.begin(100); expect(audio.currentTime).toBe(33); expect(p.getState().error).toBeUndefined();
  });
  test('moving the slider before a part has loaded counts', async () => {
    const p = make(), ready = p.prepare(book, 0, 10); p.seek(60); await ready; p.play(); audio.begin(100); expect(audio.currentTime).toBe(60);
  });
  test('next does not leave for a part that cannot play', async () => {
    const p = make(p => p.id !== 'p2'); await p.prepare(book, 0, 0); p.play(); audio.begin(100); p.go(1); await tick();
    expect(p.getState()).toMatchObject({ index: 0, playing: true });
  });
});
