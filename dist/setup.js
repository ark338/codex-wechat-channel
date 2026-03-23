#!/usr/bin/env bun
// @bun
import { createRequire } from "node:module";
var __require = /* @__PURE__ */ createRequire(import.meta.url);

// setup.ts
import fs from "fs";
import path from "path";
var DEFAULT_BASE_URL = "https://ilinkai.weixin.qq.com";
var BOT_TYPE = "3";
var STORAGE_DIR = path.join(process.env.HOME || "~", ".codex", "wechat");
var CREDENTIALS_FILE = path.join(STORAGE_DIR, "account.json");
var LEGACY_CREDENTIALS_FILE = path.join(process.env.HOME || "~", ".claude", "channels", "wechat", "account.json");
async function fetchQRCode(baseUrl) {
  const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  const url = `${base}ilink/bot/get_bot_qrcode?bot_type=${BOT_TYPE}`;
  const res = await fetch(url);
  if (!res.ok)
    throw new Error(`QR fetch failed: ${res.status}`);
  return await res.json();
}
async function pollQRStatus(baseUrl, qrcode) {
  const base = baseUrl.endsWith("/") ? baseUrl : `${baseUrl}/`;
  const url = `${base}ilink/bot/get_qrcode_status?qrcode=${encodeURIComponent(qrcode)}`;
  const controller = new AbortController;
  const timer = setTimeout(() => controller.abort(), 35000);
  try {
    const res = await fetch(url, {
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
function readJsonFile(filePath) {
  try {
    if (!fs.existsSync(filePath))
      return null;
    return JSON.parse(fs.readFileSync(filePath, "utf-8"));
  } catch {
    return null;
  }
}
function saveAccount(account) {
  fs.mkdirSync(STORAGE_DIR, { recursive: true });
  fs.writeFileSync(CREDENTIALS_FILE, JSON.stringify(account, null, 2) + `
`, "utf-8");
  try {
    fs.chmodSync(CREDENTIALS_FILE, 384);
  } catch {}
}
async function main() {
  const existingPath = fs.existsSync(CREDENTIALS_FILE) ? CREDENTIALS_FILE : fs.existsSync(LEGACY_CREDENTIALS_FILE) ? LEGACY_CREDENTIALS_FILE : null;
  if (existingPath) {
    const existing = readJsonFile(existingPath);
    if (existing) {
      console.log(`\u5DF2\u6709\u4FDD\u5B58\u7684\u8D26\u53F7: ${existing.accountId ?? "unknown"}`);
      console.log(`\u4FDD\u5B58\u65F6\u95F4: ${existing.savedAt ?? "unknown"}`);
      console.log();
      const readline = await import("readline");
      const rl = readline.createInterface({
        input: process.stdin,
        output: process.stdout
      });
      const answer = await new Promise((resolve) => {
        rl.question("\u662F\u5426\u91CD\u65B0\u767B\u5F55\uFF1F(y/N) ", resolve);
      });
      rl.close();
      if (answer.toLowerCase() !== "y") {
        if (existingPath === LEGACY_CREDENTIALS_FILE && !fs.existsSync(CREDENTIALS_FILE)) {
          saveAccount(existing);
          console.log(`\u5DF2\u8FC1\u79FB\u51ED\u636E\u5230: ${CREDENTIALS_FILE}`);
        }
        console.log("\u4FDD\u6301\u73B0\u6709\u51ED\u636E\uFF0C\u9000\u51FA\u3002");
        process.exit(0);
      }
    }
  }
  console.log(`\u6B63\u5728\u83B7\u53D6\u5FAE\u4FE1\u767B\u5F55\u4E8C\u7EF4\u7801...
`);
  const qrResp = await fetchQRCode(DEFAULT_BASE_URL);
  try {
    const qrterm = await import("qrcode-terminal");
    await new Promise((resolve) => {
      qrterm.default.generate(qrResp.qrcode_img_content, { small: true }, (qr) => {
        console.log(qr);
        resolve();
      });
    });
  } catch {
    console.log(`\u8BF7\u5728\u6D4F\u89C8\u5668\u4E2D\u6253\u5F00\u6B64\u94FE\u63A5\u626B\u7801: ${qrResp.qrcode_img_content}
`);
  }
  console.log(`\u8BF7\u7528\u5FAE\u4FE1\u626B\u63CF\u4E0A\u65B9\u4E8C\u7EF4\u7801...
`);
  const deadline = Date.now() + 480000;
  let scannedPrinted = false;
  while (Date.now() < deadline) {
    const status = await pollQRStatus(DEFAULT_BASE_URL, qrResp.qrcode);
    switch (status.status) {
      case "wait":
        process.stdout.write(".");
        break;
      case "scaned":
        if (!scannedPrinted) {
          console.log(`
\uD83D\uDC40 \u5DF2\u626B\u7801\uFF0C\u8BF7\u5728\u5FAE\u4FE1\u4E2D\u786E\u8BA4...`);
          scannedPrinted = true;
        }
        break;
      case "expired":
        console.log(`
\u4E8C\u7EF4\u7801\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u91CD\u65B0\u8FD0\u884C setup\u3002`);
        process.exit(1);
        break;
      case "confirmed": {
        if (!status.ilink_bot_id || !status.bot_token) {
          console.error(`
\u767B\u5F55\u5931\u8D25\uFF1A\u670D\u52A1\u5668\u672A\u8FD4\u56DE\u5B8C\u6574\u4FE1\u606F\u3002`);
          process.exit(1);
        }
        const account = {
          token: status.bot_token,
          baseUrl: status.baseurl || DEFAULT_BASE_URL,
          accountId: status.ilink_bot_id,
          userId: status.ilink_user_id,
          savedAt: new Date().toISOString()
        };
        saveAccount(account);
        console.log(`
\u2705 \u5FAE\u4FE1\u8FDE\u63A5\u6210\u529F\uFF01`);
        console.log(`   \u8D26\u53F7 ID: ${account.accountId}`);
        console.log(`   \u7528\u6237 ID: ${account.userId}`);
        console.log(`   \u51ED\u636E\u4FDD\u5B58\u81F3: ${CREDENTIALS_FILE}`);
        console.log();
        console.log("\u73B0\u5728\u53EF\u4EE5\u542F\u52A8\u672C\u5730 Codex \u63A7\u5236\u53F0\uFF1A");
        console.log("  npx wechat-codex-channel start");
        process.exit(0);
      }
    }
    await new Promise((r) => setTimeout(r, 1000));
  }
  console.log(`
\u767B\u5F55\u8D85\u65F6\uFF0C\u8BF7\u91CD\u65B0\u8FD0\u884C\u3002`);
  process.exit(1);
}
main().catch((err) => {
  console.error(`\u9519\u8BEF: ${err}`);
  process.exit(1);
});
