import type {
  ConnectionProbe,
  ConnectionSettings,
  ConnectionState,
} from "@ai-zen/desktop-shared";

import { connectionLabel, parseConnectionSettings } from "./settings.js";

export interface ConnectionLayer {
  start: () => Promise<void>;
  hello?: () => { protocol: number; version: string };
  onLost?: (listener: (reason: string) => void) => void;
  dispose: () => void;
}

export interface TimerScheduler {
  set: (handler: () => void, delayMs: number) => unknown;
  clear: (handle: unknown) => void;
}

const SYSTEM_SCHEDULER: TimerScheduler = {
  set: (handler, delayMs) => setTimeout(handler, delayMs),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

const RETRY_DELAYS_MS = [1000, 2000, 5000] as const;

export interface ConnectionControllerOptions<L extends ConnectionLayer> {
  dataRoot: string;
  readSettings: () => ConnectionSettings | null | Promise<ConnectionSettings | null>;
  writeSettings: (settings: ConnectionSettings) => void | Promise<void>;
  createLayer: (options: {
    dataRoot: string;
    mode: "local" | "remote";
    url?: string;
    token?: string;
  }) => L;
  testConnection: (candidate: { url: string; token?: string }) => Promise<ConnectionProbe>;
  onStateChange?: (state: ConnectionState) => void;
  log?: (line: string) => void;
  scheduler?: TimerScheduler;
}

type AttemptOutcome = { ok: true } | { ok: false; message: string };

export class ConnectionController<L extends ConnectionLayer = ConnectionLayer> {
  private current: L | null = null;
  private currentState: ConnectionState | null = null;
  private retryTimer: unknown = null;
  private inFlight: Promise<AttemptOutcome> | null = null;
  private generation = 0;
  private disposed = false;
  private readonly log: (line: string) => void;
  private readonly scheduler: TimerScheduler;

  constructor(private readonly options: ConnectionControllerOptions<L>) {
    this.log = options.log ?? ((line: string) => console.info(line));
    this.scheduler = options.scheduler ?? SYSTEM_SCHEDULER;
  }

  async start(): Promise<void> {
    const settings = await this.readSettings();
    const generation = this.nextGeneration();
    if (settings === null) {
      this.seed({ status: "unset" });
      return;
    }
    this.seed({ status: "connecting", label: connectionLabel(settings), attempt: 0 });
    await this.launch(settings, 0, generation);
  }

  async get(): Promise<ConnectionSettings> {
    return (await this.readSettings()) ?? { mode: "local" };
  }

  async state(): Promise<ConnectionState> {
    if (this.currentState !== null) return this.currentState;
    const settings = await this.readSettings();
    if (settings === null) return { status: "unset" };
    return { status: "connecting", label: connectionLabel(settings), attempt: 0 };
  }

  async reconnect(): Promise<ConnectionState> {
    const settings = await this.readSettings();
    if (settings === null) {
      this.setState({ status: "unset" });
      return { status: "unset" };
    }
    const generation = this.nextGeneration();
    const next: ConnectionState = {
      status: "connecting",
      label: connectionLabel(settings),
      attempt: 0,
    };
    this.setState(next);
    const previous = this.inFlight;
    void (async () => {
      if (previous !== null) await previous;
      if (this.stale(generation)) return;
      await this.launch(settings, 0, generation);
    })();
    return next;
  }

  async save(input: ConnectionSettings): Promise<{ settings: ConnectionSettings }> {
    const parsed = parseConnectionSettings(input);
    if (!parsed.ok) throw new Error(parsed.reason);
    const settings = parsed.settings;
    await this.inFlight;
    await this.options.writeSettings(settings);
    const generation = this.nextGeneration();
    const outcome = await this.launch(settings, 0, generation);
    if (!outcome.ok) {
      throw new Error(
        `连接配置已保存，但连不上「${connectionLabel(settings)}」：${outcome.message}`,
      );
    }
    this.log(`连接设置已保存并重建连接：${connectionLabel(settings)}`);
    return { settings };
  }

  async test(candidate: { url: string; token?: string }): Promise<ConnectionProbe> {
    return await this.options.testConnection(candidate);
  }

  layer(): L {
    if (this.current === null) throw new Error("连接尚未建立（或已断开）");
    return this.current;
  }

  hasLayer(): boolean {
    return this.current !== null;
  }

  dispose(): void {
    this.disposed = true;
    this.generation += 1;
    this.cancelRetry();
    const layer = this.current;
    this.current = null;
    layer?.dispose();
  }

  private async attempt(
    settings: ConnectionSettings,
    attemptNo: number,
    generation: number,
  ): Promise<AttemptOutcome> {
    if (this.stale(generation)) return { ok: false, message: "连接尝试已被取代" };
    const label = connectionLabel(settings);
    const layer = this.swap(settings);
    try {
      await layer.start();
    } catch (error) {
      const message = reasonOf(error, settings);
      if (this.stale(generation)) return { ok: false, message };
      const retryNo = attemptNo + 1;
      const delayMs = RETRY_DELAYS_MS[retryNo - 1];
      if (delayMs === undefined) {
        this.log(`连接失败（第 ${attemptNo + 1} 次）：${label}：${message}；已放弃自动重试`);
        this.setState({
          status: "error",
          label,
          message: `${message}（已重试 ${RETRY_DELAYS_MS.length} 次仍未连上）`,
        });
        return { ok: false, message };
      }
      this.log(`连接失败（第 ${attemptNo + 1} 次）：${label}：${message}；${delayMs}ms 后重试`);
      this.setState({ status: "connecting", label, attempt: retryNo, nextRetryInMs: delayMs });
      this.scheduleRetry(delayMs, settings, retryNo, generation);
      return { ok: false, message };
    }

    if (this.stale(generation)) return { ok: true };
    const hello = layer.hello?.() ?? { protocol: 0, version: "" };
    this.setState({
      status: "ready",
      label,
      protocol: hello.protocol,
      version: hello.version,
    });
    layer.onLost?.((reason) => this.handleLost(generation, reason));
    this.log(`已连上：${label}`);
    return { ok: true };
  }

  private handleLost(generation: number, reason: string): void {
    if (this.disposed || generation !== this.generation) return;
    const settings = this.currentSettings;
    if (settings === null) return;
    this.log(`连接断开：${connectionLabel(settings)}：${reason}`);
    const nextGeneration = this.nextGeneration();
    this.setState({
      status: "connecting",
      label: connectionLabel(settings),
      attempt: 0,
    });
    void this.launch(settings, 0, nextGeneration);
  }

  private currentSettings: ConnectionSettings | null = null;

  private launch(
    settings: ConnectionSettings,
    attemptNo: number,
    generation: number,
  ): Promise<AttemptOutcome> {
    this.currentSettings = settings;
    const running = this.attempt(settings, attemptNo, generation);
    this.inFlight = running;
    void running.then(() => {
      if (this.inFlight === running) this.inFlight = null;
    });
    return running;
  }

  private scheduleRetry(
    delayMs: number,
    settings: ConnectionSettings,
    attemptNo: number,
    generation: number,
  ): void {
    this.cancelRetry();
    this.retryTimer = this.scheduler.set(() => {
      this.retryTimer = null;
      void this.launch(settings, attemptNo, generation);
    }, delayMs);
  }

  private cancelRetry(): void {
    if (this.retryTimer === null) return;
    this.scheduler.clear(this.retryTimer);
    this.retryTimer = null;
  }

  private nextGeneration(): number {
    this.cancelRetry();
    this.generation += 1;
    return this.generation;
  }

  private stale(generation: number): boolean {
    return this.disposed || generation !== this.generation;
  }

  private seed(next: ConnectionState): void {
    this.currentState = next;
  }

  private setState(next: ConnectionState): void {
    const changed = !sameState(this.currentState, next);
    this.currentState = next;
    if (changed) this.options.onStateChange?.(next);
  }

  private async readSettings(): Promise<ConnectionSettings | null> {
    try {
      return await this.options.readSettings();
    } catch (error) {
      this.log(`读连接配置失败，按「没配过」处理：${messageOf(error)}`);
      return null;
    }
  }

  private swap(settings: ConnectionSettings): L {
    this.current?.dispose();
    const layer = this.options.createLayer({
      dataRoot: this.options.dataRoot,
      mode: settings.mode,
      ...(settings.mode === "remote" && settings.url !== undefined ? { url: settings.url } : {}),
      ...(settings.mode === "remote" && settings.token !== undefined
        ? { token: settings.token }
        : {}),
    });
    this.current = layer;
    return layer;
  }
}

function reasonOf(error: unknown, settings: ConnectionSettings): string {
  const message = messageOf(error);
  const token = settings.mode === "remote" ? settings.token : undefined;
  if (token === undefined || token === "") return message;
  return message.split(token).join("***");
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function sameState(a: ConnectionState | null, b: ConnectionState): boolean {
  if (a === null) return false;
  if (a.status !== b.status) return false;
  switch (b.status) {
    case "unset":
      return true;
    case "connecting":
      return (
        a.status === "connecting" &&
        a.label === b.label &&
        a.attempt === b.attempt &&
        a.nextRetryInMs === b.nextRetryInMs
      );
    case "ready":
      return (
        a.status === "ready" &&
        a.label === b.label &&
        a.protocol === b.protocol &&
        a.version === b.version
      );
    case "error":
      return a.status === "error" && a.label === b.label && a.message === b.message;
  }
}
