# Agent docs update log

## 2026-12-30
* **Discord webhooks**: The default addresses are secrets from the environment or `overlay/.env`, no longer in code; updated [hard rules](rules.md), [modules](overlay/modules.md) and [Discord pipeline](overlay/discord-sharing.md).

## 2026-12-27
* **Discord webhooks**: One address per event with built-in defaults, no main address; updated [hard rules](rules.md), [modules](overlay/modules.md) and [Discord pipeline](overlay/discord-sharing.md).

## 2026-12-13
* **Architecture**: Added `addon-files.js`, which updates an older installed addon at app start; updated [system overview](architecture.md) and [verifying](playbooks/verify.md).
* **Discord pipeline**: Loot is reported only for items won on a Need roll; updated [Discord pipeline](overlay/discord-sharing.md).

## 2026-12-09
* **CI**: Dropped the macOS builds from CI and releases; updated [verifying](playbooks/verify.md).
* **Initialization**: Created the OKF v0.2 bundle with the [system overview](architecture.md), [hard rules](rules.md), [modules](overlay/modules.md), [Discord pipeline](overlay/discord-sharing.md) and playbooks for [verifying](playbooks/verify.md) and [releasing](playbooks/release.md).
