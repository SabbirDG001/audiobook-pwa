// Throwaway test. Never log the key, folder link, ids or file names: the log gets pasted into chat.
const $ = id => document.getElementById(id), a = $('a'), API = 'https://www.googleapis.com/drive/v3/files', CACHE = 'drive-test-v1';
const sleep = ms => new Promise(r => setTimeout(r, ms)), mb = n => (n / 1e6).toFixed(1) + ' MB', secs = t => ((performance.now() - t) / 1000).toFixed(1) + 's';
const store = { get: k => { try { return localStorage[k] || ''; } catch { return ''; } }, set: (k, v) => { try { localStorage[k] = v; } catch {} } };
let lines = []; try { lines = JSON.parse(store.get('driveLog') || '[]'); } catch {}
let books = [], keys = new Map(), requests = 0, run = null, busy = false;

function log(m) {
  lines.push(`${new Date().toLocaleTimeString()} ${document.hidden ? '[locked] ' : ''}${m}`);
  lines = lines.slice(-300); $('log').textContent = lines.join('\n'); store.set('driveLog', JSON.stringify(lines));
}
function show(id, text, cls = '') { $(id).textContent = text; $(id).className = 'res ' + cls; }
function result(id, text, cls) { show(id, text, cls); log('RESULT: ' + text); }
const key = () => $('key').value.trim();
const mediaUrl = id => `${API}/${id}?alt=media&supportsAllDrives=true&key=${encodeURIComponent(key())}`;
const headers = id => keys.has(id) ? { 'X-Goog-Drive-Resource-Keys': `${id}/${keys.get(id)}` } : {};

// Turns a failed answer into a short safe reason.
async function why(res) {
  const text = await res.text().catch(() => '');
  try { const e = JSON.parse(text).error, d = (e.details || []).find(x => x.reason); return (d && d.reason) || (e.errors && e.errors[0].reason) || e.status || 'unknown'; }
  catch { return /automated queries/i.test(text) ? 'automatedQueries' : 'not JSON'; }
}
const HELP = {
  API_KEY_INVALID: 'Google does not accept this key. Copy it again.',
  API_KEY_HTTP_REFERRER_BLOCKED: `The key does not allow this site. Add ${location.origin}/* to its website list.`,
  API_KEY_SERVICE_BLOCKED: 'The key does not allow the Drive API. Add Google Drive API to its API list.',
  SERVICE_DISABLED: 'Turn on the Google Drive API for this key’s project, then wait a few minutes.', accessNotConfigured: 'Turn on the Google Drive API for this key’s project, then wait a few minutes.',
  notFound: 'Google cannot open the folder or file. Share it as “Anyone with the link”, Viewer.',
  network: 'No readable answer. The internet dropped, or Google blocked the request.',
  automatedQueries: 'Google blocked this as automated traffic.', downloadQuotaExceeded: 'Google’s download limit for this file is used up.',
};
class Fail extends Error { constructor(status, reason) { super(`${status || 'no answer'} ${reason}`); this.status = status; this.reason = reason; } }
const canRetry = e => !e.status || e.status === 429 || e.status >= 500 || /rateLimit|automatedQueries|not JSON/i.test(e.reason);

async function retry(label, job) {
  for (let n = 1; ; n++) {
    try { return await job(); }
    catch (e) {
      const f = e instanceof Fail ? e : new Fail(0, 'network'); log(`${label} failed, try ${n}: ${f.message}`);
      if (n === 4 || !canRetry(f)) throw f;
      await sleep(2 ** n * 1000 + Math.random() * 1000);
    }
  }
}
async function get(url, id, signal) { requests++; const res = await fetch(url, { headers: headers(id), signal }); if (!res.ok) throw new Fail(res.status, await why(res)); return res; }

async function list(id) {
  const out = []; let page = '';
  do {
    const q = new URLSearchParams({ q: `'${id}' in parents and trashed=false`, pageSize: '1000', supportsAllDrives: 'true', includeItemsFromAllDrives: 'true',
      fields: 'nextPageToken,files(id,name,mimeType,size,resourceKey,shortcutDetails)', key: key() });
    if (page) q.set('pageToken', page);
    const d = await retry('List', async () => (await get(`${API}?${q}`, id)).json());
    out.push(...d.files); page = d.nextPageToken || '';
  } while (page);
  for (const f of out) if (f.resourceKey) keys.set(f.id, f.resourceKey);
  return out;
}
const FOLDER = 'application/vnd.google-apps.folder', isAudio = f => /^audio\//.test(f.mimeType) || /\.(mp3|m4a|m4b|aac|ogg|opus|flac|wav)$/i.test(f.name);
const order = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' }).compare;

async function walk(id, path, seen, stats) {
  if (seen.has(id)) return; seen.add(id);
  const files = await list(id), audio = files.filter(isAudio).sort((x, y) => order(x.name, y.name));
  stats.shortcuts += files.filter(f => f.shortcutDetails).length; stats.covers += files.filter(f => /^cover\.(jpe?g|png|webp)$/i.test(f.name)).length;
  if (audio.length) { books.push({ name: path.at(-1) || 'This folder', depth: path.length, parts: audio.map(f => ({ id: f.id, size: +f.size || 0, type: f.mimeType })) }); stats.types = new Set([...stats.types, ...audio.map(f => f.mimeType)]); }
  if (path.length < 5) for (const f of files.filter(f => f.mimeType === FOLDER).sort((x, y) => order(x.name, y.name))) await walk(f.id, [...path, f.name], seen, stats);
}
function lockUi(on) { busy = on; $('scan').disabled = on; $('book').disabled = $('down').disabled = $('stream').disabled = on || !books.length; }
const explain = e => `Failed: ${e.message}. ${HELP[e.reason] || ''}`.trim();

$('scan').onclick = async () => {
  const link = $('link').value.trim(), m = link.match(/\/folders\/([\w-]+)/) || link.match(/[?&]id=([\w-]+)/);
  if (!key()) return show('r1', 'Paste the API key first.', 'bad');
  if (!m) return show('r1', 'That is not a Drive folder link. Open the folder in Drive, tap Share, then Copy link.', 'bad');
  store.set('driveKey', key()); store.set('driveLink', link);
  a.pause(); run = null; books = []; keys = new Map(); requests = 0; const rk = link.match(/[?&]resourcekey=([\w-]+)/i); if (rk) keys.set(m[1], rk[1]);
  lockUi(true); show('r1', 'Reading…'); const t = performance.now(), stats = { shortcuts: 0, covers: 0, types: new Set() };
  try {
    await walk(m[1], [], new Set(), stats);
    const parts = books.flatMap(b => b.parts);
    if (!parts.length) throw new Fail(200, 'no audio found. Check the link and that the folder is shared as “Anyone with the link”');
    log(`Folder levels ${[...new Set(books.map(b => b.depth))].join(',')}; types ${[...stats.types].join(', ')}; covers ${stats.covers}; shortcuts ${stats.shortcuts}; resource keys ${keys.size}; no size ${parts.filter(p => !p.size).length}; largest part ${mb(Math.max(...parts.map(p => p.size)))}`);
    result('r1', `Worked. ${books.length} books, ${parts.length} parts, ${mb(parts.reduce((s, p) => s + p.size, 0))}. ${requests} requests in ${secs(t)}.`, 'ok');
    $('book').replaceChildren(...books.map((b, i) => new Option(`${b.name} (${b.parts.length} parts, ${mb(b.parts.reduce((s, p) => s + p.size, 0))})`, i)));
  } catch (e) { books = []; $('book').replaceChildren(new Option('Read the folder first')); result('r1', explain(e), 'bad'); }
  lockUi(false);
};

// Streaming. src is set inside the tap, and again on "ended", as the real app would.
$('stream').onclick = () => {
  const b = books[$('book').value]; if (!b) return;
  if (run && run.mode === 'stream') { a.pause(); run = null; $('stream').textContent = 'Start streaming test'; return show('r2', 'Stopped.'); }
  run = { mode: 'stream', parts: b.parts, i: 0, t: performance.now(), seeked: false, away: false, passed: false };
  $('stream').textContent = 'Stop streaming test'; show('r2', 'Starting…'); log(`Stream start: ${b.parts.length} parts, first ${mb(b.parts[0].size)}`);
  if (b.parts.length < 2) log('Only one part, so the move to the next part cannot be tested');
  if (keys.has(b.parts[0].id)) log('File has a resource key, which an audio tag cannot send');
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: 'Drive streaming test' });
  a.src = mediaUrl(b.parts[0].id); a.play().catch(e => log(`Play refused: ${e.name}`));
};
a.addEventListener('playing', () => {
  if (!run) return;
  if (run.mode === 'saved') { if (!run.done) { run.done = true; result('r3', `Worked. Saved part plays, ${Math.round(a.duration)}s long.`, 'ok'); } return; }
  if (run.i === 0 && !run.seeked) {
    run.seeked = true; log(`Part 1 playing after ${secs(run.t)}, length ${Math.round(a.duration)}s`);
    if (a.duration > 45 && isFinite(a.duration)) { run.t = performance.now(); run.seeking = true; a.currentTime = a.duration - 40; }
    return show('r2', 'Playing. Lock the phone now and wait one minute.');
  }
  if (run.seeking) { run.seeking = false; return log(`Playing again ${secs(run.t)} after jumping near the end`); }
  if (run.i > 0 && !run.passed) {
    run.passed = true; log(`Part 2 playing ${secs(run.t)} after part 1 ended`);
    result('r2', document.hidden ? 'Worked. Part 2 streamed while locked.' : 'Part 2 streamed, but the phone was not locked. Run it again and lock the phone.', document.hidden ? 'ok' : '');
  }
});
a.addEventListener('ended', () => {
  if (!run || run.mode !== 'stream') return; log(`Part ${run.i + 1} ended`);
  if (run.i > 0 || run.parts.length < 2) { run = null; $('stream').textContent = 'Start streaming test'; return; }
  run.i = 1; run.t = performance.now(); run.endedLocked = document.hidden;
  a.src = mediaUrl(run.parts[1].id); a.play().catch(e => log(`Part 2 play refused: ${e.name}`));
});
a.addEventListener('error', () => {
  if (!run) return; const r = run; run = null; $('stream').textContent = 'Start streaming test';
  const text = `Failed: audio error ${a.error && a.error.code}.`; result(r.mode === 'stream' ? 'r2' : 'r3', text, 'bad');
  if (r.mode === 'stream') probe(r.parts[r.i].id);
});
a.addEventListener('stalled', () => run && log('Audio stalled')); a.addEventListener('waiting', () => run && log('Audio waiting for data'));
// An audio tag hides Google's reason, so ask for the first bytes with fetch.
async function probe(id) { const c = new AbortController(); try { requests++; const res = await fetch(mediaUrl(id), { headers: { ...headers(id), Range: 'bytes=0-99' }, signal: c.signal }); if (res.ok) { log(`Probe: ${res.status}, file is readable`); c.abort(); } else log(`Probe: ${res.status} ${await why(res)}`); } catch { log('Probe: no readable answer'); } }
document.addEventListener('visibilitychange', () => {
  if (!run || run.mode !== 'stream') return;
  if (document.hidden) { run.away = true; return log('Screen locked or app hidden'); }
  log('Back on screen');
  if (run.endedLocked && !run.passed) result('r2', 'Blocked. Part 2 did not stream while locked.', 'bad');
});

async function save(cache, p, tell) {
  const c = new AbortController(); let timer; const alive = () => { clearTimeout(timer); timer = setTimeout(() => c.abort(), 60000); };
  try {
    alive(); const res = await get(mediaUrl(p.id), p.id, c.signal), reader = res.body.getReader(), chunks = []; let got = 0;
    for (;;) { const { done, value } = await reader.read(); if (done) break; alive(); chunks.push(value); got += value.length; tell(got); }
    if (p.size && got !== p.size) throw new Fail(200, `incomplete, ${got} of ${p.size} bytes`);
    await cache.put(p.id, new Response(new Blob(chunks, { type: p.type }))).catch(e => { throw new Fail(200, `could not save on phone: ${e.name}`); });
    return got;
  } finally { clearTimeout(timer); }
}
$('down').onclick = async () => {
  const b = books[$('book').value]; if (!b || busy) return;
  a.pause(); run = null; $('stream').textContent = 'Start streaming test'; lockUi(true); $('saved').disabled = true;
  const t = performance.now(); let total = 0, ok = 0; log(`Download start: ${b.parts.length} parts, ${mb(b.parts.reduce((s, p) => s + p.size, 0))}`);
  let wake; try { wake = await navigator.wakeLock.request('screen'); } catch {}
  try {
    const cache = await caches.open(CACHE); log(`Storage kept by phone: ${await navigator.storage?.persist?.()}`);
    for (const [i, p] of b.parts.entries()) {
      const s = performance.now(); let shown = 0;
      total += await retry(`Part ${i + 1}`, () => { shown = 0; return save(cache, p, n => { if (n - shown > 5e5 || !shown) { shown = n; show('r3', `Part ${i + 1} of ${b.parts.length}: ${mb(n)} of ${mb(p.size)}`); } }); });
      ok++; log(`Part ${i + 1} saved, ${mb(p.size)} in ${secs(s)}`);
    }
    result('r3', `Worked. ${ok} parts, ${mb(total)} in ${secs(t)}.`, 'ok');
  } catch (e) { result('r3', `${ok} of ${b.parts.length} parts saved. ${explain(e instanceof Fail ? e : new Fail(0, e.name))}`, 'bad'); }
  wake?.release().catch(() => {}); lockUi(false); prepareSaved();
};
// Ready before the tap, or iOS refuses to start the audio.
let savedUrl = '';
async function prepareSaved() {
  try { const c = await caches.open(CACHE), k = (await c.keys())[0]; if (savedUrl) URL.revokeObjectURL(savedUrl); savedUrl = k ? URL.createObjectURL(await (await c.match(k)).blob()) : ''; } catch { savedUrl = ''; }
  $('saved').disabled = !savedUrl;
}
$('saved').onclick = () => { if (run && run.mode === 'saved' && !a.paused) return a.pause(); run = { mode: 'saved' }; $('stream').textContent = 'Start streaming test'; a.src = savedUrl; a.play().catch(e => log(`Play refused: ${e.name}`)); };
$('copy').onclick = async () => { try { await navigator.clipboard.writeText(navigator.userAgent + '\n' + lines.join('\n')); $('copy').textContent = 'Copied'; } catch { $('copy').textContent = 'Copy failed. Take a screenshot instead'; } setTimeout(() => $('copy').textContent = 'Copy log', 2500); };
$('clear').onclick = () => { lines = []; store.set('driveLog', '[]'); $('log').textContent = ''; };
$('forget').onclick = async () => { a.pause(); run = null; try { localStorage.removeItem('driveKey'); localStorage.removeItem('driveLink'); } catch {} $('key').value = $('link').value = ''; books = []; $('book').replaceChildren(new Option('Read the folder first')); lockUi(false); await caches.delete(CACHE); await prepareSaved(); log('Key, link and saved audio deleted'); };
$('key').value = store.get('driveKey'); $('link').value = store.get('driveLink'); $('log').textContent = lines.join('\n'); prepareSaved();
