import { defineStore } from "pinia";

import type {
  ConnectionProbe,
  ConnectionSettings,
  ConnectionState,
} from "@ai-zen/desktop-shared";
import { CONNECTION_STATE_CHANNEL } from "@ai-zen/desktop-shared";
import { errorText } from "../apis/host.js";
import { useUiStore } from "./ui.js";
import { useWorkspaceStore } from "./workspace.js";
import { useSessionsStore } from "./sessions.js";
import { useChatStore } from "./chat.js";

export const useConnectionStore = defineStore("connection", {
  state: () => ({
    settings: { mode: "local" } as ConnectionSettings,
    probe: null as ConnectionProbe | null,
    saving: false,
    testing: false,
    state: null as ConnectionState | null,
    reconnecting: false,
  }),

  getters: {
    isReady: (state): boolean => state.state?.status === "ready",
    isUnset: (state): boolean => state.state?.status === "unset",
  },

  actions: {
    async load() {
      try {
        this.settings = await window.electronAPI.connection.get();
      } catch (error) {
        console.error(`[connection] get: ${errorText(error)}`);
        throw error;
      }
    },

    async save(next: ConnectionSettings) {
      this.saving = true;
      try {
        const saved = await window.electronAPI.connection.save(next);
        this.settings = saved.settings;
        this.probe = null;
        await this.refreshServerData();
      } finally {
        this.saving = false;
      }
    },

    async test(candidate: { url: string; token?: string }) {
      this.testing = true;
      this.probe = null;
      try {
        this.probe = await window.electronAPI.connection.test(candidate);
      } finally {
        this.testing = false;
      }
    },

    resetProbe() {
      this.probe = null;
    },

    async startWatching(): Promise<() => void> {
      this.state = await window.electronAPI.connection.state();
      const listener = (payload: unknown): void => {
        this.state = payload as ConnectionState;
      };
      window.electronAPI.on(CONNECTION_STATE_CHANNEL, listener);
      return () => window.electronAPI.off(CONNECTION_STATE_CHANNEL, listener);
    },

    async reconnect() {
      this.reconnecting = true;
      try {
        this.state = await window.electronAPI.connection.reconnect();
      } finally {
        this.reconnecting = false;
      }
    },

    async refreshServerData() {
      const uiStore = useUiStore();
      const workspaceStore = useWorkspaceStore();
      const sessionsStore = useSessionsStore();
      const chatStore = useChatStore();
      chatStore.reset();
      sessionsStore.stopWatching();
      await uiStore.loadOptions();
      await workspaceStore.load();
      await sessionsStore.startWatching();
    },
  },
});
