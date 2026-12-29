# Agent Instructions

This repository is `@zpod/mcp`, the MCP server that wraps the zPod REST API (`/api/v1`). [README.md](README.md) describes the tools and how clients run them.

- **Fix it right.** Absent a compelling reason, make the complete, lasting fix at the cause rather than a quicker, partial, or temporary one, even when it takes longer: fix every place the same defect appears, never skip or loosen a test, add a retry or sleep, or special-case a failure just to get green. If an interim step is truly unavoidable, mark it as temporary where it lives and say in the pull request what the full fix still needs.
- Encryption, signing, and key agreement: follow [Documentation page 54](https://github.com/Zyniker13/Documentation/blob/main/cursor-and-bots/54-encryption-without-extra-paperwork.md), Encryption That Needs No Extra Paperwork.
- Change the repository by pull request against `main`. Bump `version` in `package.json` and add a `CHANGELOG.md` entry with every change that ships.
- Before you finish, run `npm run typecheck`, `npm test` and `npm run build`. Add or update tests with a fix.
- Never commit tokens. A zPod API token goes in the client's `env` block, never in code, tests or docs.
