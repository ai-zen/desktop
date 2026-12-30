import type { FormAnswer, SessionUpdateFrame, SessionView } from "@ai-zen/agents-sdk";

import {
  formApi,
  handoffApi,
  noticeApi,
  sessionApi,
  workspaceApi,
  type WorkspaceReloadReport,
} from "../apis/index.js";
import { errorText, hostCodeOf } from "../apis/host.js";
import {
  SessionMirror,
  type MessageStream,
  type SessionMirrorSnapshot,
  type StreamEnd,
} from "./sessionMirror.js";
import { withAssetSections } from "./formatting.js";

const REATTACH_DELAYS_MS = [250, 500, 1000, 2000, 4000, 5000];

export interface SendOptions {
  priority?: "high" | "low";
  source?: string;
  idempotency_key?: string;
  asset_ids?: readonly string[];
}

export interface SendReceipt {
  session_id: string;
  message_id: string;
  warnings: string[];
}

export class SessionConnection {
  private mirror: SessionMirror;
  private stopStream: (() => void) | undefined;
  private disposed = false;
  private generation = 0;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private retryWake: (() => void) | undefined;
  private attended = false;
  private readonly streamHandlers = new Map<string, MessageStream>();

  private constructor(
    readonly session_id: string,
    private readonly onUpdate: (snapshot: SessionMirrorSnapshot) => void,
  ) {
    this.mirror = new SessionMirror(session_id);
  }

  static async open(
    session_id: string,
    onUpdate: (snapshot: SessionMirrorSnapshot) => void,
  ): Promise<SessionConnection> {
    const connection = new SessionConnection(session_id, onUpdate);
    try {
      await connection.start();
    } catch (error) {
      connection.dispose();
      throw error;
    }
    return connection;
  }

  get snapshot(): SessionMirrorSnapshot {
    return this.mirror.snapshot();
  }

  get view(): SessionView | null {
    return this.mirror.session;
  }

  streamOf(message_id: string): MessageStream {
    const live = this.streamHandlers.get(message_id);
    if (live !== undefined) return live;
    return this.mirror.streamOf(message_id);
  }

  get workspace_id(): string | null {
    return this.mirror.session?.workspace_id ?? null;
  }

  async send(content: string, options: SendOptions = {}): Promise<SendReceipt> {
    const sections = withAssetSections(content, options.asset_ids ?? []);
    const receipt = await sessionApi.push(this.session_id, sections, {
      ...(options.priority === undefined ? {} : { priority: options.priority }),
      ...(options.source === undefined ? {} : { source: options.source }),
      ...(options.idempotency_key === undefined
        ? {}
        : { idempotency_key: options.idempotency_key }),
    });
    return { session_id: receipt.session_id, message_id: receipt.message_id, warnings: [] };
  }

  async cancel(): Promise<void> {
    const { session } = await sessionApi.cancel(this.session_id);
    this.applyView(session);
  }

  async close(): Promise<void> {
    const { session } = await sessionApi.close(this.session_id);
    this.applyView(session);
  }

  async wake(): Promise<void> {
    await sessionApi.wake(this.session_id);
    this.generation += 1;
    this.cancelRetry();
    this.stopStream?.();
    this.stopStream = undefined;
    this.streamHandlers.clear();
    this.mirror = new SessionMirror(this.session_id);
    await this.start();
  }

  async continueRun(): Promise<void> {
    const { session } = await sessionApi.continueRun(this.session_id);
    this.applyView(session);
  }

  async gates(request: { input_paused?: boolean; output_paused?: boolean }): Promise<void> {
    const { session } = await sessionApi.gates(this.session_id, request);
    this.applyView(session);
  }

  async clearInbox(): Promise<number> {
    const { cleared } = await sessionApi.clearInbox(this.session_id);
    return cleared;
  }

  async setModel(request: { model_id?: string; reasoning_level?: string | null }): Promise<void> {
    const { session } = await sessionApi.setModel(this.session_id, request);
    this.applyView(session);
  }

  async rename(name: string): Promise<void> {
    const { session } = await sessionApi.rename(this.session_id, name);
    this.applyView(session);
  }

  async pin(pinned?: boolean): Promise<void> {
    const { session } = await sessionApi.pin(this.session_id, pinned);
    this.applyView(session);
  }

  async retitle(): Promise<string | null> {
    const { session, why } = await sessionApi.retitle(this.session_id);
    this.applyView(session);
    return why === undefined ? session.name : null;
  }

  async setAutoHandoff(mode: "off" | "on" | "smart"): Promise<void> {
    const { session } = await sessionApi.updateAutoHandoff(this.session_id, mode);
    this.applyView(session);
  }

  async updateThresholds(
    handoff_threshold: number | null,
    guard_threshold: number | null,
  ): Promise<void> {
    const { session } = await sessionApi.updateThresholds(
      this.session_id,
      handoff_threshold,
      guard_threshold,
    );
    this.applyView(session);
  }

  async rewind(message_id: string): Promise<{ content: string; removed: number }> {
    const receipt = await sessionApi.rewind(this.session_id, message_id);
    const content =
      typeof receipt.content === "string" ? receipt.content : extractText(receipt.content);
    return { content, removed: receipt.removed };
  }

  async remove(): Promise<void> {
    await sessionApi.remove(this.session_id);
    this.dispose();
  }

  async handoffStart(mode?: "self" | "summary"): Promise<void> {
    const { session } = await handoffApi.start(this.session_id, mode);
    this.applyView(session);
  }

  async handoffCancel(): Promise<void> {
    const { session } = await handoffApi.cancel(this.session_id);
    this.applyView(session);
  }

  async answerForm(form_id: string, answer: FormAnswer): Promise<void> {
    await formApi.answer(form_id, answer);
    this.mirror.replaceForms(this.mirror.forms.filter((form) => form.id !== form_id));
    this.notify();
  }

  async clearNotices(): Promise<void> {
    await noticeApi.clear(this.session_id);
    this.mirror.clearNotices();
    this.notify();
  }

  async deleteNotice(noticeId: string): Promise<void> {
    await noticeApi.delete(noticeId);
    this.mirror.removeNotice(noticeId);
    this.notify();
  }

  async reloadWorkspace(): Promise<WorkspaceReloadReport> {
    const workspace_id = this.workspace_id;
    if (workspace_id === null) throw new Error("当前会话没有工作空间");
    return await workspaceApi.reload(workspace_id);
  }

  setAttended(attended: boolean): void {
    if (this.attended === attended) return;
    if (attended && this.disposed) return;
    this.attended = attended;
    void sessionApi.attend(this.session_id, attended).catch((error: unknown) => {
      console.warn(`无法上报会话在场状态：${errorText(error)}`);
    });
  }

  dispose(): void {
    if (this.disposed) return;
    this.attended = false;
    this.disposed = true;
    this.generation += 1;
    this.cancelRetry();
    this.stopStream?.();
    this.stopStream = undefined;
    this.streamHandlers.clear();
  }

  private async start(): Promise<void> {
    const gen = this.generation;
    this.mirror.applyOpen(await sessionApi.open(this.session_id));
    this.notify();
    await this.attach(gen);
    try {
      const { forms } = await formApi.list(this.session_id);
      this.mirror.replaceForms(forms);
    } catch (error) {
      console.warn(`无法补读表单：${errorText(error)}`);
    }
    try {
      const { notices } = await noticeApi.list(this.session_id);
      for (const notice of notices) {
        this.mirror.apply({
          session_id: this.session_id,
          update: { sessionUpdate: "_notice", notice },
        });
      }
    } catch (error) {
      console.warn(`无法补读通知：${errorText(error)}`);
    }
    this.notify();
    this.attendAgain();
  }

  private async attach(gen: number): Promise<void> {
    const refused = await this.tryAttach(gen);
    if (refused === undefined) return;
    if (hostCodeOf(refused) !== "session-missing") throw refused;
    await sessionApi.wake(this.session_id);
    if (this.disposed || gen !== this.generation) return;
    this.mirror.applyOpen(await sessionApi.open(this.session_id));
    this.notify();
    const again = await this.tryAttach(gen);
    if (again !== undefined) throw again;
  }

  private async tryAttach(gen: number): Promise<unknown> {
    let ended: StreamEnd | undefined;
    let resolveOutcome: () => void = () => {};
    const outcome = new Promise<void>((resolve) => {
      resolveOutcome = resolve;
    });
    let settled = false;
    let stop: () => void = () => {};
    const finish = (next: StreamEnd, live: () => void): void => {
      if (ended !== undefined) return;
      ended = next;
      resolveOutcome();
      if (settled) live();
    };
    stop = await sessionApi.update(this.session_id, {
      onData: (frame: SessionUpdateFrame) => {
        this.mirror.apply(frame);
        this.notify();
        resolveOutcome();
      },
      onError: (payload) => {
        finish({ kind: "lost", cause: payload }, () => {
          if (this.stopStream !== stop) return;
          this.stopStream = undefined;
          this.handleStreamLost(payload);
        });
      },
      onComplete: () => {
        finish({ kind: "completed" }, () => {
          if (this.stopStream !== stop) return;
          this.stopStream = undefined;
          this.mirror.end("completed");
          this.notify();
        });
      },
    });

    await outcome;
    settled = true;
    if (ended === undefined) {
      if (this.disposed || gen !== this.generation) {
        stop();
        return undefined;
      }
      this.stopStream = stop;
      return undefined;
    }
    stop();
    if (ended.kind === "lost") return ended.cause;
    return new Error(`会话「${this.session_id}」的更新流已关闭`);
  }

  private handleStreamLost(cause: unknown): void {
    if (this.disposed) return;
    if (hostCodeOf(cause) === "session-missing") {
      this.markGone();
      return;
    }
    void this.reattachLoop(this.generation);
  }

  private markGone(): void {
    if (this.disposed) return;
    this.mirror.apply({
      session_id: this.session_id,
      update: { sessionUpdate: "_session", session: null },
    });
    this.mirror.end("completed");
    this.notify();
  }

  private async reattachLoop(gen: number): Promise<void> {
    let attempt = 0;
    while (!this.disposed && gen === this.generation && this.stopStream === undefined) {
      const delay = REATTACH_DELAYS_MS[Math.min(attempt, REATTACH_DELAYS_MS.length - 1)]!;
      await this.waitRetry(delay);
      if (this.disposed || gen !== this.generation || this.stopStream !== undefined) return;
      try {
        await sessionApi.open(this.session_id).then((opened) => {
          if (this.disposed || gen !== this.generation) return;
          this.mirror.applyOpen(opened);
          this.notify();
        });
        if (this.disposed || gen !== this.generation || this.stopStream !== undefined) return;
        if (this.mirror.ended !== null) return;
        const refused = await this.tryAttach(gen);
        if (refused === undefined) return;
        if (hostCodeOf(refused) === "session-missing") {
          this.markGone();
          return;
        }
      } catch (error) {
        if (hostCodeOf(error) === "session-missing") {
          this.markGone();
          return;
        }
      }
      attempt += 1;
    }
  }

  private waitRetry(ms: number): Promise<void> {
    return new Promise<void>((resolve) => {
      const finish = (): void => {
        if (this.retryTimer !== undefined) clearTimeout(this.retryTimer);
        this.retryTimer = undefined;
        if (this.retryWake === finish) this.retryWake = undefined;
        resolve();
      };
      this.retryWake = finish;
      this.retryTimer = setTimeout(finish, ms);
      this.retryTimer.unref?.();
    });
  }

  private cancelRetry(): void {
    this.retryWake?.();
  }

  private applyView(view: SessionView): void {
    this.mirror.apply({
      session_id: this.session_id,
      update: { sessionUpdate: "_session", session: view },
    });
    this.notify();
  }

  private notify(): void {
    if (this.disposed) return;
    this.onUpdate(this.mirror.snapshot());
  }

  private attendAgain(): void {
    if (this.disposed || !this.attended) return;
    void sessionApi.attend(this.session_id, true).catch((error: unknown) => {
      console.warn(`无法上报会话在场状态：${errorText(error)}`);
    });
  }


}

function extractText(content: unknown[]): string {
  const parts: string[] = [];
  for (const section of content) {
    if (typeof section === "object" && section !== null) {
      const record = section as Record<string, unknown>;
      if (record["type"] === "text" && typeof record["text"] === "string") {
        parts.push(record["text"]);
      }
    }
  }
  return parts.join("\n");
}
