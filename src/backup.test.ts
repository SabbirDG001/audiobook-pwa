import { expect, test } from 'vitest';
import { makeBackup, mergeBackup, readBackup, type BackupData } from './backup';

const data = (): BackupData => ({
  sources: [{ id: 's', name: 'Mine', ref: { id: 'F1', resourceKey: 'K' }, checkedAt: 5 }], favourites: ['b1'],
  progress: [{ bookId: 'b1', partId: 'p1', partIndex: 0, seconds: 12, done: false, updatedAt: 100 }],
});
const wrong = 'This file is not an Audacity backup.';

test('a backup reads back the same', () => expect(readBackup(makeBackup(data()))).toEqual(data()));
test.each([
  ['broken JSON', '{"app":'], ['other JSON', '{"name":"x"}'], ['null', 'null'], ['a list', '[]'], ['no sources', JSON.stringify({ app: 'audiobook-pwa', version: 1, progress: [], favourites: [] })],
  ['a folder id that is not one', makeBackup({ ...data(), sources: [{ ...data().sources[0]!, ref: { id: "x' or name contains '" } }] })],
  ['a place that is not a number', makeBackup(data()).replace('"seconds":12', '"seconds":"12"')], ['a newer version', makeBackup(data()).replace('"version":1', '"version":2')],
])('refuses %s', (_n, text) => expect(() => readBackup(text)).toThrow(wrong));

test('restoring keeps the newer place for each book', () => {
  const p = data().progress[0]!, mine: BackupData = { sources: [], favourites: ['b2'], progress: [{ ...p, seconds: 50, updatedAt: 200 }, { ...p, bookId: 'b3', seconds: 1, updatedAt: 1 }] };
  const file: BackupData = { ...data(), progress: [p, { ...p, bookId: 'b3', seconds: 9, updatedAt: 2 }] };
  const out = mergeBackup(mine, file);
  expect(out.progress.map(x => [x.bookId, x.seconds]).sort()).toEqual([['b1', 50], ['b3', 9]]);
  expect(out.favourites.sort()).toEqual(['b1', 'b2']);
});
test('restoring does not add a folder twice', () => {
  const mine = { ...data(), sources: [{ ...data().sources[0]!, id: 'other', name: 'Kept name' }] };
  expect(mergeBackup(mine, data()).sources.map(s => s.name)).toEqual(['Kept name']);
});
