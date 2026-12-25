# Audacity App Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** An installable, offline audiobook player whose library is a set of shared Google Drive folders.

**Architecture:** Pure modules turn Drive listings into books and hold the listening rules. Thin browser modules wrap IndexedDB (library, progress), Cache Storage (audio) and one `<audio>` element. React screens read one store and call its actions. A service worker caches the app shell only; it never touches audio.

**Tech Stack:** React 19, TypeScript, Vite 8, vite-plugin-pwa, idb, Vitest with fake-indexeddb, Playwright (preinstalled), GitHub Actions to GitHub Pages.

**Spec:** `docs/design.md`. The approved look is `docs/prototype/index.html`: match its colours, sizes, copy and screens, but write new code.

## Global Constraints

- Never commit an API key, a Drive link or anyone's audio. The key comes from `VITE_DRIVE_KEY` at build time. Tests use fake values.
- No server, accounts or analytics. The only outside hosts are `www.googleapis.com` and, after a tap on "Find a cover", `openlibrary.org` and `covers.openlibrary.org`.
- Base path is `/audiobook-pwa/`. App name is `Audacity`, set once in `src/config.ts`.
- Next part starts from the `ended` event with a URL that is already prepared. No loop workaround.
- 44px touch targets, text contrast at least 4.5:1, screen reader names, `prefers-reduced-motion` respected, light and dark follow the phone.
- Fonts are bundled: Anek Latin and Anek Bangla, no font requests at run time.
- Do not import from `spike/` or `docs/prototype/`.

## Review Focus

1. A rescan fails halfway (no internet, 403): the old library stays whole and the error is shown. Test in Task 4.
2. The phone runs out of space during a download: parts already saved stay, the download stops, and the message says to free space. Test in Task 3.
3. The same book is reachable from two folder links: it shows once, and removing one link keeps it. Test in Task 4.
4. Parts were renamed, added or removed in Drive: progress follows the part's Drive id, not its number. Test in Task 4.
5. A backup file is damaged or is some other JSON: nothing changes and the app says the file is not a backup. Test in Task 7.

## Files

| File | Responsibility |
|---|---|
| `src/config.ts` | App name, Drive key, API addresses |
| `src/types.ts` | Shared types |
| `src/drive.ts` | Links, listing, download requests, Drive errors |
| `src/scan.ts` | Drive tree to books |
| `src/db.ts` | IndexedDB |
| `src/audioStore.ts` | Saved audio and the download queue |
| `src/library.ts` | Merge scans, filters, progress rules |
| `src/player.ts` | The audio element, next part, sleep timer, lock screen |
| `src/backup.ts`, `src/covers.ts` | Backup file; drawn covers and Open Library |
| `src/store.ts` | App state and actions for the screens |
| `src/ui/*.tsx`, `src/ui/app.css` | Screens |
| `e2e/app.mjs` | Browser test against a fake Drive |
| `.github/workflows/deploy.yml` | Test, build, publish |

---

### Task 1: Project setup and Drive client

**Files:** Create `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `.gitignore`, `src/config.ts`, `src/types.ts`, `src/drive.ts`. Test: `src/drive.test.ts`.

**Interfaces, produces:**
```ts
type FolderRef = { id: string; resourceKey?: string }
type DriveFile = { id: string; name: string; mimeType: string; size?: string; resourceKey?: string }
class DriveError extends Error { status: number; reason: string; retryable: boolean; help: string }
parseFolderLink(link: string): FolderRef | null
listFolder(ref: FolderRef, signal?: AbortSignal): Promise<DriveFile[]>
getFolderName(ref: FolderRef): Promise<string>
mediaUrl(fileId: string): string
fetchMedia(ref: FolderRef, signal?: AbortSignal): Promise<Response>
withRetry<T>(job: () => Promise<T>, wait?: (ms: number) => Promise<void>): Promise<T>  // 4 tries, 2s 4s 8s plus up to 1s
```

- [ ] **Step 1: Write failing tests**
  - `parseFolderLink` accepts `/drive/folders/ID`, `/drive/u/1/folders/ID?usp=sharing`, `/open?id=ID`, and reads `resourcekey=0-abc`. It returns `null` for `hello`, a `/file/d/ID` link, and a folder path on another host.
  - `listFolder` follows `nextPageToken`, requests `pageSize=1000`, and sends `X-Goog-Drive-Resource-Keys: ID/KEY` only when there is a resource key.
  - Errors: 403 `downloadQuotaExceeded` and 404 `notFound` are not retryable. 429, 500, a rejected fetch, and a 403 HTML page containing "automated queries" are retryable.
  - `withRetry` calls a retryable job 4 times, and a non-retryable job once.
- [ ] **Step 2:** Run `npx vitest run src/drive.test.ts`. Expected: FAIL, module not found.
- [ ] **Step 3:** Implement. `help` texts: not found, "Google cannot open this folder. Share it as “Anyone with the link”, Viewer."; no answer, "No answer from Google. Check your internet and try again."; quota, "Google’s download limit for this file is used up. Try again tomorrow."
- [ ] **Step 4:** Run the tests and `npx tsc --noEmit`. Expected: PASS, no type errors.
- [ ] **Step 5:** Commit.

### Task 2: Turn folders into books

**Files:** Create `src/scan.ts`. Test: `src/scan.test.ts`.

**Interfaces, consumes:** `listFolder`, `getFolderName`, `DriveFile`, `FolderRef`. **Produces:**
```ts
type Part = { id: string; name: string; size: number; mimeType: string; resourceKey?: string }
type Book = { id: string; title: string; genre: string; parts: Part[]; coverId?: string; sourceIds: string[] }  // id = Drive folder id
scanSource(source: { id: string; ref: FolderRef }, deps?: { list: typeof listFolder; name: typeof getFolderName }): Promise<Book[]>
```

Rules, where depth is the number of folders below the link:
- Audio is `audio/*` or ends in mp3, m4a, m4b, aac, ogg, opus, flac, wav.
- A book is the highest folder that directly holds audio, at most two levels down. Audio in folders below it, such as `CD 1`, joins that book.
- Audio directly in the linked folder is a book named after that folder. It does not absorb the folders beside it.
- Genre: two levels down, the first folder's name. One level down, the linked folder's name, or empty if the link also has books two levels down. For the linked folder itself, empty.
- Sort by path with `Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })`. Stop at 5 levels. Visit each folder once. List at most 4 folders at a time.

- [ ] **Step 1: Write failing tests**, one per case: single book link (the owner's real case, 7 WAV files, title from the folder name, genre empty); `Genre/Book`; genre link; `Genre/Book/CD 1` and `CD 10` after `CD 2`; `Part 2` before `Part 10`; `cover.jpg` sets `coverId`; loose audio beside book folders; empty folder gives `[]`; a Bangla title is unchanged.
- [ ] **Step 2:** Run `npx vitest run src/scan.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement `scanSource`.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task 3: Storage and downloads

**Files:** Create `src/db.ts`, `src/audioStore.ts`. Test: `src/db.test.ts`, `src/audioStore.test.ts`.

**Interfaces, consumes:** `Part`, `Book`, `fetchMedia`, `withRetry`. **Produces:**
```ts
type Source = { id: string; name: string; ref: FolderRef; checkedAt: number }
type Progress = { bookId: string; partId: string; partIndex: number; seconds: number; done: boolean; updatedAt: number }
type Settings = { speed: number; currentBookId?: string }
db: { sources; books; progress; favourites; durations; settings }   // each: all(), get(id), put(value), remove(id)
audioStore: {
  savedIds(): Promise<Set<string>>
  blob(partId: string): Promise<Blob | null>
  save(part: Part, onBytes?: (n: number) => void, signal?: AbortSignal): Promise<void>
  remove(partIds: string[]): Promise<void>
  usage(): Promise<{ used: number; available: number }>
}
createDownloader(store): { add(book: Book, parts: Part[]): void; stop(bookId: string): void; retry(bookId: string): void; subscribe(fn: (jobs: Job[]) => void): () => void }
type Job = { bookId: string; partId: string; bytes: number; total: number; state: 'waiting' | 'saving' | 'paused' | 'failed'; message?: string }
```

- [ ] **Step 1: Write failing tests**
  - Each db table round-trips a value and survives reopening.
  - `save` rejects when fewer bytes arrive than `part.size`, and leaves nothing saved.
  - The downloader runs one part at a time, skips saved parts, and `stop` aborts the request.
  - `QuotaExceededError` gives a failed job with "Your phone is out of space. Remove a download, then try again." Earlier parts stay saved.
  - Going offline sets the job to `paused`; the `online` event resumes it.
- [ ] **Step 2:** Run the two files. Expected: FAIL.
- [ ] **Step 3:** Implement. Abort when no bytes arrive for 60 seconds. Call `navigator.storage.persist()` on the first download. Hold a screen wake lock while jobs run, where supported.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task 4: Library rules

**Files:** Create `src/library.ts`. Test: `src/library.test.ts`.

**Interfaces, consumes:** `Book`, `Source`, `Progress`. **Produces:**
```ts
mergeScan(books: Book[], sourceId: string, scanned: Book[], savedIds: Set<string>): Book[]
removeSource(books: Book[], sourceId: string, keepIds: Set<string>): Book[]
fixProgress(p: Progress, book: Book): Progress
type Filter = { query: string; status: 'all' | 'progress' | 'favourites' | 'downloaded' | 'finished'; genre: string; sourceId: string }
filterBooks(books: Book[], f: Filter, ctx: { progress: Map<string, Progress>; favourites: Set<string>; savedIds: Set<string> }): Book[]
partFill(book: Book, p: Progress | undefined, durations: Map<string, number>): { weight: number; percent: number }[]
```

- [ ] **Step 1: Write failing tests**
  - A book scanned from two sources appears once with both `sourceIds`, and stays after one source is removed.
  - A book missing from a rescan is dropped, unless one of its parts is saved.
  - `fixProgress` finds the part by id after parts are inserted. If the part is gone it uses the old index, capped to the last part, at 0 seconds.
  - Filters combine. Search ignores case and outer spaces, and matches Bangla.
  - `partFill` weights by duration only when every part's duration is known, otherwise by size for all of them, so units never mix.
  - `refreshSource` in the store (Task 6) must call `mergeScan` only after a whole scan succeeds. Pin it here with a rejected scan that leaves `books` untouched.
- [ ] **Step 2:** Run `npx vitest run src/library.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement, including `refreshBooks(books, source, scan, savedIds): Promise<Book[]>` for the last test.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task 5: Player

**Files:** Create `src/player.ts`. Test: `src/player.test.ts` with a fake audio element.

**Interfaces, consumes:** `Book`, `Part`, `Progress`, `mediaUrl`, `fetchMedia`, `audioStore.blob`. **Produces:**
```ts
type PlayerState = { book?: Book; index: number; seconds: number; duration: number; playing: boolean; loading: boolean; speed: number; sleep: Sleep; error?: string }
type Sleep = { kind: 'off' } | { kind: 'part' } | { kind: 'time'; left: number }
createPlayer(deps: { audio: HTMLAudioElement; blob: (id: string) => Promise<Blob | null>; fetchPart: (p: Part, s: AbortSignal) => Promise<Blob>; onProgress: (p: Progress) => void; onDuration: (partId: string, s: number) => void }):
  { prepare(book, index, seconds): Promise<void>; play(): void; pause(): void; skip(s: number): void; seek(s: number): void; go(index: number): void; setSpeed(n: number): void; setSleep(s: Sleep): void; getState(): PlayerState; subscribe(fn: () => void): () => void }
```

- [ ] **Step 1: Write failing tests**
  - `play()` calls `audio.play()` in the same tick, using the prepared URL, or `mediaUrl` if nothing is prepared.
  - A saved next part is turned into a URL as soon as the current part starts. An unsaved one is fetched when 180 seconds or less remain.
  - On `ended`, `src` changes and `play()` is called in the same tick: prepared URL if ready, else `mediaUrl`.
  - Changing part or book aborts a running fetch and revokes old URLs.
  - Speed is applied again after each `src` change.
  - Sleep "end of part" stops at `ended` with progress at the next part. A timed sleep counts down from playback time and does not depend on `setTimeout`.
  - Progress is saved every 5 seconds of playback, and on pause, part change and page hide. The last part ending sets `done`.
  - A failed stream shows an error and keeps the position. A part with a resource key is fetched whole, because an audio tag cannot send that key.
- [ ] **Step 2:** Run `npx vitest run src/player.test.ts`. Expected: FAIL.
- [ ] **Step 3:** Implement, with Media Session metadata, position and handlers for play, pause, next, previous, and 15-second skips.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task 6: Screens

**Files:** Create `src/store.ts`, `src/covers.ts`, `src/main.tsx`, `src/ui/App.tsx`, `Library.tsx`, `BookPage.tsx`, `Downloads.tsx`, `Folders.tsx`, `Player.tsx`, `parts.tsx` (Cover, Strip, Icon, MiniPlayer), `app.css`. Test: `src/covers.test.ts`, `e2e/app.mjs`.

**Interfaces, consumes:** everything above. **Produces:**
```ts
drawnCover(title: string): { colours: [string, string, string, string]; motif: string }   // same title, same cover
useStore(): State & Actions   // useSyncExternalStore over one plain object
Actions: addSource(link, name), refreshSource(id), removeSource(id, keepDownloads), toggleFavourite(bookId), download(bookId, partIds?), stopDownload(bookId), removeDownload(bookId), start(bookId, index?), togglePlay()
```

- [ ] **Step 1:** Write failing tests: `drawnCover` is stable and returns only palette entries whose text contrast is at least 4.5:1. `e2e/app.mjs` serves the build, fakes `www.googleapis.com`, and checks: first run, a bad link's message, adding a folder, the grid, search, favourite, play, next part on `ended`, download, reload offline with the library still there and a saved part playing, and removing a folder while keeping downloads.
- [ ] **Step 2:** Run `npx vitest run src/covers.test.ts` and `npm run build && node e2e/app.mjs`. Expected: FAIL.
- [ ] **Step 3:** Implement the screens to match the prototype. Differences: the book title is printed below a real `cover.jpg`; streamed parts that need internet are disabled offline; back works with the phone's back gesture through `#library`, `#downloads`, `#folders` and `#book-ID`; opening the app rescans folders not checked for 24 hours, quietly.
- [ ] **Step 4:** Run both again. Expected: PASS, no console errors, and no sideways scroll at 320px and 390px.
- [ ] **Step 5:** Compare screenshots with the prototype in light and dark. Commit.

### Task 7: Backup and Find a cover

**Files:** Create `src/backup.ts`, add `findCover` to `src/covers.ts`, extend `Folders.tsx` and `BookPage.tsx`. Test: `src/backup.test.ts`, `src/covers.test.ts`.

**Interfaces, produces:**
```ts
makeBackup(data: BackupData): string          // { app: 'audiobook-pwa', version: 1, sources, progress, favourites }
readBackup(text: string): BackupData          // throws Error('This file is not an Audacity backup.')
findCover(title: string): Promise<string[]>   // up to 6 image addresses from Open Library
```

- [ ] **Step 1:** Write failing tests: a round trip; broken JSON, unrelated JSON and a missing `sources` list all throw and change nothing; restoring keeps the newer `updatedAt` for each book; `findCover` sends only the title, and an empty result gives `[]`.
- [ ] **Step 2:** Run both files. Expected: FAIL.
- [ ] **Step 3:** Implement. The backup holds folder links, so the screen says "This file contains your folder links. Share it only with people you trust." A chosen cover is stored on the phone so it shows offline.
- [ ] **Step 4:** Run again. Expected: PASS.
- [ ] **Step 5:** Commit.

### Task 8: Install, offline and publish

**Files:** Modify `vite.config.ts`. Create `public/icon-180.png`, `icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `.github/workflows/deploy.yml`. Modify `README.md`, `CLAUDE.md`.

- [ ] **Step 1:** Extend `e2e/app.mjs`: the manifest has name, icons, `display: standalone` and scope `/audiobook-pwa/`; the app opens offline after one visit; the service worker caches no `googleapis.com` response.
- [ ] **Step 2:** Run it. Expected: FAIL on the manifest.
- [ ] **Step 3:** Configure vite-plugin-pwa with an update that applies on the next launch, never during playback. Add an "Add to Home Screen" hint for iPhone Safari.
- [ ] **Step 4:** Write the workflow: on push to `main`, `npm ci`, unit tests, build with `VITE_DRIVE_KEY` from the secret `DRIVE_API_KEY`, deploy `dist`. Fail with a clear message if the secret is empty. Pull requests run the tests without the key.
- [ ] **Step 5:** Run every test and the build. Search `dist` and the git history for `AIza`. Expected: PASS, no matches.
- [ ] **Step 6:** Commit. With the owner's OK, push to `main` once the secret and the Pages setting are in place, then check the live site.
- [ ] **Step 7:** Owner's phone check: install on iPhone and Android, add a folder, listen across two parts while locked (streamed, then saved), and take a phone call in the middle.
