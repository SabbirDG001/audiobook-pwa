import { APP_NAME } from './config';
import { mediaUrl } from './drive';
import type { Book, Part, Progress } from './types';

export type Sleep = { kind: 'off' } | { kind: 'part' } | { kind: 'time'; left: number };
export type PlayerState = { book?: Book; index: number; seconds: number; duration: number; playing: boolean; loading: boolean; speed: number; sleep: Sleep; error?: string };
type Deps = {
  audio: HTMLAudioElement; blob: (id: string) => Promise<Blob | null>; fetchPart: (p: Part, s: AbortSignal) => Promise<Blob>;
  canPlay?: (p: Part) => boolean; onProgress: (p: Progress) => void; onDuration: (partId: string, seconds: number) => void;
};
const FETCH_NEXT_AT = 180, SAVE_EVERY = 5, RETRY_AFTER = 30;

/**
 * One audio tag plays every part. A locked phone only lets the next part start if
 * `ended` changes the source and calls play() in the same tick, so the next part's
 * address is worked out before it is needed.
 */
export function createPlayer({ audio, blob, fetchPart, canPlay = () => true, onProgress, onDuration }: Deps) {
  let state: PlayerState = { index: 0, seconds: 0, duration: 0, playing: false, loading: false, speed: 1, sleep: { kind: 'off' } };
  const listeners = new Set<() => void>();
  let loaded = false, wanted = false, turn = 0, currentUrl = '', seekTo = 0, lastTime = 0, lastSaved = 0;
  let next: { id: string; url: string; busy?: AbortController; retryAt: number } | undefined;

  const set = (change: Partial<PlayerState>) => { state = { ...state, ...change }; listeners.forEach(fn => fn()); };
  const part = () => state.book?.parts[state.index];
  const free = (url: string) => { if (url.startsWith('blob:')) URL.revokeObjectURL(url); };
  const dropNext = () => { next?.busy?.abort(); if (next) free(next.url); next = undefined; };
  function save(done = false) {
    const p = part(); if (!p) return;
    lastSaved = state.seconds;
    onProgress({ bookId: state.book!.id, partId: p.id, partIndex: state.index, seconds: state.seconds, done, updatedAt: Date.now() });
  }
  const playNow = () => { audio.play().catch((e: Error) => { if (e.name === 'NotAllowedError') set({ playing: false, loading: false }); }); };

  function load(url: string, seconds: number) {
    const old = currentUrl;
    currentUrl = url; loaded = true; seekTo = seconds; lastTime = seconds; lastSaved = seconds;
    audio.preload = url.startsWith('blob:') ? 'auto' : 'none';
    audio.defaultPlaybackRate = state.speed; audio.src = url; audio.playbackRate = state.speed;
    if (old !== url) free(old);
    describe();
  }
  /** Finds the best address for a part: the saved copy, else a stream. */
  async function findUrl(p: Part, signal: AbortSignal): Promise<string> {
    const saved = await blob(p.id);
    if (saved) return URL.createObjectURL(saved);
    return p.resourceKey ? URL.createObjectURL(await fetchPart(p, signal)) : mediaUrl(p.id);
  }
  let opening = new AbortController();
  async function open(book: Book, index: number, seconds: number) {
    const mine = ++turn, p = book.parts[index]!;
    opening.abort(); opening = new AbortController(); dropNext(); loaded = false;
    set({ book, index, seconds, duration: 0, error: undefined });
    try {
      const url = await findUrl(p, opening.signal);
      if (mine !== turn) return free(url);
      load(url, state.seconds);
      if (wanted) playNow();
    } catch { if (mine === turn) fail(); }
  }
  /** A stream broke. The part may have been saved since it started. */
  async function recover() {
    const mine = turn, p = part(); save();
    if (!p || currentUrl.startsWith('blob:')) return fail();
    loaded = false; set({ loading: true });
    const saved = await blob(p.id).catch(() => null);
    if (mine !== turn) return;
    if (!saved) return fail();
    load(URL.createObjectURL(saved), state.seconds);
    if (wanted) playNow(); else set({ playing: false, loading: false });
  }
  function fail() {
    loaded = wanted = false;
    set({ playing: false, loading: false, error: 'This part could not be played. Check your internet and try again.' });
  }

  async function getNextReady() {
    const p = state.book?.parts[state.index + 1];
    if (!p || next?.url || next?.busy || (next && state.seconds < next.retryAt)) return;
    const mine = next = { id: p.id, url: '', busy: new AbortController() as AbortController | undefined, retryAt: 0 };
    const near = state.duration > 0 && state.duration - state.seconds <= FETCH_NEXT_AT;
    const stop = mine.busy!.signal;
    const data = await blob(p.id).then(b => b ?? (near ? fetchPart(p, stop) : null)).catch(() => null);
    if (next !== mine) return;
    mine.busy = undefined;
    if (data) mine.url = URL.createObjectURL(data);
    else mine.retryAt = near ? state.seconds + RETRY_AFTER : state.duration ? state.duration - FETCH_NEXT_AT : 0;
  }

  audio.addEventListener('loadedmetadata', () => {
    if (!loaded) return;
    if (seekTo) { audio.currentTime = seekTo; seekTo = 0; }
    const p = part();
    if (p && Number.isFinite(audio.duration)) { set({ duration: audio.duration }); onDuration(p.id, audio.duration); position(); }
  });
  audio.addEventListener('play', () => set({ playing: true, loading: true, error: undefined }));
  audio.addEventListener('waiting', () => set({ loading: true }));
  audio.addEventListener('playing', () => { set({ playing: true, loading: false }); void getNextReady(); });
  audio.addEventListener('pause', () => {
    if (audio.ended || !loaded || !audio.paused) return;
    wanted = false; set({ playing: false, loading: false }); save();
  });
  audio.addEventListener('timeupdate', () => {
    if (!loaded || seekTo) return;
    const now = audio.currentTime, heard = (now - lastTime) / state.speed; lastTime = now;
    set({ seconds: now });
    if (Math.abs(now - lastSaved) >= SAVE_EVERY) { save(); position(); }
    if (state.duration - now <= FETCH_NEXT_AT) void getNextReady();
    if (state.sleep.kind === 'time' && heard > 0 && !audio.paused) {
      const left = state.sleep.left - heard;
      if (left > 0) set({ sleep: { kind: 'time', left } }); else { set({ sleep: { kind: 'off' } }); audio.pause(); }
    }
  });
  audio.addEventListener('ended', () => {
    const book = state.book, index = state.index + 1, p = book?.parts[index];
    if (!book || !loaded) return;
    if (!p) { wanted = false; set({ playing: false, loading: false, sleep: { kind: 'off' } }); return save(true); }
    const stop = state.sleep.kind === 'part', ready = next?.id === p.id ? next.url : '';
    if (stop) set({ sleep: { kind: 'off' }, playing: false, loading: false });
    wanted = !stop;
    if (!ready && (p.resourceKey || stop)) { void open(book, index, 0); return save(); }
    if (ready) next = undefined; else dropNext();
    turn++;
    set({ index, seconds: 0, duration: 0 });
    load(ready || mediaUrl(p.id), 0);
    if (!stop) playNow();
    save();
  });
  audio.addEventListener('error', () => { if (loaded) void recover(); });

  function describe() {
    if (!('mediaSession' in navigator) || !state.book) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: part()!.name.replace(/\.\w+$/, ''), artist: state.book.title, album: APP_NAME,
      artwork: [{ src: `${import.meta.env.BASE_URL}icon-512.png`, sizes: '512x512', type: 'image/png' }],
    });
  }
  function position() {
    if (!('mediaSession' in navigator) || !state.duration) return;
    try { navigator.mediaSession.setPositionState({ duration: state.duration, position: Math.min(state.seconds, state.duration), playbackRate: state.speed }); } catch { /* not supported */ }
  }

  const api = {
    /** Gets a part ready without playing it, so that play() can act at once. */
    prepare(book: Book, index: number, seconds: number) { wanted = false; audio.pause(); return open(book, index, seconds); },
    /** Call inside a tap. load() there is what lets iPhone play after the short wait for saved audio. */
    start(book: Book, index: number, seconds: number) {
      if (state.playing) save();
      loaded = false; audio.pause(); audio.load(); wanted = true;
      set({ playing: true, loading: true });
      void open(book, index, seconds);
    },
    play() {
      if (!state.book) return;
      if (loaded) { wanted = true; return playNow(); }
      if (state.error) return api.start(state.book, state.index, state.seconds);
      wanted = true; audio.load(); set({ playing: true, loading: true });
    },
    pause() { wanted = false; if (loaded) audio.pause(); else set({ playing: false, loading: false }); },
    seek(seconds: number) {
      const to = Math.max(0, Math.min(seconds, state.duration ? state.duration - 1 : seconds));
      if (state.duration) audio.currentTime = to; else seekTo = to;
      lastTime = to; set({ seconds: to }); save(); position();
    },
    skip(by: number) { api.seek(state.seconds + by); },
    go(index: number) {
      const to = state.book?.parts[index];
      if (!state.book || !to || !canPlay(to)) return;
      if (state.playing) api.start(state.book, index, 0);
      else void api.prepare(state.book, index, 0).then(() => save());
    },
    setSpeed(speed: number) { audio.defaultPlaybackRate = audio.playbackRate = speed; set({ speed }); position(); },
    setSleep(sleep: Sleep) { set({ sleep }); },
    /** Saves the place now, for when the app is being closed. */
    flush() { if (state.playing) save(); },
    /** False when the current part is not in the book any more. */
    updateBook(book: Book): boolean {
      const index = book.parts.findIndex(p => p.id === part()?.id);
      if (book.id !== state.book?.id || index < 0) return false;
      set({ book, index });
      if (next && next.id !== book.parts[index + 1]?.id) dropNext();
      return true;
    },
    /** A paused stream changes to the copy that was just saved, so that it also plays without internet. */
    partSaved(id: string) {
      if (state.book && part()?.id === id && loaded && audio.paused && !wanted && !currentUrl.startsWith('blob:')) void api.prepare(state.book, state.index, state.seconds);
    },
    stop() {
      turn++; opening.abort(); dropNext(); loaded = wanted = false; audio.pause(); audio.removeAttribute('src'); audio.load(); free(currentUrl); currentUrl = '';
      set({ book: undefined, index: 0, seconds: 0, duration: 0, playing: false, loading: false, error: undefined, sleep: { kind: 'off' } });
    },
    getState: () => state,
    subscribe(fn: () => void) { listeners.add(fn); return () => { listeners.delete(fn); }; },
  };
  if ('mediaSession' in navigator) {
    const on = (type: MediaSessionAction, fn: (d: MediaSessionActionDetails) => void) => { try { navigator.mediaSession.setActionHandler(type, fn); } catch { /* not supported */ } };
    on('play', () => api.play()); on('pause', () => api.pause());
    on('nexttrack', () => api.go(state.index + 1)); on('previoustrack', () => api.go(state.index - 1));
    on('seekbackward', () => api.skip(-15)); on('seekforward', () => api.skip(15));
    on('seekto', d => { const to = (d as { seekTo?: number }).seekTo; if (to != null) api.seek(to); });
  }
  return api;
}
