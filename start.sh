#!/bin/bash
# roblox_MCP 启动脚本
set -e
cd "$(dirname "$0")"

PORT="${PORT:-8080}"

# 首次运行先装依赖并编译
if [ ! -d node_modules ]; then
  echo "[start] 安装依赖..."
  npm install
fi
if [ ! -d dist ]; then
  echo "[start] 编译..."
  npm run build
fi

echo "[start] 启动 roblox-mcp（HTTP 桥 :${PORT}）..."
exec node dist/index.js
