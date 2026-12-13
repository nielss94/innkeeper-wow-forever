# Introduction

**Responsibility.** The Innkeeper desktop app: the transparent overlay window, its consoles and settings, and the
Discord sharing of the addon's screenshots.

**Why a module of its own.** It is the only npm package of the repository; its `package.json` holds Electron, the
terminal libraries and the build tools, which the addon and the workspace do not need.

**Scope**

In:

- The overlay window, project tabs, Claude and shell consoles, finish alerts and ghost mode.
- The settings window and the saved state in Electron's `userData` folder (`%APPDATA%\wow-claude-overlay` on Windows,
  `~/Library/Application Support/wow-claude-overlay` on macOS, `~/.config/wow-claude-overlay` on Linux).
- Reading the addon's screenshots and posting them to Discord.
- Packaging, the installer and the GitHub release script.

Out:

- Taking the screenshots in game: `addon/Innkeeper`.
- What a Claude console is told about the game: `workspace/`.

# Features

- One window over the game with project tabs, each running Claude Code and shell consoles in a chosen folder.
- Consoles that come back with their Claude session after a restart.
- A settings window that switches the AI and Discord modules on or off.
- An installer per user that needs no admin rights.

# Usage

## Start and test

```bash
npm install
npm start
npm test
```

## Build and release

`npm run package` builds the app for the current OS into `../dist/v<version>`, `npm run installer` makes its
installer(s) in `../dist/installer/` (`.exe` on Windows, `.dmg` on macOS, `.AppImage` and `.deb` on Linux), and
`npm run release` builds and publishes for the current OS. [doc/releasing.md](../doc/releasing.md) gives the steps.
