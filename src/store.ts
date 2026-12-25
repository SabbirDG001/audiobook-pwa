import { useSyncExternalStore } from 'react';
import { makeBackup, mergeBackup, readBackup, type BackupData } from './backup';
import { audioStore, createDownloader, fetchPart, type Job } from './audioStore';
import { DRIVE_KEY } from './config';
import { db } from './db';
import { DriveError, fetchMedia, getFolderName, parseFolderLink } from './drive';
import { fixProgress, refreshBooks, removeSource as detachSource } from './library';
import { createPlayer } from './player';
import { scanSource } from './scan';
import type { Book, Progress, Source } from './types';

export type State = {
  ready: boolean; online: boolean; sources: Source[]; books: Book[]; progress: Map<string, Progress>; favourites: Set<string>;
  saved: Set<string>; durations: Map<string, number>; covers: Map<string, string>; jobs: Job[]; checking: Set<string>; problems: Map<string, string>;
  speed: number; currentBookId?: string;
};
let state: State = {
  ready: false, online: navigator.onLine, sources: [], books: [], progress: new Map(), favourites: new Set(), saved: new Set(), durations: new Map(),
  covers: new Map(), jobs: [], checking: new Set(), problems: new Map(), speed: 1,
};
const listeners = new Set<() => void>();
function set(change: Partial<State>) { state = { ...state, ...change }; listeners.forEach(fn => fn()); }
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const getState = () => state;
export const useStore = () => useSyncExternalStore(subscribe, getState);

const byId = <T extends { id: string }>(list: T[]) => new Map(list.map(x => [x.id, x]));
const without = <K, V>(map: Map<K, V>, key: K) => { const m = new Map(map); m.delete(key); return m; };
const DAY = 86_400_000, MAX_COVER_BYTES = 5_000_000;
const helpFor = (e: unknown) => e instanceof DriveError ? e.help : 'Something went wrong on this phone. Try again.';

export const audio = new Audio();
export const player = createPlayer({
  audio, blob: id => audioStore.blob(id), fetchPart: (p, signal) => fetchPart(p, undefined, signal),
  onProgress(p) { set({ progress: new Map(state.progress).set(p.bookId, p) }); void db.progress.put(p); },
  onDuration(id, seconds) { if (state.durations.get(id) !== seconds) { set({ durations: new Map(state.durations).set(id, seconds) }); void db.durations.put({ id, seconds }); } },
});
export const usePlayer = () => useSyncExternalStore(player.subscribe, player.getState);

const downloads = createDownloader({ store: audioStore, onSaved: id => set({ saved: new Set(state.saved).add(id) }) });
downloads.subscribe(jobs => set({ jobs }));

const findBook = (id: string) => state.books.find(b => b.id === id);
export const canPlay = (s: State, book: Book, index: number) => s.online || s.saved.has(book.parts[index]?.id ?? '');
export function placeOf(s: State, book: Book): { index: number; seconds: number } {
  const p = s.progress.get(book.id);
  if (!p || p.done) return { index: 0, seconds: 0 };
  const { partIndex, seconds } = fixProgress(p, book);
  return { index: partIndex, seconds };
}
const saveSettings = () => db.settings.put({ id: 'app', speed: state.speed, currentBookId: state.currentBookId });

async function setBooks(books: Book[]) {
  const progress = new Map(state.progress);
  for (const b of books) { const p = progress.get(b.id); if (p) progress.set(b.id, fixProgress(p, b)); }
  set({ books, progress });
  await db.books.replace(books);
  const playing = player.getState().book, still = playing && findBook(playing.id);
  if (still) player.updateBook(still); else if (playing) player.stop();
  void loadCovers();
}
/** Deletes saved audio that no book uses any more. */
async function tidyAudio() {
  const used = new Set(state.books.flatMap(b => b.parts.map(p => p.id))), extra = [...state.saved].filter(id => !used.has(id));
  if (!extra.length) return;
  await audioStore.remove(extra);
  set({ saved: new Set([...state.saved].filter(id => used.has(id))) });
}
let loadingCovers = false;
async function loadCovers() {
  if (loadingCovers) return;
  loadingCovers = true;
  for (const b of state.books) {
    if (!b.coverId || state.covers.has(b.id)) continue;
    try {
      const blob = await (await fetchMedia({ id: b.coverId })).blob();
      if (blob.type.startsWith('image/') && blob.size <= MAX_COVER_BYTES) await setCover(b.id, blob);
    } catch { /* the drawn cover stays, and the next check tries again */ }
  }
  loadingCovers = false;
}
async function setCover(bookId: string, blob: Blob) {
  await db.covers.put({ id: bookId, blob });
  const old = state.covers.get(bookId); if (old) URL.revokeObjectURL(old);
  set({ covers: new Map(state.covers).set(bookId, URL.createObjectURL(blob)) });
}

const backupData = (): BackupData => ({ sources: state.sources, progress: [...state.progress.values()], favourites: [...state.favourites] });

export const actions = {
  /** Resolves to a message when it did not work. */
  async addSource(link: string, name: string): Promise<string | null> {
    const ref = parseFolderLink(link);
    if (!link.trim()) return 'Paste a folder link first.';
    if (!ref) return 'That is not a Drive folder link. Open the folder in Drive, tap Share, then Copy link.';
    if (state.sources.some(s => s.ref.id === ref.id)) return 'You already added this folder.';
    if (!DRIVE_KEY) return 'This copy of the app was built without a Google key, so it cannot read Drive.';
    if (!state.online) return 'No internet. Connect, then try again.';
    try {
      const source: Source = { id: crypto.randomUUID(), name: name.trim() || await getFolderName(ref), ref, checkedAt: Date.now() };
      const scanned = await scanSource(source);
      if (!scanned.length) return 'No audio found in this folder. Check that it holds audio files, or folders with audio files.';
      const books = await refreshBooks(() => state.books, source.id, async () => scanned, async () => state.saved);
      set({ sources: [...state.sources, source] });
      await db.sources.put(source); await setBooks(books);
      return null;
    } catch (e) { return helpFor(e); }
  },
  async refreshSource(id: string, quiet = false) {
    const source = state.sources.find(s => s.id === id);
    if (!source || state.checking.has(id)) return;
    set({ checking: new Set(state.checking).add(id), problems: without(state.problems, id) });
    try {
      const books = await refreshBooks(() => state.books, id, () => scanSource(source), async () => state.saved);
      if (state.sources.some(s => s.id === id)) {
        const checked = { ...source, checkedAt: Date.now() };
        set({ sources: state.sources.map(s => s.id === id ? checked : s) });
        await db.sources.put(checked); await setBooks(books);
      }
    } catch (e) { if (!quiet) set({ problems: new Map(state.problems).set(id, helpFor(e)) }); }
    const checking = new Set(state.checking); checking.delete(id); set({ checking });
  },
  async removeSource(id: string, keepDownloads: boolean) {
    const books = detachSource(state.books, id, keepDownloads ? state.saved : new Set());
    const left = byId(books);
    for (const b of state.books) if (!left.get(b.id)?.sourceIds.length) downloads.stop(b.id);
    set({ sources: state.sources.filter(s => s.id !== id), problems: without(state.problems, id) });
    await db.sources.remove(id); await setBooks(books); await tidyAudio();
  },
  toggleFavourite(bookId: string) {
    const favourites = new Set(state.favourites), on = !favourites.delete(bookId);
    if (on) favourites.add(bookId);
    set({ favourites }); void (on ? db.favourites.put({ id: bookId }) : db.favourites.remove(bookId));
  },
  download(bookId: string, partIds?: string[]) {
    const book = findBook(bookId); if (!book) return;
    void navigator.storage?.persist?.().catch(() => false);
    downloads.add(book, book.parts.filter(p => !state.saved.has(p.id) && (!partIds || partIds.includes(p.id))));
  },
  stopDownload: (bookId: string) => downloads.stop(bookId),
  retryDownload: (bookId: string) => downloads.retry(bookId),
  async removeDownload(bookId: string) {
    downloads.stop(bookId);
    const book = findBook(bookId); if (!book) return;
    const ids = book.parts.map(p => p.id);
    await audioStore.remove(ids);
    const saved = new Set(state.saved); ids.forEach(id => saved.delete(id)); set({ saved });
    if (!book.sourceIds.length) await setBooks(state.books.filter(b => b.id !== bookId));
  },
  /** Must run inside the tap: it starts the audio. */
  start(bookId: string, index?: number) {
    const book = findBook(bookId); if (!book) return;
    const place = placeOf(state, book), at = index === undefined || index === place.index ? place : { index, seconds: 0 };
    if (!canPlay(state, book, at.index)) return;
    const now = player.getState();
    if (now.book?.id === bookId && now.index === at.index) { if (!now.playing) player.play(); }
    else player.start(book, at.index, at.seconds);
    if (state.currentBookId !== bookId) { set({ currentBookId: bookId }); void saveSettings(); }
  },
  togglePlay() {
    const { book, index, playing } = player.getState();
    if (playing) player.pause(); else if (book && canPlay(state, book, index)) player.play();
  },
  /** Keeps a found picture on the phone, so it also shows without internet. */
  async saveCover(bookId: string, url: string) {
    const res = await fetch(url), blob = await res.blob();
    if (!res.ok || !blob.type.startsWith('image/')) throw new Error('not a picture');
    await setCover(bookId, blob);
  },
  async removeCover(bookId: string) {
    await db.covers.remove(bookId);
    set({ covers: without(state.covers, bookId) });
  },
  makeBackup: () => makeBackup(backupData()),
  /** Resolves to a message when the file is not a backup. Nothing changes in that case. */
  async restoreBackup(text: string): Promise<string | null> {
    let file: BackupData;
    try { file = readBackup(text); } catch (e) { return (e as Error).message; }
    const known = new Set(state.sources.map(s => s.id)), merged = mergeBackup(backupData(), file);
    const progress = new Map(merged.progress.map(p => [p.bookId, p]));
    for (const b of state.books) { const p = progress.get(b.id); if (p) progress.set(b.id, fixProgress(p, b)); }
    set({ sources: merged.sources, favourites: new Set(merged.favourites), progress });
    await Promise.all([db.sources.replace(merged.sources), db.progress.replace([...progress.values()]), db.favourites.replace(merged.favourites.map(id => ({ id })))]);
    for (const s of merged.sources) if (!known.has(s.id)) await actions.refreshSource(s.id);
    return null;
  },
  setSpeed(speed: number) { player.setSpeed(speed); set({ speed }); void saveSettings(); },
};

export async function boot() {
  try {
    const [sources, books, progress, favourites, durations, covers, settings, saved] = await Promise.all([
      db.sources.all(), db.books.all(), db.progress.all(), db.favourites.all(), db.durations.all(), db.covers.all(), db.settings.get('app'), audioStore.savedIds()]);
    set({
      sources, books, progress: new Map(progress.map(p => [p.bookId, p])), favourites: new Set(favourites.map(f => f.id)), saved,
      durations: new Map(durations.map(d => [d.id, d.seconds])), covers: new Map(covers.map(c => [c.id, URL.createObjectURL(c.blob)])),
      speed: settings?.speed ?? 1, currentBookId: settings?.currentBookId,
    });
    player.setSpeed(state.speed);
    const book = state.currentBookId && findBook(state.currentBookId);
    if (book && !state.progress.get(book.id)?.done) { const { index, seconds } = placeOf(state, book); void player.prepare(book, index, seconds); }
  } finally { set({ ready: true }); }

  const update = () => set({ online: navigator.onLine });
  addEventListener('online', update); addEventListener('offline', update);
  addEventListener('pagehide', () => player.flush());
  document.addEventListener('visibilitychange', () => { if (document.hidden) player.flush(); });
  if (state.online) for (const s of state.sources) if (Date.now() - s.checkedAt > DAY) await actions.refreshSource(s.id, true);
}
