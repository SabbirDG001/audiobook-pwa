import { getFolderName, listFolder, withRetry } from './drive';
import type { Book, DriveFile, FolderRef, Part } from './types';

const FOLDER = 'application/vnd.google-apps.folder';
const MAX_DEPTH = 5, MAX_REQUESTS = 4;
const isAudio = (f: DriveFile) => !f.name.startsWith('._') && (f.mimeType.startsWith('audio/') || /\.(mp3|m4a|m4b|aac|ogg|opus|flac|wav)$/i.test(f.name));
const isDisc = (name: string) => /^(cd|disc|disk|part|vol|volume)[\s._-]*\d+$/i.test(name.trim());
/** Part 2 before Part 10. */
const compare = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare;

type Node = { id: string; name: string; audio: DriveFile[]; coverId?: string; folders: Node[] };
type Deps = { list: typeof listFolder; name: typeof getFolderName };

function limiter(max: number) {
  let running = 0; const waiting: (() => void)[] = [];
  return async <T>(job: () => Promise<T>): Promise<T> => {
    if (running >= max) await new Promise<void>(r => waiting.push(r)); else running++;
    try { return await job(); } finally { const next = waiting.shift(); if (next) next(); else running--; }
  };
}

const allAudio = (n: Node): DriveFile[] => [...n.audio, ...n.folders.flatMap(allAudio)];
const isDiscSet = (n: Node) => n.folders.length > 0 && n.folders.every(f => isDisc(f.name));
const isBook = (n: Node) => n.audio.length > 0 || isDiscSet(n);
const toPart = (f: DriveFile): Part => ({ id: f.id, name: f.name, size: Number(f.size) || 0, mimeType: f.mimeType, ...(f.resourceKey && { resourceKey: f.resourceKey }) });

/** Works out the books below a link, whether it points at a library, a genre or one book. */
export async function scanSource(source: { id: string; ref: FolderRef }, deps: Deps = { list: listFolder, name: getFolderName }): Promise<Book[]> {
  const limit = limiter(MAX_REQUESTS), seen = new Set<string>();
  async function read(ref: FolderRef, name: string, depth: number): Promise<Node> {
    seen.add(ref.id);
    const files = (await limit(() => withRetry(() => deps.list(ref)))).sort((a, b) => compare(a.name, b.name));
    const inside = depth < MAX_DEPTH ? files.filter(f => f.mimeType === FOLDER && !seen.has(f.id)) : [];
    return {
      id: ref.id, name, audio: files.filter(isAudio), coverId: files.find(f => /^cover\.(jpe?g|png|webp)$/i.test(f.name))?.id,
      folders: await Promise.all(inside.map(f => read({ id: f.id, resourceKey: f.resourceKey }, f.name, depth + 1))),
    };
  }
  const root = await read(source.ref, await withRetry(() => deps.name(source.ref)), 0);

  const books: Book[] = [];
  const add = (n: Node, genre: string, audio = allAudio(n)) => {
    if (audio.length) books.push({ id: n.id, title: n.name, genre, parts: audio.map(toPart), ...(n.coverId && { coverId: n.coverId }), sourceIds: [source.id] });
  };
  if (isDiscSet(root)) add(root, '');
  else {
    const genres = root.folders.filter(f => !isBook(f)), direct = root.folders.filter(isBook);
    for (const g of genres) for (const b of g.folders) add(b, g.name);
    const genre = books.length ? '' : root.name;
    for (const b of direct) add(b, genre);
    add(root, '', root.audio);
  }
  return books.sort((a, b) => compare(a.title, b.title));
}
