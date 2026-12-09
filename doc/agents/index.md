---
okf_version: "0.2"
---

# Start here

* [System overview](architecture.md) - The three parts of Innkeeper (overlay, addon, workspace) and how game data reaches the app.
* [Hard rules](rules.md) - What Innkeeper must never do, and product decisions an agent must not reverse.

# Overlay

* [Modules and settings](overlay/modules.md) - How the AI and Discord modules switch on, and how to add a module or a setting.
* [Discord sharing pipeline](overlay/discord-sharing.md) - From an in-game event to a Discord post, through the screenshot data strip.

# Playbooks

* [Verify a change](playbooks/verify.md) - The checks CI runs and how to run them in an orb or locally.
* [Cut a release](playbooks/release.md) - Version bump, release notes, and the release script.
