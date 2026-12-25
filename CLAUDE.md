# Audacity (audiobook PWA)

An installable, offline audiobook player for the owner and friends. Google Drive folders are the library.

## Decided by the owner
- The app is called Audacity. The repo name stays `audiobook-pwa`.
- The design and look in `docs/design.md` and `docs/prototype/` are approved (25 December 2026).
- PWA, installed from Chrome (Android) and Safari (iPhone). No app stores.
- Each person adds Drive folder links by hand, like adding extensions in Aniomi. Ship with no links built in.
- Books are stored part by part in folders, by category and story.
- Filter by genre, favourites and more. Download for offline use.
- Take API links from https://github.com/public-apis/public-apis and tell the owner so.
- Keep the owner's Windows C drive free: work in the cloud, avoid local installs.

## Status
1. `spike/lockscreen/` is done. On the owner's iPhone, saved audio moved to the next part while locked, including after a 15-minute part. Findings are in `docs/design.md`.
2. `spike/drive/` is done. On the owner's Android phone an API key could list, stream (also while locked) and download. No Google sign-in needed. Findings are in `docs/design.md`.
3. The app is built in `src/` from `docs/superpowers/plans/2026-12-25-audacity-app.md`, which the owner approved. Tests: `npm test` and `npm run e2e`.
4. Live since 25 December 2026 at https://sabbirahamadsiam.dpdns.org/audiobook-pwa/. A push to `main` tests and publishes it; ask the owner first, and run `npm run e2e` before. The owner reported that the checks on both phones passed (Task 8, Step 7 of the plan). The Drive key is limited to the app's website and the Drive API.

## Rules
- Never commit an API key, a Drive link or anyone's audio. The repo is public.
- The spikes and the prototype are not the app. Do not build on top of them.
