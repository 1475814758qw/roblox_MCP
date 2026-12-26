#!/usr/bin/env node
/**
 * mcp-cli.mjs —— AI 直连 executor 的命令行工具（不依赖 MCP 客户端 / Kimi）
 * ---------------------------------------------------------------------------
 * 用法：
 *   node mcp-cli.mjs <type> [payload_json] [timeout_ms]
 *
 * 示例：
 *   node mcp-cli.mjs ping
 *   node mcp-cli.mjs execute_lua '{"code":"return 1+1"}'
 *   node mcp-cli.mjs fire_remote '{"remote":"Net.ShotFired","kind":"fire","args":[]}'
 *   node mcp-cli.mjs list_remotes
 *
 * 支持 type：execute_lua / fire_remote / get_state / list_remotes / ping / custom
 * ---------------------------------------------------------------------------
 */

const BASE = process.env.MCP_URL ?? "http://127.0.0.1:8080";

const type = process.argv[2];
if (!type) {
  console.error("用法: node mcp-cli.mjs <type> [payload_json] [timeout_ms]");
  console.error("示例: node mcp-cli.mjs ping");
  process.exit(1);
}

let payload = {};
if (process.argv[3]) {
  try {
    payload = JSON.parse(process.argv[3]);
  } catch {
    payload = { code: process.argv[3] }; // 非 JSON 时当作 execute_lua 的 code
  }
}
const timeout = Number(process.argv[4] ?? 30000);

async function main() {
  // 1. 入队
  const r = await fetch(`${BASE}/command`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ type, payload, timeout }),
  });
  if (!r.ok) {
    console.error("入队失败:", await r.text());
    process.exit(1);
  }
  const { id } = await r.json();

  // 2. 轮询结果
  const deadline = Date.now() + timeout + 5000;
  while (Date.now() < deadline) {
    await new Promise((res) => setTimeout(res, 200));
    const res = await fetch(`${BASE}/result/${id}`);
    if (!res.ok) continue;
    const data = await res.json();
    if (data.done) {
      if (data.ok) {
        console.log(JSON.stringify(data.result, null, 2));
      } else {
        console.error("执行失败:", typeof data.result === "string" ? data.result : JSON.stringify(data.result));
        process.exit(1);
      }
      return;
    }
  }
  console.error("等待结果超时（executor 可能未连接）");
  process.exit(1);
}

main().catch((e) => {
  console.error("错误:", e.message);
  process.exit(1);
});
