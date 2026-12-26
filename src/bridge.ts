import { randomUUID } from "node:crypto";

/**
 * bridge.ts —— 命令桥
 * ---------------------------------------------------------------------------
 * 职责：连接「AI 侧」与「Roblox executor 端」。
 *
 * 架构（命令队列模式，适合手机端 executor 的 HttpService 环境）：
 *   1. AI 侧（MCP 工具 或 HTTP /command 端点）调用 enqueue/enqueueCommand，
 *      把命令写入内存队列。
 *   2. Roblox 端 bridge.lua 轮询 GET /poll 取走一条命令执行。
 *   3. executor 把结果 POST /submit 回传，这里按 id resolve / 记录结果。
 *   4. 超时（默认 30s）自动结束，避免永久挂起。
 *
 * 两种调用方式：
 *   - enqueue()        返回 Promise（MCP 工具层用）
 *   - enqueueCommand() 返回命令 id（HTTP 直接调用用，配合 getResult(id) 查结果）
 * ---------------------------------------------------------------------------
 */

export interface Command {
  id: string;
  type: string; // execute_lua | fire_remote | get_state | list_remotes | ping | custom
  payload: unknown;
  createdAt: number;
}

interface ResultRec {
  done: boolean;
  ok: boolean;
  result: unknown;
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
// 命令结果记录（HTTP 查询用）
const results = new Map<string, ResultRec>();

// executor 最新上报的游戏状态（供 get_state 快速返回）
let lastState: unknown = null;
let lastStateAt = 0;

/** 底层：创建命令、入队、登记结果，返回 id 与结果记录 */
function pushCommand(type: string, payload: unknown, timeoutMs: number): { id: string; rec: ResultRec } {
  const id = randomUUID();
  const command: Command = { id, type, payload, createdAt: Date.now() };
  const rec: ResultRec = { done: false, ok: false, result: null };
  results.set(id, rec);

  const timer = setTimeout(() => {
    if (!rec.done) {
      rec.done = true;
      rec.ok = false;
      rec.result = `命令超时（${timeoutMs}ms）：${type}`;
    }
    inflight.delete(id);
  }, timeoutMs);

  inflight.set(id, {
    command,
    timer,
    resolve: (v) => { rec.done = true; rec.ok = true; rec.result = v; },
    reject: (e) => { rec.done = true; rec.ok = false; rec.result = e.message; },
  });

  outgoingQueue.push(command);
  return { id, rec };
}

/** 入队一条命令，返回在结果回传时 resolve 的 Promise（MCP 工具层用） */
export function enqueue(type: string, payload: unknown, timeoutMs = DEFAULT_TIMEOUT_MS): Promise<unknown> {
  const { id, rec } = pushCommand(type, payload, timeoutMs);
  return new Promise<unknown>((resolve, reject) => {
    const pending = inflight.get(id)!;
    pending.resolve = (v) => { rec.done = true; rec.ok = true; rec.result = v; resolve(v); };
    pending.reject = (e) => { rec.done = true; rec.ok = false; rec.result = e.message; reject(e); };
  });
}

/** 入队一条命令并返回 id（HTTP 直接调用用，配合 getResult 查结果） */
export function enqueueCommand(type: string, payload: unknown, timeoutMs = DEFAULT_TIMEOUT_MS): string {
  return pushCommand(type, payload, timeoutMs).id;
}

/** 查询某条命令的结果（executor 尚未回传时返回 { done:false }） */
export function getResult(id: string): ResultRec | null {
  return results.get(id) ?? null;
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
