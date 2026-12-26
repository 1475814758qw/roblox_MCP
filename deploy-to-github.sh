#!/bin/bash
# ============================================================================
# deploy-to-github.sh —— 在有网络的电脑上，把 roblox_MCP 一键推送到 GitHub
# ----------------------------------------------------------------------------
# 用法：
#   1. 把 roblox_MCP 文件夹（zip 解压后）拷到电脑
#   2. 在电脑终端里进入该文件夹，运行：  bash deploy-to-github.sh
#   3. 第一次 push 时 git 会提示登录 GitHub（浏览器授权或输入 token）
# ============================================================================
set -e
cd "$(dirname "$0")"

# ---- 可改配置 -------------------------------------------------------------
GITHUB_USER="${GITHUB_USER:-1475814758qw}"
REPO="${REPO:-roblox_MCP}"
REPO_URL="https://github.com/${GITHUB_USER}/${REPO}.git"
# ---------------------------------------------------------------------------

echo "=============================================="
echo " 部署 roblox_MCP 到 GitHub"
echo " 目标仓库: ${REPO_URL}"
echo "=============================================="
echo

# 1. 检查 git
if ! command -v git >/dev/null 2>&1; then
  echo "[错误] 未检测到 git，请先安装：https://git-scm.com/"
  exit 1
fi

# 2. 初始化 git 仓库（若未初始化）
if [ ! -d .git ]; then
  echo "==> 初始化 git 仓库..."
  git init
else
  echo "==> 检测到已有 .git，复用"
fi

# 3. 配置提交身份
if ! git config user.name >/dev/null 2>&1; then
  echo "==> 配置提交身份为 ${GITHUB_USER}..."
  git config user.name "${GITHUB_USER}"
  git config user.email "${GITHUB_USER}@users.noreply.github.com"
fi

# 4. 提交
git add -A
if git commit -m "feat: roblox MCP server — 让 AI 通过 MCP 操控 Roblox 游戏" 2>/dev/null; then
  echo "==> 已提交"
else
  echo "==> 无新变更，跳过提交"
fi

# 5. 分支改为 main
git branch -M main 2>/dev/null || true

# 6. 配置远程并推送
git remote remove origin 2>/dev/null || true
git remote add origin "${REPO_URL}"
echo
echo "==> 推送到 ${REPO_URL}"
echo "    首次推送会提示登录 GitHub："
echo "      - 装了 gh 的机器：请先运行  gh auth login"
echo "      - 或浏览器会弹授权 / 让你输入 Personal Access Token"
echo
git push -u origin main

echo
echo "=============================================="
echo " ✅ 推送完成！"
echo "    仓库地址: https://github.com/${GITHUB_USER}/${REPO}"
echo "    接下来: GitHub → 该仓库 → Code → Codespaces 创建环境"
echo "=============================================="
