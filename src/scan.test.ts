import { expect, test, vi } from 'vitest';
import { scanSource } from './scan';
import type { DriveFile } from './types';

const FOLDER = 'application/vnd.google-apps.folder';
type Tree = { [name: string]: Tree | string };
/** Folders are objects, files are mime types. Ids are the paths, so tests can read them. */
function drive(tree: Tree, rootName = 'Linked') {
  const at = (id: string) => id.split('/').slice(1).reduce<Tree>((t, n) => t[n] as Tree, tree);
  const list = vi.fn(async ({ id }: { id: string }): Promise<DriveFile[]> => Object.entries(at(id)).map(([name, v]) =>
    typeof v === 'string' ? { id: `${id}/${name}`, name, mimeType: v, size: '1000' } : { id: `${id}/${name}`, name, mimeType: FOLDER }));
  return { list, name: async () => rootName };
}
const mp3 = 'audio/mpeg';
const scan = (tree: Tree, name?: string) => scanSource({ id: 'S', ref: { id: 'root' } }, drive(tree, name));
const brief = async (tree: Tree, name?: string) => (await scan(tree, name)).map(b => [b.genre, b.title, b.parts.map(p => p.name)]);

test('a link to one book of WAV files', async () => {
  const tree = Object.fromEntries(Array.from({ length: 7 }, (_, i) => [`Part ${i + 1}.wav`, 'audio/wav']));
  const [book, ...rest] = await scan(tree, 'Night Story');
  expect(rest).toEqual([]);
  expect(book).toMatchObject({ id: 'root', title: 'Night Story', genre: '', sourceIds: ['S'] });
  expect(book!.parts).toHaveLength(7);
  expect(book!.parts[0]).toEqual({ id: 'root/Part 1.wav', name: 'Part 1.wav', size: 1000, mimeType: 'audio/wav' });
});
test('a library of genres', async () => expect(await brief({ Horror: { Dracula: { '1.mp3': mp3 } }, Mystery: { Hound: { '1.mp3': mp3 } } }))
  .toEqual([['Horror', 'Dracula', ['1.mp3']], ['Mystery', 'Hound', ['1.mp3']]]));
test('a link to one genre uses its name', async () => expect(await brief({ Dracula: { '1.mp3': mp3 } }, 'Horror')).toEqual([['Horror', 'Dracula', ['1.mp3']]]));
test('books beside genres get no genre', async () => expect(await brief({ Loose: { '1.mp3': mp3 }, Horror: { Dracula: { '1.mp3': mp3 } } }))
  .toEqual([['Horror', 'Dracula', ['1.mp3']], ['', 'Loose', ['1.mp3']]]));
test('disc folders join their book in number order', async () => expect(await brief({ Horror: { Dracula: { 'CD 10': { 'c.mp3': mp3 }, 'CD 2': { 'b.mp3': mp3 }, 'CD 1': { 'a.mp3': mp3 } } } }))
  .toEqual([['Horror', 'Dracula', ['a.mp3', 'b.mp3', 'c.mp3']]]));
test('a link to a book made of disc folders is one book', async () => expect(await brief({ 'Part 2': { 'b.mp3': mp3 }, 'Part 1': { 'a.mp3': mp3 } }, 'Dracula')).toEqual([['', 'Dracula', ['a.mp3', 'b.mp3']]]));
test('a book of disc folders directly in the link is one book', async () => expect(await brief({ Dracula: { 'Disc 1': { 'a.mp3': mp3 }, 'Disc 2': { 'b.mp3': mp3 } } }, 'Mine')).toEqual([['Mine', 'Dracula', ['a.mp3', 'b.mp3']]]));
test('part 2 comes before part 10', async () => expect((await brief({ 'Part 10.mp3': mp3, 'Part 2.mp3': mp3, 'part 1.mp3': mp3 }))[0]![2]).toEqual(['part 1.mp3', 'Part 2.mp3', 'Part 10.mp3']));
test('finds the cover picture', async () => expect((await scan({ 'a.mp3': mp3, 'Cover.JPG': 'image/jpeg' }))[0]!.coverId).toBe('root/Cover.JPG'));
test('loose audio does not swallow the folders beside it', async () => expect(await brief({ 'x.mp3': mp3, Dracula: { 'a.mp3': mp3 } }, 'Mine')).toEqual([['Mine', 'Dracula', ['a.mp3']], ['', 'Mine', ['x.mp3']]]));
test('an empty folder has no books', async () => expect(await scan({ Empty: {} })).toEqual([]));
test('keeps Bangla titles', async () => expect((await brief({ 'গল্প': { 'গল্পগুচ্ছ': { '১.mp3': mp3 } } }))[0]!.slice(0, 2)).toEqual(['গল্প', 'গল্পগুচ্ছ']));
test('knows audio by file ending and skips Mac leftovers', async () => expect((await brief({ 'a.m4b': 'video/mp4', '._a.m4b': 'application/octet-stream', 'notes.txt': 'text/plain' }))[0]![2]).toEqual(['a.m4b']));
test('one failed folder fails the whole scan', async () => {
  const d = drive({ A: { 'a.mp3': mp3 }, B: { 'b.mp3': mp3 } }), list = d.list.getMockImplementation()!;
  d.list.mockImplementation(async ref => { if (ref.id === 'root/B') throw new Error('no internet'); return list(ref); });
  await expect(scanSource({ id: 'S', ref: { id: 'root' } }, d)).rejects.toThrow('no internet');
});
test('lists at most four folders at a time', async () => {
  let now = 0, most = 0; const d = drive(Object.fromEntries(Array.from({ length: 12 }, (_, i) => [`B${i}`, { 'a.mp3': mp3 }]))), list = d.list.getMockImplementation()!;
  d.list.mockImplementation(async ref => { most = Math.max(most, ++now); await new Promise(r => setTimeout(r, 2)); now--; return list(ref); });
  expect(await scanSource({ id: 'S', ref: { id: 'root' } }, d)).toHaveLength(12);
  expect(most).toBe(4);
});
