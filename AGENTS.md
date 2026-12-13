# Agent guide

Read [doc/agents/index.md](doc/agents/index.md) first. It is an [OKF v0.2](https://github.com/GoogleCloudPlatform/knowledge-catalog/blob/main/okf/SPEC.md)
knowledge bundle: each file has YAML frontmatter (`type`, `description`, `sources`) and links to the code it describes.

- Never break the rules in [doc/agents/rules.md](doc/agents/rules.md).
- Verify with [doc/agents/playbooks/verify.md](doc/agents/playbooks/verify.md) before reporting a change done.
- `workspace/CLAUDE.md` instructs the in-game Claude console, not agents working on this repository.
- When a change makes a concept wrong, update that concept, its `generated` field and `doc/agents/log.md` in the same change.
