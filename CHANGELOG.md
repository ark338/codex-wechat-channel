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
- `CHANGELOG.md`

### Why
- Replace the Claude Code channel plugin flow with a local Codex CLI controller for WeChat.
- Add multi-thread session management per WeChat sender, persisted locally in `~/.codex/wechat`.
- Remove `.mcp.json` and Claude channel startup instructions from the user-facing entry points.

### Issues Found and Fixes
- Changed the WeChat controller command prefix from `/` to `-` so `/...` messages are no longer intercepted by the bridge and can pass through to Codex.
- The original build script required a global `bun` binary; switched it to `npx --yes bun` so `npm run build` works on machines that only have Node and npm.
- The first sync-buffer persistence attempt wrote JSON-quoted strings; fixed it to write the raw long-poll buffer text.
- `/threads` originally looked like it should list Codex global threads, but it actually listed only the controller-managed threads for the current WeChat sender; added `/codex-threads` and clarified the help text.
- Long command names were awkward on a phone keyboard; added short aliases and made `/switch` accept a numbered Codex global thread entry or a raw thread id.
- Reusing an attached Codex global thread failed because `codex exec resume` does not accept `-C` after the session id; moved `-C` to the `codex exec -C <cwd> resume ...` position that the CLI actually supports.
- Added thread-level `/m` and `/e` settings so WeChat threads can persist both model and reasoning effort, and wired the Codex CLI call to use `-m <model>` plus `-c model_reasoning_effort="..."`.
- Added `/cfg` for inspecting the active thread execution config and `/cm` as a raw Codex CLI bridge with explicit risk messaging.
- Added `/i` for active-thread runtime inspection, including local config, Codex thread metadata from `~/.codex/state_5.sqlite`, usage totals, and the latest quota snapshot parsed from the local rollout log.
- Added `/sb` so each WeChat thread can preselect the sandbox level for future Codex runs, which is the closest reliable substitute for per-command approvals in this bridge.
- Verified that current Codex CLI `exec --json` does not expose a machine-readable approval callback path for WeChat approve/reject commands; documented that limit instead of faking interactive approval support.
- Top-level `codex -s ... exec` was ignored by the local CLI, so the controller now passes sandbox mode in the `codex exec -s ...` position that Codex actually honors.
- Rewrote the README to explicitly state that `main` is now Codex-only, document the end-to-end setup flow, explain local-vs-global thread behavior, and capture the current operational limits around approvals and raw `/cm` usage.
- Updated `/h` and the README to spell out the meaning of each short command, for example `/n` = `new thread` and `/cm` = `codex command`.
- Added `/tg <on|off>` so a thread can forward Codex reasoning summaries to WeChat as intermediate messages before the final answer.
- Expanded `/tg` from reasoning-only forwarding to a broader execution-process stream: reasoning summaries, command execution start/completion, and intermediate progress messages.
- Tightened the `/tg` progress buffering logic so an `agent_message` is only forwarded as progress after a later distinct `agent_message` arrives, which avoids treating the final answer itself as a progress update.
- Added a dedicated Codex quota-exhaustion error mapping so WeChat now receives a clear `usage_limit_reached` message with reset time, remaining wait duration, and any local quota snapshot that can be recovered from the active thread.
- Prefixed every intermediate process message forwarded to WeChat with `🧠` so it is visually distinct from the final answer.
- Added a 30-second idle heartbeat during Codex execution so WeChat receives `🧠仍在处理中...` whenever no real progress event has arrived for 30 seconds.
- Added a stale-`cwd` recovery path so old WeChat thread sessions that still point at a removed directory automatically fall back to the current controller working directory instead of failing with a misleading `spawn codex ENOENT`.
- Extended the stale-`cwd` repair to `/i`, `/w`, `/cfg`, and `/cm`, and downgraded the repair log from `ERROR` to a normal recovery log so one successful auto-fix does not look like a runtime failure.
- Added incoming WeChat image support by downloading and decrypting image attachments from the iLink CDN, saving them as temporary local files, and forwarding them to Codex via `codex exec --image`.
- Kept the first media scope intentionally narrow: incoming images only. File, video, and outbound-media support remain out of scope for now.
- Fixed the image+resume argument order so existing Codex threads now receive image attachments with `codex exec resume --image ... <thread_id> <prompt>` instead of accidentally falling back to stdin prompt mode.
- Refined `/ct` so it now shows `编号 | project | thread`, using each Codex thread's persisted `cwd` from `~/.codex/state_5.sqlite` to derive a more useful project name for phone-side switching.
- Fixed a race in the Codex event-stream reader so the final `agent_message` is no longer dropped when the child process exits immediately after emitting it.
- Changed the idle progress heartbeat from 30 seconds to 10 seconds and made it depend on user-visible progress events instead of any raw stdout/stderr noise.

### Verification
- Local command-routing check confirming `-h` still returns controller help while `/help` is no longer intercepted by the WeChat bridge
- `npm run build`
- `node cli.mjs help`
- `node cli.mjs install`
- Smoke test with a fake `codex` executable that exercised `runCodexPrompt` and command handling for `/new`, `/cwd`, `/threads`, and `/reset`
- Smoke test for `/codex-threads` against a temporary `~/.codex/session_index.jsonl`
- Smoke test for `/switch 1`, `/sw 1`, `/ct`, and `/h` against a temporary `~/.codex/session_index.jsonl`
- Real Codex CLI validation for `codex exec -C <cwd> resume <thread_id> --json <prompt>`
- Real Codex CLI validation that `-c model_reasoning_effort="high"` is the config key Codex actually honors
- Real Codex CLI validation that `codex exec -s <sandbox> --json ...` is honored, including the `resume` path used by the controller
- Local validation of `/i` against the operator's `~/.codex/state_5.sqlite` and rollout logs
- Fake-Codex smoke test for `/tg on`, `thinking=on`, and forwarding a reasoning summary before the final answer
- Fake-Codex smoke test for `/tg on`, `thinking=on`, and forwarding reasoning summaries, intermediate progress messages, plus command execution start/completion before the final answer
- Real Codex CLI validation that some `codex exec --json` turns emit `item.type = "reasoning"` summaries that the bridge can forward
- Fake-Codex quota test that exits with `usage_limit_reached`, proving the bridge now returns reset time, wait duration, and quota snapshot details instead of a generic `code 1`
- Regression check that intermediate process messages now begin with `🧠` while final answers remain unchanged
- Fake-Codex smoke test confirming the `🧠` prefix appears on reasoning summaries, command start/completion, and intermediate progress messages only
- Delayed fake-Codex smoke test confirming a `🧠仍在处理中...` heartbeat is emitted after 30 seconds of silence and stops once the final reply arrives
- Fake-Codex regression test with a saved session pointing at the removed `claude-code-wechat-channel` path, confirming the controller falls back to the current working directory and still launches Codex successfully
- Two-step fake-Codex regression test confirming `/i` repairs and persists the missing cwd before the next normal message, so the subsequent run no longer emits an `ERROR`-level recovery line
- Fake image-ingest test confirming a WeChat image item is decrypted from CDN metadata into a temporary local file and preserved through the message parsing path
- Fake-Codex argument test confirming `runCodexPrompt` now appends `--image <path>` for incoming WeChat image attachments
- Real Codex CLI parse check confirming the resume path no longer prints `Reading prompt from stdin...` when `--image` is used with a prompt
- Local `/ct` verification against the operator's real `~/.codex/session_index.jsonl` and `~/.codex/state_5.sqlite`, confirming entries render as `project | thread`
- Fake-Codex regression confirming the final reply is still returned when the process emits an `agent_message` and exits immediately
- Fake-Codex regression confirming `🧠仍在处理中...` is emitted after 10 seconds of visible-progress silence and the final reply still arrives afterward
- Terminal logging now prints every outbound WeChat text message verbatim after a successful `sendmessage` call, making it possible to compare terminal output against what arrived on the phone
- Idle heartbeat messages now include the current Codex run elapsed time, for example `🧠仍在处理中... 已运行 10s`
- Progress updates now send `message_state=1` while the final reply still sends `message_state=2`, to avoid WeChat clients treating intermediate updates as the end of the turn
- Idle heartbeat timing now starts when the inbound WeChat message is received, and the heartbeat displays real elapsed runtime as `m:ss` instead of rounded `10s`-style seconds
- Restored per-message unique `client_id` values while keeping `message_state=1/2` and the new diagnostics, because reusing a single `client_id` caused later progress/final messages to disappear in the real WeChat client
- `command_execution` completion payloads are no longer forwarded to WeChat, removing the large `🧠命令完成` blocks while keeping command-start, summary, heartbeat, and final reply messages
- `sendmessage` diagnostics now log outbound request metadata, full attempted text, and the raw API response body; HTTP-200 responses with non-zero `ret`/`errcode` are now treated as send failures instead of silent success
- Removed the automatic `ret=-2` retry / deferred-delivery path; when the WeChat channel goes stale, the bridge now logs the failure and asks the user to refresh the channel manually with `-ka`
- Added a silent `-ka` / `-keepalive` command that refreshes the WeChat communication context without sending a reply
- Stopped forwarding `command_execution` start messages to WeChat to reduce noisy intermediate traffic
- Stopped forwarding `reasoning` summaries to WeChat so only heartbeats and intermediate progress remain
- Idle heartbeats now wait 60 seconds and explicitly suggest `-ka` when the channel looks stale
- Intermediate `🧠执行进度` updates continue to include the current elapsed runtime in `m:ss` format
- Progress forwarding now collapses on the 9th intermediate message so the 10th slot is preserved for the final result
- Synced `dist/wechat-channel.js` with the manual keepalive flow so progress forwarding no longer throws `ReferenceError: suppressProgressUpdates is not defined` at runtime
- Updated the `-tg on` confirmation text so it no longer claims reasoning summaries are forwarded
- Added a 10-second `🧠处理中请等待...` notice before longer-running turns so users see an early acknowledgement even before the 60-second heartbeat
- Removed the `-tg` / `-thinking` command and made WeChat progress forwarding always-on by default

### Follow-ups
- Run a real WeChat client against `npx wechat-codex-channel start` and validate actual message routing and thread switching end-to-end.
- Re-run the broader real-Codex progress-stream smoke test after the local Codex usage limit resets; one additional retest on 2026-03-23 hit `usage_limit_reached` (`429`).
- If operators later want richer media support, the next incremental step should be file/video receive support, not outbound image generation.
