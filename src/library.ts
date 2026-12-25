import type { Download } from './audioStore';
import type { Book, Part, Progress } from './types';

const compare = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare;
const byTitle = (books: Book[]) => books.sort((a, b) => compare(a.title, b.title));

/** Takes a source off a book. What is left is what another link still reaches, or what is saved on the phone. */
function detach(book: Book, sourceId: string, keepIds: Set<string>): Book | null {
  const sourceIds = book.sourceIds.filter(s => s !== sourceId);
  if (sourceIds.length) return { ...book, sourceIds };
  const parts = book.parts.filter(p => keepIds.has(p.id));
  return parts.length ? { ...book, sourceIds, parts } : null;
}

const stem = (p: Part) => p.name.replace(/\.\w{2,4}$/, '').toLocaleLowerCase();

/** The parts now in Drive, plus saved ones that are gone from it, each after the part it used to follow. */
function mergeParts(before: Part[], now: Part[], savedIds: Set<string>): Part[] {
  const known = new Set(before.map(p => p.id)), current = new Set(now.map(p => p.id)), parts = [...now];
  before.forEach((p, i) => {
    if (current.has(p.id) || !savedIds.has(p.id)) return;
    // Same name, other file (WAV made into MP3): the new one takes its place.
    const beside = [before[i - 1]?.id, before[i + 1]?.id];
    if (now.some(n => stem(n) === stem(p) && (!known.has(n.id) || beside.includes(n.id)))) return;
    const at = (x: Part) => parts.findIndex(y => y.id === x.id);
    const previous = before.slice(0, i).findLast(x => at(x) >= 0), following = before.slice(i + 1).find(x => at(x) >= 0);
    parts.splice(previous ? at(previous) + 1 : following ? at(following) : parts.length, 0, { ...p, gone: true });
  });
  return parts;
}

export function mergeScan(books: Book[], sourceId: string, scanned: Book[], savedIds: Set<string>): Book[] {
  const old = new Map(books.map(b => [b.id, b])), found = new Set(scanned.map(b => b.id));
  const fresh = scanned.map(b => {
    const before = old.get(b.id); if (!before) return b;
    return { ...b, genre: b.genre || before.genre, parts: mergeParts(before.parts, b.parts, savedIds), sourceIds: [...new Set([...before.sourceIds, sourceId])] };
  });
  const rest = books.filter(b => !found.has(b.id)).map(b => b.sourceIds.includes(sourceId) ? detach(b, sourceId, savedIds) : b);
  return byTitle([...fresh, ...rest.filter(b => b !== null)]);
}

export const removeSource = (books: Book[], sourceId: string, keepIds: Set<string>): Book[] =>
  books.flatMap(b => (b.sourceIds.includes(sourceId) ? detach(b, sourceId, keepIds) : b) ?? []);

/** Merges only after the whole scan worked, so a lost connection never empties the library. */
export async function refreshBooks(books: () => Book[], sourceId: string, scan: () => Promise<Book[]>, savedIds: () => Promise<Set<string>>): Promise<Book[]> {
  const scanned = await scan(), saved = await savedIds();
  return mergeScan(books(), sourceId, scanned, saved);
}

export function fixProgress(p: Progress, book: Book): Progress {
  const at = book.parts.findIndex(x => x.id === p.partId);
  if (at >= 0) return { ...p, partIndex: at };
  const partIndex = Math.min(p.partIndex, book.parts.length - 1);
  return { ...p, partIndex, partId: book.parts[partIndex]!.id, seconds: 0 };
}

export type Filter = { query: string; status: 'all' | 'progress' | 'favourites' | 'downloaded' | 'finished'; genre: string; sourceId: string };
type Context = { progress: Map<string, Progress>; favourites: Set<string>; savedIds: Set<string> };

export function filterBooks(books: Book[], f: Filter, { progress, favourites, savedIds }: Context): Book[] {
  const query = f.query.trim().normalize('NFC').toLocaleLowerCase();
  return books.filter(b => {
    const p = progress.get(b.id);
    return (!f.genre || b.genre === f.genre) && (!f.sourceId || b.sourceIds.includes(f.sourceId))
      && b.title.normalize('NFC').toLocaleLowerCase().includes(query)
      && { all: true, progress: !!p && !p.done, finished: !!p?.done, favourites: favourites.has(b.id), downloaded: b.parts.some(x => savedIds.has(x.id)) }[f.status];
  });
}

export function partFill(book: Book, p: Progress | undefined, durations: Map<string, number>): { weight: number; percent: number }[] {
  const timed = book.parts.every(x => durations.has(x.id));
  return book.parts.map((x, i) => {
    const length = durations.get(x.id);
    const percent = !p ? 0 : p.done || i < p.partIndex ? 100 : i > p.partIndex || !length ? 0 : Math.min(100, p.seconds / length * 100);
    return { weight: (timed ? length! : x.size) || 1, percent };
  });
}

export type DownloadProgress = { state: Download['state']; percent: number; speed: number; secondsLeft?: number; message?: string };
/** Everything asked for in these books as one bar. Parts already saved count, so the bar never moves back when one is done. */
export function downloadProgress(books: Book[], downloads: Download[], savedIds: Set<string>): DownloadProgress | null {
  const ids = new Set(books.map(b => b.id)), queue = downloads.filter(d => ids.has(d.bookId)); if (!queue.length) return null;
  const active = new Set(queue.map(d => d.bookId)), parts = new Map(queue.map(d => [d.partId, d]));
  let done = 0, total = 0;
  for (const p of books.flatMap(b => active.has(b.id) ? b.parts : [])) {
    const d = parts.get(p.id), size = p.size || 1;
    if (d) { total += size; done += Math.min(d.bytes, size); } else if (savedIds.has(p.id)) { total += size; done += size; }
  }
  const state = (['saving', 'waiting', 'offline', 'failed', 'held'] as const).find(x => queue.some(d => d.state === x))!;
  const speed = queue.reduce((n, d) => n + d.speed, 0), left = queue.reduce((n, d) => d.state === 'saving' || d.state === 'waiting' ? n + Math.max(0, d.size - d.bytes) : n, 0);
  return { state, percent: total ? Math.floor(done / total * 100) : 0, speed, ...(speed > 0 && { secondsLeft: left / speed }), message: queue.find(d => d.message)?.message };
}
