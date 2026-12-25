import { expect, test, vi } from 'vitest';
import { closeDb, db } from './db';

test('keeps values after the database is closed and opened again', async () => {
  await db.sources.put({ id: 's', name: 'Mine', ref: { id: 'F' }, checkedAt: 1 });
  await db.books.put({ id: 'b', title: 'Dracula', genre: 'Horror', parts: [], sourceIds: ['s'] });
  await db.progress.put({ bookId: 'b', partId: 'p', partIndex: 2, seconds: 9.5, done: false, updatedAt: 5 });
  await db.favourites.put({ id: 'b' });
  await db.durations.put({ id: 'p', seconds: 60 });
  await db.settings.put({ id: 'app', speed: 1.5 });
  await closeDb();
  expect((await db.sources.all())[0]!.name).toBe('Mine');
  expect((await db.books.get('b'))!.genre).toBe('Horror');
  expect((await db.progress.get('b'))!.seconds).toBe(9.5);
  expect(await db.favourites.all()).toEqual([{ id: 'b' }]);
  expect((await db.durations.get('p'))!.seconds).toBe(60);
  expect((await db.settings.get('app'))!.speed).toBe(1.5);
});
test('put replaces and remove deletes', async () => {
  await db.favourites.put({ id: 'x' }); await db.favourites.put({ id: 'x' }); await db.favourites.remove('x');
  expect(await db.favourites.get('x')).toBeUndefined();
});
test('opens the database again after the phone dropped it', async () => {
  const drop = vi.spyOn(IDBDatabase.prototype, 'transaction').mockImplementationOnce(() => { throw new DOMException('closing', 'InvalidStateError'); });
  await db.favourites.put({ id: 'again' }); drop.mockRestore();
  expect(await db.favourites.get('again')).toEqual({ id: 'again' });
});
test('a failed opening is not remembered', async () => {
  await closeDb(); const real = indexedDB.open.bind(indexedDB);
  await new Promise<void>(r => { const q = real('newer', 2); q.onsuccess = () => { q.result.close(); r(); }; });
  const fail = vi.spyOn(indexedDB, 'open').mockImplementationOnce(() => real('newer', 1));
  expect(await db.favourites.all()).toBeDefined(); fail.mockRestore();
});
