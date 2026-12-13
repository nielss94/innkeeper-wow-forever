# Introduction

**Responsibility.** The Innkeeper WoW addon: it takes a screenshot on a level-up, a death or a rare-or-better drop,
with the event written into the picture as a strip of coloured cells.

**Why a module of its own.** It runs inside the game client and is written in Lua against the client's API
(interface 16001); the overlay only reads the files it leaves behind.

**Scope**

In:

- Taking the event screenshots, with the data strip `overlay/event-strip.js` reads.
- The `/innkeeper test` command, which takes a test screenshot by hand.

Out:

- Choosing which events reach Discord, and posting them: `overlay/`.

# Usage

## Install

The installer carries the addon, and the Discord module's "Install the addon" button in the settings window copies it
into `<game folder>\Interface\AddOns\Innkeeper`. A newly installed addon needs a full restart of WoW; a reload does not
find it.

After an app update, the app replaces an installed addon that differs from its own copy when it starts, and a Windows
notification asks the player to type `/reload` in WoW. An addon the player never installed stays uninstalled.

## Test in game

Type `/innkeeper test`, or `/innkeeper test level`, `/innkeeper test death` or `/innkeeper test loot`.

# Details

## The SavedVariables bridge

`overlay/addon-bridge.js` can turn an addon's SavedVariables text into `workspace/wow-state.md` for the Claude console.
It is off unless `overlay/config.json` sets `"addon": { "name": "Innkeeper", "exportKey": "export" }` and `workspace`.
WoW writes SavedVariables only on `/reload`, logout or exit, and the chat log in batches of about 48 KB, so neither
carries game data out at once.
