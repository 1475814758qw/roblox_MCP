import { z } from "zod";
import { enqueue, getLastState, stats } from "./bridge.js";

/**
 * tools.ts —— MCP 工具定义与处理器
 * ---------------------------------------------------------------------------
 * schema 用 zod 定义（MCP SDK 1.x 的 registerTool 要求 zod raw shape）。
 * 每个工具内部都通过 bridge.enqueue() 把命令交给 executor 端 bridge.lua。
 * ---------------------------------------------------------------------------
 */

export interface ToolSpec {
  name: string;
  description: string;
  schema: Record<string, z.ZodTypeAny>;
}

export const TOOLS: ToolSpec[] = [
  {
    name: "execute_lua",
    description:
      "在 Roblox 游戏客户端里执行任意 Lua 脚本（executor 环境，支持 loadstring/game/getgenv 等）。" +
      "万能工具：操控角色、触发 Remote、读内存、改 UI 都可以。返回脚本的 return 值、print 输出或错误。",
    schema: {
      code: z.string().describe("要执行的 Lua 源码"),
      timeout: z.number().int().positive().optional().describe("等待结果超时毫秒数，默认 30000"),
    },
  },
  {
    name: "fire_remote",
    description:
      "触发游戏的 RemoteEvent（FireServer）或 RemoteFunction（InvokeServer）。" +
      "remote 用点分路径，如 'Net.ShotFired'。kind=fire 时 FireServer，kind=invoke 时 InvokeServer 并返回结果。",
    schema: {
      remote: z.string().describe("Remote 路径，如 Net.ShotFired"),
      kind: z.enum(["fire", "invoke"]).optional().describe("fire=FireServer；invoke=InvokeServer（默认 fire）"),
      args: z.array(z.any()).optional().describe("参数数组（JSON 序列化后传给 executor）"),
      table: z.boolean().optional().describe("fire 时把 args 数组整体作为一个 table 参数传入"),
    },
  },
  {
    name: "get_state",
    description: "读取游戏当前状态快照（玩家、PlaceId、JobId 等）。优先返回 executor 最近一次上报的状态。",
    schema: {},
  },
  {
    name: "list_remotes",
    description: "列出游戏 ReplicatedStorage.Net 下所有 RemoteEvent / RemoteFunction 的名称与类型。",
    schema: {},
  },
  {
    name: "ping",
    description: "检查 executor 桥接是否在线（不执行任何游戏操作）。",
    schema: {},
  },
];

interface CallResult {
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
  [key: string]: unknown;
}

function toResult(text: string, isError = false): CallResult {
  return { content: [{ type: "text", text }], ...(isError ? { isError: true } : {}) };
}

function stringify(value: unknown): string {
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export async function handleTool(name: string, args: Record<string, unknown>): Promise<CallResult> {
  try {
    switch (name) {
      case "execute_lua": {
        const code = String(args.code ?? "");
        if (!code.trim()) return toResult("错误：code 不能为空", true);
        const timeout = typeof args.timeout === "number" ? args.timeout : undefined;
        const result = await enqueue("execute_lua", { code }, timeout);
        return toResult(stringify(result ?? "（执行成功，无返回值）"));
      }

      case "fire_remote": {
        const remote = String(args.remote ?? "");
        if (!remote.trim()) return toResult("错误：remote 不能为空", true);
        const kind = args.kind === "invoke" ? "invoke" : "fire";
        const payload = {
          remote,
          kind,
          args: args.args ?? [],
          table: !!args.table,
        };
        const result = await enqueue("fire_remote", payload);
        return toResult(stringify(result ?? "（已触发，无返回值）"));
      }

      case "get_state": {
        const { state, at } = getLastState();
        if (state != null) {
          return toResult(`最近状态（${new Date(at).toISOString()}）：\n` + stringify(state));
        }
        const result = await enqueue("get_state", {});
        return toResult(stringify(result ?? "（暂无状态）"));
      }

      case "list_remotes": {
        const result = await enqueue("list_remotes", {});
        return toResult(stringify(result ?? []));
      }

      case "ping": {
        const result = await enqueue("ping", {});
        return toResult("executor 在线。" + stringify(result ?? ""));
      }

      default:
        return toResult(`未知工具：${name}`, true);
    }
  } catch (err) {
    return toResult(`工具执行失败：${err instanceof Error ? err.message : String(err)}`, true);
  }
}

/** 供 index.ts 输出运行状态 */
export function bridgeStatus(): string {
  const s = stats();
  return `队列=${s.queued} 进行中=${s.inflight}`;
}
