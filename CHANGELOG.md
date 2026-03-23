# CHANGELOG

## 2026-03-23

### Modified Files
- `README.md`
- `cli.mjs`
- `package.json`
- `setup.ts`
- `wechat-channel.ts`
- `dist/setup.js`
- `dist/wechat-channel.js`

### Why
- Replace the Claude Code channel plugin flow with a local Codex CLI controller for WeChat.
- Add multi-thread session management per WeChat sender, persisted locally in `~/.codex/wechat`.
- Remove `.mcp.json` and Claude channel startup instructions from the user-facing entry points.

### Issues Found and Fixes
- The original build script required a global `bun` binary; switched it to `npx --yes bun` so `npm run build` works on machines that only have Node and npm.
- The first sync-buffer persistence attempt wrote JSON-quoted strings; fixed it to write the raw long-poll buffer text.

### Verification
- `npm run build`
- `node cli.mjs help`
- `node cli.mjs install`
- Smoke test with a fake `codex` executable that exercised `runCodexPrompt` and command handling for `/new`, `/cwd`, `/threads`, and `/reset`

### Follow-ups
- Run a real WeChat client against `npx wechat-codex-channel start` and validate actual message routing and thread switching end-to-end.
