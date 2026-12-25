import type { Book, Progress } from './types';

const compare = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare;
const byTitle = (books: Book[]) => books.sort((a, b) => compare(a.title, b.title));

/** Takes a source off a book. What is left is what another link still reaches, or what is saved on the phone. */
function detach(book: Book, sourceId: string, keepIds: Set<string>): Book | null {
  const sourceIds = book.sourceIds.filter(s => s !== sourceId);
  if (sourceIds.length) return { ...book, sourceIds };
  const parts = book.parts.filter(p => keepIds.has(p.id));
  return parts.length ? { ...book, sourceIds, parts } : null;
}

export function mergeScan(books: Book[], sourceId: string, scanned: Book[], savedIds: Set<string>): Book[] {
  const old = new Map(books.map(b => [b.id, b])), found = new Set(scanned.map(b => b.id));
  const fresh = scanned.map(b => {
    const before = old.get(b.id); if (!before) return b;
    const now = new Set(b.parts.map(p => p.id));
    const kept = before.parts.filter(p => !now.has(p.id) && savedIds.has(p.id));
    return { ...b, genre: b.genre || before.genre, parts: [...b.parts, ...kept].sort(kept.length ? (x, y) => compare(x.name, y.name) : () => 0), sourceIds: [...new Set([...before.sourceIds, sourceId])] };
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
