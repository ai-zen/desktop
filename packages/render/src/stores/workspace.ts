import { defineStore } from "pinia";

import type { WorkspaceRow } from "@ai-zen/agents-sdk";

import { workspaceApi, type WorkspaceReloadReport } from "../apis/index.js";

export const useWorkspaceStore = defineStore("workspace", {
  state: () => ({
    workspaces: [] as WorkspaceRow[],
    activeWorkspaceId: "",
    loaded: false,
  }),

  getters: {
    activeWorkspace: (state): WorkspaceRow | undefined =>
      state.workspaces.find((workspace) => workspace.id === state.activeWorkspaceId),
  },

  actions: {
    async load() {
      const { workspaces } = await workspaceApi.list();
      this.workspaces = workspaces;
      this.loaded = true;
      if (!this.workspaces.some((workspace) => workspace.id === this.activeWorkspaceId)) {
        this.activeWorkspaceId = this.workspaces[0]?.id ?? "";
      }
    },

    async create(input: { name?: string; cwd?: string }) {
      let cwd = input.cwd?.trim() ?? "";
      if (cwd === "") cwd = await window.electronAPI.defaultDirectory();
      const { workspace } = await workspaceApi.ensure(cwd, input.name?.trim() || undefined);
      await this.load();
      this.activeWorkspaceId = workspace.id;
      return workspace;
    },

    async rename(id: string, name: string) {
      await workspaceApi.rename(id, name);
      const row = this.workspaces.find((workspace) => workspace.id === id);
      if (row !== undefined) row.name = name;
    },

    async remove(id: string) {
      await workspaceApi.remove(id);
      this.workspaces = this.workspaces.filter((workspace) => workspace.id !== id);
      if (this.activeWorkspaceId === id) {
        this.activeWorkspaceId = this.workspaces[0]?.id ?? "";
      }
    },

    async reload(id: string): Promise<WorkspaceReloadReport> {
      return await workspaceApi.reload(id);
    },

    setActive(id: string) {
      this.activeWorkspaceId = id;
    },
  },
});
