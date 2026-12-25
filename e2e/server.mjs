// Serves dist the way GitHub Pages does, and fakes Google Drive for the browser tests.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2' };
export const BASE = 'http://localhost:4199/audiobook-pwa/';
export function serve() {
  const server = createServer(async (req, res) => {
    let path = new URL(req.url, BASE).pathname.replace('/audiobook-pwa/', '/');
    if (path.endsWith('/')) path += 'index.html';
    try { const body = await readFile(new URL(`../dist${path}`, import.meta.url)); res.writeHead(200, { 'content-type': TYPES[extname(path)] ?? 'application/octet-stream' }).end(body); }
    catch { res.writeHead(404).end(); }
  });
  return new Promise(r => server.listen(4199, () => r(server)));
}

function wav(seconds, hz) {
  const rate = 8000, n = rate * seconds, b = Buffer.alloc(44 + n);
  b.write('RIFF', 0); b.writeUInt32LE(36 + n, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24); b.writeUInt32LE(rate, 28); b.writeUInt16LE(1, 32); b.writeUInt16LE(8, 34); b.write('data', 36); b.writeUInt32LE(n, 40);
  for (let i = 0; i < n; i++) b[44 + i] = 128 + 20 * Math.sin(i / rate * hz * 2 * Math.PI);
  return b;
}
const FOLDER = 'application/vnd.google-apps.folder';
const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

/** `fake.down` drops every answer, `fake.requests` records what was asked. */
export async function fakeDrive(context) {
  const files = new Map(), folders = new Map([['LIB', { name: 'Books', items: [] }], ['EMPTY', { name: 'Empty', items: [] }], ['ONE', { name: 'Single', items: [] }]]);
  const folder = (parent, id, name) => { folders.set(id, { name, items: [] }); folders.get(parent).items.push({ id, name, mimeType: FOLDER }); };
  const file = (parent, id, name, mimeType, body) => { files.set(id, { body, mimeType }); folders.get(parent).items.push({ id, name, mimeType, size: String(body.length) }); };
  folder('LIB', 'G1', 'Horror'); folder('LIB', 'G2', 'গল্প'); folder('G1', 'B1', 'Dracula'); folder('G1', 'B2', 'Frankenstein'); folder('G2', 'B3', 'গল্পগুচ্ছ');
  for (const n of [10, 2, 1]) file('B1', `b1p${n}`, `Part ${n}.wav`, 'audio/wav', wav(n === 1 ? 4 : 30, 200 + n * 20));
  file('B2', 'b2p1', 'Part 1.wav', 'audio/wav', wav(30, 300)); file('B2', 'b2c', 'cover.png', 'image/png', pixel);
  file('B3', 'b3p1', 'Part 1.wav', 'audio/wav', wav(30, 300)); file('ONE', 'o1', 'Part 1.wav', 'audio/wav', wav(30, 300));
  const fake = { down: false, requests: [], folders };
  const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' };
  await context.route('https://www.googleapis.com/**', async route => {
    const req = route.request(), url = new URL(req.url()), id = url.pathname.split('/files/')[1];
    fake.requests.push(url.href);
    if (fake.down) return route.abort('internetdisconnected');
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: cors });
    const json = (status, body) => route.fulfill({ status, headers: cors, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.searchParams.get('alt') === 'media') {
      const f = files.get(id); if (!f) return json(404, { error: { errors: [{ reason: 'notFound' }] } });
      const range = req.headers().range?.match(/bytes=(\d+)-(\d*)/), from = +(range?.[1] ?? 0), to = range?.[2] ? +range[2] : f.body.length - 1;
      return route.fulfill({ status: range ? 206 : 200, contentType: f.mimeType, headers: { ...cors, 'accept-ranges': 'bytes', ...(range && { 'content-range': `bytes ${from}-${to}/${f.body.length}` }) }, body: f.body.subarray(from, to + 1) });
    }
    const f = folders.get(id ?? url.searchParams.get('q')?.match(/^'(.+?)'/)?.[1]);
    if (!f) return json(404, { error: { errors: [{ reason: 'notFound' }] } });
    return json(200, id ? { name: f.name } : { files: f.items });
  });
  await context.route(/openlibrary\.org/, route => { const u = route.request().url(); fake.requests.push(u);
    return u.includes('search.json') ? route.fulfill({ headers: cors, contentType: 'application/json', body: '{"docs":[{"cover_i":7},{"cover_i":8}]}' }) : route.fulfill({ headers: cors, contentType: 'image/png', body: pixel }); });
  return fake;
}
