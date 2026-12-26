--[[
    ==========================================================================
    bridge.lua —— Roblox 端桥接脚本（在 executor 里运行）
    --------------------------------------------------------------------------
    职责：轮询 MCP 服务器拿命令 → 执行 → 回传结果 → 定期上报状态。

    用法：
      1. 把本脚本粘进手机端 executor（Delta / Arceus X 等）运行。
      2. 修改下方 BASE_URL 为你的 MCP 服务器地址（Codespaces 转发的 8080 端口）。
      3. 服务器端用 MCP 客户端连接 roblox-mcp，即可通过 AI 操控游戏。

    支持的命令类型：
      execute_lua    执行任意 Lua（万能）
      fire_remote    触发 RemoteEvent / RemoteFunction
      get_state      读取状态
      list_remotes   列出 ReplicatedStorage.Net 下的 Remote
      ping           心跳探测
    ==========================================================================
]]--

-- ⚠️ 改成你自己的 MCP 服务器地址（Codespaces 会给你一个 https://xxx-8080.app.github.dev 之类的转发 URL）
local BASE_URL = "http://localhost:8080"

local HttpService = game:GetService("HttpService")
local ReplicatedStorage = game:GetService("ReplicatedStorage")
local Players = game:GetService("Players")

-- executor 通常提供同步 HTTP 方法；优先 game:HttpGet / game:HttpPost，退化到 HttpService
local function httpGet(url)
    if game.HttpGet then
        return game:HttpGet(url)
    end
    return HttpService:GetAsync(url)
end

local function httpPost(url, body)
    if game.HttpPost then
        return game:HttpPost(url, body, "application/json")
    end
    return HttpService:PostAsync(url, body, Enum.HttpContentType.ApplicationJson)
end

local function jsonEncode(v)
    local ok, r = pcall(function() return HttpService:JSONEncode(v) end)
    if ok then return r end
    return '""'
end

local function jsonDecode(s)
    if s == nil or s == "" then return nil end
    local ok, r = pcall(function() return HttpService:JSONDecode(s) end)
    if ok then return r end
    return nil
end

-- 提交结果
local function submit(id, ok, result)
    pcall(function()
        httpPost(BASE_URL .. "/submit", jsonEncode({
            id = id,
            ok = ok,
            result = result,
        }))
    end)
end

-------------------------------------------------------------------------------
-- 命令执行器
-------------------------------------------------------------------------------

-- execute_lua：执行任意 Lua，收集 print 输出 + 返回值
local function runLua(code)
    local fn, loadErr = loadstring(code)
    if not fn then
        return { ok = false, error = "编译失败: " .. tostring(loadErr) }
    end

    -- 收集 print 输出
    local prints = {}
    local realPrint = print
    local function fakePrint(...)
        local parts = {}
        for i = 1, select("#", ...) do
            parts[#parts + 1] = tostring(select(i, ...))
        end
        prints[#prints + 1] = table.concat(parts, "\t")
        realPrint(...)
    end
    getgenv().__bridgePrint = fakePrint

    local results = { pcall(fn) }
    local ok = results[1]

    if ok then
        local ret = results[2]
        return {
            ok = true,
            result = ret,
            prints = prints,
        }
    else
        return {
            ok = false,
            error = tostring(results[2]),
            prints = prints,
        }
    end
end

-- fire_remote：按路径触发 Remote
local function fireRemote(payload)
    local path = payload.remote or ""
    local kind = payload.kind or "fire"
    local args = payload.args or {}
    local asTable = payload.table or false

    local obj = ReplicatedStorage
    for part in string.gmatch(path, "[^%.]+") do
        local nextObj = obj:FindFirstChild(part)
        if nextObj then
            obj = nextObj
        else
            return { ok = false, error = "找不到 Remote: " .. path }
        end
    end

    if not obj:IsA("RemoteEvent") and not obj:IsA("RemoteFunction")
        and not obj:IsA("UnreliableRemoteEvent") then
        return { ok = false, error = "目标不是 Remote: " .. path }
    end

    local ok, result = pcall(function()
        if kind == "invoke" then
            -- RemoteFunction:InvokeServer(unpack(args))
            return obj:InvokeServer(unpack(args))
        else
            if asTable then
                obj:FireServer(args)
            else
                obj:FireServer(unpack(args))
            end
            return nil
        end
    end)

    if ok then
        return { ok = true, result = result }
    else
        return { ok = false, error = "触发失败: " .. tostring(result) }
    end
end

-- get_state：读取基本游戏状态
local function getState()
    local lp = Players.LocalPlayer
    return {
        ok = true,
        placeId = game.PlaceId,
        jobId = game.JobId,
        player = lp and lp.Name or nil,
        userId = lp and lp.UserId or nil,
        time = os.time(),
        executor = identify or "unknown",
    }
end

-- list_remotes：列出 Net 下的 Remote
local function listRemotes()
    local list = {}
    local function walk(folder, prefix)
        for _, child in ipairs(folder:GetChildren()) do
            local name = prefix == "" and child.Name or (prefix .. "." .. child.Name)
            if child:IsA("RemoteEvent") or child:IsA("RemoteFunction")
                or child:IsA("UnreliableRemoteEvent") then
                table.insert(list, { name = name, class = child.ClassName })
            elseif child:IsA("Folder") or child:IsA("Configuration") then
                walk(child, name)
            end
        end
    end
    local net = ReplicatedStorage:FindFirstChild("Net")
    if net then
        walk(net, "")
    else
        walk(ReplicatedStorage, "")
    end
    return { ok = true, remotes = list }
end

local function handleCommand(cmd)
    local cmdType = cmd.type
    local payload = cmd.payload or {}

    if cmdType == "execute_lua" then
        return runLua(payload.code or "")
    elseif cmdType == "fire_remote" then
        return fireRemote(payload)
    elseif cmdType == "get_state" then
        return getState()
    elseif cmdType == "list_remotes" then
        return listRemotes()
    elseif cmdType == "ping" then
        return { ok = true, pong = os.time() }
    else
        return { ok = false, error = "未知命令: " .. tostring(cmdType) }
    end
end

-------------------------------------------------------------------------------
-- 主循环：轮询命令 + 上报状态
-------------------------------------------------------------------------------
local function pollOnce()
    local body = httpGet(BASE_URL .. "/poll")
    local data = jsonDecode(body)
    if data and data.id then
        local ok, result = pcall(function()
            return handleCommand(data)
        end)
        if ok then
            submit(data.id, result.ok ~= false, result)
        else
            submit(data.id, false, { error = tostring(result) })
        end
    end
end

-- 定期上报状态
task.spawn(function()
    while task.wait(5) do
        pcall(function()
            httpPost(BASE_URL .. "/state", jsonEncode(getState()))
        end)
    end
end)

-- 主轮询循环
task.spawn(function()
    while task.wait(1) do
        pcall(pollOnce)
    end
end)

print("[bridge] Roblox MCP 桥接已启动，服务器: " .. BASE_URL)
