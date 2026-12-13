---
type: Playbook
title: Verify a change
description: The checks CI runs and how to run them in an orb or locally.
tags: [testing, ci]
status: stable
generated: { by: amp/claude-opus-5-5, at: 2026-12-09T12:00:00Z }
sources:
  - id: ci
    resource: ../../../.github/workflows/ci.yml
    title: CI workflow
  - id: setup
    resource: ../../../.agents/setup
    title: Orb setup script
---

# Steps

1. Tooling: Node 24 from `mise.toml`. In an Amp orb, `.agents/setup` installs it and runs `npm ci` in `overlay/`.[^setup]
2. Syntax check, as CI does:[^ci]

   ```bash
   cd overlay
   for f in main.js platform.js saved-state.js finish-signals.js discord-share.js event-strip.js addon-bridge.js addon-files.js preload.js ui/renderer.js tools/build.js tools/release.js; do node --check "$f"; done
   ```

3. Unit tests: `cd overlay && npm test` (Node's built-in test runner, no Electron needed).
4. UI changes: `npm run smoke` starts a hidden Electron run and writes screenshots to `overlay/smoke-out/`. It needs a
   display; inspect the PNGs before claiming a UI change works.
5. CI also packages and builds installers for windows-x64 and linux-x64 on every push to `main` and every pull request.
   CI has no macOS runners, so check macOS changes locally.

# Gaps

- The Lua addon has no automated tests. Check it in game with `/innkeeper test`.
- A new test file must be added to the `test` script in `overlay/package.json`; it lists files explicitly.

[^ci]: CI workflow
[^setup]: Orb setup script
