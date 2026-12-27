## Install Innkeeper

1. Download the installer for your OS below:
   - **Windows:** `Innkeeper-Setup-<version>.exe`. Windows SmartScreen warns because the installer is not signed:
     choose "More info", then "Run anyway". Installs for your user only and needs no admin rights.
   - **macOS:** releases have no macOS installer. Run Innkeeper from source instead, as the README describes.
   - **Linux:** `Innkeeper-<version>-x86_64.AppImage` (`chmod +x` and run directly) or
     `Innkeeper-<version>-amd64.deb` (`sudo apt install ./Innkeeper-<version>-amd64.deb`). Transparent click-through
     overlays and global hotkeys work best on X11 / XWayland.
2. Start Innkeeper. `Ctrl+Alt+C` shows or hides the overlay.
3. Open the settings with the gear button and switch on the modules you want:
   - **AI**: Claude consoles over the game. Needs [Claude Code](https://claude.com/claude-code) installed and logged in.
   - **Discord**: posts level-ups, deaths and rare loot. Choose your WoW Forever folder (the one named `_forever_`),
     check the webhook address of each event (use the same one three times for a single channel), and press
     "Install the addon".
4. Restart WoW after installing the addon, then type `/innkeeper test` in game to post a test screenshot.

The webhook addresses are filled in with Innkeeper's shared Discord channels: replace them to post to your own server,
or clear one to stop posting that event. Keep your own webhook addresses private: anyone who has one can post in your
channel. Uninstalling Innkeeper keeps your settings.
