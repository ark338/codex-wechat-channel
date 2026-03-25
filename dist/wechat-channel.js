#!/usr/bin/env bun
// @bun
import { createRequire } from "node:module";
var __require = /* @__PURE__ */ createRequire(import.meta.url);

// wechat-channel.ts
import crypto from "crypto";
import fs from "fs";
import path from "path";
import { spawn, spawnSync } from "child_process";
import * as readline from "readline";
import { fileURLToPath } from "url";
var APP_NAME = "wechat-codex";
var APP_VERSION = "0.1.0";
var DEFAULT_BASE_URL = "https://ilinkai.weixin.qq.com";
var WECHAT_CDN_BASE_URL = "https://novac2c.cdn.weixin.qq.com/c2c";
var BOT_TYPE = "3";
var STORAGE_DIR = path.join(process.env.HOME || "~", ".codex", "wechat");
var CODEX_SESSION_INDEX_FILE = path.join(process.env.HOME || "~", ".codex", "session_index.jsonl");
var CODEX_STATE_DB_FILE = path.join(process.env.HOME || "~", ".codex", "state_5.sqlite");
var ACCOUNT_FILE = path.join(STORAGE_DIR, "account.json");
var LEGACY_ACCOUNT_FILE = path.join(process.env.HOME || "~", ".claude", "channels", "wechat", "account.json");
var SESSIONS_FILE = path.join(STORAGE_DIR, "sessions.json");
var REMINDERS_FILE = path.join(STORAGE_DIR, "reminders.json");
var SYNC_BUF_FILE = path.join(STORAGE_DIR, "sync_buf.txt");
var INCOMING_MEDIA_DIR = path.join(STORAGE_DIR, "incoming-media");
var LONG_POLL_TIMEOUT_MS = 35000;
var MAX_CONSECUTIVE_FAILURES = 3;
var BACKOFF_DELAY_MS = 30000;
var RETRY_DELAY_MS = 2000;
var SENDMESSAGE_RET_MINUS_TWO_RETRY_DELAY_MS = 1500;
var SENDMESSAGE_RET_MINUS_TWO_SIMPLIFIED_RETRY_DELAY_MS = 2500;
var IDLE_PROGRESS_HEARTBEAT_MS = 1e4;
var MAX_PROGRESS_MESSAGES_PER_TURN = 8;
var MAX_TIMER_DELAY_MS = 2147483647;
var MAX_INCOMING_IMAGES = 4;
var CONTROLLER_COMMAND_PREFIX = "-";
var CONTROLLER_COMMANDS = new Set(["-help", "-h", "-new", "-n", "-switch", "-sw", "-threads", "-th", "-ct", "-where", "-w", "-info", "-i", "-cwd", "-cd", "-m", "-e", "-sb", "-thinking", "-tg", "-cfg", "-remind", "-rm", "-reminders", "-rl", "-remind-cancel", "-rc", "-cm", "-reset", "-rs"]);
function log(msg) {
  process.stderr.write(`[${APP_NAME}] ${msg}
`);
}
function logError(msg) {
  process.stderr.write(`[${APP_NAME}] ERROR: ${msg}
`);
}
function summarizeContextToken(contextToken) {
  if (!contextToken) {
    return "(empty)";
  }
  if (contextToken.length <= 12) {
    return contextToken;
  }
  return `${contextToken.slice(0, 6)}...${contextToken.slice(-4)}`;
}
function logOutgoingAttempt(to, clientId, messageState, contextToken, text) {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const body = normalized.split("\n").map((line) => `  ${line}`).join("\n");
  process.stderr.write(`[${APP_NAME}] Sending to ${to} [client_id=${clientId}] [state=${messageState}] [context_token=${summarizeContextToken(contextToken)}] <<<\n${body}\n[${APP_NAME}] >>>\n`);
}
function logOutgoingText(to, clientId, text) {
  const normalized = text.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const body = normalized.split("\n").map((line) => `  ${line}`).join("\n");
  process.stderr.write(`[${APP_NAME}] Sent to ${to} [client_id=${clientId}] <<<\n${body}\n[${APP_NAME}] >>>\n`);
}
function makeWechatClientId() {
  return `wechat-codex:${Date.now()}-${crypto.randomBytes(4).toString("hex")}`;
}
function tryParseApiJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}
function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
class SendMessageError extends Error {
  ret;
  errcode;
  errmsg;
  rawResponse;
  constructor(params) {
    super(params.message);
    this.name = "SendMessageError";
    this.ret = params.ret;
    this.errcode = params.errcode;
    this.errmsg = params.errmsg;
    this.rawResponse = params.rawResponse;
  }
}
function isRetMinusTwoSendError(error) {
  return error instanceof SendMessageError && error.ret === -2;
}
var MSG_TYPE_USER = 1;
var MSG_ITEM_TEXT = 1;
var MSG_ITEM_IMAGE = 2;
var MSG_ITEM_VOICE = 3;
var MSG_TYPE_BOT = 2;
var MSG_STATE_RUNNING = 1;
var MSG_STATE_FINISH = 2;
var LOCAL_TIME_ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
function nowIso() {
  return new Date().toISOString();
}
function ensureStorageDir() {
  fs.mkdirSync(STORAGE_DIR, { recursive: true });
}
function ensureIncomingMediaDir() {
  ensureStorageDir();
  fs.mkdirSync(INCOMING_MEDIA_DIR, { recursive: true });
}
function readJsonFile(filePath) {
  try {
    if (!fs.existsSync(filePath)) {
      return null;
    }
    return JSON.parse(fs.readFileSync(filePath, "utf-8"));
  } catch {
    return null;
  }
}
function writeJsonFile(filePath, data) {
  ensureStorageDir();
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2) + `
`, "utf-8");
  try {
    fs.chmodSync(filePath, 384);
  } catch {}
}
function expandPath(input) {
  const trimmed = input.trim();
  if (!trimmed) {
    return trimmed;
  }
  if (trimmed === "~") {
    return process.env.HOME || "~";
  }
  if (trimmed.startsWith("~/")) {
    return path.join(process.env.HOME || "~", trimmed.slice(2));
  }
  return path.resolve(process.cwd(), trimmed);
}
function shortThreadId(threadId) {
  if (!threadId)
    return "pending";
  return threadId.length <= 12 ? threadId : `${threadId.slice(0, 8)}\u2026${threadId.slice(-4)}`;
}
function normalizeSmartQuotes(input) {
  return input.replace(/[\u201C\u201D]/g, '"').replace(/[\u2018\u2019]/g, "'");
}
function stripAnsi(input) {
  return input.replace(/\u001B\[[0-?]*[ -/]*[@-~]/g, "");
}
function splitCliArgs(input) {
  const normalized = normalizeSmartQuotes(input).trim();
  if (!normalized)
    return [];
  const args = [];
  let current = "";
  let quote = null;
  let escaping = false;
  for (const char of normalized) {
    if (escaping) {
      current += char;
      escaping = false;
      continue;
    }
    if (char === "\\") {
      escaping = true;
      continue;
    }
    if (quote) {
      if (char === quote) {
        quote = null;
      } else {
        current += char;
      }
      continue;
    }
    if (char === '"' || char === "'") {
      quote = char;
      continue;
    }
    if (/\s/.test(char)) {
      if (current) {
        args.push(current);
        current = "";
      }
      continue;
    }
    current += char;
  }
  if (quote) {
    throw new Error("Unclosed quote in command.");
  }
  if (escaping) {
    current += "\\";
  }
  if (current) {
    args.push(current);
  }
  return args;
}
function extractControllerCommandToken(input) {
  const trimmed = input.trim();
  if (!trimmed) {
    return "";
  }
  const spaceIndex = trimmed.indexOf(" ");
  return (spaceIndex === -1 ? trimmed : trimmed.slice(0, spaceIndex)).toLowerCase();
}
function isControllerCommandText(input) {
  const token = extractControllerCommandToken(input);
  return CONTROLLER_COMMANDS.has(token);
}
function normalizeReasoningEffort(input) {
  if (typeof input !== "string") {
    return;
  }
  const normalized = input.trim().toLowerCase();
  switch (normalized) {
    case "clear":
    case "default":
    case "unset":
      return;
    case "n":
    case "none":
      return "none";
    case "min":
    case "minimal":
      return "minimal";
    case "l":
    case "low":
      return "low";
    case "m":
    case "medium":
      return "medium";
    case "h":
    case "high":
      return "high";
    case "xh":
    case "eh":
    case "xhigh":
    case "extra-high":
    case "extra_high":
      return "xhigh";
    default:
      return;
  }
}
function normalizeSandboxMode(input) {
  if (typeof input !== "string") {
    return;
  }
  const normalized = input.trim().toLowerCase();
  switch (normalized) {
    case "ro":
    case "read":
    case "read-only":
      return "read-only";
    case "ws":
    case "workspace":
    case "workspace-write":
      return "workspace-write";
    case "dfa":
    case "full":
    case "danger":
    case "danger-full-access":
      return "danger-full-access";
    default:
      return;
  }
}
function formatUnixTimestamp(input) {
  if (input === null || input === undefined) {
    return;
  }
  if (typeof input === "number" && Number.isFinite(input)) {
    if (input > 1000000000000) {
      return new Date(input).toISOString();
    }
    if (input > 1e9) {
      return new Date(input * 1000).toISOString();
    }
  }
  if (typeof input === "string" && input.trim()) {
    const parsed = Number(input);
    if (Number.isFinite(parsed)) {
      return formatUnixTimestamp(parsed);
    }
    const date = new Date(input);
    if (!Number.isNaN(date.getTime())) {
      return date.toISOString();
    }
  }
  return;
}
function formatLocalTimestamp(input) {
  const iso = formatUnixTimestamp(input);
  if (!iso) {
    return;
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  const formatted = new Intl.DateTimeFormat("zh-CN", {
    timeZone: LOCAL_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false
  }).format(date).replace(/\//g, "-");
  return `${formatted} ${LOCAL_TIME_ZONE}`;
}
function formatDurationFromSeconds(input) {
  if (typeof input !== "number" || !Number.isFinite(input) || input < 0) {
    return;
  }
  const totalSeconds = Math.max(0, Math.floor(input));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor(totalSeconds % 3600 / 60);
  const seconds = totalSeconds % 60;
  const parts = [];
  if (hours > 0)
    parts.push(`${hours}h`);
  if (minutes > 0)
    parts.push(`${minutes}m`);
  if (seconds > 0 || !parts.length)
    parts.push(`${seconds}s`);
  return parts.join(" ");
}
function parseSandboxPolicy(raw) {
  if (!raw?.trim()) {
    return "(unknown)";
  }
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed.type === "string" && parsed.type) {
      return parsed.type;
    }
  } catch {}
  return raw;
}
function summarizeCredits(raw) {
  if (!raw || typeof raw !== "object") {
    return;
  }
  const credits = raw;
  if (credits.unlimited) {
    return "unlimited";
  }
  if (typeof credits.balance === "number") {
    return `balance=${credits.balance}`;
  }
  if (credits.has_credits === false) {
    return "none";
  }
  if (credits.has_credits === true) {
    return "available";
  }
  return;
}
function extractUsageLimitPayload(stderr) {
  const cleaned = stripAnsi(stderr);
  if (!cleaned.includes("usage_limit_reached")) {
    return;
  }
  for (const line of cleaned.split(/\r?\n/)) {
    if (!line.includes("usage_limit_reached")) {
      continue;
    }
    const candidates = [];
    const wrappedJson = line.match(/Some\("((?:\\.|[^"])*)"\)/);
    if (wrappedJson) {
      try {
        candidates.push(JSON.parse(`"${wrappedJson[1]}"`));
      } catch {}
    }
    const inlineJsonStart = line.indexOf('{"error"');
    if (inlineJsonStart !== -1) {
      candidates.push(line.slice(inlineJsonStart));
    }
    for (const candidate of candidates) {
      try {
        const parsed = JSON.parse(candidate);
        if (parsed.error?.type === "usage_limit_reached") {
          return parsed.error;
        }
      } catch {}
    }
  }
  return;
}
function loadQuotaSnapshotForThread(threadId) {
  if (!threadId) {
    return;
  }
  const runtime = loadCodexRuntimeRow(threadId);
  if (!runtime.row?.rollout_path) {
    return;
  }
  return readLatestTokenSnapshot(runtime.row.rollout_path);
}
function buildCodexFailureMessage(params) {
  const cleanedStderr = stripAnsi(params.stderr).trim();
  const usageLimit = extractUsageLimitPayload(cleanedStderr);
  if (usageLimit) {
    const quotaSnapshot = loadQuotaSnapshotForThread(params.threadId);
    const resetAt = formatLocalTimestamp(usageLimit.resets_at) ?? quotaSnapshot?.primaryResetAt ?? "(unknown)";
    const waitFor = formatDurationFromSeconds(usageLimit.resets_in_seconds) ?? "(unknown)";
    const lines = [
      "Codex \u7528\u91CF\u9650\u989D\u5DF2\u89E6\u53D1\uFF0C\u672C\u6B21\u6267\u884C\u672A\u5B8C\u6210\uFF0C\u4F46\u5FAE\u4FE1\u6865\u63A5\u5668\u4ECD\u5728\u7EE7\u7EED\u8FD0\u884C\u3002",
      `reason=${usageLimit.message || "usage_limit_reached"}`,
      `plan=${usageLimit.plan_type ?? quotaSnapshot?.planType ?? "(unknown)"}`,
      `reset=${resetAt}`,
      `wait=${waitFor}`
    ];
    if (quotaSnapshot?.primaryUsedPercent !== undefined) {
      lines.push(`quota_5h=${quotaSnapshot.primaryUsedPercent}% reset=${formatLocalTimestamp(quotaSnapshot.primaryResetAt) ?? resetAt}`);
    }
    if (quotaSnapshot?.secondaryUsedPercent !== undefined) {
      lines.push(`quota_7d=${quotaSnapshot.secondaryUsedPercent}% reset=${formatLocalTimestamp(quotaSnapshot.secondaryResetAt) ?? "(unknown)"}`);
    }
    if (quotaSnapshot?.creditsSummary || quotaSnapshot?.planType) {
      lines.push(`credits=${quotaSnapshot.creditsSummary ?? "(unknown)"} plan_snapshot=${quotaSnapshot.planType ?? "(unknown)"}`);
    }
    lines.push("\u989D\u5EA6\u6062\u590D\u540E\u76F4\u63A5\u91CD\u8BD5\u5373\u53EF\uFF1B\u4E5F\u53EF\u4EE5\u5148\u53D1\u9001 /i \u67E5\u770B\u5F53\u524D thread \u7684\u672C\u5730\u7528\u91CF\u5FEB\u7167\u3002");
    return lines.join(`
`);
  }
  const firstStderrLine = cleanedStderr.split(/\r?\n/).find((line) => line.trim());
  if (firstStderrLine) {
    return `Codex failed: exit=${params.code ?? "unknown"}
stderr=${firstStderrLine}`;
  }
  return `codex exited with code ${params.code ?? "unknown"}`;
}
function getAllowedEffortsForModel(model) {
  const normalized = model.trim().toLowerCase();
  if (!normalized)
    return null;
  const map = {
    "gpt-5-pro": ["high"],
    "gpt-5.4-pro": ["medium", "high", "xhigh"],
    "gpt-5.2-pro": ["medium", "high", "xhigh"],
    "gpt-5.4": ["none", "minimal", "low", "medium", "high", "xhigh"],
    "gpt-5": ["none", "minimal", "low", "medium", "high", "xhigh"],
    "gpt-5-mini": ["none", "minimal", "low", "medium", "high", "xhigh"],
    "gpt-5.4-mini": ["none", "minimal", "low", "medium", "high", "xhigh"],
    "gpt-5.2": ["low", "medium", "high", "xhigh"],
    "gpt-5.2-codex": ["low", "medium", "high", "xhigh"],
    "gpt-5.3-codex": ["low", "medium", "high", "xhigh"],
    "codex-mini-latest": ["low", "medium", "high", "xhigh"]
  };
  return map[normalized] ?? null;
}
function formatThreadConfig(thread) {
  return [
    `active=${thread.name}`,
    `cwd=${thread.cwd}`,
    `thread=${thread.threadId ?? "pending"}`,
    `model=${thread.model ?? "(default)"}`,
    `effort=${thread.reasoningEffort ?? "(default)"}`,
    `sandbox=${thread.sandboxMode}`,
    `thinking=${thread.thinkingEnabled ? "on" : "off"}`
  ].join(`
`);
}
function normalizeThreadRecord(name, raw) {
  const createdAt = typeof raw?.createdAt === "string" ? raw.createdAt : nowIso();
  return {
    name,
    cwd: typeof raw?.cwd === "string" && raw.cwd ? raw.cwd : process.cwd(),
    threadId: typeof raw?.threadId === "string" && raw.threadId ? raw.threadId : undefined,
    model: typeof raw?.model === "string" && raw.model ? raw.model : undefined,
    reasoningEffort: normalizeReasoningEffort(raw?.reasoningEffort),
    sandboxMode: normalizeSandboxMode(raw?.sandboxMode) ?? "danger-full-access",
    thinkingEnabled: raw?.thinkingEnabled === true,
    createdAt,
    updatedAt: typeof raw?.updatedAt === "string" ? raw.updatedAt : createdAt
  };
}
function normalizeSenderState(raw) {
  const threads = {};
  const rawThreads = raw?.threads ?? {};
  for (const [name, thread] of Object.entries(rawThreads)) {
    threads[name] = normalizeThreadRecord(name, thread);
  }
  if (!threads.main) {
    threads.main = normalizeThreadRecord("main", undefined);
  }
  const activeThreadName = typeof raw?.activeThreadName === "string" && raw.activeThreadName in threads ? raw.activeThreadName : "main";
  const pendingFinalReply = raw?.pendingFinalReply && typeof raw.pendingFinalReply.text === "string" && raw.pendingFinalReply.text.trim() ? {
    text: raw.pendingFinalReply.text,
    failedContextToken: typeof raw.pendingFinalReply.failedContextToken === "string" && raw.pendingFinalReply.failedContextToken.trim() ? raw.pendingFinalReply.failedContextToken : void 0,
    createdAt: typeof raw.pendingFinalReply.createdAt === "string" ? raw.pendingFinalReply.createdAt : nowIso(),
    updatedAt: typeof raw.pendingFinalReply.updatedAt === "string" ? raw.pendingFinalReply.updatedAt : nowIso()
  } : void 0;
  return {
    activeThreadName,
    threads,
    pendingFinalReply,
    updatedAt: typeof raw?.updatedAt === "string" ? raw.updatedAt : nowIso()
  };
}
function normalizeSessionStore(raw) {
  const senders = {};
  const rawSenders = raw?.senders ?? {};
  for (const [senderId, senderState] of Object.entries(rawSenders)) {
    senders[senderId] = normalizeSenderState(senderState);
  }
  return {
    version: 1,
    senders
  };
}
function normalizeReminderRecord(raw) {
  if (!raw || typeof raw.senderId !== "string" || !raw.senderId.trim()) {
    return null;
  }
  if (typeof raw.text !== "string" || !raw.text.trim()) {
    return null;
  }
  if (typeof raw.dueAt !== "string" || !raw.dueAt.trim()) {
    return null;
  }
  const dueAt = new Date(raw.dueAt);
  if (Number.isNaN(dueAt.getTime())) {
    return null;
  }
  const createdAt = typeof raw.createdAt === "string" ? raw.createdAt : nowIso();
  const updatedAt = typeof raw.updatedAt === "string" ? raw.updatedAt : createdAt;
  const status = raw.status === "sent" || raw.status === "cancelled" || raw.status === "failed" || raw.status === "pending" ? raw.status : "pending";
  return {
    id: typeof raw.id === "string" && raw.id.trim() ? raw.id : crypto.randomBytes(6).toString("hex"),
    senderId: raw.senderId,
    text: raw.text.trim(),
    dueAt: dueAt.toISOString(),
    contextToken: typeof raw.contextToken === "string" && raw.contextToken.trim() ? raw.contextToken : undefined,
    status,
    createdAt,
    updatedAt,
    sentAt: typeof raw.sentAt === "string" && raw.sentAt.trim() ? raw.sentAt : undefined,
    error: typeof raw.error === "string" && raw.error.trim() ? raw.error : undefined
  };
}
function normalizeReminderStore(raw) {
  const reminders = [];
  for (const item of raw?.reminders ?? []) {
    const normalized = normalizeReminderRecord(item);
    if (normalized) {
      reminders.push(normalized);
    }
  }
  reminders.sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  return {
    version: 1,
    reminders
  };
}
function loadAccountData() {
  const modern = readJsonFile(ACCOUNT_FILE);
  if (modern) {
    return modern;
  }
  return readJsonFile(LEGACY_ACCOUNT_FILE);
}
function saveAccountData(account) {
  writeJsonFile(ACCOUNT_FILE, account);
}
function loadSessionStore() {
  return normalizeSessionStore(readJsonFile(SESSIONS_FILE));
}
function saveSessionStore(store) {
  writeJsonFile(SESSIONS_FILE, store);
}
function loadReminderStore() {
  return normalizeReminderStore(readJsonFile(REMINDERS_FILE));
}
function saveReminderStore(store) {
  writeJsonFile(REMINDERS_FILE, store);
}
function createThreadRecord(name, cwd) {
  const timestamp = nowIso();
  return {
    name,
    cwd,
    model: undefined,
    reasoningEffort: undefined,
    sandboxMode: "danger-full-access",
    thinkingEnabled: false,
    createdAt: timestamp,
    updatedAt: timestamp
  };
}
function ensureSenderState(store, senderId) {
  let senderState = store.senders[senderId];
  if (!senderState) {
    senderState = normalizeSenderState({
      activeThreadName: "main",
      threads: {
        main: createThreadRecord("main", process.cwd())
      },
      updatedAt: nowIso()
    });
    store.senders[senderId] = senderState;
    return senderState;
  }
  senderState.threads = senderState.threads || {};
  for (const [name, thread] of Object.entries(senderState.threads)) {
    senderState.threads[name] = normalizeThreadRecord(name, thread);
  }
  if (!senderState.threads.main) {
    senderState.threads.main = createThreadRecord("main", process.cwd());
  }
  if (!(senderState.activeThreadName in senderState.threads)) {
    senderState.activeThreadName = Object.keys(senderState.threads)[0] || "main";
  }
  senderState.updatedAt = nowIso();
  return senderState;
}
function getActiveThread(senderState) {
  const thread = senderState.threads[senderState.activeThreadName] ?? senderState.threads.main ?? Object.values(senderState.threads)[0];
  if (!thread) {
    senderState.threads.main = createThreadRecord("main", process.cwd());
    senderState.activeThreadName = "main";
    return senderState.threads.main;
  }
  return thread;
}
function listThreads(senderState) {
  const entries = Object.entries(senderState.threads).sort((a, b) => {
    const left = a[1].updatedAt;
    const right = b[1].updatedAt;
    if (left === right) {
      return a[0].localeCompare(b[0]);
    }
    return right.localeCompare(left);
  });
  const lines = entries.map(([name, thread]) => {
    const marker = name === senderState.activeThreadName ? "*" : "-";
    const threadState = thread.threadId ? shortThreadId(thread.threadId) : "pending";
    return `${marker} ${name} | cwd=${thread.cwd} | thread=${threadState}`;
  });
  return lines.length ? lines.join(`
`) : "No threads yet.";
}
function makeUniqueThreadName(senderState, baseName) {
  const normalizedBase = baseName.trim() || "imported";
  if (!senderState.threads[normalizedBase]) {
    return normalizedBase;
  }
  let suffix = 2;
  while (senderState.threads[`${normalizedBase}-${suffix}`]) {
    suffix += 1;
  }
  return `${normalizedBase}-${suffix}`;
}
function createNewThread(senderState, name) {
  if (!name) {
    return "Usage: -new <name>";
  }
  if (senderState.threads[name]) {
    return `Thread "${name}" already exists. Use /switch ${name} instead.`;
  }
  senderState.threads[name] = createThreadRecord(name, getActiveThread(senderState).cwd);
  senderState.activeThreadName = name;
  senderState.updatedAt = nowIso();
  return `Created and switched to thread "${name}".`;
}
function resetActiveThread(senderState) {
  const thread = getActiveThread(senderState);
  thread.threadId = undefined;
  thread.updatedAt = nowIso();
  senderState.updatedAt = nowIso();
  return `Reset thread "${thread.name}". The next non-command message will start a fresh Codex thread.`;
}
function updateThreadCwd(senderState, cwdArg) {
  if (!cwdArg) {
    return "Usage: -cwd <path>";
  }
  const nextCwd = expandPath(cwdArg);
  if (!fs.existsSync(nextCwd) || !fs.statSync(nextCwd).isDirectory()) {
    return `Path does not exist or is not a directory: ${nextCwd}`;
  }
  const thread = getActiveThread(senderState);
  thread.cwd = nextCwd;
  thread.updatedAt = nowIso();
  senderState.updatedAt = nowIso();
  return `Updated cwd for thread "${thread.name}" to ${nextCwd}`;
}
function helpText() {
  return [
    "WeChat Codex quick guide:",
    "-h (help) - show this help",
    "-n <name> (new thread) - create a local thread and switch to it",
    "-th (threads) - list local threads managed by this WeChat controller",
    "-ct (codex threads) - list numbered Codex global threads as project | thread",
    "-sw <name|index|thread_id> (switch) - switch local thread by name, or attach a Codex global thread by index/id",
    "-w (where) - show active thread, cwd, model, effort, sandbox, and Codex thread id",
    "-i (info) - show active thread info, current runtime usage, quota, sandbox, and Codex thread metadata",
    "-cd <path> (change directory) - set the active thread cwd",
    "-m <model|default> (model) - set or clear the active thread default model",
    "-e <n|min|l|m|h|xh|default> (effort) - set or clear the active thread reasoning effort",
    "-sb <ro|ws|dfa> (sandbox) - set the active thread sandbox for future Codex runs",
    "-tg <on|off> (thinking) - turn reasoning summaries and progress updates to WeChat on or off for the active thread",
    "-cfg (config) - show the active thread execution config",
    "-rs (reset) - clear the Codex thread id for the active thread",
    "-rm <delay> <text> (remind) - schedule a WeChat reminder, e.g. -rm 5m \u559D\u6C34",
    "-rl (reminders) - list pending reminders for this WeChat sender",
    "-rc <index|id> (remind cancel) - cancel a pending reminder",
    "-cm <raw codex args> (codex command) - run raw Codex CLI arguments in the active cwd",
    "",
    "Examples:",
    "-ct",
    "-sw 13",
    "-i",
    "-m gpt-5.4",
    "-e xh",
    "-sb ws",
    "-tg on",
    "-cd ~/work/my-repo",
    "-rm 5m \u559D\u6C34",
    "-rl",
    "-cm review --uncommitted",
    "",
    "Risk:",
    "-cm runs raw Codex CLI arguments. Interactive or long-running commands may fail, timeout, or do something expensive. Use it carefully.",
    "Live approve/reject during a running Codex exec is not supported by this bridge. Use -sb to pre-set a safer sandbox instead.",
    "",
    "Any normal text message is sent to the active Codex thread using the current model/effort/sandbox settings.",
    "Incoming WeChat images are attached to Codex as --image inputs for that turn.",
    "If -tg is on, reasoning summaries and execution progress are forwarded to WeChat before the final answer.",
    "Process messages are sent only when Codex emits reasoning, command_execution, or intermediate agent_message events for that turn.",
    "Reminder delays default to minutes when you send a bare number, so '-rm 5 \u559D\u6C34' means 5 minutes.",
    "Messages starting with '/' are no longer intercepted by this controller and are passed through to Codex."
  ].join(`
`);
}
function loadCodexSessionIndex() {
  if (!fs.existsSync(CODEX_SESSION_INDEX_FILE)) {
    return [];
  }
  const raw = fs.readFileSync(CODEX_SESSION_INDEX_FILE, "utf-8");
  const sessions = [];
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed)
      continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (!parsed.id)
        continue;
      sessions.push({
        id: parsed.id,
        threadName: parsed.thread_name || "(unnamed thread)",
        updatedAt: parsed.updated_at || "(unknown time)"
      });
    } catch {}
  }
  sessions.sort((left, right) => right.updatedAt.localeCompare(left.updatedAt));
  const runtimeRows = loadCodexRuntimeRows(sessions.map((session) => session.id));
  return sessions.map((session) => {
    const runtimeRow = runtimeRows.get(session.id);
    const cwd = runtimeRow?.cwd?.trim() || void 0;
    return {
      ...session,
      projectName: formatProjectName(cwd),
      cwd
    };
  });
}
function listCodexThreads() {
  try {
    if (!fs.existsSync(CODEX_SESSION_INDEX_FILE)) {
      return `Codex global thread index not found: ${CODEX_SESSION_INDEX_FILE}`;
    }
    const sessions = loadCodexSessionIndex();
    if (!sessions.length) {
      return "No Codex global threads found in the local session index.";
    }
    return [
      `Codex global threads (${sessions.length}):`,
      ...sessions.map((session, index) => `${index + 1}. ${session.projectName ?? "(unknown project)"} | ${session.threadName}`)
    ].join(`
`);
  } catch (err) {
    return `Failed to read Codex global threads: ${String(err)}`;
  }
}
function attachCodexThreadToSender(senderState, selector) {
  const trimmed = selector.trim();
  if (!trimmed) {
    return "Usage: -switch <name|index|thread_id>";
  }
  const existingLocal = senderState.threads[trimmed];
  if (existingLocal) {
    senderState.activeThreadName = trimmed;
    senderState.updatedAt = nowIso();
    return `Switched to local thread "${trimmed}".`;
  }
  const sessions = loadCodexSessionIndex();
  if (!sessions.length) {
    return "No Codex global threads found in the local session index.";
  }
  let target;
  if (/^\d+$/.test(trimmed)) {
    const index = Number(trimmed);
    if (index >= 1 && index <= sessions.length) {
      target = sessions[index - 1];
    }
  }
  if (!target) {
    target = sessions.find((session) => session.id === trimmed);
  }
  if (!target) {
    return `Thread "${trimmed}" does not exist locally, and no Codex global thread matched that index/id.`;
  }
  const existingByThreadId = Object.values(senderState.threads).find((thread) => thread.threadId === target?.id);
  if (existingByThreadId) {
    existingByThreadId.updatedAt = nowIso();
    senderState.activeThreadName = existingByThreadId.name;
    senderState.updatedAt = nowIso();
    return `Switched to "${existingByThreadId.name}" using Codex thread ${target.id}.`;
  }
  const currentThread = getActiveThread(senderState);
  const nextName = makeUniqueThreadName(senderState, target.threadName);
  senderState.threads[nextName] = {
    name: nextName,
    cwd: currentThread.cwd,
    threadId: target.id,
    model: currentThread.model,
    reasoningEffort: currentThread.reasoningEffort,
    sandboxMode: currentThread.sandboxMode,
    thinkingEnabled: currentThread.thinkingEnabled,
    createdAt: nowIso(),
    updatedAt: nowIso()
  };
  senderState.activeThreadName = nextName;
  senderState.updatedAt = nowIso();
  return [
    `Attached Codex thread ${target.id} to local thread "${nextName}".`,
    `cwd remains ${currentThread.cwd}`
  ].join(`
`);
}
function setThreadModel(senderState, modelArg) {
  const thread = getActiveThread(senderState);
  const normalized = normalizeSmartQuotes(modelArg).trim();
  if (!normalized) {
    return "Usage: -m <model|default>";
  }
  if (["clear", "default", "unset"].includes(normalized.toLowerCase())) {
    thread.model = undefined;
    thread.updatedAt = nowIso();
    senderState.updatedAt = nowIso();
    return `Cleared model for thread "${thread.name}".`;
  }
  const allowedEfforts = getAllowedEffortsForModel(normalized);
  if (thread.reasoningEffort && allowedEfforts && !allowedEfforts.includes(thread.reasoningEffort)) {
    return [
      `Model ${normalized} does not support effort ${thread.reasoningEffort}.`,
      `Allowed efforts: ${allowedEfforts.join(", ")}`,
      "Change effort first with -e, or use -e default to clear it."
    ].join(`
`);
  }
  thread.model = normalized;
  thread.updatedAt = nowIso();
  senderState.updatedAt = nowIso();
  log(`[wechat-channel.ts][2026-03-23] Updated model for thread "${thread.name}" to ${normalized}`);
  if (allowedEfforts) {
    return [
      `Set model for thread "${thread.name}" to ${normalized}.`,
      `Allowed efforts: ${allowedEfforts.join(", ")}`
    ].join(`
`);
  }
  return [
    `Set model for thread "${thread.name}" to ${normalized}.`,
    "Compatibility note: this model is not in the local map; Codex will validate it at runtime."
  ].join(`
`);
}
function setThreadReasoningEffort(senderState, effortArg) {
  const thread = getActiveThread(senderState);
  const raw = normalizeSmartQuotes(effortArg).trim();
  if (!raw) {
    return "Usage: -e <n|min|l|m|h|xh|default>";
  }
  if (["clear", "default", "unset"].includes(raw.toLowerCase())) {
    thread.reasoningEffort = undefined;
    thread.updatedAt = nowIso();
    senderState.updatedAt = nowIso();
    return `Cleared reasoning effort for thread "${thread.name}".`;
  }
  const normalized = normalizeReasoningEffort(raw);
  if (!normalized) {
    return "Unknown effort. Use one of: n, min, l, m, h, xh, default";
  }
  const allowedEfforts = thread.model ? getAllowedEffortsForModel(thread.model) : null;
  if (thread.model && allowedEfforts && !allowedEfforts.includes(normalized)) {
    return [
      `Model ${thread.model} does not support effort ${normalized}.`,
      `Allowed efforts: ${allowedEfforts.join(", ")}`
    ].join(`
`);
  }
  thread.reasoningEffort = normalized;
  thread.updatedAt = nowIso();
  senderState.updatedAt = nowIso();
  log(`[wechat-channel.ts][2026-03-23] Updated reasoning effort for thread "${thread.name}" to ${normalized}`);
  if (thread.model && !allowedEfforts) {
    return [
      `Set reasoning effort for thread "${thread.name}" to ${normalized}.`,
      `Compatibility note: ${thread.model} is not in the local map; Codex will validate it at runtime.`
    ].join(`
`);
  }
  return `Set reasoning effort for thread "${thread.name}" to ${normalized}.`;
}
function setThreadSandboxMode(senderState, sandboxArg) {
  const thread = getActiveThread(senderState);
  const normalized = normalizeSandboxMode(normalizeSmartQuotes(sandboxArg).trim());
  if (!normalized) {
    return "Usage: -sb <ro|ws|dfa>";
  }
  thread.sandboxMode = normalized;
  thread.updatedAt = nowIso();
  senderState.updatedAt = nowIso();
  log(`[wechat-channel.ts][2026-03-23] Updated sandbox for thread "${thread.name}" to ${normalized}`);
  return [
    `Set sandbox for thread "${thread.name}" to ${normalized}.`,
    "This affects future Codex runs from WeChat."
  ].join(`
`);
}
function setThreadThinkingMode(senderState, toggleArg) {
  const thread = getActiveThread(senderState);
  const normalized = normalizeBooleanSwitch(toggleArg);
  if (normalized === undefined) {
    return "Usage: -tg <on|off>";
  }
  thread.thinkingEnabled = normalized;
  thread.updatedAt = nowIso();
  senderState.updatedAt = nowIso();
  log(`[wechat-channel.ts][2026-03-23] Updated thinking/progress forwarding for thread "${thread.name}" to ${normalized ? "on" : "off"}`);
  return [
    `Set thinking/progress updates for thread "${thread.name}" to ${normalized ? "on" : "off"}.`,
    normalized ? "Reasoning summaries and execution progress will be forwarded to WeChat before the final answer." : "Only the final answer will be sent to WeChat."
  ].join(`
`);
}
function escapeSqlValue(input) {
  return input.replace(/'/g, "''");
}
function loadCodexRuntimeRow(threadId) {
  if (!fs.existsSync(CODEX_STATE_DB_FILE)) {
    return { error: `Codex state DB not found: ${CODEX_STATE_DB_FILE}` };
  }
  const sql = [
    "select",
    "  id, title, cwd, tokens_used, model, reasoning_effort,",
    "  approval_mode, sandbox_policy, updated_at, cli_version, rollout_path",
    "from threads",
    `where id = '${escapeSqlValue(threadId)}'`,
    "limit 1;"
  ].join(" ");
  const result = spawnSync("sqlite3", ["-json", CODEX_STATE_DB_FILE, sql], {
    encoding: "utf-8"
  });
  if (result.error) {
    return { error: `Failed to execute sqlite3: ${result.error.message}` };
  }
  if (result.status !== 0) {
    return { error: (result.stderr || "sqlite3 failed").trim() };
  }
  try {
    const parsed = JSON.parse(result.stdout || "[]");
    if (!parsed.length) {
      return {};
    }
    return { row: parsed[0] };
  } catch (err) {
    return { error: `Failed to parse sqlite3 JSON: ${String(err)}` };
  }
}
function loadCodexRuntimeRows(threadIds) {
  const rows = /* @__PURE__ */ new Map();
  const uniqueIds = [...new Set(threadIds.filter((threadId) => threadId.trim()))];
  if (!uniqueIds.length || !fs.existsSync(CODEX_STATE_DB_FILE)) {
    return rows;
  }
  const sql = [
    "select",
    "  id, title, cwd, tokens_used, model, reasoning_effort,",
    "  approval_mode, sandbox_policy, updated_at, cli_version, rollout_path",
    "from threads",
    `where id in (${uniqueIds.map((threadId) => `'${escapeSqlValue(threadId)}'`).join(", ")})`,
    ";"
  ].join(" ");
  const result = spawnSync("sqlite3", ["-json", CODEX_STATE_DB_FILE, sql], {
    encoding: "utf-8"
  });
  if (result.error || result.status !== 0) {
    return rows;
  }
  try {
    const parsed = JSON.parse(result.stdout || "[]");
    for (const row of parsed) {
      if (row.id) {
        rows.set(row.id, row);
      }
    }
  } catch {}
  return rows;
}
function formatProjectName(cwd) {
  if (!cwd?.trim()) {
    return "(unknown project)";
  }
  const normalized = cwd.trim().replace(/[\\/]+$/, "");
  const base = path.basename(normalized);
  return base || normalized;
}
function readLatestTokenSnapshot(rolloutPath) {
  if (!rolloutPath || !fs.existsSync(rolloutPath)) {
    return;
  }
  let text = "";
  const tailed = spawnSync("tail", ["-n", "400", rolloutPath], {
    encoding: "utf-8"
  });
  if (!tailed.error && tailed.status === 0 && tailed.stdout) {
    text = tailed.stdout;
  } else {
    text = fs.readFileSync(rolloutPath, "utf-8");
  }
  const lines = text.split(/\r?\n/).reverse();
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed)
      continue;
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed.type !== "event_msg" || parsed.payload?.type !== "token_count") {
        continue;
      }
      return {
        totalTokens: parsed.payload.info?.total_token_usage?.total_tokens,
        lastTurnTokens: parsed.payload.info?.last_token_usage?.total_tokens,
        contextWindow: parsed.payload.info?.model_context_window,
        primaryUsedPercent: parsed.payload.rate_limits?.primary?.used_percent,
        primaryResetAt: formatUnixTimestamp(parsed.payload.rate_limits?.primary?.resets_at),
        secondaryUsedPercent: parsed.payload.rate_limits?.secondary?.used_percent,
        secondaryResetAt: formatUnixTimestamp(parsed.payload.rate_limits?.secondary?.resets_at),
        creditsSummary: summarizeCredits(parsed.payload.rate_limits?.credits),
        planType: parsed.payload.rate_limits?.plan_type ?? undefined
      };
    } catch {}
  }
  return;
}
function buildThreadInfo(senderState) {
  const thread = getActiveThread(senderState);
  const lines = [
    `active=${thread.name}`,
    `cwd=${thread.cwd}`,
    `thread=${thread.threadId ?? "pending"}`,
    `next_model=${thread.model ?? "(default)"}`,
    `next_effort=${thread.reasoningEffort ?? "(default)"}`,
    `next_sandbox=${thread.sandboxMode}`,
    `thinking=${thread.thinkingEnabled ? "on" : "off"}`
  ];
  if (!thread.threadId) {
    lines.push("usage=unavailable until this thread has run Codex once");
    lines.push("quota=unavailable until this thread has a local rollout log");
    lines.push("approval_note=live approve/reject during a running Codex exec is not supported by this bridge");
    return lines.join(`
`);
  }
  const runtime = loadCodexRuntimeRow(thread.threadId);
  if (runtime.error) {
    lines.push(`runtime_error=${runtime.error}`);
    lines.push("approval_note=live approve/reject during a running Codex exec is not supported by this bridge");
    return lines.join(`
`);
  }
  if (!runtime.row) {
    lines.push("runtime_status=thread id not found in ~/.codex/state_5.sqlite");
    lines.push("approval_note=live approve/reject during a running Codex exec is not supported by this bridge");
    return lines.join(`
`);
  }
  const snapshot = readLatestTokenSnapshot(runtime.row.rollout_path ?? "");
  lines.push(`title=${runtime.row.title || "(unknown)"}`);
  lines.push(`last_model=${runtime.row.model || "(unknown)"}`);
  lines.push(`last_effort=${runtime.row.reasoning_effort || "(unknown)"}`);
  lines.push(`last_approval=${runtime.row.approval_mode || "(unknown)"}`);
  lines.push(`last_sandbox=${parseSandboxPolicy(runtime.row.sandbox_policy)}`);
  lines.push(`tokens_used=${runtime.row.tokens_used}`);
  lines.push(`updated=${formatUnixTimestamp(runtime.row.updated_at) ?? "(unknown)"}`);
  lines.push(`cli=${runtime.row.cli_version || "(unknown)"}`);
  if (snapshot) {
    lines.push(`last_turn_tokens=${snapshot.lastTurnTokens ?? "(unknown)"}`);
    lines.push(`total_tokens=${snapshot.totalTokens ?? runtime.row.tokens_used}`);
    lines.push(`context_window=${snapshot.contextWindow ?? "(unknown)"}`);
    if (snapshot.primaryUsedPercent !== undefined) {
      lines.push(`quota_5h=${snapshot.primaryUsedPercent}% reset=${snapshot.primaryResetAt ?? "(unknown)"}`);
    }
    if (snapshot.secondaryUsedPercent !== undefined) {
      lines.push(`quota_7d=${snapshot.secondaryUsedPercent}% reset=${snapshot.secondaryResetAt ?? "(unknown)"}`);
    }
    if (snapshot.creditsSummary || snapshot.planType) {
      lines.push(`credits=${snapshot.creditsSummary ?? "(unknown)"} plan=${snapshot.planType ?? "(unknown)"}`);
    }
  } else {
    lines.push("quota=No recent token_count event found in the local rollout log");
  }
  lines.push("approval_note=live approve/reject during a running Codex exec is not supported by this bridge; use -sb to pre-set the sandbox");
  return lines.join(`
`);
}
function normalizeBooleanSwitch(input) {
  const normalized = normalizeSmartQuotes(input).trim().toLowerCase();
  switch (normalized) {
    case "on":
    case "1":
    case "true":
    case "yes":
    case "enable":
    case "enabled":
      return true;
    case "off":
    case "0":
    case "false":
    case "no":
    case "disable":
    case "disabled":
      return false;
    default:
      return;
  }
}
function formatThinkingSummary(text, startedAtMs) {
  const normalized = text.trim();
  const maxLength = 1200;
  const body = normalized.length > maxLength ? `${normalized.slice(0, maxLength)}
...(truncated)` : normalized;
  return `🧠思考摘要 (已运行 ${formatElapsedClock(startedAtMs)}):
${body}`;
}
function truncateWechatText(text, maxLength = 1200) {
  const normalized = text.trim();
  if (!normalized)
    return normalized;
  return normalized.length > maxLength ? `${normalized.slice(0, maxLength)}\n...(truncated)` : normalized;
}
function simplifyWechatTextForRetry(text) {
  let simplified = text;
  simplified = simplified.replace(/```([\s\S]*?)```/g, "$1");
  simplified = simplified.replace(/`([^`]+)`/g, "$1");
  simplified = simplified.replace(/\*\*([^*]+)\*\*/g, "$1");
  simplified = simplified.replace(/__([^_]+)__/g, "$1");
  simplified = simplified.replace(/\[([^\]]+)\]\(([^)]+)\)/g, "$1: $2");
  simplified = simplified.replace(/[ \t]+\n/g, "\n");
  simplified = simplified.replace(/\n{3,}/g, "\n\n");
  return truncateWechatText(simplified, 1200);
}
function formatProgressMessage(text, startedAtMs) {
  return `🧠执行进度 (已运行 ${formatElapsedClock(startedAtMs)}):\n${truncateWechatText(text)}`;
}
function formatCommandStarted(command, startedAtMs) {
  return `🧠执行命令 (已运行 ${formatElapsedClock(startedAtMs)}):
${truncateWechatText(command, 600)}`;
}
function formatElapsedClock(startedAtMs) {
  const elapsedSeconds = Math.max(0, Math.floor((Date.now() - startedAtMs) / 1e3));
  const minutes = Math.floor(elapsedSeconds / 60);
  const seconds = elapsedSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}
function formatIdleHeartbeat(startedAtMs) {
  return `🧠仍在处理中... 已运行 ${formatElapsedClock(startedAtMs)}`;
}
function formatProgressCollapsed(startedAtMs) {
  return `🧠后续进度已折叠 (已运行 ${formatElapsedClock(startedAtMs)}):\n为避免微信推送失败，后续中间消息已省略，等待最终结果。`;
}
async function runRawCodexCommand(params) {
  let parsedArgs;
  try {
    parsedArgs = splitCliArgs(params.rawArgs);
  } catch (err) {
    return `Invalid -cm command: ${String(err)}`;
  }
  if (!parsedArgs.length) {
    return [
      "Usage: -cm <raw codex args>",
      "Risk: -cm runs raw Codex CLI arguments in the active cwd. Interactive or long-running commands may fail or timeout."
    ].join(`
`);
  }
  log(`[wechat-channel.ts][2026-03-23] Running raw Codex command for ${params.senderId}: codex ${parsedArgs.join(" ")}`);
  return await new Promise((resolve, reject) => {
    const child = spawn("codex", parsedArgs, {
      cwd: params.cwd,
      env: {
        ...process.env,
        NO_COLOR: "1",
        CLICOLOR: "0"
      },
      stdio: ["ignore", "pipe", "pipe"]
    });
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      child.kill("SIGTERM");
    }, 45000);
    child.stdout.on("data", (chunk) => {
      stdout += chunk.toString("utf-8");
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf-8");
    });
    child.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      const cleanedStdout = stripAnsi(stdout).trim();
      const cleanedStderr = stripAnsi(stderr).trim();
      const sections = [
        "Risk: -cm runs raw Codex CLI arguments. Interactive, long-running, or side-effecting commands may behave differently from the Codex app/CLI TUI.",
        `cwd=${params.cwd}`,
        `command=codex ${parsedArgs.join(" ")}`,
        timedOut ? "status=timed out after 45s" : `status=exit ${code ?? "unknown"}`
      ];
      if (cleanedStdout) {
        sections.push("stdout:");
        sections.push(cleanedStdout);
      }
      if (cleanedStderr) {
        sections.push("stderr:");
        sections.push(cleanedStderr);
      }
      if (!cleanedStdout && !cleanedStderr) {
        sections.push("No output.");
      }
      resolve(sections.join(`
`));
    });
  });
}
function buildWechatCdnDownloadUrl(encryptedQueryParam) {
  return `${WECHAT_CDN_BASE_URL}/download?encrypted_query_param=${encodeURIComponent(encryptedQueryParam)}`;
}
function parseWechatAesKey(aesKey) {
  const decoded = Buffer.from(aesKey, "base64");
  if (decoded.length === 16) {
    return decoded;
  }
  const decodedText = decoded.toString("utf-8");
  if (/^[0-9a-fA-F]{32}$/.test(decodedText)) {
    return Buffer.from(decodedText, "hex");
  }
  throw new Error("Unsupported WeChat CDN AES key encoding.");
}
function decryptWechatAesEcb(ciphertext, key) {
  const decipher = crypto.createDecipheriv("aes-128-ecb", key, null);
  decipher.setAutoPadding(true);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}
function detectImageExtension(data) {
  if (data.length >= 8 && data[0] === 137 && data[1] === 80 && data[2] === 78 && data[3] === 71 && data[4] === 13 && data[5] === 10 && data[6] === 26 && data[7] === 10) {
    return ".png";
  }
  if (data.length >= 3 && data[0] === 255 && data[1] === 216 && data[2] === 255) {
    return ".jpg";
  }
  if (data.length >= 12 && data.subarray(0, 4).toString("ascii") === "RIFF" && data.subarray(8, 12).toString("ascii") === "WEBP") {
    return ".webp";
  }
  if (data.length >= 6 && (data.subarray(0, 6).toString("ascii") === "GIF87a" || data.subarray(0, 6).toString("ascii") === "GIF89a")) {
    return ".gif";
  }
  return ".img";
}
async function downloadWechatImageItem(item) {
  const media = item.image_item?.media ?? item.image_item?.thumb_media;
  const encryptQueryParam = media?.encrypt_query_param;
  const aesKey = media?.aes_key;
  if (!encryptQueryParam || !aesKey) {
    throw new Error("WeChat image payload missing CDN download metadata.");
  }
  const resp = await fetch(buildWechatCdnDownloadUrl(encryptQueryParam));
  if (!resp.ok) {
    throw new Error(`WeChat CDN image download failed: HTTP ${resp.status}`);
  }
  const ciphertext = Buffer.from(await resp.arrayBuffer());
  const plaintext = decryptWechatAesEcb(ciphertext, parseWechatAesKey(aesKey));
  ensureIncomingMediaDir();
  const ext = detectImageExtension(plaintext);
  const filePath = path.join(INCOMING_MEDIA_DIR, `${Date.now()}-${crypto.randomBytes(6).toString("hex")}${ext}`);
  fs.writeFileSync(filePath, plaintext);
  return filePath;
}
function cleanupTemporaryFiles(filePaths) {
  for (const filePath of filePaths) {
    try {
      fs.unlinkSync(filePath);
    } catch {}
  }
}
async function extractIncomingContent(msg) {
  const textParts = [];
  const imagePaths = [];
  if (!msg.item_list?.length) {
    return { text: "", imagePaths };
  }
  for (const item of msg.item_list) {
    if (item.type === MSG_ITEM_TEXT && item.text_item?.text) {
      const text = item.text_item.text;
      const ref = item.ref_msg;
      if (!ref || !ref.title) {
        textParts.push(text);
      } else {
        textParts.push(`[\u5F15\u7528: ${ref.title}]
${text}`);
      }
      continue;
    }
    if (item.type === MSG_ITEM_VOICE && item.voice_item?.text) {
      textParts.push(item.voice_item.text);
      continue;
    }
    if (item.type === MSG_ITEM_IMAGE) {
      if (imagePaths.length >= MAX_INCOMING_IMAGES) {
        throw new Error(`Too many images in one message. Max supported: ${MAX_INCOMING_IMAGES}.`);
      }
      imagePaths.push(await downloadWechatImageItem(item));
    }
  }
  return {
    text: textParts.join(`
`).trim(),
    imagePaths
  };
}
function randomWechatUin() {
  const uint32 = crypto.randomBytes(4).readUInt32BE(0);
  return Buffer.from(String(uint32), "utf-8").toString("base64");
}
function buildHeaders(token, body) {
  const headers = {
    "Content-Type": "application/json",
    AuthorizationType: "ilink_bot_token",
    "X-WECHAT-UIN": randomWechatUin()
  };
  if (body) {
    headers["Content-Length"] = String(Buffer.byteLength(body, "utf-8"));
  }
  if (token?.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  return headers;
}
async function apiFetch(params) {
  const base = params.baseUrl.endsWith("/") ? params.baseUrl : `${params.baseUrl}/`;
  const url = new URL(params.endpoint, base).toString();
  const headers = buildHeaders(params.token, params.body);
  const controller = new AbortController;
  const timer = setTimeout(() => controller.abort(), params.timeoutMs);
  try {
    const res = await fetch(url, {
      method: "POST",
      headers,
      body: params.body,
      signal: controller.signal
    });
    clearTimeout(timer);
    const text = await res.text();
    if (!res.ok)
      throw new Error(`HTTP ${res.status}: ${text}`);
    return text;
  } catch (err) {
    clearTimeout(timer);
    throw err;
  }
}
async function fetchQRCode(baseUrl) {
  const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  const url = new URL(`ilink/bot/get_bot_qrcode?bot_type=${encodeURIComponent(BOT_TYPE)}`, base);
  const res = await fetch(url.toString());
  if (!res.ok)
    throw new Error(`QR fetch failed: ${res.status}`);
  return await res.json();
}
async function pollQRStatus(baseUrl, qrcode) {
  const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  const url = new URL(`ilink/bot/get_qrcode_status?qrcode=${encodeURIComponent(qrcode)}`, base);
  const controller = new AbortController;
  const timer = setTimeout(() => controller.abort(), 35000);
  try {
    const res = await fetch(url.toString(), {
      headers: { "iLink-App-ClientVersion": "1" },
      signal: controller.signal
    });
    clearTimeout(timer);
    if (!res.ok)
      throw new Error(`QR status failed: ${res.status}`);
    return await res.json();
  } catch (err) {
    clearTimeout(timer);
    if (err instanceof Error && err.name === "AbortError") {
      return { status: "wait" };
    }
    throw err;
  }
}
async function doQRLogin(baseUrl) {
  log("Fetching WeChat login QR code...");
  const qrResp = await fetchQRCode(baseUrl);
  try {
    const qrterm = await import("qrcode-terminal");
    await new Promise((resolve) => {
      qrterm.default.generate(qrResp.qrcode_img_content, { small: true }, (qr) => {
        process.stderr.write(qr + `
`);
        resolve();
      });
    });
  } catch {
    log(`QR link: ${qrResp.qrcode_img_content}`);
  }
  log("Waiting for scan...");
  const deadline = Date.now() + 480000;
  let scannedPrinted = false;
  while (Date.now() < deadline) {
    const status = await pollQRStatus(baseUrl, qrResp.qrcode);
    switch (status.status) {
      case "wait":
        break;
      case "scaned":
        if (!scannedPrinted) {
          log("Scanned. Confirm in WeChat...");
          scannedPrinted = true;
        }
        break;
      case "expired":
        logError("QR code expired. Restart setup.");
        return null;
      case "confirmed": {
        if (!status.ilink_bot_id || !status.bot_token) {
          logError("Login confirmed but bot token was missing.");
          return null;
        }
        const account = {
          token: status.bot_token,
          baseUrl: status.baseurl || baseUrl,
          accountId: status.ilink_bot_id,
          userId: status.ilink_user_id,
          savedAt: nowIso()
        };
        saveAccountData(account);
        log("WeChat connected.");
        return account;
      }
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  logError("Login timed out.");
  return null;
}
async function runCodexPrompt(params) {
  const execArgs = ["exec", "-s", params.sandboxMode, "-C", params.cwd];
  const promptArgs = ["--json"];
  if (params.model) {
    promptArgs.push("-m", params.model);
  }
  if (params.reasoningEffort) {
    promptArgs.push("-c", `model_reasoning_effort="${params.reasoningEffort}"`);
  }
  if (params.threadId) {
    for (const imagePath of params.imagePaths ?? []) {
      promptArgs.push("--image", imagePath);
    }
  } else {
    for (const imagePath of params.imagePaths ?? []) {
      execArgs.push("--image", imagePath);
    }
  }
  const args = params.threadId ? [...execArgs, "resume", ...promptArgs, params.threadId, params.prompt] : [...execArgs, ...promptArgs, params.prompt];
  return await new Promise((resolve, reject) => {
    const child = spawn("codex", args, {
      cwd: params.cwd,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"]
    });
    let startedThreadId;
    let replyText = "";
    let rejected = false;
    let stderr = "";
    let progressDispatch = Promise.resolve();
    let stdoutDispatch = Promise.resolve();
    const seenReasoningSummaries = new Set;
    let pendingAgentProgressMessage;
    let idleHeartbeatTimer;
    let forwardedProgressMessages = 0;
    let progressCollapsed = false;
    const clearIdleHeartbeat = () => {
      if (idleHeartbeatTimer) {
        clearTimeout(idleHeartbeatTimer);
        idleHeartbeatTimer = undefined;
      }
    };
    const scheduleIdleHeartbeat = () => {
      if (!params.onProgressMessage) {
        return;
      }
      clearIdleHeartbeat();
      idleHeartbeatTimer = setTimeout(() => {
        queueProgressMessage(formatIdleHeartbeat(params.requestStartedAtMs));
        scheduleIdleHeartbeat();
      }, IDLE_PROGRESS_HEARTBEAT_MS);
    };
    const queueProgressMessage = (message) => {
      if (!params.onProgressMessage || !message.trim() || progressCollapsed) {
        return;
      }
      let outboundMessage = message.trim();
      let shouldScheduleHeartbeat = true;
      if (forwardedProgressMessages >= MAX_PROGRESS_MESSAGES_PER_TURN - 1) {
        outboundMessage = formatProgressCollapsed(params.requestStartedAtMs);
        progressCollapsed = true;
        shouldScheduleHeartbeat = false;
        clearIdleHeartbeat();
        log(`[wechat-channel.ts][2026-03-23] Collapsing further progress updates for ${params.senderId} after ${forwardedProgressMessages} messages to stay within the observed WeChat push limit.`);
      }
      if (shouldScheduleHeartbeat) {
        scheduleIdleHeartbeat();
      }
      forwardedProgressMessages += 1;
      progressDispatch = progressDispatch.then(() => params.onProgressMessage?.(outboundMessage)).catch((err) => {
        logError(`[wechat-channel.ts][2026-03-23] Failed to forward progress update for ${params.senderId}: ${String(err)}`);
      });
    };
    scheduleIdleHeartbeat();
    const stdoutRl = readline.createInterface({
      input: child.stdout,
      crlfDelay: Infinity
    });
    const stdoutClosed = new Promise((resolveStdoutClose) => {
      stdoutRl.once("close", () => resolveStdoutClose());
    });
    stdoutRl.on("line", (line) => {
      if (!line.trim())
        return;
      stdoutDispatch = stdoutDispatch.then(() => {
        try {
          const event = JSON.parse(line);
          if (event.type === "thread.started" && typeof event.thread_id === "string") {
            startedThreadId = event.thread_id;
          }
          if (event.type === "item.started" && event.item?.type === "command_execution" && typeof event.item.command === "string") {
            queueProgressMessage(formatCommandStarted(event.item.command, params.requestStartedAtMs));
          }
          if (event.type === "item.completed" && event.item?.type === "reasoning" && typeof event.item.text === "string") {
            const summary = event.item.text.trim();
            if (summary && !seenReasoningSummaries.has(summary)) {
              seenReasoningSummaries.add(summary);
              queueProgressMessage(formatThinkingSummary(summary, params.requestStartedAtMs));
            }
          }
          if (event.item && typeof event.item.text === "string" && (event.item.type === "agent_message" || event.item.type?.endsWith("_message") === true)) {
            const nextText = event.item.text.trim();
            if (pendingAgentProgressMessage && pendingAgentProgressMessage !== nextText) {
              queueProgressMessage(
                formatProgressMessage(pendingAgentProgressMessage, params.requestStartedAtMs)
              );
            }
            pendingAgentProgressMessage = nextText;
            replyText = event.item.text;
          }
        } catch {
          log(`[codex:${params.senderId}] ${line}`);
        }
      }).catch((err) => {
        logError(`[wechat-channel.ts][2026-03-23] Failed to process stdout event for ${params.senderId}: ${String(err)}`);
      });
    });
    const stderrRl = readline.createInterface({
      input: child.stderr,
      crlfDelay: Infinity
    });
    const stderrClosed = new Promise((resolveStderrClose) => {
      stderrRl.once("close", () => resolveStderrClose());
    });
    stderrRl.on("line", (line) => {
      if (line.trim()) {
        stderr += `${line}
`;
        log(`[codex:${params.senderId}] ${line}`);
      }
    });
    child.on("error", (err) => {
      clearIdleHeartbeat();
      rejected = true;
      if ("code" in err && err.code === "ENOENT") {
        reject(new Error(`Failed to launch Codex. cwd=${params.cwd}. Ensure this working directory exists and the 'codex' command is available in PATH for the running controller process.`));
        return;
      }
      reject(err);
    });
    child.on("close", (code) => {
      clearIdleHeartbeat();
      Promise.allSettled([stdoutClosed, stderrClosed, stdoutDispatch, progressDispatch]).then(() => {
        if (rejected) {
          return;
        }
        if (code !== 0) {
          reject(new Error(buildCodexFailureMessage({
            code,
            stderr,
            threadId: params.threadId ?? startedThreadId
          })));
          return;
        }
        if (!replyText.trim()) {
          reject(new Error("codex completed without an agent reply"));
          return;
        }
        resolve({
          threadId: startedThreadId,
          replyText
        });
      });
    });
  });
}

class SerialQueue {
  tail = Promise.resolve();
  enqueue(task) {
    const run = this.tail.then(task, task);
    this.tail = run.then(() => {
      return;
    }, () => {
      return;
    });
    return run;
  }
}
var senderQueues = new Map;
var contextTokenCache = new Map;
var sessionStore = loadSessionStore();
var reminderStore = loadReminderStore();
var reminderTimers = new Map;
function queueFor(senderId) {
  let queue = senderQueues.get(senderId);
  if (!queue) {
    queue = new SerialQueue;
    senderQueues.set(senderId, queue);
  }
  return queue;
}
function cacheContextToken(senderId, token) {
  contextTokenCache.set(senderId, token);
  let changed = false;
  for (const reminder of reminderStore.reminders) {
    if (reminder.senderId !== senderId || reminder.status !== "pending") {
      continue;
    }
    if (reminder.contextToken === token) {
      continue;
    }
    reminder.contextToken = token;
    reminder.updatedAt = nowIso();
    changed = true;
  }
  if (changed) {
    saveReminderStore(reminderStore);
  }
}
function getCachedContextToken(senderId) {
  return contextTokenCache.get(senderId);
}
function storePendingFinalReply(senderId, text2, failedContextToken) {
  const senderState = ensureSenderState(sessionStore, senderId);
  senderState.pendingFinalReply = {
    text: text2,
    failedContextToken: failedContextToken?.trim() || void 0,
    createdAt: senderState.pendingFinalReply?.createdAt ?? nowIso(),
    updatedAt: nowIso()
  };
  senderState.updatedAt = nowIso();
  saveSessionStore(sessionStore);
}
function clearPendingFinalReply(senderId) {
  const senderState = sessionStore.senders[senderId];
  if (!senderState?.pendingFinalReply) {
    return;
  }
  delete senderState.pendingFinalReply;
  senderState.updatedAt = nowIso();
  saveSessionStore(sessionStore);
}
function formatDeferredReply(text2) {
  return `补发上一条未送达回复:
${truncateWechatText(text2, 1600)}`;
}
async function flushPendingFinalReply(account, senderId, contextToken) {
  const senderState = sessionStore.senders[senderId];
  const pending = senderState?.pendingFinalReply;
  if (!pending?.text?.trim() || !contextToken.trim()) {
    return;
  }
  if (pending.failedContextToken && pending.failedContextToken === contextToken) {
    return;
  }
  const message = formatDeferredReply(pending.text);
  log(`[wechat-channel.ts][2026-03-23] Attempting deferred final reply delivery for ${senderId}`);
  try {
    await sendTextMessage(account.baseUrl, account.token, senderId, message, contextToken);
    clearPendingFinalReply(senderId);
    log(`[wechat-channel.ts][2026-03-23] Delivered deferred final reply to ${senderId}`);
  } catch (error) {
    if (isRetMinusTwoSendError(error)) {
      logError(`[wechat-channel.ts][2026-03-23] Deferred final reply for ${senderId} still hit sendmessage ret=-2; keeping it queued.`);
      return;
    }
    throw error;
  }
}
function ensureRunnableThreadCwd(thread, senderId) {
  const configuredCwd = thread.cwd?.trim() ? thread.cwd : process.cwd();
  if (fs.existsSync(configuredCwd)) {
    return configuredCwd;
  }
  const fallbackCwd = process.cwd();
  log(`[wechat-channel.ts][2026-03-23] Repaired missing cwd for ${senderId}: ${configuredCwd} -> ${fallbackCwd}`);
  thread.cwd = fallbackCwd;
  thread.updatedAt = nowIso();
  return fallbackCwd;
}
function formatReminderTimestamp(iso) {
  return formatLocalTimestamp(iso) ?? iso;
}
function parseReminderDuration(input) {
  const normalized = normalizeSmartQuotes(input).trim().toLowerCase().replace(/\u540E$/g, "").replace(/\u4E2A/g, "").replace(/\u5206\u949F/g, "m").replace(/\u5206\u79CD/g, "m").replace(/\u5206/g, "m").replace(/\u5C0F\u65F6/g, "h").replace(/\u65F6/g, "h").replace(/\u79D2\u949F/g, "s").replace(/\u79D2/g, "s").replace(/\u5929/g, "d").replace(/mins?/g, "m").replace(/minutes?/g, "m").replace(/hrs?/g, "h").replace(/hours?/g, "h").replace(/secs?/g, "s").replace(/seconds?/g, "s").replace(/days?/g, "d").replace(/\s+/g, "");
  if (!normalized) {
    return;
  }
  if (/^\d+$/.test(normalized)) {
    return Number(normalized) * 60000;
  }
  const unitToMs = {
    s: 1000,
    m: 60000,
    h: 3600000,
    d: 86400000
  };
  const pattern = /(\d+)(s|m|h|d)/g;
  let total = 0;
  let consumed = "";
  for (const match of normalized.matchAll(pattern)) {
    const value = Number(match[1]);
    const unit = match[2];
    total += value * unitToMs[unit];
    consumed += match[0];
  }
  if (!total || consumed !== normalized) {
    return;
  }
  return total;
}
function formatReminderDelay(ms) {
  const totalSeconds = Math.max(1, Math.round(ms / 1000));
  const days = Math.floor(totalSeconds / 86400);
  const hours = Math.floor(totalSeconds % 86400 / 3600);
  const minutes = Math.floor(totalSeconds % 3600 / 60);
  const seconds = totalSeconds % 60;
  const parts = [];
  if (days)
    parts.push(`${days}d`);
  if (hours)
    parts.push(`${hours}h`);
  if (minutes)
    parts.push(`${minutes}m`);
  if (seconds && !days)
    parts.push(`${seconds}s`);
  return parts.join(" ");
}
function listReminders(senderId) {
  const reminders = reminderStore.reminders.filter((item) => item.senderId === senderId && item.status === "pending").sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  if (!reminders.length) {
    return "No pending reminders.";
  }
  return reminders.map((item, index) => {
    const remainingMs = Math.max(0, new Date(item.dueAt).getTime() - Date.now());
    return `${index + 1}. id=${item.id.slice(0, 8)} due=${formatReminderTimestamp(item.dueAt)} in=${formatReminderDelay(remainingMs)} text=${item.text}`;
  }).join(`
`);
}
function findPendingReminder(senderId, query) {
  const pending = reminderStore.reminders.filter((item) => item.senderId === senderId && item.status === "pending").sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  if (!query.trim()) {
    return;
  }
  if (/^\d+$/.test(query.trim())) {
    const index = Number(query.trim()) - 1;
    return pending[index];
  }
  const normalized = query.trim().toLowerCase();
  return pending.find((item) => item.id.toLowerCase() === normalized || item.id.slice(0, 8).toLowerCase() === normalized);
}
function cancelReminder(senderId, query) {
  if (!query.trim()) {
    return "Usage: -rc <index|id>";
  }
  const reminder = findPendingReminder(senderId, query);
  if (!reminder) {
    return `Reminder not found: ${query}`;
  }
  const timer = reminderTimers.get(reminder.id);
  if (timer) {
    clearTimeout(timer);
    reminderTimers.delete(reminder.id);
  }
  reminder.status = "cancelled";
  reminder.updatedAt = nowIso();
  saveReminderStore(reminderStore);
  return `Cancelled reminder ${reminder.id.slice(0, 8)} scheduled for ${formatReminderTimestamp(reminder.dueAt)}.`;
}
async function fireReminder(account, reminderId) {
  reminderTimers.delete(reminderId);
  const reminder = reminderStore.reminders.find((item) => item.id === reminderId);
  if (!reminder || reminder.status !== "pending") {
    return;
  }
  const delayMs = new Date(reminder.dueAt).getTime() - Date.now();
  if (delayMs > 0) {
    scheduleReminder(account, reminder);
    return;
  }
  const contextToken = getCachedContextToken(reminder.senderId) || reminder.contextToken;
  if (!contextToken) {
    reminder.status = "failed";
    reminder.error = "missing context token";
    reminder.updatedAt = nowIso();
    saveReminderStore(reminderStore);
    logError(`Reminder ${reminder.id} could not be sent: missing context token for ${reminder.senderId}`);
    return;
  }
  const body = [
    "\u63D0\u9192",
    reminder.text,
    `\u65F6\u95F4: ${formatReminderTimestamp(reminder.dueAt)}`
  ].join(`
`);
  try {
    await sendTextMessage(account.baseUrl, account.token, reminder.senderId, body, contextToken);
    reminder.status = "sent";
    reminder.sentAt = nowIso();
    reminder.error = undefined;
    reminder.updatedAt = nowIso();
    saveReminderStore(reminderStore);
    log(`Delivered reminder ${reminder.id} to ${reminder.senderId}`);
  } catch (err) {
    reminder.status = "failed";
    reminder.error = err instanceof Error ? err.message : String(err);
    reminder.updatedAt = nowIso();
    saveReminderStore(reminderStore);
    logError(`Failed to send reminder ${reminder.id}: ${reminder.error}`);
  }
}
function scheduleReminder(account, reminder) {
  if (reminder.status !== "pending") {
    return;
  }
  const existingTimer = reminderTimers.get(reminder.id);
  if (existingTimer) {
    clearTimeout(existingTimer);
  }
  const remainingMs = new Date(reminder.dueAt).getTime() - Date.now();
  const nextDelay = Math.max(0, Math.min(remainingMs, MAX_TIMER_DELAY_MS));
  const timer = setTimeout(() => {
    fireReminder(account, reminder.id);
  }, nextDelay);
  reminderTimers.set(reminder.id, timer);
}
function startReminderScheduler(account) {
  for (const reminder of reminderStore.reminders) {
    if (reminder.status === "pending") {
      scheduleReminder(account, reminder);
    }
  }
}
function createReminder(params) {
  const trimmed = normalizeSmartQuotes(params.argText).trim();
  if (!trimmed) {
    return "Usage: -rm <delay> <message>. Example: -rm 5m \u559D\u6C34";
  }
  const firstSpace = trimmed.indexOf(" ");
  if (firstSpace === -1) {
    return "Usage: -rm <delay> <message>. Example: -rm 5m \u559D\u6C34";
  }
  const delayText = trimmed.slice(0, firstSpace).trim();
  const messageText = trimmed.slice(firstSpace + 1).trim();
  const delayMs = parseReminderDuration(delayText);
  if (!delayMs || delayMs <= 0) {
    return `Invalid delay: ${delayText}. Supported examples: 5m, 10\u5206\u949F, 1h30m, 2d`;
  }
  if (!messageText) {
    return "Reminder text cannot be empty.";
  }
  const reminder = {
    id: crypto.randomBytes(6).toString("hex"),
    senderId: params.senderId,
    text: messageText,
    dueAt: new Date(Date.now() + delayMs).toISOString(),
    contextToken: params.contextToken || getCachedContextToken(params.senderId),
    status: "pending",
    createdAt: nowIso(),
    updatedAt: nowIso()
  };
  reminderStore.reminders.push(reminder);
  reminderStore.reminders.sort((a, b) => a.dueAt.localeCompare(b.dueAt));
  saveReminderStore(reminderStore);
  scheduleReminder(params.account, reminder);
  return [
    `Reminder created: ${reminder.id.slice(0, 8)}`,
    `due=${formatReminderTimestamp(reminder.dueAt)}`,
    `in=${formatReminderDelay(delayMs)}`,
    `text=${reminder.text}`
  ].join(`
`);
}
async function handleCommand(params) {
  const trimmed = params.commandText.trim();
  const spaceIndex = trimmed.indexOf(" ");
  const rawCommand = spaceIndex === -1 ? trimmed : trimmed.slice(0, spaceIndex).trim();
  const command = rawCommand.toLowerCase();
  const argText = spaceIndex === -1 ? "" : trimmed.slice(spaceIndex + 1).trim();
  switch (command) {
    case "-help":
    case "-h":
      return helpText();
    case "-new":
    case "-n":
      return createNewThread(params.senderState, argText);
    case "-switch":
    case "-sw":
      return attachCodexThreadToSender(params.senderState, argText);
    case "-threads":
    case "-th":
      return listThreads(params.senderState);
    case "-ct":
      return listCodexThreads();
    case "-where":
    case "-w": {
      const thread = getActiveThread(params.senderState);
      ensureRunnableThreadCwd(thread, params.senderId);
      return formatThreadConfig({
        ...thread,
        threadId: thread.threadId ? shortThreadId(thread.threadId) : "pending"
      });
    }
    case "-info":
    case "-i": {
      const thread = getActiveThread(params.senderState);
      ensureRunnableThreadCwd(thread, params.senderId);
      return buildThreadInfo(params.senderState);
    }
    case "-cwd":
    case "-cd":
      return updateThreadCwd(params.senderState, argText);
    case "-m":
      return setThreadModel(params.senderState, argText);
    case "-e":
      return setThreadReasoningEffort(params.senderState, argText);
    case "-sb":
      return setThreadSandboxMode(params.senderState, argText);
    case "-thinking":
    case "-tg":
      return setThreadThinkingMode(params.senderState, argText);
    case "-cfg": {
      const thread = getActiveThread(params.senderState);
      ensureRunnableThreadCwd(thread, params.senderId);
      return formatThreadConfig(thread);
    }
    case "-remind":
    case "-rm":
      return createReminder({
        account: params.account,
        senderId: params.senderId,
        argText,
        contextToken: params.contextToken
      });
    case "-reminders":
    case "-rl":
      return listReminders(params.senderId);
    case "-remind-cancel":
    case "-rc":
      return cancelReminder(params.senderId, argText);
    case "-cm": {
      const thread = getActiveThread(params.senderState);
      const runnableCwd = ensureRunnableThreadCwd(thread, params.senderId);
      return await runRawCodexCommand({
        cwd: runnableCwd,
        senderId: params.senderId,
        rawArgs: argText
      });
    }
    case "-reset":
    case "-rs":
      return resetActiveThread(params.senderState);
    default:
      return [
        `Unknown command: ${command || params.commandText}`,
        "",
        helpText()
      ].join(`
`);
  }
}
async function handleUserMessage(params) {
  const senderState = ensureSenderState(sessionStore, params.senderId);
  const trimmed = params.text.trim();
  const imagePaths = params.imagePaths ?? [];
  if (!trimmed && imagePaths.length === 0) {
    return "Empty message ignored.";
  }
  if (isControllerCommandText(trimmed)) {
    const response = await handleCommand({
      account: params.account,
      senderId: params.senderId,
      senderState,
      commandText: trimmed,
      contextToken: params.contextToken
    });
    senderState.updatedAt = nowIso();
    saveSessionStore(sessionStore);
    return response;
  }
  const thread = getActiveThread(senderState);
  const runnableCwd = ensureRunnableThreadCwd(thread, params.senderId);
  senderState.updatedAt = nowIso();
  saveSessionStore(sessionStore);
  let suppressProgressUpdates = false;
  const run = await runCodexPrompt({
    cwd: runnableCwd,
    prompt: trimmed || "Analyze the attached image and help the user based on what you see.",
    threadId: thread.threadId,
    senderId: params.senderId,
    requestStartedAtMs: params.requestStartedAtMs,
    imagePaths,
    model: thread.model,
    reasoningEffort: thread.reasoningEffort,
    sandboxMode: thread.sandboxMode,
    onProgressMessage: thread.thinkingEnabled && params.contextToken ? async (message) => {
      if (suppressProgressUpdates) {
        return;
      }
      log(`[wechat-channel.ts][2026-03-23] Forwarding progress update to ${params.senderId}`);
      try {
        await sendTextMessage(params.account.baseUrl, params.account.token, params.senderId, message, params.contextToken, MSG_STATE_RUNNING);
      } catch (error) {
        if (isRetMinusTwoSendError(error)) {
          suppressProgressUpdates = true;
          logError(`[wechat-channel.ts][2026-03-23] Disabling further progress updates for ${params.senderId} after sendmessage ret=-2. Final reply will still be attempted.`);
          return;
        }
        throw error;
      }
    } : undefined
  });
  if (run.threadId && run.threadId !== thread.threadId) {
    thread.threadId = run.threadId;
  }
  thread.updatedAt = nowIso();
  senderState.updatedAt = nowIso();
  saveSessionStore(sessionStore);
  return run.replyText.trim() || "Codex completed without a reply.";
}
async function sendTextMessage(baseUrl, token, to, text, contextToken, messageState = MSG_STATE_FINISH, clientId = makeWechatClientId(), allowSimplifiedRetry = true, retMinusTwoRetryCount = 0) {
  logOutgoingAttempt(to, clientId, messageState, contextToken, text);
  const responseText = await apiFetch({
    baseUrl,
    endpoint: "ilink/bot/sendmessage",
    body: JSON.stringify({
      msg: {
        from_user_id: "",
        to_user_id: to,
        client_id: clientId,
        message_type: MSG_TYPE_BOT,
        message_state: messageState,
        item_list: [{ type: MSG_ITEM_TEXT, text_item: { text } }],
        context_token: contextToken
      },
      base_info: { channel_version: APP_VERSION }
    }),
    token,
    timeoutMs: 15000
  });
  log(`[wechat-channel.ts][2026-03-23] sendmessage response for ${to} [client_id=${clientId}] ${truncateWechatText(responseText, 2e3)}`);
  const parsed = tryParseApiJson(responseText);
  const ret = typeof parsed?.ret === "number" ? parsed.ret : void 0;
  const errcode = typeof parsed?.errcode === "number" ? parsed.errcode : void 0;
  const errmsg = typeof parsed?.errmsg === "string" ? parsed.errmsg : void 0;
  if (ret !== void 0 && ret !== 0 || errcode !== void 0 && errcode !== 0) {
    if (ret === -2) {
      if (retMinusTwoRetryCount < 1) {
        const retryClientId = makeWechatClientId();
        logError(`[wechat-channel.ts][2026-03-23] sendmessage returned ret=-2 for ${to} [client_id=${clientId}]; backing off ${SENDMESSAGE_RET_MINUS_TWO_RETRY_DELAY_MS}ms and retrying once [client_id=${retryClientId}].`);
        await sleep(SENDMESSAGE_RET_MINUS_TWO_RETRY_DELAY_MS);
        return await sendTextMessage(baseUrl, token, to, text, contextToken, messageState, retryClientId, allowSimplifiedRetry, retMinusTwoRetryCount + 1);
      }
      if (allowSimplifiedRetry) {
        const simplified = simplifyWechatTextForRetry(text);
        if (simplified && simplified !== text) {
          const retryClientId = makeWechatClientId();
          logError(`[wechat-channel.ts][2026-03-23] sendmessage ret=-2 persisted for ${to}; retrying once with simplified text after ${SENDMESSAGE_RET_MINUS_TWO_SIMPLIFIED_RETRY_DELAY_MS}ms [client_id=${retryClientId}].`);
          await sleep(SENDMESSAGE_RET_MINUS_TWO_SIMPLIFIED_RETRY_DELAY_MS);
          return await sendTextMessage(baseUrl, token, to, simplified, contextToken, messageState, retryClientId, false, retMinusTwoRetryCount + 1);
        }
      }
    }
    throw new SendMessageError({
      message: `sendmessage failed: ret=${ret ?? "(missing)"} errcode=${errcode ?? "(missing)"} errmsg=${errmsg ?? ""} raw=${truncateWechatText(responseText, 500)}`,
      ret,
      errcode,
      errmsg,
      rawResponse: responseText
    });
  }
  logOutgoingText(to, clientId, `[state=${messageState}] ${text}`);
  return clientId;
}
async function processIncomingMessage(params) {
  const requestStartedAtMs = Date.now();
  const senderId = params.message.from_user_id ?? "unknown";
  const incoming = await extractIncomingContent(params.message);
  if (!incoming.text && incoming.imagePaths.length === 0) {
    return;
  }
  const contextToken = params.message.context_token ?? getCachedContextToken(senderId) ?? "";
  if (params.message.context_token) {
    cacheContextToken(senderId, params.message.context_token);
    await flushPendingFinalReply(params.account, senderId, params.message.context_token);
  }
  log(`Received from ${senderId}: ${incoming.text.slice(0, 80)}${incoming.imagePaths.length ? ` [images=${incoming.imagePaths.length}]` : ""}`);
  try {
    const response = await handleUserMessage({
      account: params.account,
      senderId,
      contextToken,
      text: incoming.text,
      requestStartedAtMs,
      imagePaths: incoming.imagePaths
    });
    if (!contextToken) {
      logError(`No context token for ${senderId}; skipping reply.`);
      return;
    }
    try {
      await sendTextMessage(params.account.baseUrl, params.account.token, senderId, response, contextToken);
      clearPendingFinalReply(senderId);
    } catch (error) {
      if (isRetMinusTwoSendError(error)) {
        storePendingFinalReply(senderId, response, contextToken);
        logError(`[wechat-channel.ts][2026-03-23] Final reply for ${senderId} hit sendmessage ret=-2; queued it for delivery after the next fresh inbound context token.`);
        return;
      }
      throw error;
    }
  } finally {
    cleanupTemporaryFiles(incoming.imagePaths);
  }
}
async function getUpdates(baseUrl, token, getUpdatesBuf) {
  try {
    const raw = await apiFetch({
      baseUrl,
      endpoint: "ilink/bot/getupdates",
      body: JSON.stringify({
        get_updates_buf: getUpdatesBuf,
        base_info: { channel_version: APP_VERSION }
      }),
      token,
      timeoutMs: LONG_POLL_TIMEOUT_MS
    });
    return JSON.parse(raw);
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      return { ret: 0, msgs: [], get_updates_buf: getUpdatesBuf };
    }
    throw err;
  }
}
async function startPolling(account) {
  const { baseUrl, token } = account;
  let getUpdatesBuf = "";
  let consecutiveFailures = 0;
  try {
    if (fs.existsSync(SYNC_BUF_FILE)) {
      getUpdatesBuf = fs.readFileSync(SYNC_BUF_FILE, "utf-8");
      log(`Restored sync state (${getUpdatesBuf.length} bytes)`);
    }
  } catch {}
  log("Listening for WeChat messages...");
  while (true) {
    try {
      const resp = await getUpdates(baseUrl, token, getUpdatesBuf);
      const isError = resp.ret !== undefined && resp.ret !== 0 || resp.errcode !== undefined && resp.errcode !== 0;
      if (isError) {
        consecutiveFailures++;
        logError(`getUpdates failed: ret=${resp.ret} errcode=${resp.errcode} errmsg=${resp.errmsg ?? ""}`);
        if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
          logError(`Backing off for ${BACKOFF_DELAY_MS / 1000}s`);
          consecutiveFailures = 0;
          await new Promise((r) => setTimeout(r, BACKOFF_DELAY_MS));
        } else {
          await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
        }
        continue;
      }
      consecutiveFailures = 0;
      if (resp.get_updates_buf) {
        getUpdatesBuf = resp.get_updates_buf;
        try {
          ensureStorageDir();
          fs.writeFileSync(SYNC_BUF_FILE, getUpdatesBuf, "utf-8");
        } catch {}
      }
      for (const msg of resp.msgs ?? []) {
        if (msg.message_type !== MSG_TYPE_USER)
          continue;
        const senderId = msg.from_user_id ?? "unknown";
        if (msg.context_token) {
          cacheContextToken(senderId, msg.context_token);
        }
        const queue = queueFor(senderId);
        queue.enqueue(async () => {
          try {
            await processIncomingMessage({ account, message: msg });
          } catch (err) {
            const message = err instanceof Error ? err.message : String(err);
            logError(`Failed to process message from ${senderId}: ${message}`);
            const contextToken = msg.context_token ?? getCachedContextToken(senderId) ?? "";
            if (contextToken) {
              await sendTextMessage(account.baseUrl, account.token, senderId, `Error: ${message}`, contextToken).catch((sendErr) => {
                logError(`Failed to send error reply: ${String(sendErr)}`);
              });
            }
          }
        });
      }
    } catch (err) {
      consecutiveFailures++;
      logError(`Polling error: ${String(err)}`);
      if (consecutiveFailures >= MAX_CONSECUTIVE_FAILURES) {
        consecutiveFailures = 0;
        await new Promise((r) => setTimeout(r, BACKOFF_DELAY_MS));
      } else {
        await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
      }
    }
  }
}
async function main() {
  let account = loadAccountData();
  if (!account) {
    log("No saved credentials found. Starting WeChat QR login...");
    account = await doQRLogin(DEFAULT_BASE_URL);
    if (!account) {
      logError("Login failed.");
      process.exit(1);
    }
  } else {
    if (!fs.existsSync(ACCOUNT_FILE)) {
      try {
        saveAccountData(account);
        log(`Migrated credentials to ${ACCOUNT_FILE}`);
      } catch {}
    }
    log(`Using saved account ${account.accountId}`);
  }
  saveSessionStore(sessionStore);
  startReminderScheduler(account);
  await startPolling(account);
}
var isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  main().catch((err) => {
    logError(`Fatal: ${String(err)}`);
    process.exit(1);
  });
}
export {
  splitCliArgs,
  setThreadSandboxMode,
  runCodexPrompt,
  processIncomingMessage,
  normalizeSessionStore,
  normalizeSandboxMode,
  normalizeReasoningEffort,
  loadSessionStore,
  listThreads,
  handleUserMessage,
  handleCommand,
  getActiveThread,
  formatThreadConfig,
  extractIncomingContent,
  ensureSenderState,
  buildThreadInfo
};
