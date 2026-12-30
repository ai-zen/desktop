import { defineStore } from "pinia";

import type { SessionView, SessionWatchFrame } from "@ai-zen/agents-sdk";

import { sessionApi } from "../apis/index.js";
import { errorText } from "../apis/host.js";

let stopWatch: (() => void) | null = null;
let watchGeneration = 0;

export const useSessionsStore = defineStore("sessions", {
  state: () => ({
    byId: {} as Record<string, SessionView>,
    loaded: false,
  }),

  getters: {
    all: (state): SessionView[] =>
      Object.values(state.byId).sort((a, b) => {
        if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
        return b.updated_at - a.updated_at;
      }),
    ofWorkspace: (state) => (workspaceId: string): SessionView[] =>
      Object.values(state.byId)
        .filter((session) => session.workspace_id === workspaceId)
        .sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          return b.updated_at - a.updated_at;
        }),
  },

  actions: {
    async startWatching(): Promise<void> {
      this.stopWatching();
      const generation = ++watchGeneration;
      const stop = await sessionApi.watch({
        onData: (frame: SessionWatchFrame) => {
          if (generation !== watchGeneration) return;
          this.applyFrame(frame);
        },
        onError: (error) => {
          if (generation !== watchGeneration) return;
          console.warn(`session.watch 中断：${error.message}`);
        },
        onComplete: () => {
          if (generation !== watchGeneration) return;
          console.warn("session.watch 已结束");
        },
      });
      if (generation !== watchGeneration) {
        stop();
        return;
      }
      stopWatch = stop;
      this.loaded = true;
    },

    stopWatching(): void {
      watchGeneration += 1;
      stopWatch?.();
      stopWatch = null;
      this.loaded = false;
    },

    applyFrame(frame: SessionWatchFrame): void {
      if (frame.kind === "snapshot") {
        const next: Record<string, SessionView> = {};
        for (const row of frame.sessions) next[row.id] = row;
        this.byId = next;
        return;
      }
      if (frame.kind === "changed") {
        this.byId = { ...this.byId, [frame.session.id]: frame.session };
        return;
      }
      const next = { ...this.byId };
      delete next[frame.session_id];
      this.byId = next;
    },

    async refresh(): Promise<void> {
      const { sessions } = await sessionApi.list();
      const next: Record<string, SessionView> = {};
      for (const row of sessions) next[row.id] = row;
      this.byId = next;
    },

    upsert(session: SessionView): void {
      this.byId = { ...this.byId, [session.id]: session };
    },

    removeLocal(session_id: string): void {
      const next = { ...this.byId };
      delete next[session_id];
      this.byId = next;
    },

    async create(workspace_id: string, agent_id?: string): Promise<SessionView> {
      try {
        const { session } = await sessionApi.create(workspace_id, agent_id);
        this.upsert(session);
        return session;
      } catch (error) {
        console.warn(`创建会话失败：${errorText(error)}`);
        throw error;
      }
    },
  },
});
