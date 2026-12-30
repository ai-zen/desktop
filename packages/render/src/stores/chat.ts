import { defineStore } from "pinia";
import { ElMessage } from "element-plus";

import type { FormAnswer, NoticeRow } from "@ai-zen/agents-sdk";

import { errorText } from "../apis/host.js";
import {
  emptyMirrorSnapshot,
  type MessageStream,
  type SessionMirrorSnapshot,
} from "../lib/sessionMirror.js";
import { SessionConnection, type SendOptions } from "../lib/sessionClient.js";
import { IDLE_RATE, SessionRateSampler, type RateSample } from "../lib/status.js";

let connection: SessionConnection | null = null;
let sampler = new SessionRateSampler();
const seenNotices = new Set<string>();
let noticesSeeded = false;
let openGeneration = 0;

export const useChatStore = defineStore("chat", {
  state: () => ({
    activeSessionId: "",
    snapshot: null as SessionMirrorSnapshot | null,
    opening: false,
    error: "",
    rate: IDLE_RATE as RateSample,
  }),

  getters: {
    view: (state) => state.snapshot?.session ?? null,
    alive: (state): boolean => state.snapshot?.alive === true,
    working: (state): boolean => state.snapshot?.status?.state === "working",
    pending: (state): boolean => state.snapshot?.status?.state === "pending",
    handingOff: (state): boolean => state.snapshot?.handing_off === true,
    inputPaused: (state): boolean => state.snapshot?.input_paused === true,
    outputPaused: (state): boolean => state.snapshot?.output_paused === true,
    messages: (state) => state.snapshot?.messages ?? [],
    inbox: (state) => state.snapshot?.inbox ?? [],
    forms: (state) => state.snapshot?.forms ?? [],
    asyncTasks: (state) => state.snapshot?.async_tasks ?? [],
    notices: (state) => state.snapshot?.notices ?? [],
    statusError: (state): string => {
      const error = state.snapshot?.status?.error;
      if (error !== undefined) return error.message;
      if (state.snapshot?.status?.stopReason === "error") return "这一轮回答出错了";
      return "";
    },
  },

  actions: {
    streamOf(message_id: string): MessageStream {
      return connection?.streamOf(message_id) ?? { text: "", reasoning: "" };
    },

    sampleRate() {
      if (connection === null || this.snapshot === null) {
        this.rate = IDLE_RATE;
        return;
      }
      this.rate = sampler.sample({
        messages: this.snapshot.messages,
        state: this.snapshot.alive === false ? null : this.snapshot.status?.state ?? null,
        streamOf: (id) => connection?.streamOf(id) ?? { text: "", reasoning: "" },
      });
    },

    async openSession(session_id: string, force = false): Promise<void> {
      if (!force && this.activeSessionId === session_id && connection !== null) return;
      const generation = ++openGeneration;
      this.closeActive(false);
      this.activeSessionId = session_id;
      this.opening = true;
      this.error = "";
      this.snapshot = emptyMirrorSnapshot(session_id);
      seenNotices.clear();
      noticesSeeded = false;
      sampler = new SessionRateSampler();
      this.rate = IDLE_RATE;
      try {
        const opened = await SessionConnection.open(session_id, (snapshot) => {
          if (generation !== openGeneration) return;
          this.applySnapshot(snapshot);
        });
        if (generation !== openGeneration) {
          opened.dispose();
          return;
        }
        connection = opened;
        opened.setAttended(true);
        this.applySnapshot(opened.snapshot);
      } catch (error) {
        if (generation === openGeneration) {
          this.error = errorText(error);
          this.activeSessionId = "";
          this.snapshot = null;
        }
        throw error;
      } finally {
        if (generation === openGeneration) this.opening = false;
      }
    },

    async refreshActive(): Promise<void> {
      if (this.activeSessionId === "") return;
      await this.openSession(this.activeSessionId, true);
    },

    applySnapshot(snapshot: SessionMirrorSnapshot): void {
      this.snapshot = snapshot;
      const existingNotices = snapshot.notices;
      if (!noticesSeeded) {
        for (const notice of existingNotices) seenNotices.add(notice.id);
        noticesSeeded = true;
      }
      for (const notice of existingNotices) {
        if (seenNotices.has(notice.id)) continue;
        seenNotices.add(notice.id);
        toastNotice(notice);
      }
      this.sampleRate();
    },

    closeActive(resetId = true): void {
      openGeneration += 1;
      if (connection !== null) {
        connection.setAttended(false);
        connection.dispose();
        connection = null;
      }
      if (resetId) this.activeSessionId = "";
      this.snapshot = null;
      this.opening = false;
      this.error = "";
      this.rate = IDLE_RATE;
      seenNotices.clear();
      noticesSeeded = false;
      sampler = new SessionRateSampler();
    },

    reset(): void {
      this.closeActive();
    },

    requireConnection(): SessionConnection {
      if (connection === null) throw new Error("当前没有打开的会话");
      return connection;
    },

    async send(content: string, options: SendOptions = {}) {
      this.error = "";
      return await this.requireConnection().send(content, options);
    },

    async cancel(): Promise<void> {
      await this.requireConnection().cancel();
    },

    async wake(): Promise<void> {
      await this.requireConnection().wake();
    },

    async closeSession(): Promise<void> {
      await this.requireConnection().close();
    },

    async continueRun(): Promise<void> {
      await this.requireConnection().continueRun();
    },

    async gates(request: { input_paused?: boolean; output_paused?: boolean }): Promise<void> {
      await this.requireConnection().gates(request);
    },

    async clearInbox(): Promise<number> {
      return await this.requireConnection().clearInbox();
    },

    async setModel(request: { model_id?: string; reasoning_level?: string | null }): Promise<void> {
      await this.requireConnection().setModel(request);
    },

    async rename(name: string): Promise<void> {
      await this.requireConnection().rename(name);
    },

    async pin(pinned?: boolean): Promise<void> {
      await this.requireConnection().pin(pinned);
    },

    async retitle(): Promise<string | null> {
      return await this.requireConnection().retitle();
    },

    async setAutoHandoff(mode: "off" | "on" | "smart"): Promise<void> {
      await this.requireConnection().setAutoHandoff(mode);
    },

    async rewind(message_id: string): Promise<{ content: string; removed: number }> {
      const result = await this.requireConnection().rewind(message_id);
      await this.refreshActive();
      return result;
    },

    async handoffStart(mode?: "self" | "summary"): Promise<void> {
      await this.requireConnection().handoffStart(mode);
    },

    async handoffCancel(): Promise<void> {
      await this.requireConnection().handoffCancel();
    },

    async updateThresholds(handoff: number | null, guard: number | null): Promise<void> {
      await this.requireConnection().updateThresholds(handoff, guard);
    },

    async answerForm(form_id: string, answer: FormAnswer): Promise<void> {
      await this.requireConnection().answerForm(form_id, answer);
    },

    async clearNotices(): Promise<void> {
      await this.requireConnection().clearNotices();
    },

    async deleteNotice(noticeId: string): Promise<void> {
      await this.requireConnection().deleteNotice(noticeId);
    },

    async reloadWorkspace() {
      return await this.requireConnection().reloadWorkspace();
    },
  },
});

function toastNotice(notice: NoticeRow): void {
  if (notice.level === "error") ElMessage.error(notice.message);
  else if (notice.level === "warning") ElMessage.warning(notice.message);
  else if (notice.level === "success") ElMessage.success(notice.message);
  else ElMessage.info(notice.message);
}

