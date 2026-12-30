import { describe, expect, it, vi } from "vitest";

import type { ConnectionSettings, ConnectionState } from "@ai-zen/desktop-shared";
import {
  ConnectionController,
  type ConnectionLayer,
  type TimerScheduler,
} from "./controller.js";

interface LayerLog {
  created: Array<{ dataRoot: string; mode: "local" | "remote"; url?: string; token?: string }>;
  started: number;
  disposed: number;
}

function fakeLayer(
  log: LayerLog,
  behaviour: {
    fail?: boolean;
    hello?: { protocol: number; version: string };
    onCreated?: (layer: ConnectionLayer & { failNext?: () => void; lose?: () => void }) => void;
  } = {},
): ConnectionLayer & { fail: boolean; lose: () => void } {
  let lost: ((reason: string) => void) | null = null;
  const layer = {
    fail: behaviour.fail === true,
    async start() {
      log.started += 1;
      if (layer.fail) throw new Error("connect boom");
    },
    hello: () => behaviour.hello ?? { protocol: 1, version: "2.0.0" },
    onLost: (listener: (reason: string) => void) => {
      lost = listener;
    },
    lose: () => lost?.("host gone"),
    dispose: () => {
      log.disposed += 1;
    },
  };
  behaviour.onCreated?.(layer);
  return layer;
}

function manualScheduler(): TimerScheduler & { runNext(): Promise<void>; pending(): number } {
  const tasks: Array<{ handler: () => void; cleared: boolean }> = [];
  return {
    set(handler) {
      const task = { handler, cleared: false };
      tasks.push(task);
      return task;
    },
    clear(handle) {
      const task = handle as { cleared: boolean };
      task.cleared = true;
    },
    pending() {
      return tasks.filter((task) => !task.cleared).length;
    },
    async runNext() {
      const task = tasks.find((item) => !item.cleared);
      if (task === undefined) throw new Error("no scheduled task");
      task.cleared = true;
      task.handler();
      await flush();
    },
  };
}

async function flush(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

function setup(initial: ConnectionSettings | null) {
  let stored = initial;
  const log: LayerLog = { created: [], started: 0, disposed: 0 };
  const states: ConnectionState[] = [];
  const scheduler = manualScheduler();
  const behaviours: Array<Parameters<typeof fakeLayer>[1]> = [];
  const controller = new ConnectionController({
    dataRoot: "/tmp/data",
    readSettings: () => stored,
    writeSettings: (settings) => {
      stored = settings;
    },
    createLayer: (options) => {
      log.created.push(options);
      return fakeLayer(log, behaviours.shift() ?? {});
    },
    testConnection: vi.fn(async () => ({ ok: true as const, protocol: 1, version: "2.0.0", elapsedMs: 3 })),
    onStateChange: (state) => states.push(state),
    scheduler,
    log: () => {},
  });
  return { controller, log, states, scheduler, behaviours, setStored: (next: ConnectionSettings | null) => (stored = next), stored: () => stored };
}

describe("ConnectionController", () => {
  it("unset: never builds a layer", async () => {
    const ctx = setup(null);
    await ctx.controller.start();
    expect(await ctx.controller.state()).toEqual({ status: "unset" });
    expect(await ctx.controller.get()).toEqual({ mode: "local" });
    expect(ctx.log.created).toHaveLength(0);
  });

  it("local: connects and reports ready with host hello", async () => {
    const ctx = setup({ mode: "local" });
    ctx.behaviours.push({ hello: { protocol: 1, version: "2.0.0-alpha.23" } });
    await ctx.controller.start();
    expect(ctx.log.created[0]).toEqual({ dataRoot: "/tmp/data", mode: "local" });
    expect(await ctx.controller.state()).toEqual({
      status: "ready",
      label: "本机服务端",
      protocol: 1,
      version: "2.0.0-alpha.23",
    });
    expect(ctx.states.at(-1)?.status).toBe("ready");
  });

  it("remote: passes url and token, never logs or puts the token into status", async () => {
    const ctx = setup({ mode: "remote", url: "wss://example.com", token: "secret" });
    ctx.behaviours.push({ fail: true });
    await ctx.controller.start();
    expect(ctx.log.created[0]).toMatchObject({
      mode: "remote",
      url: "wss://example.com",
      token: "secret",
    });
    const state = await ctx.controller.state();
    expect(JSON.stringify(state)).not.toContain("secret");
  });

  it("retries 1s / 2s / 5s then settles in error", async () => {
    const ctx = setup({ mode: "local" });
    ctx.behaviours.push({ fail: true }, { fail: true }, { fail: true }, { fail: true });
    await ctx.controller.start();
    expect(await ctx.controller.state()).toMatchObject({
      status: "connecting",
      attempt: 1,
      nextRetryInMs: 1000,
    });
    await ctx.scheduler.runNext();
    expect(await ctx.controller.state()).toMatchObject({
      status: "connecting",
      attempt: 2,
      nextRetryInMs: 2000,
    });
    await ctx.scheduler.runNext();
    expect(await ctx.controller.state()).toMatchObject({
      status: "connecting",
      attempt: 3,
      nextRetryInMs: 5000,
    });
    await ctx.scheduler.runNext();
    const state = await ctx.controller.state();
    expect(state.status).toBe("error");
    if (state.status === "error") expect(state.message).toContain("已重试 3 次");
    expect(ctx.log.created).toHaveLength(4);
    expect(ctx.scheduler.pending()).toBe(0);
  });

  it("save: writes before swapping layer; a failed connect says it was saved", async () => {
    const ctx = setup({ mode: "local" });
    ctx.behaviours.push({ fail: true });
    await ctx.controller.start();
    const before = ctx.log.created.length;
    ctx.behaviours.push({ fail: true });
    await expect(
      ctx.controller.save({ mode: "remote", url: "wss://example.com", token: "tok" }),
    ).rejects.toThrow("连接配置已保存");
    expect(ctx.stored()).toEqual({ mode: "remote", url: "wss://example.com", token: "tok" });
    expect(ctx.log.disposed).toBeGreaterThan(0);
    expect(ctx.log.created.length).toBe(before + 1);
    expect(ctx.log.created.at(-1)).toMatchObject({ url: "wss://example.com", token: "tok" });
  });

  it("save: a write failure leaves the current connection untouched", async () => {
    let stored: ConnectionSettings | null = { mode: "local" };
    const log: LayerLog = { created: [], started: 0, disposed: 0 };
    const controller = new ConnectionController({
      dataRoot: "/tmp/data",
      readSettings: () => stored,
      writeSettings: () => {
        throw new Error("disk full");
      },
      createLayer: (options) => {
        log.created.push(options);
        return fakeLayer(log, {});
      },
      testConnection: async () => ({ ok: false, message: "x" }),
      log: () => {},
    });
    await controller.start();
    const created = log.created.length;
    await expect(controller.save({ mode: "remote", url: "wss://example.com" })).rejects.toThrow(
      "disk full",
    );
    expect(log.created.length).toBe(created);
    expect(log.disposed).toBe(0);
    expect(stored).toEqual({ mode: "local" });
  });

  it("reconnect goes back to connecting and builds a fresh layer", async () => {
    const ctx = setup({ mode: "local" });
    await ctx.controller.start();
    const created = ctx.log.created.length;
    const next = await ctx.controller.reconnect();
    expect(next).toMatchObject({ status: "connecting", attempt: 0 });
    await flush();
    expect(ctx.log.created.length).toBe(created + 1);
    expect((await ctx.controller.state()).status).toBe("ready");
  });

  it("host loss rebuilds the layer and returns to ready", async () => {
    const ctx = setup({ mode: "local" });
    let first: (ConnectionLayer & { lose: () => void }) | null = null;
    ctx.behaviours.push({
      onCreated: (layer) => {
        first = layer as ConnectionLayer & { lose: () => void };
      },
    });
    await ctx.controller.start();
    expect((await ctx.controller.state()).status).toBe("ready");
    first!.lose();
    await flush();
    expect((await ctx.controller.state()).status).toBe("ready");
    expect(ctx.log.created.length).toBe(2);
  });

  it("test delegates to the probe and never changes the layer", async () => {
    const ctx = setup({ mode: "local" });
    await ctx.controller.start();
    const probe = await ctx.controller.test({ url: "ws://127.0.0.1:8790" });
    expect(probe).toMatchObject({ ok: true, protocol: 1, version: "2.0.0" });
    expect(ctx.log.created).toHaveLength(1);
  });
});
