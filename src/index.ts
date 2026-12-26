import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import express from "express";
import { pollCommand, submitResult, reportState } from "./bridge.js";
import { TOOLS, handleTool, bridgeStatus } from "./tools.js";

const PORT = Number(process.env.PORT ?? 8080);

// ---------------------------------------------------------------------------
// 1. MCP 服务器（stdio，AI 通过 MCP 客户端连接这里）
// ---------------------------------------------------------------------------
const mcp = new McpServer({
  name: "roblox-mcp",
  version: "0.1.0",
});

for (const tool of TOOLS) {
  mcp.registerTool(
    tool.name,
    { description: tool.description, inputSchema: tool.schema },
    async (args) => {
      return await handleTool(tool.name, (args ?? {}) as Record<string, unknown>);
    },
  );
}

// ---------------------------------------------------------------------------
// 2. HTTP 桥（executor 端 bridge.lua 轮询/回传用）
// ---------------------------------------------------------------------------
const app = express();
app.use(express.json({ limit: "2mb" }));

// executor 拉取下一条待执行命令
app.get("/poll", (_req, res) => {
  const cmd = pollCommand();
  res.json(cmd ?? { none: true });
});

// executor 回传命令执行结果
app.post("/submit", (req, res) => {
  const { id, ok, result } = req.body ?? {};
  if (typeof id !== "string") {
    res.status(400).json({ error: "缺少 id" });
    return;
  }
  const handled = submitResult(id, !!ok, result);
  res.json({ handled });
});

// executor 主动上报状态快照（供 get_state 快速返回）
app.post("/state", (req, res) => {
  reportState(req.body);
  res.json({ ok: true });
});

// 健康检查 / 运行状态
app.get("/health", (_req, res) => {
  res.json({ ok: true, bridge: bridgeStatus() });
});

// ---------------------------------------------------------------------------
// 3. 启动
// ---------------------------------------------------------------------------
app.listen(PORT, () => {
  console.error(`[roblox-mcp] HTTP 桥已监听 :${PORT}（executor 端 bridge.lua 请配置此地址）`);
});

const transport = new StdioServerTransport();
await mcp.connect(transport);
console.error("[roblox-mcp] MCP 服务器已启动（stdio）");
