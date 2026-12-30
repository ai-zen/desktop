/**
 * One connection layer built on @ai-zen/agents-sdk/server-client.
 *
 * local  = ensureHost(paths) + discovery file (<data root>/v2/run/host.json) + local token
 * remote = explicit address + explicit token (loopback may fall back to the local token);
 *          a remote layer never starts a local host.
 */

import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

import { pathsFor, isProcessAlive, readHostFile } from "@ai-zen/agents-sdk";
import type { Paths } from "@ai-zen/agents-sdk";
import {
  connectHost,
  ensureHost,
  isTRPCClientError,
  localHostOf,
  localToken,
  type HostLaunchStage,
  type HostRouter,
  type TRPCClient,
  type TRPCWebSocketClient,
} from "@ai-zen/agents-sdk/server-client";
import {
  isLoopbackHost,
  normalizeServerAddress,
} from "@ai-zen/desktop-shared/address";
import type { HostProcedureKind, HostRpcErrorPayload } from "@ai-zen/desktop-shared";

export interface HostHello {
  protocol: number;
  version: string;
}

export type HostEventSink = (event: HostSubscriptionEvent) => void;

export interface HostSubscriptionEvent {
  id: string;
  kind: "data" | "error" | "complete";
  data?: unknown;
  error?: HostRpcErrorPayload;
  deliver: (payload: unknown) => void;
}

export interface HostLayer {
  start: () => Promise<void>;
  invoke: (path: string, kind: HostProcedureKind, input: unknown) => Promise<unknown>;
  subscribe: (
    id: string,
    path: string,
    input: unknown,
    sink: (event: HostSubscriptionEvent) => void,
  ) => void;
  unsubscribe: (id: string) => void;
  onLost: (listener: (reason: string) => void) => void;
  hello: () => HostHello;
  modules: () => readonly string[];
  procedures: () => readonly string[];
  dispose: () => void;
}

export interface HostLayerOptions {
  dataRoot: string;
  mode: "local" | "remote";
  url?: string;
  token?: string;
  log?: (line: string) => void;
  onStage?: (stage: HostLaunchStage) => void;
  /** Test seams */
  deps?: Partial<HostLayerDeps>;
}

export interface HostLayerDeps {
  paths: (dataRoot: string) => Paths;
  ensureHost: typeof ensureHost;
  localHostOf: (paths: Paths) => ReturnType<typeof localHostOf>;
  connectHost: (url: string, token: string) => Promise<{
    client: TRPCClient<HostRouter>;
    socket: TRPCWebSocketClient;
  }>;
  hostEntry: string;
  hostFilePollMs: number;
  goneAfterMs: number;
  readHostFile: (path: string) => ReturnType<typeof readHostFile>;
  isProcessAlive: (pid: number) => boolean;
  localToken: (file: string) => string;
}

const require = createRequire(import.meta.url);

export function bundledHostEntry(): string {
  // Build output places host.mjs next to main.mjs; during development the same copy exists.
  const beside = join(dirname(fileURLToPath(import.meta.url)), "host.mjs");
  try {
    require.resolve(beside);
    return beside;
  } catch {
    const pkg = require.resolve("@ai-zen/agents-host/package.json");
    return join(dirname(pkg), "dist", "cli.js");
  }
}

function defaultDeps(): HostLayerDeps {
  return {
    paths: pathsFor,
    ensureHost,
    localHostOf: (paths) => localHostOf(paths),
    connectHost: async (url, token) => await connectHost(url, { token }),
    hostEntry: bundledHostEntry(),
    hostFilePollMs: 2_000,
    goneAfterMs: 15_000,
    readHostFile,
    isProcessAlive,
    localToken,
  };
}

export function createHostLayer(options: HostLayerOptions): HostLayer {
  const deps: HostLayerDeps = { ...defaultDeps(), ...options.deps };
  const paths = deps.paths(options.dataRoot);
  const log = options.log ?? ((line: string) => console.info(line));

  let client: TRPCClient<HostRouter> | null = null;
  let socket: TRPCWebSocketClient | null = null;
  let startedUrl = "";
  let startedPid: number | null = null;
  let hello: HostHello = { protocol: 0, version: "" };
  let modules: readonly string[] = [];
  let procedures: readonly string[] = [];
  let disposed = false;
  let lostFired = false;
  const lostListeners = new Set<(reason: string) => void>();
  const stopWatchers: (() => void)[] = [];
  const active = new Map<string, () => void>();

  const fireLost = (reason: string): void => {
    if (disposed || lostFired) return;
    lostFired = true;
    for (const listener of [...lostListeners]) listener(reason);
  };

  const start = async (): Promise<void> => {
    let url: string;
    let token: string;
    let versionHint: string | undefined;

    if (options.mode === "local") {
      url = await startLocal();
      const found = deps.localHostOf(paths);
      if (!found.ok) {
        throw localLookupError(found, paths);
      }
      url = found.info.url;
      token = found.token;
      versionHint = found.info.version;
      startedPid = found.info.pid;
      startedUrl = url;
    } else {
      url = normalizeServerAddress(options.url ?? "");
      const explicit = options.token?.trim() ?? "";
      token = explicit !== "" ? explicit : isLoopbackHost(url) ? deps.localToken(paths.tokenFile) : "";
      if (token === "") {
        throw new Error(
          isLoopbackHost(url)
            ? `无法连接「${url}」：本机令牌不可读「${paths.tokenFile}」`
            : `远程地址「${url}」需要填写凭证（本机令牌只用于回环地址）`,
        );
      }
      startedUrl = url;
    }

    const connected = await deps.connectHost(url, token);
    client = connected.client;
    socket = connected.socket;
    watchLost();

    try {
      const handshake = await client.host.initialize.query();
      hello = { protocol: handshake.protocolVersion, version: handshake.versions.host };
      modules = handshake.modules;
      procedures = handshake.procedures;
    } catch (error) {
      log(`宿主握手失败（连接照常可用）：${messageOf(error)}`);
      hello = { protocol: 0, version: versionHint ?? "unknown" };
    }
  };

  const startLocal = async (): Promise<string> => {
    const electron = process.versions["electron"] !== undefined;
    const previous = process.env["ELECTRON_RUN_AS_NODE"];
    if (electron) process.env["ELECTRON_RUN_AS_NODE"] = "1";
    try {
      const at = await deps.ensureHost(paths, {
        entry: deps.hostEntry,
        log,
        ...(options.onStage === undefined ? {} : { onStage: options.onStage }),
      });
      at.spawned?.unref();
      return at.info.url;
    } finally {
      if (electron) {
        if (previous === undefined) delete process.env["ELECTRON_RUN_AS_NODE"];
        else process.env["ELECTRON_RUN_AS_NODE"] = previous;
      }
    }
  };

  const watchLost = (): void => {
    const currentSocket = socket;
    if (currentSocket !== null) {
      let goneTimer: ReturnType<typeof setTimeout> | undefined;
      const watch = currentSocket.connectionState.subscribe({
        next: (state) => {
          if (disposed || lostFired) return;
          if (state.state === "pending") {
            if (goneTimer !== undefined) clearTimeout(goneTimer);
            goneTimer = undefined;
            return;
          }
          if (state.state === "idle") return;
          if (goneTimer !== undefined) return;
          goneTimer = setTimeout(() => {
            goneTimer = undefined;
            if (disposed || lostFired) return;
            void currentSocket.close();
            fireLost("连接断开超过 15 秒");
          }, deps.goneAfterMs);
          goneTimer.unref?.();
        },
      });
      stopWatchers.push(() => {
        if (goneTimer !== undefined) clearTimeout(goneTimer);
        watch.unsubscribe();
      });
    }

    if (options.mode === "local") {
      const timer = setInterval(() => {
        if (disposed || lostFired) return;
        let info: ReturnType<typeof readHostFile>;
        try {
          info = deps.readHostFile(paths.hostFile);
        } catch {
          return;
        }
        if (info === undefined || !deps.isProcessAlive(info.pid)) {
          fireLost("本机宿主已退出");
          return;
        }
        if (info.url !== startedUrl || (startedPid !== null && info.pid !== startedPid)) {
          fireLost("本机宿主已更换地址或进程");
        }
      }, deps.hostFilePollMs);
      timer.unref?.();
      stopWatchers.push(() => clearInterval(timer));
    }
  };

  return {
    start,
    invoke: async (path, kind, input) => {
      const procedure = procedureAt(client, path);
      const fn = procedure[kind];
      if (typeof fn !== "function") {
        throw new Error(`宿主路由「${path}」不支持 ${kind}`);
      }
      return await fn.call(procedure, input);
    },
    subscribe: (id, path, input, sink) => {
      const procedure = procedureAt(client, path);
      if (typeof procedure.subscribe !== "function") {
        sink({
          id,
          kind: "error",
          error: { message: `宿主路由「${path}」不支持订阅` },
          deliver: () => {},
        });
        return;
      }
      const subscription = procedure.subscribe(input, {
        onData: (data: unknown) => sink({ id, kind: "data", data, deliver: () => {} }),
        onError: (error: unknown) => {
          active.delete(id);
          sink({ id, kind: "error", error: hostErrorPayload(error), deliver: () => {} });
        },
        onComplete: () => {
          active.delete(id);
          sink({ id, kind: "complete", deliver: () => {} });
        },
      });
      active.set(id, () => subscription.unsubscribe());
    },
    unsubscribe: (id) => {
      const stop = active.get(id);
      if (stop === undefined) return;
      active.delete(id);
      stop();
    },
    onLost: (listener) => {
      lostListeners.add(listener);
    },
    hello: () => hello,
    modules: () => modules,
    procedures: () => procedures,
    dispose: () => {
      if (disposed) return;
      disposed = true;
      for (const stop of stopWatchers.splice(0)) stop();
      for (const stop of active.values()) stop();
      active.clear();
      if (socket !== null) void socket.close();
      client = null;
      socket = null;
    },
  };
}

export function procedureAt<T = any>(client: unknown, path: string): T {
  let node: unknown = client;
  for (const segment of path.split(".")) {
    if (typeof node !== "object" || node === null) {
      throw new Error(`宿主路由中没有该过程：${path}`);
    }
    node = (node as Record<string, unknown>)[segment];
  }
  if (typeof node !== "object" || node === null) {
    throw new Error(`宿主路由中没有该过程：${path}`);
  }
  return node as T;
}

export function canProcedurePath(client: unknown, path: string): boolean {
  try {
    procedureAt(client, path);
    return true;
  } catch {
    return false;
  }
}

export function hostErrorPayload(cause: unknown): HostRpcErrorPayload {
  const message = cause instanceof Error ? cause.message : String(cause);
  if (!isTRPCClientError(cause)) return { message };
  const data: unknown = (cause as { data?: unknown }).data;
  if (typeof data === "object" && data !== null) {
    const hostCode = (data as { hostCode?: unknown }).hostCode;
    if (typeof hostCode === "string") return { message, hostCode };
  }
  return { message };
}

function localLookupError(
  found: Exclude<ReturnType<typeof localHostOf>, { ok: true }>,
  paths: Paths,
): Error {
  switch (found.problem) {
    case "missing":
      return new Error(`找不到本机宿主发现文件「${paths.hostFile}」`);
    case "dead":
      return new Error(
        `发现文件中的本机宿主进程已退出（pid ${found.info.pid}，文件「${paths.hostFile}」）`,
      );
    case "no-token":
      return new Error(`本机令牌不可读：「${paths.tokenFile}」中没有可用的凭证`);
    case "unreadable":
      return new Error(`无法读取发现文件「${paths.hostFile}」：${messageOf(found.cause)}`);
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
