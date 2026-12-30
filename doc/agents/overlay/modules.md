---
type: Design
title: Modules and settings
description: How the AI and Discord modules switch on, and how to add a module or a setting.
tags: [overlay, settings, modules]
status: stable
generated: { by: amp/claude-opus-5-6, at: 2026-12-30T06:00:00Z }
sources:
  - id: saved-state
    resource: ../../../overlay/saved-state.js
    title: overlay/saved-state.js
  - id: handoff
    resource: ../../../HANDOFF.md
    title: Project handoff notes
---

# Modules

`MODULE_IDS` in `overlay/saved-state.js` is `['ai', 'discord']`.[^saved-state]

| Module | Covers | Needs |
|---|---|---|
| `ai` | Project tabs, Claude and shell consoles, finish alert, ghost mode | Claude Code on PATH |
| `discord` | Posting the addon's event screenshots | Game folder, a valid webhook address per event (defaults come from the environment or `overlay/.env`), the addon |

Saved `modules[id]` is `true`, `false` or `null` (nobody chose yet). `resolveModules` lets a saved choice win; an
undecided module runs when what it needs was found. The first start saves what runs as the choice, so a switch never
flips by itself later. `main.js` fixes the modules once per run; "Apply and restart" in the settings window restarts.

For `wowDir`, `null` means never saved and the `config.json` fallback applies; an empty string is
the player's own clearing and wins (`savedOr`).[^handoff]

# Add a module

1. Add its id to `MODULE_IDS` in `overlay/saved-state.js`.
2. Report what it needs in `moduleStatus` in `overlay/main.js`.
3. Add a block in `buildModules` in `overlay/ui/renderer.js`.
4. Extend `overlay/test/saved-state.test.js`.

# Add a setting

1. Add a boolean key to `SETTING_DEFAULTS`, or a slider to `SETTING_RANGES`, in `overlay/saved-state.js`.
2. Add a `settingRow` in `buildSettingsWindow` in `overlay/ui/renderer.js`.

[^saved-state]: overlay/saved-state.js
[^handoff]: Project handoff notes
