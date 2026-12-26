# roblox_MCP

让 AI 通过 **Model Context Protocol (MCP)** 操控 Roblox 游戏客户端。

MCP 服务器（Node.js + TypeScript）暴露一组工具，工具通过命令队列把操作下发到手机端 executor 里运行的 `bridge.lua`，再由 bridge 执行 Lua / 触发 Remote / 读状态，结果回传。

```
AI (MCP 客户端)
   │ stdio (MCP 协议)
   ▼
roblox-mcp 服务器  ── HTTP :8080 ──  executor 端 bridge.lua  ──  Roblox 游戏
   (Node.js)          /poll  /submit          (Delta / Arceus X 等)
```

## 功能

| 工具 | 说明 |
|---|---|
| `execute_lua` | 在游戏里执行任意 Lua（万能：操控角色、触发 Remote、改 UI、读内存） |
| `fire_remote` | 触发 `RemoteEvent:FireServer` / `RemoteFunction:InvokeServer` |
| `get_state` | 读取游戏状态快照 |
| `list_remotes` | 列出 `ReplicatedStorage.Net` 下所有 Remote |
| `ping` | 检查 executor 桥接是否在线 |

## 快速开始（GitHub Codespaces）

1. 打开本仓库 → **Code → Codespaces → Create codespace on main**。
2. 容器启动会自动 `npm install && npm run build`。
3. 端口 `8080` 已配置自动转发（`forwardPorts: [8080]`）。
4. 拿到转发的公开地址，形如：
   `https://xxxx-8080.app.github.dev`
5. 把这个地址填进 `roblox/bridge.lua` 顶部的 `BASE_URL`，把脚本粘进手机 executor 运行。

## 本地运行

```bash
npm install
npm run build
npm start
```

启动后：
- MCP 服务走 **stdio**（供 MCP 客户端连接）
- HTTP 桥监听 **:8080**（供 executor 端 bridge.lua 轮询）

## 配置 MCP 客户端

把 `roblox-mcp` 注册进你的 MCP 客户端（Claude Desktop / Cursor / 其他），stdio 模式：

```json
{
  "mcpServers": {
    "roblox": {
      "command": "node",
      "args": ["/path/to/roblox_MCP/dist/index.js"]
    }
  }
}
```

## executor 端（bridge.lua）

`roblox/bridge.lua` 在手机 executor（Delta / Arceus X / Hydrogen / Codex 等）里运行：

1. 修改 `BASE_URL` 为你的服务器地址。
2. 运行后它会每 1s 轮询 `/poll` 拉命令，每 5s 上报一次 `/state`。

## 命令队列协议

- `GET /poll` → 返回下一条命令 `{ id, type, payload, createdAt }`，无命令时 `{ none: true }`
- `POST /submit` → `{ id, ok, result }` 回传执行结果
- `POST /state` → executor 主动上报状态
- `GET /health` → `{ ok, bridge }` 运行状态

## 目录结构

```
roblox_MCP/
├── src/
│   ├── index.ts      # 入口：MCP 服务器 + HTTP 桥
│   ├── tools.ts      # 工具定义与处理器
│   └── bridge.ts     # 命令队列（内存队列 + 结果回传）
├── roblox/
│   └── bridge.lua    # executor 端桥接脚本
├── .devcontainer/
│   └── devcontainer.json  # Codespaces 配置
├── package.json
└── tsconfig.json
```

## 许可

MIT
