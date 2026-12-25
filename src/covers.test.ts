import { expect, test, vi } from 'vitest';
import { drawnCover, findCover, PALETTES } from './covers';

const light = (hex: string) => { const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4); return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!; };
const contrast = (a: string, b: string) => { const [x, y] = [light(a), light(b)].sort((p, q) => q - p); return (x! + 0.05) / (y! + 0.05); };

test('the same title always gets the same cover', () => { expect(drawnCover('Dracula')).toEqual(drawnCover('Dracula')); expect(drawnCover('Dracula')).toEqual(drawnCover(' dracula ')); });
test('titles spread over the colours and shapes', () => {
  const covers = Array.from({ length: 200 }, (_, i) => drawnCover(`Book ${i}`));
  expect(new Set(covers.map(c => c.colours[0])).size).toBe(PALETTES.length); expect(new Set(covers.map(c => c.motif)).size).toBeGreaterThan(5);
});
test.each(PALETTES.map(p => [p]))('text is readable on %o', ([ground, text, , band]) => {
  expect(contrast(ground!, text!)).toBeGreaterThanOrEqual(4.5); expect(contrast(band!, text!)).toBeGreaterThanOrEqual(4.5);
});

test('looking for a cover sends only the title and gives up to six pictures', async () => {
  const fetcher = vi.fn<typeof fetch>(async () => new Response(JSON.stringify({ docs: [{}, ...Array.from({ length: 9 }, (_, i) => ({ cover_i: i < 2 ? 1 : i }))] }))); vi.stubGlobal('fetch', fetcher);
  expect(await findCover('Dracula & Co')).toEqual([1, 2, 3, 4, 5, 6].map(i => `https://covers.openlibrary.org/b/id/${i}-M.jpg`));
  const url = new URL(String(fetcher.mock.calls[0]![0]));
  expect(url.origin).toBe('https://openlibrary.org'); expect(url.searchParams.get('title')).toBe('Dracula & Co'); expect([...url.searchParams.keys()].sort()).toEqual(['fields', 'limit', 'title']);
});
test('no match gives no pictures', async () => { vi.stubGlobal('fetch', async () => new Response('{"docs":[]}')); expect(await findCover('zzz')).toEqual([]); });
