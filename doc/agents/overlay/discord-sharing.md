---
type: Pipeline
title: Discord sharing pipeline
description: From an in-game event to a Discord post, through the screenshot data strip.
tags: [overlay, addon, discord, data-strip]
status: stable
generated: { by: amp/claude-opus-5-6, at: 2026-12-30T06:00:00Z }
sources:
  - id: event-strip
    resource: ../../../overlay/event-strip.js
    title: overlay/event-strip.js
  - id: discord-share
    resource: ../../../overlay/discord-share.js
    title: overlay/discord-share.js
  - id: addon
    resource: ../../../addon/Innkeeper/Innkeeper.lua
    title: addon/Innkeeper/Innkeeper.lua
---

# Why a screenshot

A WoW addon cannot write a file or reach the network while the game runs. A screenshot is the only file WoW writes at
once, so the addon encodes the event into its own screenshot.[^event-strip]

# Steps

1. **Addon** (`Innkeeper.lua`) catches a level-up, a death or a blue-or-better item the player pressed Need on and
   received (it keeps the item id from "You have selected Need for:" until "You receive loot:"), and does no
   further filtering.[^addon]
2. For one frame it draws a strip of coloured cells along the bottom edge (`drawStrip`) and saves a **PNG**. The
   player's own screenshots stay JPG, so a new PNG means "share this".
3. **`discord-share.js`** polls `Screenshots/` every 2 s for new PNGs. A file Discord refuses 3 times is skipped.[^discord-share]
4. **`event-strip.js`** decodes the strip (`decodeStrip`), cuts it off, and builds the embed (`discordMessage`).
5. `shouldPost` applies the player's "What to post" filter (`discordShare`); `webhookFor` picks the webhook
   of the event (`discordChannels`: one address each for level-ups, deaths and loot, with defaults from
   `INNKEEPER_WEBHOOK_LEVEL`, `_DEATH` and `_LOOT`, set in the environment or `overlay/.env`). An event with an empty or
   invalid address is not posted; a plain `/innkeeper test` or an unreadable strip goes to the first valid address.
   `migrateChannels` converts the single address of 0.5.x.
6. Every decoded event is appended to `events.jsonl`, posted or not.

# Strip layout

16 calibration cells (white, black in turn) measure the cell size. Then bytes, three bits a cell as R, G, B:
`"IK"`, columns per row (2 bytes), payload length (2 bytes), payload (UTF-8 `key=value` lines, max 4000), Fletcher-16
checksum (2 bytes). Cells fill rows left to right, rows go upwards.

**Changing the layout means changing `drawStrip` in the addon and `decodeStrip` in the overlay together**, and
updating `overlay/test/event-strip.test.js`.

# Testing in game

`/innkeeper test`, or `/innkeeper test level|death|loot`. A newly installed addon needs a full WoW restart.

[^event-strip]: overlay/event-strip.js
[^discord-share]: overlay/discord-share.js
[^addon]: addon/Innkeeper/Innkeeper.lua
