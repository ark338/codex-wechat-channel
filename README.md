# WeChat Codex Channel

把微信消息桥接到本机运行的 Codex CLI，让微信变成一个可切换 thread 的 Codex 控制台。

## 来源与致谢

这份代码基于 `https://github.com/Johnixr/claude-code-wechat-channel` 修改而来。

感谢原作者 Johnixr 提供最初的微信桥接实现和研究基础。

## 当前状态

这个项目的 `main` 分支现在是 **Codex-only**。

- 当前支持：本机 `codex` CLI
- 当前不支持：Claude Code Channels / `claude --dangerously-load-development-channels ...`

也就是说，这个仓库已经不是原来的 Claude Code WeChat Channel 了，而是一个微信到 Codex CLI 的桥接器。

如果你一定要继续使用旧的 Claude 方案，需要回到 `e2b969e` 之前的历史版本。

## 它能做什么

- 在微信里给本机 Codex 发普通文本任务
- 在微信里给本机 Codex 发图片，作为当前任务的视觉输入
- 让一个微信用户维护多个本地 thread
- 切换到已有的 Codex 全局 thread
- 给不同 thread 配置不同的 `cwd / model / effort / sandbox`
- 按 thread 决定是否把 Codex 的 reasoning summary 和执行过程发到微信
- 查看当前 thread 的本地运行信息、累计用量和限额快照

它**不**是 Codex App 的完整 UI 复刻，没有图形化 diff、文件树、审批按钮或多标签页面。

## 工作原理

```text
微信 (iOS) -> WeChat ClawBot -> ilink API -> 本地 wechat-codex controller -> Codex CLI
```

普通消息流：

```text
微信消息 -> 当前 active local thread -> codex exec / codex exec resume -> 微信回复
```

图片消息流：

```text
微信图片 -> iLink CDN 下载 + 本地解密 -> 临时图片文件 -> codex exec --image -> 微信回复
```

## 前置要求

- [Node.js](https://nodejs.org) >= 18
- 本机能直接执行 `codex`
- 微信 iOS 客户端，且可使用 ClawBot / iLink 能力

建议先在终端确认：

```bash
node -v
codex --version
```

如果 `codex` 不在 `PATH` 里，这个桥接器不会工作。

## 安装与启动

### 1. 克隆仓库

```bash
git clone git@github.com:ark338/codex-wechat-channel.git
cd codex-wechat-channel
```

### 2. 微信扫码登录

```bash
npx wechat-codex-channel setup
```

终端会显示二维码。用微信扫码确认后，凭据会保存到：

```text
~/.codex/wechat/account.json
```

兼容说明：

- 如果旧的 Claude 版本已经登录过，程序也会兼容读取：
  - `~/.claude/channels-wechat/account.json`

### 3. 在目标仓库目录启动

最重要的一点：**在哪个目录执行 `start`，默认 thread 的 `cwd` 就是哪个目录。**

如果你想让 Codex 默认操作某个代码仓库，应该这样启动：

```bash
cd /path/to/your/repo
npx wechat-codex-channel start
```

如果你是在别的目录启动的，也可以在微信里再改：

```text
-cd /path/to/your/repo
```

## 首次使用建议

启动后，建议先在微信里按这个顺序试：

```text
-h
-i
-n wechat_codex
-cd /path/to/your/repo
-m gpt-5.4
-e xh
-sb ws
-tg on
帮我看看这个仓库现在有几个文件
```

这串动作分别在做：

- `-h`：`help`
- `-i`：`info`，确认当前 active thread、模型、强度、sandbox、用量
- `-n wechat_codex`：`new thread`，建一个本地 thread
- `-cd ...`：`change directory`，把这个 thread 绑定到目标仓库目录
- `-m gpt-5.4`：`model`，设置模型
- `-e xh`：`effort`，设置 reasoning effort 为 `xhigh`
- `-sb ws`：`sandbox`，把后续执行限制在 `workspace-write`
- `-tg on`：`thinking`，打开 reasoning summary 和执行过程转发
- 最后一条普通文本：真正发给 Codex

图片输入补充：

- 文字 + 图片：文字会作为 prompt，图片会作为 `--image` 一起发给 Codex
- 只有图片：控制器会补一个最小默认提示词，让 Codex 直接分析图片

## 微信命令说明

控制器命令前缀已经改成 `-`。以 `/` 开头的消息不会再被这层桥接器拦截，而是直接透传给 Codex。


### 线程与上下文

- `-h` (`help`)
  - 显示帮助
- `-n <name>` (`new thread`)
  - 创建一个本地 thread 并切过去
- `-th` (`threads`)
  - 列出当前微信用户在这个控制器里的本地 thread
- `-ct` (`codex threads`)
  - 列出本机 Codex 的全局 thread，并显示为 `编号 | project | thread`
- `-sw <name|index|thread_id>` (`switch`)
  - 按本地 thread 名切换
  - 或按 `-ct` 的编号接入一个现成的 Codex thread
  - 或直接按 Codex thread id 接入
- `-w` (`where`)
  - 显示当前 active thread 的精简配置
- `-i` (`info`)
  - 显示当前 active thread 的详细信息
- `-rs` (`reset`)
  - 清空当前 local thread 绑定的 Codex thread id
  - 下一条普通消息会新开一个 Codex thread

### 图片输入

- 直接在微信里发图片给机器人即可
- 当前只支持“微信图片 -> Codex 输入”
- 当前不支持“Codex 生成图片再回发到微信”
- 当前不支持文件、视频作为 Codex 输入

### 执行环境

- `-cd <path>` (`change directory`)
  - 设置当前 active thread 的 `cwd`
- `-m <model|default>` (`model`)
  - 设置或清空当前 thread 的默认模型
- `-e <n|min|l|m|h|xh|default>` (`effort`)
  - 设置或清空当前 thread 的 reasoning effort
- `-sb <ro|ws|dfa>` (`sandbox`)
  - 设置当前 thread 的 sandbox
  - `ro` = `read-only`
  - `ws` = `workspace-write`
  - `dfa` = `danger-full-access`
- `-tg <on|off>` (`thinking`)
  - 打开或关闭当前 thread 的 reasoning summary 和执行过程转发
  - 可能转发的内容包括：思考摘要、执行中的命令、任务中的中间过程播报；思考摘要和执行命令消息会附带当前累计运行时长
  - 如果 10 秒内没有新的可见进度，控制器会补一条带本轮真实累计运行时长的心跳，例如 `🧠仍在处理中... 已运行 0:10`
  - 只有当 Codex 这轮真的产生了对应事件时，微信里才会收到这些中间消息
  - 这不是 1:1 复刻桌面端 UI 提示；控制器只转发 `codex exec --json` 实际发出的结构化事件
- `-cfg` (`config`)
  - 查看当前 thread 的执行配置

### 原生 CLI 桥接

- `-cm <raw codex args>` (`codex command`)
  - 直接在当前 `cwd` 下执行 `codex <args>`

例子：

```text
-cm review --uncommitted
-cm features
-cm help resume
```

风险说明：

- `-cm` 只适合低频管理或调试
- 交互式命令可能卡住、超时或表现与 TUI 不一致
- 有副作用的命令会真的执行

## `-w` 和 `-i` 的区别

`-w` 是精简版，适合快速看当前 thread：

```text
active=wechat_codex
cwd=/path/to/repo
thread=019d...
model=gpt-5.4
effort=xhigh
sandbox=workspace-write
thinking=on
```

`-i` 是详细版，除了上面的本地配置，还会补这些信息：

- 当前绑定的 Codex thread id
- thinking summary 是否开启
- Codex 本地状态库里的 `title / model / effort / approval / sandbox`
- 累计 `tokens_used`
- 最近一次 turn 的 token 用量
- 本地 rollout log 里记录到的 quota 快照
- CLI 版本

这些信息来自本机本地文件：

- `~/.codex/state_5.sqlite`
- `~/.codex/session_index.jsonl`
- `~/.codex/sessions/.../rollout-*.jsonl`

## 本地 thread 和 Codex 全局 thread 的区别

这个项目里有两层 thread：

### 1. 本地 thread

保存在：

```text
~/.codex/wechat/sessions.json
```

它保存的是微信控制器自己的状态，例如：

- 本地 thread 名
- 当前 `cwd`
- 绑定的 Codex `thread_id`
- 默认 `model`
- 默认 `effort`
- 默认 `sandbox`
- `thinking` 开关

### 2. Codex 全局 thread

这是 Codex CLI 自己维护的 thread，索引在：

```text
~/.codex/session_index.jsonl
```

`-ct` 列的是这一层。

`-sw 13` 的意思是：把 `-ct` 里第 13 个 Codex 全局 thread 接到当前微信控制器里。

## 模型、强度、sandbox 如何生效

当你在微信里发一条普通文本时，控制器会按当前 thread 的配置执行：

```text
codex exec -s <sandbox> --json -C <cwd> -m <model> -c model_reasoning_effort="..." <prompt>
```

如果当前 thread 已经绑定了 `thread_id`，则会走：

```text
codex exec -s <sandbox> --json -C <cwd> resume <thread_id> <prompt>
```

这意味着：

- `-m`、`-e`、`-sb` 是**线程级持久设置**
- `-tg` 也是**线程级持久设置**
- 不是只对下一条消息生效

如果 `-tg on`，控制器会在最终答案之前，把 `codex exec --json` 返回的中间事件发到微信。

当前会转发的主要类型是：

- `reasoning` item
- `command_execution` started / completed
- 任务过程中的中间 `agent_message`

这点要注意：不是每一轮都一定有这些中间消息。是否出现，取决于 Codex 这一轮是否真的发出了对应事件。

这也意味着，微信里现在看到的是“基于 Codex CLI 事件流的过程播报”，不是桌面端 UI 所有提示的逐字复刻。例如 “已编辑某文件 +4 -0” 这类桌面端专用提示，只有在 CLI 真正发出等价事件时才可能被桥接出来。

## 关于审批

当前这条桥接链路**不支持**“模型执行到一半，再在微信里发一条命令 approve/reject”。

原因不是这里没做，而是当前本机 Codex CLI 的 `exec --json` 没有提供一条稳定的、可机器消费的审批事件流，也没有后续 `approve/reject` 命令可以接管。

目前最接近的替代方式是：

- 先用 `-sb ro` 限制成只读
- 或用 `-sb ws` 允许工作区写入
- 或在你明确接受风险时用 `-sb dfa`

## 持久化文件

- 微信登录凭据
  - `~/.codex/wechat/account.json`
- 微信控制器本地 thread 状态
  - `~/.codex/wechat/sessions.json`
- 长轮询同步游标
  - `~/.codex/wechat/sync_buf.txt`
- Codex 全局 thread 索引
  - `~/.codex/session_index.jsonl`
- Codex 运行状态库
  - `~/.codex/state_5.sqlite`

## 常见问题

### 1. `-th` 里看到的目录不对

说明你在错误的目录启动了 `npx wechat-codex-channel start`，或者还没对当前 thread 执行 `-cd`。

### 2. `-th` 里显示 `thread=pending`

这是正常的。表示这个本地 thread 还没真正跑过一次 Codex。发一条普通文本后才会得到真实的 Codex `thread_id`。

### 3. `-ct` 能看到全局 thread，但 `-sw 13` 后上下文不对

因为接入全局 Codex thread 时，本地 `cwd` 会沿用当前 active thread 的 `cwd`。如果仓库目录不对，接着发：

```text
-cd /path/to/the/right/repo
```

### 4. 更新代码后微信里还是旧命令

因为你还在跑旧进程。需要重启：

```bash
npx wechat-codex-channel start
```

### 5. `-cm` 失败了

优先检查：

- 这个命令是否本来就依赖交互式 TUI
- 当前 `cwd` 是否正确
- 参数是否被手机输入法替换成了中文引号

## 运行与验证

推荐的基础验证流程：

1. 在目标仓库目录执行 `npx wechat-codex-channel start`
2. 微信里发送 `-h`
3. 发送 `-i`
4. 发送 `-n test_thread`
5. 发送 `-cd /path/to/repo`
6. 发送 `-m gpt-5.4`
7. 发送 `-e xh`
8. 发送 `-sb ws`
9. 发送一条普通文本任务
10. 发送 `-ct`
11. 再试 `-sw <index>`

如果这些都正常，这个桥就基本可用了。

## License

MIT
