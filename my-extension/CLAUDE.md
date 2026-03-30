# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Loading the Extension

This is a Chrome Extension (Manifest V3). There is no build step — all files are plain JS/HTML/CSS loaded directly by Chrome.

To reload after changes:
1. Open `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked** → select `D:\Projects\my-extension`
4. After edits, click the **↻ refresh** icon on the extension card

## Extension ID & OAuth

The extension has a permanent ID (`mjmilnnnhhpolfgaicbeelflckdlnpaa`) locked via the `"key"` field in `manifest.json`. This key was extracted from a `.pem` file using OpenSSL:
```
openssl rsa -in my-extension.pem -pubout -outform DER | openssl base64
```
**Do not change the `"key"` field** — doing so will change the extension ID and break the Google OAuth2 client registration in Google Cloud Console.

## Architecture

### Message-passing flow
All async work runs in the **service worker** (`background.js`). UI pages communicate via `chrome.runtime.sendMessage`:

| Action | Handler |
|--------|---------|
| `saveFavorite` | Save → auto-tag → sync to Sheet → pull-merge |
| `deleteFavorite` | Remove from storage |
| `syncAll` | Push all favorites to Sheet1, then pull-merge |
| `pullFromSheet` | Pull Sheet1 rows and merge into local favorites |
| `testAuth` | Trigger OAuth flow for diagnostics |

### Storage keys (`chrome.storage.local`)
| Key | Purpose |
|-----|---------|
| `favorites` | Array of saved items `{savedAt, title, url, type, tags, text, image?, favicon?}` |
| `tagDb` | Tag database `{ [tag]: { count, lastUsed, urls[] } }` |
| `aiProvider` | `"claude"` \| `"openai"` \| `"gemini"` |
| `claudeApiKey` / `openaiApiKey` / `geminiApiKey` | API keys |
| `sheetId` | Google Sheets spreadsheet ID |
| `userTimezone` | IANA timezone string passed from popup (e.g. `"Asia/Taipei"`) |

### UI refresh pattern
`favorites.js` does **not** poll. It uses `chrome.storage.onChanged`:
- **Count changes** (items added/removed) → full `allFavorites = newFavs; buildTagBar(); render()`
- **Tags-only changes** → surgical `updateCardTags()` on the affected card only

### Auto-tagging flow (`background.js: autoTag`)
1. Check `tagDb` for existing tags that appear in item title/URL/text
2. If ≥3 DB matches → skip AI, return DB matches
3. Otherwise → call selected AI provider with all existing tags as hints
4. Merge DB matches + AI output, deduplicate, cap at 4 tags
5. Update `tagDb` and write to storage (triggers `onChanged` → popup shows tags)

### Google Sheets structure
- **Sheet1**: `Date Saved | Title | URL | Type | Tags | Text`
  Tags stored as comma-separated string. Dates formatted via `formatDateForSheet()` (async, reads `userTimezone`).
- **Tags**: `Tag | Total Saves | Last Used | Example URLs`
  Rewritten wholesale by `syncTagsSheet()` after every save.

### Social post detection (`content.js`)
Injected only on `facebook.com` and `instagram.com`. Responds to `getPosts` message by finding `[role="article"]` (Facebook) or `article` (Instagram) elements visible near the viewport. Returns up to 5 posts with `{ text, images[], links[] }`.

## AI Models in Use
- Claude: `claude-haiku-4-5-20251001`
- OpenAI: `gpt-4o-mini`
- Gemini: `gemini-2.5-flash-preview`

## Regenerating Icons
Run `make_icons.ps1` in PowerShell to regenerate `icons/icon16.png`, `icons/icon48.png`, `icons/icon128.png` (hot-pink paperclip on dark `#0d0d0d` background using GDI+).
