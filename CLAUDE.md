# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

小红书知识库爬虫 (XHS Crawler) — A Chrome extension + Python WebSocket server that monitors Xiaohongshu (RED) feed, detects hot notes, and saves them as Obsidian-friendly Markdown with images.

## Commands

```bash
# Install Python dependencies
pip install -r requirements.txt

# Run WebSocket server (Windows)
python ws_server.py
# or double-click run.bat

# Load Chrome extension
# 1. chrome://extensions/ → enable Developer mode
# 2. "Load unpacked" → select xhs_extension/ folder
```

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                        Chrome Extension                          │
│                                                                  │
│  feed_injector.js ──► background.js ──────────────────────┐    │
│  (homepage feed)      (message relay)                      │    │
│  (WS direct) ───────────────────────────────────────────► │    │
│                                                                 │    │
│  content.js ─────────────────────────────────────────────► │    │
│  (note detail)                                              │    │
└────────────────────────────────────────────────────────────┼────┘
                                                             │
                                                             ▼
                                                      ws://127.0.0.1:8765
                                                             │
                                                             ▼
                                                         ws_server.py
                                                             │
                                          ┌───────────────────┼───────────────────┐
                                          ▼                   ▼                   ▼
                                   Hot判定            Download Images         Save .md
                                   (likes≥5000,                     (E:/xhs-md/笔记_images/)
                                    comments≥500,
                                    collects≥5000)                   (E:/xhs-md/笔记/)
```

### Chrome Extension Scripts

| Script | Runs On | Responsibility |
|--------|---------|----------------|
| `feed_injector.js` | Homepage (`/`) | Polls `window.__INITIAL_STATE__.feed.feeds` every 2s, sends new items via WS directly |
| `content.js` | Note detail pages (`/explore/*`) | Extracts note desc + images (two fallback paths: `__INITIAL_STATE__` then DOM), sends to background.js |
| `background.js` | Service worker | Relays `NOTE_CONTENT` from content.js → WS; receives `OPEN_NOTE` commands → opens tab |

### WebSocket Message Types

**FEED_ITEMS** (feed_injector → server): `{type, items[], pageUrl, ts, source}` — detected new feed items
**NOTE_CONTENT** (content.js → background → server): `{type, noteId, desc, url, title, source, ts, imageUrls[]}` — full note data
**OPEN_NOTE** (server → background): `{action: "OPEN_NOTE", url}` — triggers tab open for hot note

### Hot Note Thresholds (in ws_server.py)

```python
HOT_LIKED_MIN = 5000
HOT_COMMENT_MIN = 500
HOT_COLLECTED_MIN = 5000
```

### Output Paths

- Notes: `E:/xhs-md/笔记/笔记_{timestamp}_{note_id}.md`
- Images: `E:/xhs-md/笔记_images/{note_id}/image_001.jpg`

To change vault path, edit `get_vault_path()` in `ws_server.py`.

## Key Files

- [ws_server.py](ws_server.py) — Python WS server (async, websockets + aiohttp)
- [xhs_extension/feed_injector.js](xhs_extension/feed_injector.js) — Feed monitor, WS client
- [xhs_extension/content.js](xhs_extension/content.js) — Note content extractor
- [xhs_extension/background.js](xhs_extension/background.js) — Message relay + tab opener
- [xhs_extension/manifest.json](xhs_extension/manifest.json) — Extension config (Manifest V3)
