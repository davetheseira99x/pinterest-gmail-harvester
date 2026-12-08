# Pinterest Gmail Harvester v0.2

A lightweight Chrome/Edge Manifest V3 extension that extracts Pinterest pin images and metadata from Gmail.

## What changed in v0.2

- Keeps the proven **Current email** extractor from v0.1.
- Adds **Bulk scan** with no Gmail API, OAuth, server, or external library.
- Bulk mode works from a Gmail search and navigates through the search results one message at a time using Gmail's Older button.
- Cross-email deduplication: the same Pinterest asset is stored once, while occurrence/source information is retained.
- Saves the latest bulk-scan snapshot locally so you can reopen the Harvester and continue downloading later.
- Downloads bulk results in configurable chunks of 50 / 100 / 250 / 500 images to keep browser/network pressure modest and create practical Gemini upload groups.
- Exports full-scan JSON and CSV metadata.

## Lightweight design

There is still no idle polling, no MutationObserver, no React/Vue, no analytics, no backend, and no Gmail OAuth.

The only polling loop runs temporarily **while you explicitly start a bulk scan**. It checks approximately every 200 ms only while Gmail is switching messages, then stops completely when the scan ends.

Images are not held in RAM or assembled into ZIP files. Chrome's native Downloads API receives the image URLs directly.

## Install / update

If v0.1 is already loaded unpacked:

1. Replace its folder with this v0.2 folder (or load this folder separately).
2. Open `chrome://extensions` (Edge: `edge://extensions`).
3. Click **Reload** on Pinterest Gmail Harvester.
4. Refresh Gmail.

For a fresh install:

1. Extract this folder somewhere permanent.
2. Open `chrome://extensions`.
3. Enable **Developer mode**.
4. Click **Load unpacked**.
5. Select the `pinterest-gmail-harvester` folder.
6. Refresh Gmail.

## Current-email mode

Open a Pinterest email → click **📌 Harvester** → Current email → review pins → Download selected.

## Bulk mode

1. In Gmail search, run:

   `from:recommendations@discover.pinterest.com`

2. Open the **newest** result you want to start from.
3. Click **📌 Harvester** → **Bulk scan** → **Start bulk scan**.
4. Leave that Gmail tab open. The extension scans the current message and moves **Older** through the same Gmail search until there are no more results, you pause, or you stop it.
5. When complete, choose a download chunk size. 100 is the default.
6. Click **Download next 100 new pins**. Already-downloaded Pinterest assets are excluded automatically.
7. Reopen the Harvester to download the next chunk.

## Output

Single-email downloads:

`Downloads/YYYY-MM-DD - Email Subject/`

Bulk downloads:

`Downloads/YYYY-MM-DD - Pinterest Bulk/Batch 001/`

Each image batch includes `metadata.json` and `pins.csv`.

Full scan metadata can be exported separately from Bulk scan → **Export metadata**.

## Important notes

- Bulk mode intentionally uses Gmail's visible navigation instead of the Gmail API, so it requires the Gmail tab to remain open during scanning.
- Gmail UI changes can eventually affect the Older-button selector. Current-email extraction is independent of that bulk-navigation selector.
- Start bulk mode from a Gmail **search**, not the normal inbox. This prevents the extension from walking into unrelated messages.
- If Chrome has **Ask where to save each file before downloading** enabled, it can prompt repeatedly. Turn that option off for one-click batch harvesting.

## Privacy

Everything is local to your browser. The extension only contacts Pinterest's image CDN when testing/downloading image resolutions. No data is sent to GPT, Gemini, a server, or the extension author.
