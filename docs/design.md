# Design (draft, not yet approved)

**Why:** listen to a personal audiobook collection anywhere, including without internet, and let friends use the same app with their own or shared folders.

## Approaches considered
| Approach | Trade-off |
|---|---|
| **PWA (chosen)** | Free on both phones, one link to share. Weak spot: a locked iPhone may not start the next part. |
| Expo / React Native | Reliable audio, but iPhone sharing costs $99 a year. |
| Native Kotlin | Best Android audio, no iPhone. |

## Proposed behaviour
- **Sources:** paste a folder link, name it, app checks it and scans. Several sources make one library. Removing one asks whether to keep downloads. Folders must be shared as "Anyone with the link: Viewer".
- **Folders:** `Genre/Book/Part 01.mp3`, optional `cover.jpg`. Natural sort, so Part 2 comes before Part 10.
- **Library:** cover grid, search, filters for genre, source, favourites, downloaded, in progress, finished.
- **Player:** speed, sleep timer, 15-second skip, next part, lock screen controls, saved position per book.
- **Offline:** app shell and library open with no internet. Download a part or a whole book. Ask for persistent storage. Keep the app open while downloading.
- **Backup:** export and import favourites, progress and sources as a file.
- **Privacy:** no server and no accounts. Everything stays on the phone.

## Proposed build
- React, TypeScript, Vite. Hosted on GitHub Pages.
- IndexedDB for library and progress. Audio saved on the device and played from there.
- APIs (from the public-apis list): Google Drive v3 https://developers.google.com/drive/ ; Open Library https://openlibrary.org/developers/api for missing covers.
- The Drive key is visible in any web app. Restrict it to the Drive API and the site's address, and inject it at build time.

## Not included
Uploading to Drive, accounts, syncing between phones, a book store.

## Open
- Result of the locked iPhone test. If blocked, consider one continuous audio source or wrapping the app natively.
- App name and look.
