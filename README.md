# Audacity

An installable audiobook player that uses Google Drive folders as its library. Books are stored part by part in folders. It works with or without internet, and keeps everything on the phone.

## Use it
1. Open the site in Chrome (Android) or Safari (iPhone) and add it to the home screen.
2. In Google Drive, share a folder as "Anyone with the link".
3. Paste the link in the app under Folders.

Folder layout: `Category/Story/Part 1.mp3`. A folder link can also point at one story. A picture named `cover.jpg` in the story folder becomes its cover.

## Publish it
1. Create a Google Drive API key limited to the Drive API and to the website of the app. Give only the site and `/*`, such as `https://example.github.io/*`: browsers do not send Google the rest of the address.
2. In the repository settings, add it as an Actions secret named `DRIVE_API_KEY`.
3. In Settings, Pages, set Source to GitHub Actions.
4. Push to `main`. The workflow tests, builds and publishes.

The key ends up inside the published app, so its website and API limits are what protect it.

## Work on it
```
npm ci
npm test            # logic
npm run e2e         # the built app in a real browser with a pretend Drive (needs Playwright)
VITE_DRIVE_KEY=... npm run dev
```

[Design](docs/design.md), [build plan](docs/superpowers/plans/2026-12-25-audacity-app.md), [look preview](docs/prototype/), and the early tests in `spike/`.
