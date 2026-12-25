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
1. `spike/lockscreen/` is a throwaway test: does the next part start on a locked iPhone? Waiting for a real iPhone result.
2. `docs/design.md` is a DRAFT. Get the owner's approval before building the app.

## Rules
- Never commit an API key, a Drive link or anyone's audio. The repo is public.
- The spike is not the app. Do not build on top of it.
