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
2. `spike/drive/` is a throwaway test: can the app list, stream and download from Drive with an API key? Waiting for a real phone result.
3. Next: write the build plan from the result, then build.

## Rules
- Never commit an API key, a Drive link or anyone's audio. The repo is public.
- The spikes and the prototype are not the app. Do not build on top of them.
