import { defineStore } from "pinia";

import type { AttentionItem } from "@ai-zen/desktop-shared";
import type { FormRequest } from "@ai-zen/agents-sdk";

import { errorText } from "../apis/host.js";
import { formApi, noticeApi } from "../apis/index.js";
import { sessionLabel } from "../lib/status.js";
import { useChatStore } from "./chat.js";
import { useSessionsStore } from "./sessions.js";

const POLL_MS = 4_000;

let timer: ReturnType<typeof setInterval> | undefined;
let generation = 0;

function isHandoffForm(form: FormRequest): boolean {
  const mode = form.requestedSchema.properties["mode"];
  if (mode === undefined || mode.type !== "string" || mode.enum === undefined) return false;
  return mode.enum.includes("self") && mode.enum.includes("summary") && mode.enum.includes("no");
}

function noticeTitle(level: string, code: string): string {
  if (code === "async-task-finished") return "异步任务结束";
  if (code === "async-task-failed") return "异步任务失败";
  if (level === "error") return "失败通知";
  if (level === "warning") return "警告通知";
  if (level === "success") return "完成通知";
  return "通知";
}

export const useAttentionStore = defineStore("attention", {
  state: () => ({
    items: [] as AttentionItem[],
  }),

  getters: {
    pendingCount: (state): number => state.items.length,
    activeCount: (state): number => state.items.filter((item) => item.silent !== true).length,
  },

  actions: {
    start(): void {
      this.stop();
      const gen = ++generation;
      void this.refresh(gen);
      timer = setInterval(() => {
        if (gen !== generation) return;
        void this.refresh(gen);
      }, POLL_MS);
    },

    stop(): void {
      generation += 1;
      if (timer !== undefined) clearInterval(timer);
      timer = undefined;
      this.items = [];
      void window.electronAPI.app.attention.update([]).catch(() => undefined);
    },

    async refresh(gen = generation): Promise<void> {
      const sessionsStore = useSessionsStore();
      const chatStore = useChatStore();
      try {
        const [formsResult, noticesResult] = await Promise.all([
          formApi.pending(),
          noticeApi.list(),
        ]);
        if (gen !== generation) return;
        const activeId = chatStore.activeSessionId;
        const nameOf = (sessionId: string | null): string | undefined => {
          if (sessionId === null) return undefined;
          const session = sessionsStore.byId[sessionId];
          return session === undefined ? undefined : sessionLabel(session);
        };
        const silentOf = (sessionId: string | null): boolean =>
          sessionId !== null && sessionId === activeId;
        const items: AttentionItem[] = [];

        for (const form of formsResult.forms) {
          const handoff = isHandoffForm(form);
          items.push({
            id: `form:${form.id}`,
            kind: handoff ? "handoff" : "form",
            session_id: form.session_id,
            ...(nameOf(form.session_id) === undefined
              ? {}
              : { session_name: nameOf(form.session_id) }),
            title: handoff ? "交接等待确认" : "表单等待作答",
            detail: form.message,
            level: "warning",
            created_at: form.created_at,
            silent: silentOf(form.session_id),
          });
        }

        for (const notice of noticesResult.notices) {
          const sessionId = notice.session_id ?? null;
          items.push({
            id: `notice:${notice.id}`,
            kind: "notice",
            session_id: sessionId,
            ...(nameOf(sessionId) === undefined ? {} : { session_name: nameOf(sessionId) }),
            title: noticeTitle(notice.level, notice.code),
            detail: notice.message,
            level: notice.level,
            created_at: notice.created_at,
            silent: silentOf(sessionId),
          });
        }

        for (const session of sessionsStore.all) {
          if (!session.handing_off) continue;
          if (formsResult.forms.some((form) => form.session_id === session.id)) continue;
          items.push({
            id: `handoff:${session.id}`,
            kind: "handoff",
            session_id: session.id,
            session_name: sessionLabel(session),
            title: "正在交接",
            detail: "会话正在交接中",
            level: "info",
            created_at: session.updated_at,
            silent: silentOf(session.id),
          });
        }

        items.sort((a, b) => b.created_at - a.created_at);
        this.items = items;
        await window.electronAPI.app.attention.update(items);
        if (gen !== generation) return;
      } catch (error) {
        console.warn(`刷新「需要你」列表失败：${errorText(error)}`);
      }
    },

    async dismiss(noticeId: string): Promise<void> {
      await noticeApi.delete(noticeId);
      this.items = this.items.filter((item) => item.id !== `notice:${noticeId}`);
      await window.electronAPI.app.attention.update(this.items);
    },

    async clearNotices(): Promise<void> {
      await noticeApi.clear();
      this.items = this.items.filter((item) => item.kind !== "notice");
      await window.electronAPI.app.attention.update(this.items);
    },
  },
});
