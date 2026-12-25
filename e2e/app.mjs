import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { BASE, fakeDrive, serve } from './server.mjs';
const { chromium } = createRequire(import.meta.url)('playwright');

const server = await serve(), browser = await chromium.launch(), errors = [];
const shots = process.env.SHOTS;
async function phone(options = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, ...options }), fake = await fakeDrive(context), page = await context.newPage();
  page.setDefaultTimeout(8000); page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_INTERNET|Failed to load resource/.test(m.text())) errors.push(m.text()); });
  await page.goto(BASE);
  return { context, fake, page, shot: async n => { if (shots) { await page.waitForTimeout(350); await page.screenshot({ path: `${shots}/${n}.png` }); } } };
}
/** Lets downloads trickle in, and records the ranges asked for. */
const slowDownloads = page => page.addInitScript(() => {
  const real = fetch; window.step = 60; window.ranges = [];
  window.fetch = async (url, init) => {
    const res = await real(url, init); if (!String(url).includes('alt=media')) return res;
    window.ranges.push(new Headers(init.headers).get('range')); const data = new Uint8Array(await res.arrayBuffer()), size = Math.ceil(data.length / 30); let at = 0;
    return new Response(new ReadableStream({ async pull(c) { await new Promise(r => setTimeout(r, window.step)); if (init.signal?.aborted) return c.error(new DOMException('x', 'AbortError')); if (at >= data.length) return c.close(); c.enqueue(data.slice(at, at += size)); } }), { status: res.status });
  };
});
const button = (page, name) => page.getByRole('button', { name });
async function addFolder(page, id, name) {
  await page.getByLabel('Google Drive folder link').fill(!/^[A-Z]+$/.test(id) ? id : `https://drive.google.com/drive/folders/${id}?usp=sharing`);
  if (name) await page.getByLabel('Name for this folder').fill(name);
  await button(page, 'Check and add folder').click();
}
const fits = async (page, where) => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${where} scrolls sideways`);
const tests = {
  async 'first run, library and filters'() {
    const { page, fake, shot } = await phone();
    await page.getByRole('heading', { name: 'Add a folder to fill your library' }).waitFor(); await shot('first');
    await addFolder(page, 'hello'); await page.getByText('That is not a Drive folder link').waitFor();
    await addFolder(page, 'PRIVATE'); await page.getByText('Google cannot open this folder').waitFor();
    await addFolder(page, 'EMPTY'); await page.getByText('No audio found in this folder').waitFor();
    await addFolder(page, 'LIB', 'My books');
    await button(page, /^Dracula/).waitFor(); await button(page, /^গল্পগুচ্ছ/).waitFor(); await shot('library'); await fits(page, 'library');
    await page.getByLabel('Search books').fill('frank'); assert.equal(await page.locator('.card').count(), 1);
    await page.getByLabel('Search books').fill('zzz'); await page.getByText('No books match').waitFor(); await button(page, 'Clear search and filters').click();
    await page.getByLabel('Genre').selectOption('Horror'); assert.equal(await page.locator('.card').count(), 2); await page.getByLabel('Genre').selectOption('');
    await button(page, /^Dracula/).click(); assert.deepEqual(await page.locator('.part b').allInnerTexts(), ['Part 1', 'Part 2', 'Part 10']); await shot('book'); await fits(page, 'book');
    await button(page, 'Add to favourites').click(); await page.goBack();
    await button(page, 'Favourites').click(); assert.equal(await page.locator('.card').count(), 1);
    await page.reload(); await button(page, /^Dracula.*favourite/).waitFor();
    fake.down = true; await button(page, 'Folders').click(); await button(page, 'Check My books for new books').click(); await page.getByText('No answer from Google').waitFor({ timeout: 25000 });
    await button(page, 'Library').click(); await button(page, /^Dracula/).waitFor(); assert.equal(await page.locator('.card').count(), 3, 'a failed check keeps the library');
  },
  async 'playing moves to the next part and remembers the place'() {
    const { page, shot } = await phone(); await addFolder(page, 'LIB', 'My books');
    await button(page, /^Dracula/).click(); await button(page, 'Start listening').click();
    const player = page.getByRole('dialog', { name: 'Player' }); await player.waitFor(); await button(player, 'Pause').waitFor(); await shot('player');
    await player.getByText('2 of 3').waitFor(); await player.getByText(/^0:0[1-9]$/).waitFor();
    await button(player, /^Speed/).click(); await button(player, '1.5×').click(); await button(player, 'Speed 1.5×').waitFor();
    await button(player, 'Sleep timer').click(); await button(player, '15 min').click(); await button(player, /^Sleep 15/).waitFor(); await shot('sleep');
    await button(player, 'Forward 15 seconds').click(); await button(player, 'Pause').click();
    await page.goBack(); await player.waitFor({ state: 'hidden' }); await button(page, 'Open player').waitFor(); await shot('mini');
    await page.goto(BASE); await page.reload(); await page.getByText(/^Part 2 of 3/).first().waitFor(); await shot('continue');
    await button(page, 'Resume').click(); await button(page, 'Open player for Dracula').click(); await button(player, 'Pause').waitFor();
    assert.ok(await page.waitForFunction(() => document.querySelector('audio').currentTime > 14), 'continues where it stopped');
  },
  async 'download, play without internet, remove a folder'() {
    const { page, fake, context, shot } = await phone(); await addFolder(page, 'LIB', 'My books');
    await button(page, /^Frankenstein/).click(); await button(page, 'Download book').click(); await button(page, 'Delete download').waitFor();
    await button(page, 'Downloads').click(); await page.getByText('1 of 1 parts').waitFor(); await shot('downloads'); await fits(page, 'downloads');
    fake.down = true; await context.setOffline(true); await button(page, 'Library').click(); await page.getByText('No internet.').waitFor(); await shot('offline');
    await button(page, /^Dracula/).click(); assert.ok(await button(page, 'Start listening').isDisabled()); await page.goBack();
    await button(page, /^Frankenstein/).click(); await button(page, 'Start listening').click();
    await page.waitForFunction(() => document.querySelector('audio').currentTime > 0.3); assert.match(await page.evaluate(() => document.querySelector('audio').src), /^blob:/);
    await page.goBack(); await button(page, 'Folders').click(); await shot('folders'); await fits(page, 'folders');
    await button(page, 'Remove My books').click(); await button(page, 'Remove, keep downloads').click(); await button(page, 'Library').click();
    await button(page, /^Frankenstein/).waitFor(); assert.equal(await page.locator('.card').count(), 1);
  },
  async 'backup moves to a new phone, and a cover can be found'() {
    const old = await phone(); await addFolder(old.page, 'LIB', 'My books');
    await button(old.page, /^Dracula/).click(); await button(old.page, 'Add to favourites').click();
    assert.ok(!old.fake.requests.some(u => u.includes('openlibrary')), 'asks Open Library only after a tap');
    await button(old.page, 'Find a cover').click(); await button(old.page, 'Use cover 2').click(); await old.page.locator('.book .cover img').waitFor(); await old.shot('cover');
    await old.page.reload(); await old.page.locator('.book .cover img').waitFor(); await button(old.page, 'Use the drawn cover').click(); await old.page.locator('.book .cover img').waitFor({ state: 'detached' });
    await button(old.page, 'Folders').click(); const wait = old.page.waitForEvent('download'); await button(old.page, 'Save backup').click(); const file = await (await wait).path();
    const fresh = await phone(), choose = f => fresh.page.getByLabel('Restore backup').setInputFiles(f);
    await choose({ name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"a":1}') }); await fresh.page.getByText('This file is not an Audacity backup.').waitFor();
    await choose({ name: 'b.json', mimeType: 'application/json', buffer: await (await import('node:fs/promises')).readFile(file) });
    await button(fresh.page, 'Library').click(); await button(fresh.page, /^Dracula.*favourite/).waitFor();
  },
  async 'installs, opens without internet and never caches Drive'() {
    const { page, context, fake } = await phone();
    const manifest = await page.evaluate(async () => { const l = document.querySelector('link[rel=manifest]'); const m = await (await fetch(l.href)).json(); m.found = await Promise.all(m.icons.map(async i => (await fetch(new URL(i.src, l.href))).ok)); return m; });
    assert.equal(manifest.name, 'Audacity'); assert.equal(manifest.display, 'standalone'); assert.equal(manifest.scope, '/audiobook-pwa/'); assert.ok(manifest.found.length >= 3 && manifest.found.every(Boolean)); assert.ok(manifest.icons.some(i => i.purpose === 'maskable'));
    await page.evaluate(() => navigator.serviceWorker.ready); await page.reload();
    await addFolder(page, 'LIB', 'My books'); await button(page, /^Frankenstein/).click(); await button(page, 'Download book').click(); await button(page, 'Delete download').waitFor();
    fake.down = true; await context.setOffline(true); await page.goto(BASE); await page.reload();
    await page.getByText('No internet.').waitFor(); await button(page, /^Frankenstein/).click(); await button(page, 'Start listening').click(); await page.waitForFunction(() => document.querySelector('audio').currentTime > 0.3);
    const cached = await page.evaluate(async () => (await Promise.all((await caches.keys()).map(async n => (await (await caches.open(n)).keys()).map(r => r.url)))).flat());
    assert.ok(cached.length > 5 && !cached.some(u => u.includes('googleapis')));
  },
  async 'a part that disappears never blanks the app'() {
    const { page, fake } = await phone(); await addFolder(page, 'LIB', 'My books'); await button(page, /^Dracula/).click();
    await button(page, 'Download Part 1').first().click(); await button(page, 'Delete Part 1 from this phone').waitFor();
    await button(page, /^Part 10/).click(); await button(page.getByRole('dialog'), 'Pause').click(); await page.goBack();
    fake.folders.get('B1').items = fake.folders.get('B1').items.filter(f => f.id !== 'b1p10');
    await button(page, 'Folders').click(); await button(page, 'Check My books for new books').click(); await page.getByText('checked today').waitFor();
    await button(page, 'Library').click(); await page.getByText('Part 2 of 2').first().waitFor(); await button(page, /^Dracula/).click(); await button(page, 'Resume Part 2').waitFor();
    await button(page, 'Folders').click(); await button(page, 'Remove My books').click(); await button(page, 'Remove, keep downloads').click();
    await button(page, 'Library').click(); await page.getByText('Part 1 of 1').first().waitFor(); await button(page, /^Dracula/).click(); await button(page, 'Resume Part 1').waitFor();
    await button(page, 'Delete download').click(); await page.getByText('cannot download it again').waitFor(); await button(page, 'Delete now').click();
    await page.getByRole('heading', { name: 'Add a folder to fill your library' }).waitFor();
  },
  async 'saved after opening, then no internet'() {
    const { page, fake, context } = await phone(); await addFolder(page, 'LIB', 'My books');
    await button(page, /^Dracula/).click(); await button(page, /^Part 2/).click(); await page.waitForFunction(() => document.querySelector('audio').currentTime > 0.3); await button(page.getByRole('dialog'), 'Pause').click(); await page.goBack();
    await page.goto(BASE); await page.reload(); await button(page, 'Resume').waitFor(); await button(page, /^Dracula/).click(); await button(page, 'Download book').click(); await button(page, 'Delete download').waitFor();
    fake.down = true; await context.setOffline(true); await button(page, 'Resume Part 2').click();
    const player = page.getByRole('dialog', { name: 'Player' }); await button(player, 'Pause').waitFor(); await page.waitForFunction(() => document.querySelector('audio').currentTime > 0.8); assert.equal(await page.getByRole('alert').filter({ hasText: 'could not be played' }).count(), 0);
  },
  async 'player opens after a reload, and All parts does not trap Back'() {
    const { page } = await phone(); await addFolder(page, 'LIB', 'My books'); const player = page.getByRole('dialog', { name: 'Player' });
    await button(page, /^Dracula/).click(); await button(page, 'Start listening').click(); await button(player, 'Pause').click(); await page.reload();
    await button(page, 'Open player').last().click(); await player.waitFor();
    await button(player, 'All parts').click(); await player.waitFor({ state: 'hidden' }); await button(page, 'Back').click();
    await page.getByRole('heading', { name: 'Library' }).waitFor(); assert.ok(!await player.isVisible()); assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Library', 'focus follows the screen');
  },
  async 'a library that cannot be opened is not replaced'() {
    const { page, context } = await phone(); await addFolder(page, 'LIB', 'My books'); await button(page, /^Dracula/).waitFor();
    const bad = await context.newPage(); await bad.addInitScript(() => { indexedDB.open = () => { throw new Error('busy'); }; }); await bad.goto(BASE);
    await bad.getByRole('heading', { name: 'Your library could not be opened' }).waitFor(); assert.equal(await bad.getByLabel('Google Drive folder link').count(), 0);
    const cache = await context.newPage(); await cache.addInitScript(() => { const open = caches.open.bind(caches); caches.open = n => n.includes('audio') && !n.includes('precache') ? Promise.reject(new Error('busy')) : open(n); }); await cache.goto(BASE);
    await button(cache, /^Dracula/).waitFor();
  },
  async 'a restore that cannot read Drive says so and tries again'() {
    const old = await phone(); await addFolder(old.page, 'LIB', 'My books'); await button(old.page, 'Folders').click();
    const wait = old.page.waitForEvent('download'); await button(old.page, 'Save backup').click(); const file = await (await wait).path();
    const { page, fake } = await phone(), lib = fake.folders.get('LIB'); fake.folders.delete('LIB');
    await page.getByLabel('Restore backup').setInputFiles({ name: 'b.json', mimeType: 'application/json', buffer: await (await import('node:fs/promises')).readFile(file) });
    await page.getByRole('heading', { name: 'Your folders could not be read' }).waitFor();
    fake.folders.set('LIB', lib); await page.reload(); await button(page, /^Dracula/).waitFor(); await page.locator('.card img').waitFor();
  },
  async 'pause, resume, cancel and delete downloads'() {
    const { page, shot } = await phone(); await slowDownloads(page); await page.reload(); await addFolder(page, 'LIB', 'My books');
    await button(page, /^Dracula/).click(); await button(page, 'Download book').click();
    await page.getByText(/[1-9]\d*%, \d+ [KM]B\/s/).first().waitFor(); await page.locator('svg.mark.waiting').first().waitFor(); await page.locator('.part').first().scrollIntoViewIfNeeded(); await shot('dl-book');
    await button(page, 'Pause download of Part 2').click(); await button(page, 'Resume download of Part 2').waitFor(); await page.locator('.mark.saved.new').first().waitFor();
    await button(page, 'Cancel download of Part 10').click(); await button(page, 'Download Part 10').waitFor();
    await button(page, 'Resume download of Part 2').click(); await page.locator('svg.mark.saving').waitFor(); await page.waitForTimeout(900);
    await button(page, 'Pause', ).last().waitFor(); await button(page, 'Pause download of Part 2').click(); await button(page, 'Resume download of Part 2').click();
    await page.waitForFunction(() => window.ranges.some(r => /^bytes=[1-9]/.test(r))); await button(page, 'Delete Part 2 from this phone').waitFor({ timeout: 15000 });
    await button(page, 'Delete Part 2 from this phone').click(); await shot('dl-part'); await button(page, 'Delete now').click(); await button(page, 'Download Part 2').waitFor(); await button(page, 'Delete Part 1 from this phone').waitFor();

    await page.evaluate(() => { window.step = 250; }); await button(page, 'Download the rest').click(); await button(page, 'Back').click(); await button(page, /^গল্পগুচ্ছ/).click(); await button(page, 'Download book').click();
    await button(page, 'Downloads').click(); const all = page.getByRole('region', { name: 'All downloads' }); await all.getByText(/%, \d+ [KM]B\/s/).waitFor(); await shot('dl-list'); await fits(page, 'downloads');
    await page.setViewportSize({ width: 320, height: 640 }); await page.emulateMedia({ colorScheme: 'dark' }); await fits(page, 'small downloads'); await shot('dl-small'); await page.goBack(); await button(page, 'Pause').first().waitFor(); await fits(page, 'small book'); await page.locator('.part').last().scrollIntoViewIfNeeded(); await shot('dl-small-book'); await button(page, 'Downloads').click();
    await button(page, 'Pause all').click(); await button(page, 'Resume all').waitFor(); assert.equal(await page.locator('.dl.held').count(), 3);
    await button(page, 'Resume all').click(); const pauseAll = await button(page, 'Pause all').elementHandle();
    // Closing the app in the same moment, before the database has finished, must not lose the pause.
    await Promise.all([page.waitForEvent('load'), pauseAll.evaluate(b => { IDBDatabase.prototype.transaction = () => { throw new Error('closing'); }; b.click(); location.reload(); })]);
    await button(page, 'Resume all').waitFor(); await shot('dl-paused');
    await button(page, 'Select').click(); await page.getByRole('checkbox', { name: /গল্পগুচ্ছ/ }).check(); const chosen = page.getByRole('region', { name: 'Selected books' }); await button(chosen, 'Resume').click(); await button(chosen, 'Pause').waitFor(); await shot('dl-select');
    await button(chosen, 'Cancel').click(); await page.getByRole('checkbox', { name: /গল্পগুচ্ছ/ }).waitFor({ state: 'detached' });
    await button(chosen, 'Select all').click(); await button(chosen, 'Cancel').click(); await button(chosen, 'Delete').click(); await button(chosen, 'Delete now').click();
    await page.getByRole('heading', { name: 'Nothing downloaded yet' }).waitFor();
  },
  async 'small and dark phones'() {
    const small = await phone({ viewport: { width: 320, height: 568 } }); await addFolder(small.page, 'LIB', 'My books');
    await button(small.page, /^Dracula/).click(); await fits(small.page, 'small book'); await button(small.page, 'Start listening').click(); await button(small.page, 'Next part').waitFor();
    assert.deepEqual(await small.page.evaluate(() => { const d = document.querySelector('dialog'); return [d.scrollWidth - d.clientWidth, d.scrollHeight - d.clientHeight]; }), [0, 0], 'player fits a small phone'); await small.shot('small');
    const dark = await phone({ colorScheme: 'dark' }); await addFolder(dark.page, 'LIB', 'My books'); await button(dark.page, /^Dracula/).waitFor(); await dark.shot('dark');
  },
};
export { addFolder, button, phone };
const only = process.argv[2];
const results = await Promise.all(Object.entries(tests).filter(([n]) => !only || n.includes(only)).map(async ([name, run]) => {
  try { await run(); console.log('ok  ', name); return true; } catch (e) { console.log('FAIL', name, '\n', e.stack.split('\n').slice(0, 14).join('\n')); return false; }
}));
await browser.close(); server.close();
if (errors.length) console.log('Page errors:', errors);
if (results.includes(false) || errors.length) process.exit(1);
console.log(`${results.length} browser tests passed`);
