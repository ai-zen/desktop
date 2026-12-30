import { defineStore } from "pinia";

import type {
  EndpointRow,
  ImageModelRow,
  SettingRowWithLayer,
  TextModelRow,
} from "@ai-zen/agents-sdk";

import { agentsApi, modelsApi, settingsApi } from "../apis/index.js";

export type ViewName = "guide" | "main" | "settings";

export interface AgentOption {
  id: string;
  name: string;
  description?: string;
  document: Record<string, unknown>;
}

export const useUiStore = defineStore("ui", {
  state: () => ({
    currentView: "main" as ViewName,
    endpoints: [] as EndpointRow[],
    textModels: [] as TextModelRow[],
    imageModels: [] as ImageModelRow[],
    agents: [] as AgentOption[],
    settings: [] as SettingRowWithLayer[],
  }),

  getters: {
    models: (state): TextModelRow[] => state.textModels,
    hasApiKey: (state): boolean =>
      state.endpoints.some((endpoint) => (endpoint.api_key ?? "").trim() !== ""),
    defaultModel: (state): string | null => {
      const row = state.settings.find((item) => item.key === "default_model");
      const value = row?.value ?? row?.default;
      return typeof value === "string" && value !== "" ? value : null;
    },
    defaultAgent: (state): string | null => {
      const row = state.settings.find((item) => item.key === "default_agent");
      const value = row?.value ?? row?.default;
      return typeof value === "string" && value !== "" ? value : null;
    },
    agentDocument: (state) => (agentId: string | null | undefined) => {
      if (agentId === null || agentId === undefined) return null;
      return state.agents.find((agent) => agent.id === agentId)?.document ?? null;
    },
  },

  actions: {
    setView(view: ViewName) {
      this.currentView = view;
    },

    async loadOptions() {
      const [endpoints, textModels, imageModels, agents, settings] = await Promise.all([
        modelsApi.endpoints.list(),
        modelsApi.textModels.list(),
        modelsApi.imageModels.list(),
        agentsApi.list(),
        settingsApi.get(),
      ]);
      this.endpoints = endpoints.endpoints;
      this.textModels = textModels.text_models;
      this.imageModels = imageModels.image_models;
      this.settings = settings.settings;
      this.agents = agents.agents
        .map((document) => ({
          id: typeof document["id"] === "string" ? document["id"] : "",
          name:
            typeof document["name"] === "string" && document["name"] !== ""
              ? document["name"]
              : typeof document["id"] === "string"
                ? document["id"]
                : "",
          description:
            typeof document["description"] === "string" ? document["description"] : undefined,
          document,
        }))
        .filter((agent) => agent.id !== "");
    },
  },
});
