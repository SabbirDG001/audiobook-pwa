import { useSyncExternalStore } from 'react';
import { makeBackup, mergeBackup, readBackup, type BackupData } from './backup';
import { audioStore, createDownloader, fetchPart, type Download, type Match } from './audioStore';
import { DRIVE_KEY } from './config';
import { db } from './db';
import { DriveError, fetchMedia, getFolderName, parseFolderLink } from './drive';
import { fixProgress, refreshBooks, removeSource as detachSource } from './library';
import { createPlayer, type PlayerState } from './player';
import { scanSource } from './scan';
import type { Book, Progress, Source } from './types';

export type State = {
  ready: boolean; failed: boolean; adding: boolean; addProblem: string; online: boolean; sources: Source[]; books: Book[]; progress: Map<string, Progress>; favourites: Set<string>;
  saved: Set<string>; durations: Map<string, number>; covers: Map<string, string>; downloads: Download[]; checking: Set<string>; problems: Map<string, string>;
  speed: number; currentBookId?: string;
};
let state: State = {
  ready: false, failed: false, adding: false, addProblem: '', online: navigator.onLine, sources: [], books: [], progress: new Map(), favourites: new Set(), saved: new Set(), durations: new Map(),
  covers: new Map(), downloads: [], checking: new Set(), problems: new Map(), speed: 1,
};
const listeners = new Set<() => void>();
function set(change: Partial<State>) { state = { ...state, ...change }; listeners.forEach(fn => fn()); }
const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export const getState = () => state;
export const useStore = () => useSyncExternalStore(subscribe, getState);

const without = <K, V>(map: Map<K, V>, key: K) => { const m = new Map(map); m.delete(key); return m; };
const DAY = 86_400_000, MAX_COVER_BYTES = 5_000_000;
const helpFor = (e: unknown) => e instanceof DriveError ? e.help : 'Something went wrong on this phone. Try again.';

export const audio = new Audio();
export const player = createPlayer({
  audio, blob: id => audioStore.blob(id), fetchPart: (p, signal) => fetchPart(p, undefined, signal),
  canPlay: p => state.online || state.saved.has(p.id),
  onProgress(p) { set({ progress: new Map(state.progress).set(p.bookId, p) }); void db.progress.put(p); },
  onDuration(id, seconds) { if (state.durations.get(id) !== seconds) { set({ durations: new Map(state.durations).set(id, seconds) }); void db.durations.put({ id, seconds }); } },
});
export const usePlayer = () => useSyncExternalStore(player.subscribe, player.getState);

const downloads = createDownloader({ store: audioStore, onSaved: id => { set({ saved: new Set(state.saved).add(id) }); player.partSaved(id); } });
type Queued = { bookId: string; partId: string; held: boolean };
const QUEUE = 'audiobook-pwa-queue';
/** In localStorage, because it writes at once: a pause must hold even when the app closes in the same moment. */
function readQueue(): Queued[] { try { return JSON.parse(localStorage.getItem(QUEUE) ?? '[]'); } catch { return []; } }
let savedQueue = '';
downloads.subscribe(list => {
  set({ downloads: list });
  // The queue is kept, so closing the app does not lose it.
  const queue = JSON.stringify(list.map((d): Queued => ({ bookId: d.bookId, partId: d.partId, held: d.state === 'held' })));
  if (queue === savedQueue || !state.ready) return;
  savedQueue = queue;
  try { localStorage.setItem(QUEUE, queue); } catch { /* the queue is then lost when the app closes */ }
});

const findBook = (id: string) => state.books.find(b => b.id === id);
export const canPlay = (s: State, book: Book, index: number) => s.online || s.saved.has(book.parts[index]?.id ?? '');
export function placeOf(s: State, book: Book): { index: number; seconds: number } {
  const p = s.progress.get(book.id);
  if (!p || p.done) return { index: 0, seconds: 0 };
  const { partIndex, seconds } = fixProgress(p, book);
  return { index: partIndex, seconds };
}
/** The player's place in a book, or the saved one when the player holds something else. */
export function livePlace(s: State, now: PlayerState, book: Book): { index: number; seconds: number; live: boolean } {
  const id = now.book?.id === book.id && now.book.parts[now.index]?.id;
  return id && book.parts[now.index]?.id === id ? { index: now.index, seconds: now.seconds, live: true } : { ...placeOf(s, book), live: false };
}
const saveSettings = () => db.settings.put({ id: 'app', speed: state.speed, currentBookId: state.currentBookId });

async function setBooks(books: Book[]) {
  const progress = new Map(state.progress);
  for (const b of books) { const p = progress.get(b.id); if (p) progress.set(b.id, fixProgress(p, b)); }
  set({ books, progress });
  const known = new Set(books.flatMap(b => b.parts.map(p => p.id)));
  if (state.downloads.some(d => !known.has(d.partId))) downloads.cancel(d => !known.has(d.partId));
  const playing = player.getState().book, still = playing && findBook(playing.id);
  if (!still) { if (playing) player.stop(); }
  else if (!player.updateBook(still)) { const { index, seconds } = placeOf(state, still); void player.prepare(still, index, seconds); }
  await db.books.replace(books);
  void loadCovers();
}
/** Deletes saved audio that no book uses any more. */
async function tidyAudio() {
  const used = new Set(state.books.flatMap(b => b.parts.map(p => p.id))), extra = [...state.saved].filter(id => !used.has(id));
  if (!extra.length) return;
  await audioStore.remove(extra);
  set({ saved: new Set([...state.saved].filter(id => used.has(id))) });
}
let loadingCovers = false, moreCovers = false;
async function loadCovers() {
  moreCovers = true;
  if (loadingCovers) return;
  loadingCovers = true;
  while (moreCovers) { moreCovers = false; await loadMissingCovers(); }
  loadingCovers = false;
}
async function loadMissingCovers() {
  for (const b of state.books) {
    if (!b.coverId || state.covers.has(b.id)) continue;
    try {
      const blob = await (await fetchMedia({ id: b.coverId })).blob();
      if (blob.type.startsWith('image/') && blob.size <= MAX_COVER_BYTES) await setCover(b.id, blob);
    } catch { /* the drawn cover stays, and the next check tries again */ }
  }
}
/** Checks folders that were never read, and quietly those not checked for a day. */
async function checkFolders() {
  if (state.online) for (const s of state.sources) if (Date.now() - s.checkedAt > DAY) await actions.refreshSource(s.id, s.checkedAt > 0);
}
async function setCover(bookId: string, blob: Blob) {
  await db.covers.put({ id: bookId, blob });
  const old = state.covers.get(bookId); if (old) URL.revokeObjectURL(old);
  set({ covers: new Map(state.covers).set(bookId, URL.createObjectURL(blob)) });
}

const backupData = (): BackupData => ({ sources: state.sources, progress: [...state.progress.values()], favourites: [...state.favourites] });

async function addSource(link: string, name: string): Promise<string | null> {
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
    if (state.sources.some(s => s.ref.id === ref.id)) return 'You already added this folder.';
    set({ sources: [...state.sources, source] });
    await Promise.all([setBooks(books), db.sources.put(source)]);
    return null;
  } catch (e) { return helpFor(e); }
}

export const actions = {
  /** True when it worked, else the reason is in `addProblem`. Kept here, so it survives a change of screen. */
  async addSource(link: string, name: string): Promise<boolean> {
    if (state.adding) return false;
    set({ adding: true, addProblem: '' });
    const addProblem = await addSource(link, name) ?? '';
    set({ adding: false, addProblem });
    return !addProblem;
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
        await setBooks(books); await db.sources.put(checked); await tidyAudio();
      }
    } catch (e) { if (!quiet) set({ problems: new Map(state.problems).set(id, helpFor(e)) }); }
    const checking = new Set(state.checking); checking.delete(id); set({ checking });
  },
  async removeSource(id: string, keepDownloads: boolean) {
    const books = detachSource(state.books, id, keepDownloads ? state.saved : new Set());
    set({ sources: state.sources.filter(s => s.id !== id), problems: without(state.problems, id) });
    await setBooks(books); await db.sources.remove(id); await tidyAudio();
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
  pauseDownloads: (match: Match) => downloads.pause(match),
  resumeDownloads: (match: Match) => downloads.resume(match),
  cancelDownloads: (match: Match) => downloads.cancel(match),
  /** Deletes saved audio from this phone, for whole books or some parts. Nothing in Drive changes. */
  async deleteDownloads(bookIds: string[], partIds?: string[]) {
    const chosen = new Set(bookIds), ids = new Set(state.books.flatMap(b => chosen.has(b.id) ? b.parts.map(p => p.id) : []).filter(id => !partIds || partIds.includes(id)));
    downloads.cancel(d => ids.has(d.partId));
    await audioStore.remove([...ids]);
    set({ saved: new Set([...state.saved].filter(id => !ids.has(id))) });
    // A part that is gone from Drive, or whose folder was removed, lived only in the download.
    const lost = (b: Book) => b.parts.filter(p => ids.has(p.id) && (p.gone || !b.sourceIds.length));
    if (state.books.some(b => lost(b).length)) await setBooks(state.books.map(b => { const l = new Set(lost(b)); return l.size ? { ...b, parts: b.parts.filter(p => !l.has(p)) } : b; }).filter(b => b.parts.length));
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
  /** Nothing changes when the file is not a backup. */
  async restoreBackup(text: string): Promise<{ ok: boolean; message: string }> {
    let file: BackupData;
    try { file = readBackup(text); } catch (e) { return { ok: false, message: (e as Error).message }; }
    // Marked as never read, so a scan that fails now is tried again at the next start.
    file.sources.forEach(s => { s.checkedAt = 0; });
    const known = new Set(state.sources.map(s => s.id)), merged = mergeBackup(backupData(), file);
    const progress = new Map(merged.progress.map(p => [p.bookId, p]));
    for (const b of state.books) { const p = progress.get(b.id); if (p) progress.set(b.id, fixProgress(p, b)); }
    set({ sources: merged.sources, favourites: new Set(merged.favourites), progress });
    await Promise.all([db.sources.replace(merged.sources), db.progress.replace([...progress.values()]), db.favourites.replace(merged.favourites.map(id => ({ id })))]);
    const added = merged.sources.filter(s => !known.has(s.id));
    for (const s of added) await actions.refreshSource(s.id);
    if (added.some(s => state.problems.has(s.id))) return { ok: false, message: 'Your favourites and places are back, but a folder could not be read. See the note next to it.' };
    return { ok: true, message: 'Restored. Your folders, favourites and places are back.' };
  },
  setSpeed(speed: number) { player.setSpeed(speed); set({ speed }); void saveSettings(); },
};

export async function boot() {
  const update = () => { set({ online: navigator.onLine }); if (state.ready) void checkFolders(); };
  addEventListener('online', update); addEventListener('offline', update);
  addEventListener('pagehide', () => player.flush());
  document.addEventListener('visibilitychange', () => { if (document.hidden) player.flush(); });
  try {
    const [sources, books, progress, favourites, durations, covers, settings, saved] = await Promise.all([
      db.sources.all(), db.books.all(), db.progress.all(), db.favourites.all(), db.durations.all(), db.covers.all(), db.settings.get('app'), audioStore.savedIds().catch(() => new Set<string>())]);
    set({
      sources, books, progress: new Map(progress.map(p => [p.bookId, p])), favourites: new Set(favourites.map(f => f.id)), saved,
      durations: new Map(durations.map(d => [d.id, d.seconds])), covers: new Map(covers.map(c => [c.id, URL.createObjectURL(c.blob)])),
      speed: settings?.speed ?? 1, currentBookId: settings?.currentBookId,
    });
    player.setSpeed(state.speed);
    const book = state.currentBookId && findBook(state.currentBookId);
    if (book && !state.progress.get(book.id)?.done) { const { index, seconds } = placeOf(state, book); void player.prepare(book, index, seconds); }
  } catch { return set({ failed: true }); } // An empty library here would invite overwriting the real one.
  set({ ready: true });
  for (const q of readQueue()) { const book = findBook(q.bookId), part = book?.parts.find(p => p.id === q.partId); if (book && part && !state.saved.has(part.id)) downloads.add(book, [part], q.held); }
  await checkFolders();
  if (state.online) await loadCovers();
}
