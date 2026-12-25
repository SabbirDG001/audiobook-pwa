# Audacity: design (approved 25 December 2026)

**Why:** listen to a personal audiobook collection anywhere, including without internet, and let friends use the same app with their own or shared folders.

## Locked iPhone test: passed
| Run | Method | Result while locked |
|---|---|---|
| 45-second parts | A: loop workaround | Moved to parts 2 and 3 |
| 15-minute part, then a 5-minute part | B: normal `ended` event | Moved to part 2 within the same second, and played it to the end |

**Decision:** stay with the PWA and use method B. It is the simpler one and it passed the harder test.

What the result does not cover: it is one run of each on one iPhone, both with **saved** audio. Streaming to the next part while locked is untested. So are phone calls, and resuming after a long pause. (Later, with the finished app, the owner reported that the phone checks passed on both phones: two parts while locked, streamed and saved, and a phone call. Resuming after a long pause was not part of them.)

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
- **Downloads:** a bar with percentage, speed and time left for everything, and for each book. Pause, resume and cancel work for one part, one book, chosen books or all. A paused part goes on from where it stopped while the app stays open; after a restart the queue is kept, but the part in progress starts over. The download icon shows a turning ring while waiting, a filling ring while downloading and a tick when saved. Tapping the tick asks to delete that part from the phone. The app never changes or uploads anything in Drive.
- **Backup:** save and restore favourites, progress and folder links as a file. Audio is not included.
- **Privacy:** no server of ours and no accounts. Data stays on the phone. The app contacts Google to read folders and audio. It contacts Open Library only when someone taps "Find a cover", and sends the book title. Open Library keeps its pictures on archive.org, so those load from there.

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

## Google Drive test: passed
Run on the owner's Android phone (Chrome) with an API key and one shared book of 7 WAV parts, 152.5 MB.

| Check | Result |
|---|---|
| Read the folder | Worked, one request, under 1 second |
| Start streaming | 2.1 to 2.3 seconds |
| Move to the next part while locked, streaming | Worked, with a 2.4 second gap. In an earlier run the gap was 6.3 seconds, and the phone was unlocked before part 2 started |
| Download the whole book | 7 of 7 parts in 77 seconds, no retries, no blocks |
| Play a saved part | Worked |

**Decision:** an API key is enough. No Google sign-in.

Not covered: streaming on a locked iPhone, large libraries, and many people using the key at once. Google may still refuse downloads under heavier use, so downloads run one part at a time and retry with a wait.

What the test changed:
1. **Links can point at any level.** The shared link was a single book, not `Genre/Book`. A link may point at a whole library, a genre or one book, and the app works out which.
2. **Close the gap.** Near the end of a streamed part the app fetches the next one, so it starts at once. This should also help on a locked iPhone, where the owner's check passed. If the fetch is not finished, it streams.
3. **WAV files are big.** These run at about 48 KB a second, near 1.7 GB for a 10-hour book. MP3 at 64 kbps would be about 290 MB. The app plays both and shows sizes before downloading. Converting is up to the owner.

## Not included
Uploading to Drive, accounts, syncing between phones, a book store.

## Needed from the owner
- Before launch: the same key stored as a GitHub secret. Never in the repo or in chat.
- Before launch: GitHub Pages set to deploy from GitHub Actions.
