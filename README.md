# WeChat Codex Channel

将微信消息桥接到本机运行的 Codex CLI，会话和 thread 都保存在本地。

它的目标不是复刻 Claude Code Channels，而是把微信变成一个可切换 thread 的 Codex 控制台。

## 工作原理

```text
微信 (iOS) -> WeChat ClawBot -> ilink API -> 本地 wechat-codex 控制台 -> Codex CLI thread
```

## 前置要求

- [Node.js](https://nodejs.org) >= 18（或 [Bun](https://bun.sh) >= 1.0）
- 本机可执行的 [Codex CLI](https://developers.openai.com/)（`codex` 命令在 `PATH` 中）
- 微信 iOS 最新版（需支持 ClawBot 插件）

## 快速开始

### 1. 微信扫码登录

```bash
npx wechat-codex-channel setup
```

终端会显示二维码，用微信扫描并确认。凭据保存到 `~/.codex/wechat/account.json`。

### 2. 启动本地 Codex 控制台

```bash
npx wechat-codex-channel start
```

启动后，微信消息会进入当前 sender 的 active thread。thread registry 保存在 `~/.codex/wechat/sessions.json`。

## 微信里可用的命令

- `/help`：显示帮助
- `/new <name>`：创建并切换到新 thread
- `/switch <name>`：切换到已有 thread
- `/threads`：列出当前微信用户的 thread
- `/where`：显示当前 active thread、cwd、Codex thread id
- `/cwd <path>`：修改 active thread 的工作目录
- `/reset`：清空 active thread 的 Codex thread id，下条普通消息会新开 Codex thread

普通文本消息会直接发送给 active thread 对应的 Codex CLI session。

## 技术细节

- **消息接收**: 通过 `ilink/bot/getupdates` 长轮询获取微信消息
- **消息发送**: 通过 `ilink/bot/sendmessage` 发送回复
- **认证**: 使用 `ilink/bot/get_bot_qrcode` QR 码登录获取 Bearer Token
- **Codex 运行**: 首条消息使用 `codex exec --json` 创建 thread，后续消息使用 `codex exec resume <thread_id> --json`
- **持久化**:
  - 账号: `~/.codex/wechat/account.json`
  - thread registry: `~/.codex/wechat/sessions.json`
  - long-poll sync state: `~/.codex/wechat/sync_buf.txt`

## 注意事项

- 每个微信 sender 都有独立 thread registry
- 同一 sender 的 Codex 请求会串行执行，避免上下文打乱
- `/cwd` 和普通消息都会作用在 active thread 的 cwd 上
- 旧账号文件 `~/.claude/channels/wechat/account.json` 会被兼容读取，并在需要时迁移到新路径

## License

MIT
