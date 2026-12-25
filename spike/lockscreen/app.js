const $ = id => document.getElementById(id), a = $('a');
const SETS = { quick: ['quick-1', 'quick-2', 'quick-3'], long: ['long-1', 'long-2'] };
const pick = n => document.querySelector(`input[name=${n}]:checked`).value;
let parts = [], urls = [], i = 0, how = 'loop', last = 0, lock = null;
let lines = []; try { lines = JSON.parse(localStorage.log || '[]'); } catch {}

function log(m) {
  lines.push(`${new Date().toLocaleTimeString()} ${document.hidden ? '[locked] ' : ''}${m}`);
  lines = lines.slice(-200); $('log').textContent = lines.join('\n');
  try { localStorage.log = JSON.stringify(lines); } catch {}
}
function result(cls, text) { $('result').className = cls; $('result').textContent = text; log('RESULT: ' + text); }

// Saved parts play from memory, exactly as downloaded books will in the real app.
async function urlFor(p) {
  const path = `audio/${p}.mp3`, hit = 'caches' in window && await (await caches.open('audio-v1')).match(path);
  return hit ? URL.createObjectURL(await hit.blob()) : path;
}
function load(n) {
  i = n; last = 0; a.src = urls[n]; a.loop = how === 'loop' && n < parts.length - 1;
  if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({
    title: `Part ${n + 1}`, artist: 'Lock screen audio test', artwork: [{ src: 'icon-512.png', sizes: '512x512', type: 'image/png' }] });
}
function go(n, why) {
  if (n < 0 || n >= parts.length) return;
  log(`Switching to part ${n + 1} (${why})`); load(n);
  a.play().catch(e => log(`Could not start part ${n + 1}: ${e.name}`));
}
// Method A: iOS closes the audio session when a track truly ends, so the part is
// set to loop and we switch when it wraps to the start. Method B waits for "ended".
a.addEventListener('timeupdate', () => {
  if (a.loop && last > a.duration - 2 && a.currentTime < 2) return go(i + 1, 'loop wrap');
  last = a.currentTime;
  $('now').textContent = `Part ${i + 1} of ${parts.length}: ${Math.floor(a.currentTime)}s of ${Math.floor(a.duration || 0)}s`;
});
a.addEventListener('ended', () => { log(`Part ${i + 1} ended`); go(i + 1, 'ended'); });
a.addEventListener('playing', () => { log(`Part ${i + 1} playing`); if (lock && document.hidden && i > lock.part) lock.passed = true; });
a.addEventListener('pause', () => log(`Paused at ${Math.floor(a.currentTime)}s`));
a.addEventListener('error', () => log(`Audio error ${a.error && a.error.code}`));

document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    lock = !a.paused && i < parts.length - 1 ? { at: Date.now(), left: a.duration - a.currentTime, part: i, passed: false } : null;
    return log('Screen locked or app hidden');
  }
  log('Back on screen');
  if (!lock) return;
  const away = (Date.now() - lock.at) / 1000;
  if (lock.passed) result('ok', `Worked. Part ${lock.part + 2} started while locked.`);
  else if (away > lock.left + 3) result('bad', `Blocked. Part ${lock.part + 2} did not start while locked.`);
  else result('', 'Unlocked too early. Keep it locked until the note gets higher.');
  lock = null;
});

$('play').onclick = async () => {
  if (!a.paused) { a.pause(); $('play').textContent = 'Start test'; return; }
  how = pick('how'); parts = SETS[pick('set')];
  // Play synchronously inside the tap, or iOS refuses to start the audio.
  urls = parts.map(p => ready[p] || `audio/${p}.mp3`); load(0);
  log(`Start: ${pick('set')}, method ${how === 'loop' ? 'A' : 'B'}, ${urls[0].startsWith('blob:') ? 'saved' : 'streaming'}`);
  $('play').textContent = 'Stop test';
  a.play().catch(e => log(`Could not start: ${e.name}`));
};
const ready = {};
async function prepare() { for (const p of Object.values(SETS).flat()) { const u = await urlFor(p); if (u.startsWith('blob:')) ready[p] = u; }
  if (Object.keys(ready).length === 5) { $('save').textContent = 'Audio saved for offline'; $('save').disabled = true; } }
$('save').onclick = async () => {
  $('save').disabled = true; $('save').textContent = 'Saving…';
  try { await (await caches.open('audio-v1')).addAll(Object.values(SETS).flat().map(p => `audio/${p}.mp3`));
    await navigator.storage?.persist?.(); await prepare(); log('Audio saved'); }
  catch (e) { $('save').disabled = false; $('save').textContent = 'Saving failed. Try again'; log('Save failed: ' + e.message); }
};
$('copy').onclick = async () => { try { await navigator.clipboard.writeText(navigator.userAgent + '\n' + lines.join('\n')); $('copy').textContent = 'Copied'; }
  catch { $('copy').textContent = 'Copy failed. Take a screenshot instead'; } };
if ('mediaSession' in navigator) for (const [k, f] of Object.entries({ play: () => a.play(), pause: () => a.pause(),
  nexttrack: () => go(i + 1, 'next button'), previoustrack: () => go(i - 1, 'previous button') })) navigator.mediaSession.setActionHandler(k, f);
const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
$('mode').textContent = installed ? 'Running as an installed app.' : 'Running in the browser. Add it to your home screen first, then test from there.';
$('log').textContent = lines.join('\n'); prepare();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
