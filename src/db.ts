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
});
export async function closeDb() { (await opened)?.close(); opened = undefined; }

const table = <T extends Table>(name: T) => ({
  all: async (): Promise<Schema[T]['value'][]> => (await open()).getAll(name),
  get: async (id: string): Promise<Schema[T]['value'] | undefined> => (await open()).get(name, id),
  put: async (value: Schema[T]['value']) => { await (await open()).put(name, value); },
  remove: async (id: string) => { await (await open()).delete(name, id); },
  /** Swaps the whole table in one step, so a crash cannot leave half of it. */
  replace: async (values: Schema[T]['value'][]) => {
    const tx = (await open()).transaction(name, 'readwrite');
    await Promise.all([tx.store.clear(), ...values.map(v => tx.store.put(v)), tx.done]);
  },
});
export const db = {
  sources: table('sources'), books: table('books'), progress: table('progress'), favourites: table('favourites'),
  durations: table('durations'), covers: table('covers'), settings: table('settings'),
};
