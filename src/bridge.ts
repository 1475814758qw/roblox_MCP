import { randomUUID } from "node:crypto";

/**
 * bridge.ts —— 命令桥
 * ---------------------------------------------------------------------------
 * 职责：连接 MCP 工具层 与 Roblox executor 端。
 *
 * 架构（命令队列模式，适合手机端 executor 的 HttpService 环境）：
 *   1. MCP 工具调用 enqueue()，把命令写入内存队列，返回 Promise。
 *   2. Roblox 端 bridge.lua 轮询 GET /poll 取走一条命令执行。
 *   3. executor 把结果 POST /submit 回传，这里按 id resolve 掉对应 Promise。
 *   4. 超时（默认 30s）自动 reject，避免工具调用永久挂起。
 * ---------------------------------------------------------------------------
 */

export interface Command {
  id: string;
  type: string; // execute_lua | fire_remote | get_state | list_remotes | custom
  payload: unknown;
  createdAt: number;
}

interface PendingCommand {
  command: Command;
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const DEFAULT_TIMEOUT_MS = 30_000;

// 待 executor 拉取的命令（FIFO）
const outgoingQueue: Command[] = [];
// 已发出、等待结果回传的命令
const inflight = new Map<string, PendingCommand>();

// executor 最新上报的游戏状态（供 get_state 快速返回，无需等一轮轮询）
let lastState: unknown = null;
let lastStateAt = 0;

/** 入队一条命令，返回在结果回传时 resolve 的 Promise */
export function enqueue(type: string, payload: unknown, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<unknown> {
  const id = randomUUID();
  const command: Command = { id, type, payload, createdAt: Date.now() };

  return new Promise<unknown>((resolve, reject) => {
    const timer = setTimeout(() => {
      inflight.delete(id);
      reject(new Error(`命令超时（${timeoutMs}ms）：${type}`));
    }, timeoutMs);

    inflight.set(id, { command, resolve, reject, timer });
    outgoingQueue.push(command);
  });
}

/** executor 拉取下一条命令；队列空则返回 null */
export function pollCommand(): Command | null {
  return outgoingQueue.shift() ?? null;
}

/** executor 回传某条命令的执行结果 */
export function submitResult(id: string, ok: boolean, result: unknown): boolean {
  const pending = inflight.get(id);
  if (!pending) return false;

  clearTimeout(pending.timer);
  inflight.delete(id);

  if (ok) {
    pending.resolve(result);
  } else {
    pending.reject(new Error(typeof result === "string" ? result : "executor 执行失败"));
  }
  return true;
}

/** executor 主动上报状态（无需轮询命令即可推送） */
export function reportState(state: unknown): void {
  lastState = state;
  lastStateAt = Date.now();
}

export function getLastState(): { state: unknown; at: number } {
  return { state: lastState, at: lastStateAt };
}

/** 当前待处理数量（供状态展示） */
export function stats(): { queued: number; inflight: number } {
  return { queued: outgoingQueue.length, inflight: inflight.size };
}
