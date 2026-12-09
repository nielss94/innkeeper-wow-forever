---
type: Playbook
title: Cut a release
description: Version bump, release notes, and the release script.
tags: [release]
status: stable
generated: { by: amp/claude-opus-5-5, at: 2026-12-09T12:00:00Z }
sources:
  - id: releasing
    resource: ../../releasing.md
    title: Releasing guide
---

# Steps

1. Raise `version` in `overlay/package.json`.
2. Write `doc/releases/v<version>.md`.
3. Commit and push both. **Pushing needs the owner's approval.**
4. `cd overlay && npm run release -- --dry-run`, then `npm run release`. **Publishing needs the owner's approval.**

The script refuses on a dirty tree, an unpushed commit, missing notes or an existing release. The full guide is
[doc/releasing.md](../../releasing.md).[^releasing]

[^releasing]: Releasing guide
