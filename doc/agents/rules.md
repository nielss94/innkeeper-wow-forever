---
type: Policy
title: Hard rules
description: What Innkeeper must never do, and product decisions an agent must not reverse.
tags: [rules, anti-cheat, decisions]
status: stable
generated: { by: claude-code/claude-opus-5-6, at: 2026-12-27T12:00:00Z }
sources:
  - id: readme
    resource: ../../README.md
    title: Repository README
  - id: handoff
    resource: ../../HANDOFF.md
    title: Project handoff notes
---

# Never

1. Read game memory, send input or key presses to the game, or watch the live screen. Anti-cheat and ToS risk.[^readme]
2. Reload the UI for the player. Only the player's own click or key press may trigger `/reload`.[^handoff]
3. Read pixels from anything but the addon's own saved screenshot. The data strip is allowed only because it reads
   our own PNG file; a live "pixel bridge" was rejected.[^handoff]
4. Put a developer's values in a build: `overlay/config.json` stays out of the package and git.
   Exception (owner, 2026-12-27): the default Discord webhook addresses in `overlay/saved-state.js`.
5. Move `productName` to the top level of `overlay/package.json`. It renames the `userData` folder and loses every
   player's saved state. It belongs inside the `build` field only.[^handoff]

# Product decisions

- Innkeeper is not a game: no experience bars or achievements. Features are quality-of-life or WoW oriented.[^handoff]
- Every feature a player can turn off gets a module or a setting; see [Modules and settings](overlay/modules.md).
- The supported client is WoW Forever (`_forever_`, client 1.60.1, interface 16001). Game knowledge comes from
  Forever sources only, never Classic, Era or retail.
- A webhook address a player enters is a secret: keep it in `state.json`, never in the workspace or logs. Only the
  built-in defaults are public.
- Discord sharing has a webhook address per event; there is no single channel for all events (owner, 2026-12-27).

[^readme]: Repository README
[^handoff]: Project handoff notes
