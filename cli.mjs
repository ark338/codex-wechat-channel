#!/usr/bin/env node

/**
 * WeChat Codex Channel — CLI entry point
 *
 * Usage:
 *   npx wechat-codex-channel setup   — WeChat QR login
 *   npx wechat-codex-channel start   — Start the local Codex controller
 *   npx wechat-codex-channel help    — Show help
 */

import { execSync, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const DIST_DIR = resolve(__dirname, "dist");

function getBunPath() {
  try {
    return execSync("which bun", { encoding: "utf-8", stdio: ["pipe", "pipe", "pipe"] }).trim();
  } catch {
    return null;
  }
}

function getNodePath() {
  return process.execPath;
}

function runScript(script, args = []) {
  const scriptPath = resolve(DIST_DIR, script);
  if (!existsSync(scriptPath)) {
    console.error(`Error: ${scriptPath} not found. Package may be corrupted.`);
    process.exit(1);
  }

  // Prefer bun for performance, fall back to node
  const bun = getBunPath();
  const runtime = bun || getNodePath();
  const result = spawnSync(runtime, [scriptPath, ...args], {
    stdio: "inherit",
    env: process.env,
  });
  process.exit(result.status ?? 1);
}

function install() {
  console.log(
    "The install command is no longer used. Run `npx wechat-codex-channel setup` and then `npx wechat-codex-channel start`.",
  );
}

function help() {
  console.log(`
  WeChat Codex Channel

  Usage: npx wechat-codex-channel <command>

  Commands:
    setup     WeChat QR login (scan to authenticate)
    start     Start the local Codex controller
    help      Show this help message
`);
}

const command = process.argv[2];

switch (command) {
  case "setup":
    runScript("setup.js");
    break;
  case "start":
    runScript("wechat-channel.js");
    break;
  case "help":
  case "--help":
  case "-h":
    help();
    break;
  default:
    if (command) {
      if (command === "install") {
        install();
        process.exit(0);
      }
      console.error(`Unknown command: ${command}`);
    }
    help();
    process.exit(command ? 1 : 0);
}
