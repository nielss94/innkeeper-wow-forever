# Introduction

Innkeeper is a transparent overlay for World of Warcraft Forever (`_forever_` client). It draws Claude Code consoles
over the game window and posts level-ups, deaths and rare loot to a Discord channel.

It never reads game memory, sends input to the game or watches the screen. Game data reaches it only through files the
game writes: SavedVariables, and the screenshots of its own addon.

# Features

- Project tabs with Claude Code consoles and shells, drawn over the game, shown or hidden with `Ctrl+Alt+C` or the
  tray icon.
- A sound and a glow when a Claude console finishes or needs an answer.
- Ghost mode: dimmed consoles that let clicks through to the game, toggled with `Ctrl+Alt+G`.
- Discord sharing: the Innkeeper addon screenshots level-ups, deaths and loot, and the app posts each to its own webhook.
- Modules switched on or off in the settings window, so a player without Claude Code can use Discord sharing alone.

# Usage

## Install as a player

Download the installer for Windows or Linux from the
[GitHub releases](https://github.com/nielss94/innkeeper-wow-forever/releases) and follow [doc/install.md](doc/install.md).

## Run from source

**Steps:**

1. Install Node.js 20 or newer, and Claude Code for the AI module.
2. Install the dependencies and start the overlay (on Windows you can also run `start-overlay.cmd`, and on Linux/macOS
   `./start-overlay.sh`):

```bash
cd overlay
npm install
npm start
```

   On Linux, `./start-overlay.sh --install-menu-item` adds "Innkeeper (source)" to the application menu, and
   `./start-overlay.sh --install-autostart` starts it hidden at login. On Wayland desktops such as Hyprland, where
   the overlay cannot catch clicks, add `--window` to either command, or to `./start-overlay.sh`, to get an ordinary
   app window instead.
3. Run the unit tests with `npm test`, and a hidden test run that writes `overlay/smoke-out/` with `npm run smoke`.

Values that have no setting in the app yet, such as a fallback game folder, go in `overlay/config.json`, which git
ignores. `overlay/main.js` lists the keys.

The default Discord webhook addresses are secrets. Copy `overlay/.env.example` to `overlay/.env`, which git ignores, and
fill them in, or set the same names as environment variables. An address entered in the settings window wins.

## Build and release

- `cd overlay && npm run package && npm run installer` builds the app and installer(s) for the current OS (`.exe` on
  Windows, `.dmg` on macOS, `.AppImage` and `.deb` on Linux).
- Follow [doc/releasing.md](doc/releasing.md) to publish a release.

# Details

The repository holds these parts:

| Folder | What it holds |
|---|---|
| [overlay/](overlay/README.md) | The Electron app: overlay window, consoles, settings, Discord sharing, build and release scripts. |
| [addon/](addon/README.md) | The Innkeeper WoW addon, shipped inside the installer. |
| `workspace/` | The folder a Claude console runs in: its `CLAUDE.md` and the `wow-lookup` skill for game questions. |
| `doc/` | The player install guide, the release guide and the notes of each release. |

Everything stays on the player's PC, except what a Claude session sends to Anthropic and what the Discord module
posts to the webhook addresses in its settings.
