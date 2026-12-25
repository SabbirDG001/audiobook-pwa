# Audacity: design (approved 25 December 2026)

**Why:** listen to a personal audiobook collection anywhere, including without internet, and let friends use the same app with their own or shared folders.

## Locked iPhone test: passed
| Run | Method | Result while locked |
|---|---|---|
| 45-second parts | A: loop workaround | Moved to parts 2 and 3 |
| 15-minute part, then a 5-minute part | B: normal `ended` event | Moved to part 2 within the same second, and played it to the end |

**Decision:** stay with the PWA and use method B. It is the simpler one and it passed the harder test.

What the result does not cover: it is one run of each on one iPhone, both with **saved** audio. Streaming to the next part while locked is untested. So are phone calls, and resuming after a long pause.

**Rule for the player:** the test had every part ready in memory before it was needed. The app must do the same: prepare the next part while the current one plays, so that `ended` can switch at once with nothing to wait for.

## Approaches considered
| Approach | Trade-off |
|---|---|
| **PWA (chosen by the owner)** | Free on both phones, one link to share. The locked-iPhone risk is now tested for saved audio. |
| Expo / React Native | Reliable audio, but iPhone sharing costs $99 a year. |
| Native Kotlin | Best Android audio, no iPhone. |

## Behaviour
- **Folders:** paste a link, name it, the app checks it and scans. Several folders make one library. Removing one asks whether to keep downloads. Folders must be shared as "Anyone with the link: Viewer".
- **Layout in Drive:** `Genre/Book/Part 01.mp3`, optional `cover.jpg`. Natural sort, so Part 2 comes before Part 10.
- **Library:** the current book first, then a cover grid. Search. Filters for genre, folder, favourites, downloaded, in progress, finished.
- **Player:** speed, sleep timer (including end of part), 15-second skip, previous and next part, lock screen controls, saved position per book.
- **Offline:** the app and library open with no internet. Download a part or a whole book. Ask for persistent storage. Keep the app open while downloading. Parts that are not saved are disabled, not hidden.
- **Backup:** save and restore favourites, progress and folder links as a file. Audio is not included.
- **Privacy:** no server of ours and no accounts. Data stays on the phone. The app contacts Google to read folders and audio. It contacts Open Library only when someone taps "Find a cover", and sends the book title.

## Look
Preview: [`docs/prototype/`](prototype/). It is throwaway, with sample books and no sound.

- **Colour belongs to the books.** The app itself is white with dark plum ink, or dark plum at night, following the phone's setting. The continue banner, mini player and player take the colour of the book.
- **Every book gets a cover.** Many folders will have no `cover.jpg`, so the app draws a flat poster cover from the title. The same title always gives the same cover. A real `cover.jpg` replaces it, with the title printed below.
- **The part strip.** One segment per part, sized by part length, filled as you listen. It looks the same on the cover, book page, mini player and player. Drive does not give the length of an audio file, so segments use file size until a part has been played.
- **Type:** the Anek family, because it covers Latin, Bangla and other South Asian scripts in one design. Shipped with the app so it works offline.
- **Three tabs:** Library, Downloads, Folders. No pop-ups except the full-screen player.
- **Access:** 44-pixel touch targets, readable contrast, screen reader names, reduced motion respected.

## Build
- React, TypeScript, Vite. Hosted on GitHub Pages.
- IndexedDB for library and progress. Audio in Cache Storage, played from memory, as in the test.
- The sleep timer follows playback time, not a page timer, because phones slow page timers when locked.
- APIs (from the public-apis list): Google Drive v3 https://developers.google.com/drive/ ; Open Library https://openlibrary.org/developers/api
- The Drive key is visible in any web app. Restrict it to the Drive API and the site's address, and inject it at build time.

## Risks to check first
1. **Drive may refuse downloads.** Developers report 403 "automated queries" and per-file download quota errors when fetching files with an API key, mostly in forum posts rather than Google's documents. Before building screens, test a real shared folder: list it, stream one part, download a whole book. Download one part at a time, and retry with a wait. If it still fails, signing in with Google is the fallback, and that needs the owner's decision.
2. **Streaming on a locked iPhone.** Repeat the lock test with one part streaming from Drive. If it fails, save the next part before the current one ends.

## Not included
Uploading to Drive, accounts, syncing between phones, a book store.

## Needed from the owner
- The result of the Drive test (`spike/drive/`), run on a phone with a restricted API key and a shared folder.
- Before launch: the same key stored as a GitHub secret. Never in the repo or in chat.
