# HANDOFF: Innkeeper (WIP name), a Claude overlay for World of Warcraft

**Goal:** Let a WoW player talk to Claude in a transparent overlay that knows their character. **Overlay-only for now** (user decision, 2026-12-01). The project keeps its structure for a companion addon later.

**Update (2026-12-30):** Discord sharing has a webhook address per event, with defaults from environment variables or `overlay/.env`; the main address (`discordWebhook`) and the "one channel for everything" choice described below are gone (`migrateChannels` in `overlay/saved-state.js` converts old states).

**Resume point (2026-12-06):** see "Next session: test Discord sharing" below. Earlier resume point: The ClaudeConsole addon was removed on 2026-12-01 after the live-channel tests (see Decisions). Next: **define Innkeeper's purpose with the user** (see "Purpose: to be decided"), then plan overlay-only features. The addon-based items in Phases 1 and 2 below are **parked** until an addon returns.

_Written 2026-12-01. Not a git repository yet._

---

## Read first

1. This file.
2. `overlay/main.js`: Electron, terminal panes, hotkey. `overlay/saved-state.js`: the saved project tabs, pane positions and Claude session ids, tested by `npm test`. `overlay/addon-bridge.js`: the optional SavedVariables → `workspace/wow-state.md` bridge, **off** unless `config.addon` and `config.workspace` are set.
3. `addon/README.md`: how a future addon plugs back in.
4. `workspace/CLAUDE.md` and `workspace/.claude/skills/wow-lookup/SKILL.md`: what the Claude pane is told, and how it answers game questions (Forever-only sources).

## How it works now

```
WoW (other addons: Syndicator, Questie, Auctionator, Details)      Overlay (Electron)       Claude Code pane
 SavedVariables written on /reload, logout or exit  -------------------------------->  reads them directly (wow-lookup skill)
```

- The overlay has no default folder. Each project tab is a folder the user picks, and its panes run there. `%APPDATA%\wow-claude-overlay\state.json` holds the tabs, the pane positions and each Claude pane's session id. On start a Claude pane runs `claude --resume <id>` when Claude Code has saved that session, and `claude --session-id <id>` otherwise. A shell pane gets its position and folder back, with a new shell.
- The bar hangs from the top edge in the centre, the strip WoW's own windows leave free. It holds the project tabs, a chip per console of the open project, and the buttons. A chip brings its console to the front, minimises it or restores it; a minimised console keeps running. While no project is open, a welcome window offers the folder picker and the recent folders. The look (since 0.5.0, user request "wow like but clean") is WoW's dark-and-gold kept flat: slate panels with one thin gold line on top, gold serif titles, plain buttons that turn gold on hover, tabs with a gold underline, chips with a status dot, and switches for tick boxes. It is drawn in CSS from the variables at the top of `overlay/ui/style.css`, with no game art or game font.
- Finish alert (`overlay/finish-signals.js`): each Claude pane starts with `--settings <file>`, whose Stop and Notification hooks write `<pane id>.done` or `<pane id>.attention` into `%APPDATA%\wow-claude-overlay\signals\<pid>`. The main process reads that folder every 400 ms. A console alerts only between the user's Enter and Claude's stop. The alert is a short generated sound and a glow on the console, its chip and its tab. The gear button opens the settings window, which has a tick box for each; `SETTING_DEFAULTS` in `overlay/saved-state.js` lists every switch. A new feature that can be turned off adds its key there and a `settingRow` in `buildSettingsWindow` (`overlay/ui/renderer.js`).
- Ghost mode: with the setting `ghostMode` on, every console has a ghost button. A ghosted console is dimmed to the setting `ghostAlpha` and takes no clicks, so they reach the game; its chip on the bar brings it back, and `Control+Alt+G` (`ghostHotkey` in `overlay/main.js`) ghosts or restores all consoles of the open project. The ghost state of a console is saved.
- The user does not want Innkeeper to become a game (2026-12-05): features are quality-of-life or WoW oriented, so no experience bar or achievements.
- No addon of ours is installed. Removed: `Interface/AddOns/ClaudeConsole`, `WTF/.../SavedVariables/ClaudeConsole.lua(.bak)`, `addon/ClaudeConsole` and `workspace/wow-state.md`. A backup is in the session scratchpad, which is temporary and may be gone.
- The overlay's "WoW data" badge is hidden while the bridge is off.
- Paths: game `Z:\games\World of Warcraft\_forever_` (WoW Forever, client 1.60.1, interface 16001). Account folder `WTF\Account\142356193#1\`, character `93\Temp-Ura\` (Temp, level 50 Troll Priest).
- Checks: `cd overlay && node --check main.js addon-bridge.js preload.js ui/renderer.js` and `npm run smoke` (writes `overlay/smoke-out/`). Both passed after the removal.

## In flight

- No background processes or agents are running.
- WoW was running when the addon was deleted. The addon stays loaded until WoW restarts, and logging out may write `ClaudeConsole.lua` back to SavedVariables once. Delete that leftover if it shows up.

---

## Purpose: to be decided (comes before Phase 1)

"Claude in a window plus a data sync" is a technical demo, not a product. Innkeeper needs a clear purpose: the one job a player installs it for. The purpose decides which data the addon collects, what the overlay shows besides a chat pane, and how the public release is pitched. Decide it with the user before adding more exports in Phase 1.

Candidate purposes to discuss (pick one main job; the others can be extras later):

- **Levelling coach:** "what should I do next?" Plans a quest route from the quest log, level and zone (Questie data), groups quests by area, and flags quests that are too low level or too hard.
- **Profession and crafting helper:** what can I craft from my bags, what to make to level the profession, and a shopping list for the next skill-ups (recipes + bags + bank).
- **Gold advisor:** what to sell, craft or keep, based on Auctionator prices and what you own.
- **Gear advisor:** is this item an upgrade, which dungeons or quests give upgrades for my slots.
- **Fight coach:** after a wipe or death, explains what went wrong from the combat log.
- **Companion or role-play:** an in-character innkeeper who knows your adventures. Fits the name best, but is the least practical.

Questions to answer:

1. Who is it for: new or returning players, people levelling alts, crafters, gold makers?
2. What does it do better than an existing addon (Questie, Auctionator, TSM, guides)?
3. What's the one question a user asks every session?
4. Does the purpose need anything beyond a chat pane, such as a panel with suggestions or a to-do list?

## Modules: one app, parts switched on in the settings window (user request, 2026-12-06)

Everything ships under the Innkeeper name as one app, and a user switches on only the parts they want. A user without Claude Code can run Innkeeper with the AI module off.

- `MODULE_IDS` in `overlay/saved-state.js` lists the modules: `ai` (project tabs, Claude consoles and shells, finish alert, ghost mode; needs Claude Code) and `discord` (posts the addon's event screenshots; needs the game folder, a webhook address and the addon).
- The saved state holds `modules` (`true`, `false`, or `null` for "nobody chose yet"), `discordWebhook` and `wowDir`. `resolveModules` turns that into what runs: a saved choice wins, and an undecided module is on when what it needs was found (Claude Code on PATH; a valid webhook address). The first start saves what runs as the choice, so a switch never changes by itself later. For `discordWebhook` and `wowDir`, `null` means never saved and the fallback from `config.json` applies; an empty text is the user's own clearing and wins (`savedOr`).
- `overlay/main.js` reads the state once at start and fixes `modules` for that run. The settings window saves a switch and its "Apply and restart" button restarts the app. With `ai` off the page makes no tab or console and writes the saved projects back unchanged (`dormant` in `overlay/ui/renderer.js`).
- The addon travels inside the built app (`--extra-resource=../addon/Innkeeper`); the Discord module's "Install the addon" button copies it into `<game folder>\Interface\AddOns\Innkeeper`. At every start the app replaces an installed copy that differs from the bundled one and shows a notification to `/reload` in WoW (`updateStaleAddon` in `overlay/addon-files.js`; user choice 2026-12-13); an addon never installed stays uninstalled.
- No value of the developer travels with a build: `overlay/config.json` is left out of the package, and the hard-coded game folder is gone from `main.js`. A user's fallback values sit in `%APPDATA%\wow-claude-overlay\config.json`; on this PC it holds the game folder and the webhook address.
- A new module adds its id to `MODULE_IDS`, what it needs to `moduleStatus` in `main.js`, and a block in `buildModules` in `renderer.js`.

## Shipping: an installer (user choice, 2026-12-06)

- In `overlay`: raise the version in `package.json`, run `npm run package`, then `npm run installer`. The result is `dist\installer\Innkeeper-Setup-<version>.exe`, made by electron-builder (NSIS) from the folder `npm run package` wrote (`--prepackaged`). Settings: the `build` field in `overlay/package.json`.
- The installer is per user, needs no admin rights, makes a desktop and a Start menu shortcut and an uninstaller, and keeps the user's data on uninstall. It is unsigned, so Windows SmartScreen warns at the first start.
- Before `npm run installer`, delete `resources\app\smoke-out` from the build folder when a hidden test run (`Innkeeper.exe --smoke`) was done on it: that folder holds a screenshot of the developer's settings window.
- `productName` sits inside the `build` field only. At the top level of `package.json` it would rename the app's data folder away from `%APPDATA%\wow-claude-overlay` and lose the saved state.
- Sharing with friends (user answer, 2026-12-06): for now a pinned Discord message with a OneDrive or Google Drive link to the installer and a four-step guide; the installer (about 86 MB) is over Discord's 10 MB upload limit without Nitro. GitHub Releases come later, for other players. Give the webhook address privately: anyone who has it can post in the channel.
- Not checked yet: installing on a PC without Claude Code and without the game; running the installer here was skipped because it closes a running Innkeeper.

## Next session: test Discord sharing during normal play (user plans this for 2026-12-07)

Check after play, from `%APPDATA%\wow-claude-overlay\events.jsonl` (one line per event the app read) and the user's Discord channel:
- a real level-up: title, "Level X to Y in Nh Nm played" (the played time is asked silently at login);
- a real rare-or-better gear drop: item, quality colour, slot, item level;
- a real death: the `recap` field (`no link`, `refused`, `empty`, `secret`, `read`) says how far the Death Recap got; without a recap the cause falls back to drowning, a fall, or the last enemy targeted in the 20 seconds before death.
Still to build: the chat-log backup for screenshots whose strip can't be read (user choice, 2026-12-06).

## Discord sharing: chosen 2026-12-06, fastest version built

Built 2026-12-06 and confirmed in game the same day (`/innkeeper test` posted to Discord from app 0.3.4): `addon/Innkeeper` (also copied to `Interface\AddOns\Innkeeper`) takes a PNG screenshot with a banner on level-up, death and rare-or-better loot, and `/innkeeper test` takes one by hand. `overlay/discord-share.js` posts each new PNG in `Screenshots\` to `discordWebhook` in `overlay/config.json`. The user runs the packaged app from the desktop shortcut `Innkeeper.lnk`, not `npm start`: after an overlay change, raise the version in `overlay/package.json`, run `npm run package` and point the shortcut at the new `dist\v<version>` folder (done for 0.3.5, both the desktop and Start menu shortcuts). Message text (user decisions 2026-12-06): no banner drawn on the picture; the user wants real text, also for later API integrations, so the text travels as a **data strip**: for the screenshot's frame the addon draws coloured cells along the bottom edge, and `overlay/event-strip.js` reads them from the saved PNG, cuts them off, posts picture plus a Discord embed, and appends the event to `%APPDATA%\wow-claude-overlay\events.jsonl`. This narrows the earlier pixel-bridge rejection: only our own screenshot file is read, never the live screen. What to post is chosen in the app (user request, 2026-12-06): the settings window, Innkeeper Discord, "What to post" (level-ups with a level range, deaths, loot with blue/purple/orange, only gear). Saved as `discordShare` (`normaliseShare` in `overlay/saved-state.js`) and applied at once by `shouldPost` in `overlay/event-strip.js`; filtered events still go to events.jsonl. The addon no longer filters: it reports every level-up, death and blue-or-better item received after the player pressed Need on it (user request, 2026-12-13: loot screenshots only for Need rolls; it keeps the item id from the "You have selected Need for:" loot line until "You receive loot:" for that id arrives), and `/innkeeper` keeps only `test`, `test level|death|loot`. Where to post (user request, 2026-12-06): "Where to post" in the same window switches between one channel for everything (the main webhook address) and a channel per event, with an address each for level-ups, deaths and loot; an empty or invalid one falls back to the main channel, and an event posts to one channel only (Q-01 answer). Saved as `discordChannels` (`normaliseChannels` in `overlay/saved-state.js`), routed by `webhookFor` in `overlay/event-strip.js`, applied at once. Packaged as 0.5.2 with installer `distinstallerInnkeeper-Setup-0.5.2.exe` (Q-02), not yet installed: installing closes the running Innkeeper. Built as 0.5.1 with installer `dist\installer\Innkeeper-Setup-0.5.1.exe`. Built in 0.3.5, not yet tried in game. Not built yet: the chat-log backup the user chose for when a strip can't be read (addon whispers itself the event, app reads `WoWChatLog.txt`).

The user wants level-ups, deaths and rare drops posted to a Discord channel, automatically and without interrupting play. Chosen route (user answer, 2026-12-06): screenshot, hidden whisper and logout list together. It brings back a small addon of ours, but one that never needs a reload.

1. **Test first, in game:** does `Screenshot()` run from an event handler with no click on client 1.60.1? Does `LoggingChat(true)` at login stick for the session? Does `ChatFrame_AddMessageEventFilter` hide the self-whisper while it still reaches `WoWChatLog.txt`?
2. **Addon (new, `Innkeeper`):** on `PLAYER_LEVEL_UP`, `PLAYER_DEAD` and `CHAT_MSG_LOOT` (quality from the item link, threshold a setting), it takes a screenshot, whispers itself a hidden line such as `INNK|<id>|LEVEL|51`, and appends the event to its saved data.
3. **Overlay:** watch `Screenshots\` and post the picture to the webhook at once; tail `Logs\WoWChatLog.txt`, match `INNK|` lines and edit the post's caption (keep the message id the webhook returns); on a SavedVariables change, post events not yet sent. The event id stops double posts.
4. **Settings:** webhook URL (a secret, kept in `state.json`, never in the workspace), which events, rarity threshold, screenshot on or off.

## Plan: make it as simple as possible

User experience target: **install one thing, start WoW, click one button whenever you want Claude to know what's new.** No config files, no copying folders, no remembering slash commands.

### Principles

- **One sync button, one reload.** A single reload carries everything. The addon gathers data in memory all session (recipes when a profession window opens, bank when the bank opens, mail when the mailbox opens) and keeps it across sessions, so the user never needs a second reload to "complete" the data.
- **Logouts are free syncs.** A snapshot is always taken on logout, so the button only matters mid-session.
- **Never reload for the user.** Only the user's click or key press triggers it. No automatic reloads and no key presses injected from the app.
- **The app does all the setup work:** finding WoW, installing and updating the addon, generating `CLAUDE.md`, and checking that the Claude CLI is installed and logged in.

### Phase 1: one button, fewer reloads (addon + app) — PARKED (no addon for now)

1. **`git init` in `C:\dev\wowai`** with a `.gitignore` (`node_modules`, `smoke-out`, `.agent-grid`, `workspace/wow-state.md`).
2. **Collect more data in memory, export it on the one sync:** bank (on `BANKFRAME_OPENED`), talents, reputations, buffs, completed quests (`GetQuestsCompleted` / `C_QuestLog.GetAllCompletedQuestIDs`), map coordinates, quest objectives (fix that path for this client), and money and XP per session.
3. **Smarter button + "Sync now?" prompt (wanted by the user):** show a small count of changes. When there are major changes and the player is resting or on a flight path (`IsResting`, `UnitOnTaxi`), show "Sync for Claude now? [Yes] [Later]" (clicking Yes counts as the user's action). At most once every 10 minutes; "Later" snoozes it. Never in combat or instances. On by default, with a `/claude prompt` toggle.
4. **App reads more than one file.** Use `luaparse` in the overlay to turn the relevant SavedVariables (ClaudeConsole, Syndicator, Questie, …) into `workspace/wow-data/*.json`, plus a short `wow-state.md` summary with an index. Claude then reads clean JSON instead of raw Lua.
5. **"Claude needs fresh data" signal.** Claude writes `workspace/.need-sync`; the overlay shows a banner "Click Sync in WoW" and clears it when a new snapshot arrives. The app still never presses anything in game.
6. **Combat-log reader (wanted by the user):** the app tails `Logs/WoWCombatLog.txt` and writes a rolling summary of recent fights to `workspace/combat-recent.md` (deaths, damage taken, biggest hits, buffs and debuffs), so no reload is needed for fight questions. The user has to type `/combatlog` once per session, so the addon should offer to turn it on at login (`LoggingCombat(true)`, if the client allows it).
7. Optional: a hotkey screenshot into `workspace/` so Claude can look at the screen. The **pixel bridge is not planned** because of anti-cheat/ToS risk (see Decisions).

### Phase 2: one package (addon + companion app) — addon parts PARKED

1. **Installer:** electron-builder (NSIS, per-user install, no admin). Bundle the addon under `extraResources/addon/ClaudeConsole`. Rebuild `node-pty` for Electron (electron-builder handles it with `npmRebuild`).
2. **First-run wizard in the app:**
   - Find WoW: the registry (`HKLM\SOFTWARE\WOW6432Node\Blizzard Entertainment\World of Warcraft` → `InstallPath`) and the Battle.net config, with a manual folder picker as fallback. Only the **`_forever_`** version is supported; show a clear message if it isn't found.
   - Install the addon into `_forever_\Interface\AddOns`. Compare the TOC `## Version` with the bundled copy on every app start and update when it's older. If the addon was newly installed while WoW is running, tell the user to **restart WoW** (a reload doesn't find new addons).
   - Check for Claude Code: find `claude` on PATH. If it's missing, show install instructions and a button that opens a pane to run the install and then `claude /login`.
   - Workspace in `%APPDATA%\<AppName>\workspace`, with `CLAUDE.md` **generated** from a template filled with the detected WoW path, account and character folders, and client version. Remove the hard-coded paths from the current `CLAUDE.md`.
3. **Settings screen** to replace `overlay/config.json`: WoW folders, hotkey, display, opacity, start with Windows, tray icon.
4. **Rename to Innkeeper:** app, window title and addon folder (`Innkeeper`, saved variable `InnkeeperDB`). Migrate an existing `ClaudeConsoleDB` once and remove the old addon folder when installing.

### Phase 3: public release (later; the user wants it eventually, not now)

- **Name check:** "Innkeeper" is a working name. Before release, check trademarks: don't use "World of Warcraft"/"WoW" or Blizzard art in the name or logo, and check Anthropic's brand guidelines before using "Claude" in a product name.
- Code signing (to avoid SmartScreen warnings), auto-update with electron-updater from GitHub Releases, and a release script that builds the installer and a zip of just the addon for CurseForge/Wago.

- Overlay ↔ addon handshake: the addon writes its version in the export and the app warns when they don't match.
- Remove debug probes once the client's APIs are known.
- Documentation: a one-page README with a GIF of the button, plus a privacy note that everything stays local except what the Claude session sends to Anthropic.

---

## Decisions and constraints (don't revisit)

- **2026-12-01: addon removed, overlay-only for now** (user decision). The reasons are the live-channel test results below and the user's dislike of reloads. Keep `addon/` and `overlay/addon-bridge.js` so an addon can return later.

- **This client protects combat data (found 2026-12-06):** an addon registering `COMBAT_LOG_EVENT_UNFILTERED` gets ADDON_ACTION_FORBIDDEN, and combat values can be "secret" (`issecretvalue`); Details skips its own death recap here. The Innkeeper addon takes the cause of death from the chat "[Death Recap]" link and `C_DeathRecap.GetRecapEvents` instead, guarded, not yet confirmed in game. This also makes the Phase 1 combat-log reader doubtful.
- **No memory reading, packet sniffing or input injection** into WoW. These are ban risks and against the rules. Pixel bridge: rejected for now, for the same reason.
- Reloads happen only from a user hardware event (button click, key binding or `/claude sync`). Syncing is blocked in combat.
- The addon degrades quietly: every API call is guarded and every section is wrapped in `pcall`, and missing APIs are reported in the export, never thrown.
- Addon saved data is account-wide (`ClaudeConsoleDB`). Recipes are keyed by `Name-Realm`.
- Installing the `luaparse` checker via npm in the scratchpad was blocked by the permission classifier. Use the project's existing devDependency instead.

- **Live channel tests (2026-12-01, in game):**
  - `/chatlog` writes `Logs\WoWChatLog.txt`. Whispers to yourself are logged, and so is `/say`. On this realm the addon must whisper the full name `Temp-Ura`, because `UnitName("player")` alone fails.
  - An addon *can* send whispers by itself, from a `C_Timer` callback with no click.
  - **But the file is written in roughly 48 KB batches.** In busy Undercity a batch took about 1.5 to 3 minutes; in a quiet zone it could take far longer. `LoggingChat(false); LoggingChat(true)` did not force a write. `QuestCache.log` is also only written on reload.
  - So **no file gets game data out instantly.** The chat log is only good for history (loot, XP, quests, skill-ups), arriving minutes late. The combat-log reader (Phase 1 step 6) probably has the same batching, so test it before relying on it.
  - The user strongly dislikes reloads. Plan: put questions in the overlay, capture the screen when a question is asked, use the chat log for history, and keep reload syncs rare (logout is free).
- **User answers (2026-12-01):**
  - Audience: personal for now, **public release later**. Phases 1-2 first; Phase 3 waits.
  - WoW versions: **`_forever_` only**. No support for multiple versions.
  - Name: **Innkeeper** (working name: you sync while resting at the inn). Puns such as Kel'Thinkzad and Brainstormwind were considered and rejected; the user wants to keep Innkeeper.
  - Wanted: the **"Sync now?" prompt** and the **combat-log reader**.

## Open questions for the user

1. **What is Innkeeper's purpose?** See the section above. This blocks Phase 1.
2. Should the app start with Windows, or only when WoW starts (the app could watch for `Wow.exe`)?
