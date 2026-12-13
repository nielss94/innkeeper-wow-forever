---
type: Architecture
title: System overview
description: The three parts of Innkeeper (overlay, addon, workspace) and how game data reaches the app.
tags: [architecture, overlay, addon, workspace]
status: stable
generated: { by: amp/claude-opus-5-5, at: 2026-12-09T12:00:00Z }
sources:
  - id: readme
    resource: ../../README.md
    title: Repository README
  - id: handoff
    resource: ../../HANDOFF.md
    title: Project handoff notes
---

# Parts

| Part | Folder | Language | Runs where |
|---|---|---|---|
| Overlay app | `overlay/` | Node.js + Electron 33 | The player's PC, over the game window |
| Innkeeper addon | `addon/Innkeeper/` | Lua, WoW interface 16001 | Inside the WoW Forever client (`_forever_`) |
| Claude workspace | `workspace/` | Markdown (`CLAUDE.md`, `wow-lookup` skill) | The folder an in-game Claude console runs in |

`overlay/` is the only npm package. `workspace/CLAUDE.md` instructs the Claude console the *player* talks to in game; it
is not guidance for agents developing this repository.[^readme]

# Data flow

```
WoW client ──(screenshot PNG with data strip)──> Screenshots/ ──> overlay/discord-share.js ──> Discord webhook
WoW client ──(SavedVariables on /reload, logout, exit)──> WTF/... ──> Claude console reads them directly
```

Game data reaches the app only through files the game writes. See [Hard rules](rules.md) and the
[Discord sharing pipeline](overlay/discord-sharing.md).

# Overlay files

| File | Owns |
|---|---|
| `main.js` | Electron main process: window, hotkeys, PTYs, IPC handlers, `moduleStatus`, the addon update at start. |
| `addon-files.js` | The addon in the game folder: compare with the bundled copy, install, replace an older one. Tested. |
| `ui/renderer.js`, `ui/style.css`, `ui/index.html` | The bar, tabs, consoles, welcome window and settings window. |
| `preload.js` | The IPC bridge exposed to the renderer. |
| `saved-state.js` | Normalising `state.json`: projects, settings, modules, Discord options. Pure, tested. |
| `finish-signals.js` | Claude Stop/Notification hook files that drive the finish alert. |
| `discord-share.js` | Watching `Screenshots/` for new PNGs and posting them. |
| `event-strip.js` | Decoding the addon's data strip, building the Discord message, filtering and routing. |
| `platform.js` | Windows/macOS/Linux differences: PATH lookup, shell, icons. Pure, tested. |
| `addon-bridge.js` | Optional SavedVariables → `workspace/wow-state.md` bridge; off unless `config.json` enables it. |
| `tools/build.js`, `tools/release.js` | Packaging, installers, GitHub release. |

# User data

Electron's `userData` folder `wow-claude-overlay` holds `state.json`, `config.json` (fallback values),
`events.jsonl` (every event read) and `signals/`. On Windows that is `%APPDATA%\wow-claude-overlay`.[^handoff]

[^readme]: Repository README
[^handoff]: Project handoff notes
