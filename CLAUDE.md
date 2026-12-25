# Audiobook PWA

An installable, offline audiobook player for the owner and friends. Google Drive folders are the library.

## Decided by the owner
- PWA, installed from Chrome (Android) and Safari (iPhone). No app stores.
- Each person adds Drive folder links by hand, like adding extensions in Aniomi. Ship with no links built in.
- Books are stored part by part in folders, by category and story.
- Filter by genre, favourites and more. Download for offline use.
- Take API links from https://github.com/public-apis/public-apis and tell the owner so.
- Keep the owner's Windows C drive free: work in the cloud, avoid local installs.

## Status
1. `spike/lockscreen/` is done. On the owner's iPhone, saved audio moved to the next part while locked, including after a 15-minute part. Findings are in `docs/design.md`.
2. `docs/design.md` is complete but still WAITING FOR THE OWNER'S APPROVAL. `docs/prototype/` shows the look. Get approval before building the app.

## Rules
- Never commit an API key, a Drive link or anyone's audio. The repo is public.
- The spike and the prototype are not the app. Do not build on top of them.
