import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { Book, Progress, Settings, Source } from './types';

interface Schema extends DBSchema {
  sources: { key: string; value: Source };
  books: { key: string; value: Book };
  progress: { key: string; value: Progress };
  favourites: { key: string; value: { id: string } };
  durations: { key: string; value: { id: string; seconds: number } };
  covers: { key: string; value: { id: string; blob: Blob } };
  settings: { key: string; value: Settings };
}
type Table = 'sources' | 'books' | 'progress' | 'favourites' | 'durations' | 'covers' | 'settings';

let opened: Promise<IDBPDatabase<Schema>> | undefined;
const open = () => opened ??= openDB<Schema>('audiobook-pwa', 1, {
  upgrade(d) {
    for (const t of ['sources', 'books', 'favourites', 'durations', 'covers', 'settings'] as const) d.createObjectStore(t, { keyPath: 'id' });
    d.createObjectStore('progress', { keyPath: 'bookId' });
  },
  terminated() { opened = undefined; },
});
/** A phone can drop the database while the app is in the background, so a failed step runs once more on a new connection. */
async function use<T>(step: (d: IDBPDatabase<Schema>) => Promise<T>): Promise<T> {
  try { return await step(await open()); }
  catch { opened = undefined; return step(await open()); }
}
export async function closeDb() { (await opened)?.close(); opened = undefined; }

const table = <T extends Table>(name: T) => ({
  all: (): Promise<Schema[T]['value'][]> => use(d => d.getAll(name)),
  get: (id: string): Promise<Schema[T]['value'] | undefined> => use(d => d.get(name, id)),
  put: (value: Schema[T]['value']) => use(async d => { await d.put(name, value); }),
  remove: (id: string) => use(d => d.delete(name, id)),
  /** Swaps the whole table in one step, so a crash cannot leave half of it. */
  replace: (values: Schema[T]['value'][]) => use(async d => {
    const tx = d.transaction(name, 'readwrite');
    await Promise.all([tx.store.clear(), ...values.map(v => tx.store.put(v)), tx.done]);
  }),
});
export const db = {
  sources: table('sources'), books: table('books'), progress: table('progress'), favourites: table('favourites'),
  durations: table('durations'), covers: table('covers'), settings: table('settings'),
};
