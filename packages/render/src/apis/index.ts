import type {
  AssetRow,
  AutoHandoff,
  CredentialRow,
  EndpointRow,
  FormAnswer,
  FormRequest,
  ImageModelRow,
  McpLayer,
  McpServer,
  NoticeRow,
  ScheduleMissed,
  ScheduleRow,
  ScheduleRuleInput,
  ScheduleTarget,
  SearchHit,
  SessionUpdateFrame,
  SessionView,
  SessionWatchFrame,
  SessionWireRow,
  SettingRowWithLayer,
  TextModelRow,
  WorkspaceRow,
} from "@ai-zen/agents-sdk";

import type { HostRpcErrorPayload } from "@ai-zen/desktop-shared";
import { hostMutate, hostQuery, hostSubscribe } from "./host.js";
import type { SessionOpenView } from "../lib/sessionMirror.js";

export interface SessionContextView {
  session_id: string;
  workspace_id: string;
  cwd: string;
  agent_id: string;
  model_id: string | null;
  reasoning_level: string | null;
  memory_file: string;
  tools: string[];
  skills: string[];
  mcps: string[];
}

export interface WorkspaceReloadReport {
  workspace_id: string;
  cwd: string;
  live: boolean;
  reread: { models: boolean; agents: boolean };
  errors: { stage: string; reason: string }[];
  sources: { id: string; counts: Record<string, number>; failed: boolean }[];
  available: Record<string, number>;
  not_refreshed: { workspace_id: string; cwd: string; live: boolean }[];
}

export const workspaceApi = {
  list: () => hostQuery<{ workspaces: WorkspaceRow[] }>("workspace.list"),
  ensure: (cwd: string, name?: string) =>
    hostMutate<{ workspace: WorkspaceRow }>(
      "workspace.ensure",
      name === undefined || name === "" ? { cwd } : { cwd, name },
    ),
  remove: (workspace_id: string) =>
    hostMutate<{ sessions: string[]; message_count: number; inbox_count: number }>(
      "workspace.remove",
      { workspace_id },
    ),
  rename: (workspace_id: string, name: string) =>
    hostMutate<{ workspace: WorkspaceRow }>("workspace.rename", { workspace_id, name }),
  reload: (workspace_id: string, tool_change?: "refresh" | "hint") =>
    hostMutate<WorkspaceReloadReport>(
      "workspace.reload",
      tool_change === undefined ? { workspace_id } : { workspace_id, tool_change },
    ),
  files: (workspace_id: string, query?: string) =>
    hostQuery<{ state: "scanning" | "ready"; files: string[] }>(
      "workspace.files",
      query === undefined || query === "" ? { workspace_id } : { workspace_id, query },
    ),
};

export const sessionApi = {
  list: (workspace_id?: string) =>
    hostQuery<{ sessions: SessionView[] }>(
      "session.list",
      workspace_id === undefined ? {} : { workspace_id },
    ),
  create: (workspace_id: string, agent_id?: string) =>
    hostMutate<{ session: SessionView }>(
      "session.create",
      agent_id === undefined || agent_id === "" ? { workspace_id } : { workspace_id, agent_id },
    ),
  open: (session_id: string) => hostQuery<SessionOpenView>("session.open", { session_id }),
  context: (session_id: string) =>
    hostQuery<{ context: SessionContextView }>("session.context", { session_id }),
  update: (
    session_id: string,
    handlers: {
      onData: (frame: SessionUpdateFrame) => void;
      onError?: (error: HostRpcErrorPayload) => void;
      onComplete?: () => void;
    },
  ) => hostSubscribe<SessionUpdateFrame>("session.update", { session_id }, handlers),
  watch: (handlers: {
    onData: (frame: SessionWatchFrame) => void;
    onError?: (error: HostRpcErrorPayload) => void;
    onComplete?: () => void;
  }) => hostSubscribe<SessionWatchFrame>("session.watch", undefined, handlers),
  push: (
    session_id: string,
    content: string | unknown[],
    options: { priority?: "high" | "low"; source?: string; idempotency_key?: string } = {},
  ) =>
    hostMutate<{ session_id: string; message_id: string }>("session.push", {
      session_id,
      content,
      ...options,
    }),
  clearInbox: (session_id: string) =>
    hostMutate<{ cleared: number }>("session.clearInbox", { session_id }),
  cancel: (session_id: string) =>
    hostMutate<{ session: SessionView }>("session.cancel", { session_id }),
  continueRun: (session_id: string) =>
    hostMutate<{ session: SessionView }>("session.continue", { session_id }),
  gates: (session_id: string, gates: { input_paused?: boolean; output_paused?: boolean }) =>
    hostMutate<{ session: SessionView }>("session.gates", { session_id, ...gates }),
  close: (session_id: string) =>
    hostMutate<{ session: SessionView }>("session.close", { session_id }),
  wake: (session_id: string) =>
    hostMutate<{ session: SessionView }>("session.wake", { session_id }),
  rename: (session_id: string, name: string) =>
    hostMutate<{ session: SessionView }>("session.rename", { session_id, name }),
  pin: (session_id: string, pinned?: boolean) =>
    hostMutate<{ session: SessionView }>(
      "session.pin",
      pinned === undefined ? { session_id } : { session_id, pinned },
    ),
  setModel: (session_id: string, request: { model_id?: string; reasoning_level?: string | null }) =>
    hostMutate<{ session: SessionView }>("session.setModel", { session_id, ...request }),
  retitle: (session_id: string) =>
    hostMutate<{ session: SessionView; why?: "model-gave-nothing" | "row-changed" }>(
      "session.retitle",
      { session_id },
    ),
  rewind: (session_id: string, message_id: string) =>
    hostMutate<{ content: string | unknown[]; removed: number }>("session.rewind", {
      session_id,
      message_id,
    }),
  remove: (session_id: string) =>
    hostMutate<{
      message_count: number;
      asset_count: number;
      inbox_count: number;
      session_count: number;
    }>("session.delete", { session_id }),
  attend: (session_id: string, attended: boolean) =>
    hostMutate<{ session: SessionView }>("session.attend", { session_id, attended }),
  updateAutoHandoff: (session_id: string, auto_handoff: AutoHandoff) =>
    hostMutate<{ session: SessionView }>("session.updateAutoHandoff", {
      session_id,
      auto_handoff,
    }),
  updateThresholds: (
    session_id: string,
    handoff_threshold: number | null,
    guard_threshold: number | null,
  ) =>
    hostMutate<{ session: SessionView }>("session.updateThresholds", {
      session_id,
      handoff_threshold,
      guard_threshold,
    }),
  gc: () => hostMutate<{ reclaimed: number }>("session.gc"),
};

export const handoffApi = {
  start: (session_id: string, mode?: "self" | "summary") =>
    hostMutate<{ session: SessionView }>(
      "handoff.start",
      mode === undefined ? { session_id } : { session_id, mode },
    ),
  cancel: (session_id: string) =>
    hostMutate<{ session: SessionView }>("handoff.cancel", { session_id }),
};

export const formApi = {
  list: (session_id: string) => hostQuery<{ forms: FormRequest[] }>("form.list", { session_id }),
  pending: () => hostQuery<{ forms: FormRequest[] }>("form.pending"),
  answer: (form_id: string, answer: FormAnswer) =>
    hostMutate<{ form: FormRequest }>("form.answer", { form_id, answer }),
};

export const noticeApi = {
  list: (session_id?: string) =>
    hostQuery<{ notices: NoticeRow[] }>(
      "notice.list",
      session_id === undefined ? {} : { session_id },
    ),
  clear: (session_id?: string) =>
    hostMutate<{ cleared: number }>(
      "notice.clear",
      session_id === undefined ? {} : { session_id },
    ),
  delete: (noticeId: string) =>
    hostMutate<{ changed: boolean }>("notice.delete", { noticeId }),
};

export const agentsApi = {
  list: () => hostQuery<{ agents: Record<string, unknown>[] }>("agents.list"),
  create: (agent: Record<string, unknown>) =>
    hostMutate<{ agent: Record<string, unknown> }>("agents.create", { agent }),
  update: (agent_id: string, change: Record<string, unknown>) =>
    hostMutate<{ agent: Record<string, unknown> }>("agents.update", { agent_id, change }),
  remove: (agent_id: string) => hostMutate<{ changed: boolean }>("agents.delete", { agent_id }),
  reset: (agent_id: string) =>
    hostMutate<{ agent: Record<string, unknown> }>("agents.reset", { agent_id }),
};

export const settingsApi = {
  get: (workspace_id?: string) =>
    hostQuery<{ settings: SettingRowWithLayer[] }>(
      "settings.get",
      workspace_id === undefined ? undefined : { workspace_id },
    ),
  set: (key: string, value: unknown, layer?: "user" | "workspace", workspace_id?: string) =>
    hostMutate<{ setting: SettingRowWithLayer }>("settings.set", {
      key,
      value,
      ...(layer === undefined ? {} : { layer }),
      ...(workspace_id === undefined ? {} : { workspace_id }),
    }),
};

export const modelsApi = {
  endpoints: {
    list: () => hostQuery<{ endpoints: EndpointRow[] }>("models.endpoints.list"),
    create: (endpoint: Record<string, unknown>) =>
      hostMutate<{ endpoint: EndpointRow }>("models.endpoints.create", { endpoint }),
    update: (endpoint_id: string, change: Record<string, unknown>) =>
      hostMutate<{ endpoint: EndpointRow }>("models.endpoints.update", { endpoint_id, change }),
    remove: (endpoint_id: string) =>
      hostMutate<{ changed: boolean }>("models.endpoints.delete", { endpoint_id }),
  },
  textModels: {
    list: () => hostQuery<{ text_models: TextModelRow[] }>("models.text_models.list"),
    create: (textModel: Record<string, unknown>) =>
      hostMutate<{ textModel: TextModelRow }>("models.text_models.create", { textModel }),
    update: (text_model_id: string, change: Record<string, unknown>) =>
      hostMutate<{ textModel: TextModelRow }>("models.text_models.update", {
        text_model_id,
        change,
      }),
    remove: (text_model_id: string) =>
      hostMutate<{ changed: boolean }>("models.text_models.delete", { text_model_id }),
    reset: (text_model_id: string) =>
      hostMutate<{ textModel: TextModelRow }>("models.text_models.reset", { text_model_id }),
  },
  imageModels: {
    list: () => hostQuery<{ image_models: ImageModelRow[] }>("models.image_models.list"),
    create: (imageModel: Record<string, unknown>) =>
      hostMutate<{ imageModel: ImageModelRow }>("models.image_models.create", { imageModel }),
    update: (image_model_id: string, change: Record<string, unknown>) =>
      hostMutate<{ imageModel: ImageModelRow }>("models.image_models.update", {
        image_model_id,
        change,
      }),
    remove: (image_model_id: string) =>
      hostMutate<{ changed: boolean }>("models.image_models.delete", { image_model_id }),
    reset: (image_model_id: string) =>
      hostMutate<{ imageModel: ImageModelRow }>("models.image_models.reset", { image_model_id }),
  },
};

export type McpConnectionState = "disconnected" | "connecting" | "connected" | "error";

export const mcpApi = {
  list: (workspace_id: string) =>
    hostQuery<{ servers: { scope: McpLayer; server: McpServer }[] }>("mcp.servers.list", {
      workspace_id,
    }),
  status: (workspace_id: string) =>
    hostQuery<{ servers: { scope: McpLayer; server: McpServer; state: McpConnectionState }[] }>(
      "mcp.servers.status",
      { workspace_id },
    ),
  test: (workspace_id: string, server_id: string) =>
    hostMutate<{
      server_id: string;
      state: "connected";
      tools: number;
      resources: number;
      skills: number;
    }>("mcp.servers.test", { workspace_id, server_id }),
  save: (workspace_id: string, scope: McpLayer, server: McpServer) =>
    hostMutate<{ server: McpServer }>("mcp.servers.update", { workspace_id, scope, server }),
  remove: (workspace_id: string, scope: McpLayer, server_id: string) =>
    hostMutate<{ changed: boolean }>("mcp.servers.delete", { workspace_id, scope, server_id }),
};

export interface PluginRow {
  id: string;
  origin: "factory" | "user";
  enabled: boolean;
  state: "installed" | "disabled" | "failed";
  reason?: string;
}

export interface UserPluginsListing {
  plugins: PluginRow[];
  stateError?: string;
}

export const pluginsApi = {
  list: () => hostQuery<UserPluginsListing>("userPlugins.list"),
  setEnabled: (plugin_id: string, enabled: boolean) =>
    hostMutate<{ plugin: PluginRow }>("userPlugins.setEnabled", { plugin_id, enabled }),
  reload: () => hostMutate<UserPluginsListing>("userPlugins.reload"),
};

export const credentialsApi = {
  list: () => hostQuery<{ credentials: CredentialRow[] }>("credentials.list"),
  create: (note: string) =>
    hostMutate<{ credential: CredentialRow; token: string }>("credentials.create", { note }),
  revoke: (credential_id: string) =>
    hostMutate<{ credential: CredentialRow }>("credentials.revoke", { credential_id }),
};

export const assetApi = {
  upload: (input: {
    name?: string | null;
    mime: string;
    base64: string;
    session_id?: string;
  }) => hostMutate<{ asset: AssetRow }>("asset.upload", input),
  get: (asset_id: string) =>
    hostQuery<{ mime: string; base64: string }>("asset.get", { asset_id }),
  list: (session_id: string) =>
    hostQuery<{ assets: AssetRow[] }>("asset.list", { session_id }),
};

export const searchApi = {
  messages: (input: {
    keyword: string;
    within?: { session_id: string } | { workspace_id: string };
    limit: number;
  }) => hostQuery<{ messages: SearchHit[] }>("search.messages", input),
  sessions: (input: { keyword: string; workspace_id?: string; limit: number }) =>
    hostQuery<{ sessions: SessionWireRow[] }>("search.sessions", input),
};

export const upgradesApi = {
  upgrade: (version: string) =>
    hostMutate<{ version: string; restarting: true }>("upgrades.upgrade", { version }),
};

export const scheduleApi = {
  list: () => hostQuery<{ schedules: ScheduleRow[] }>("schedule.list"),
  create: (input: {
    target: ScheduleTarget;
    message: string;
    rule: ScheduleRuleInput;
    missed?: ScheduleMissed;
    enabled?: boolean;
  }) => hostMutate<{ schedule: ScheduleRow }>("schedule.create", input),
  update: (
    id: string,
    changes: {
      target?: ScheduleTarget;
      message?: string;
      rule?: ScheduleRuleInput;
      missed?: ScheduleMissed;
      enabled?: boolean;
    },
  ) => hostMutate<{ schedule: ScheduleRow }>("schedule.update", { id, ...changes }),
  remove: (id: string) => hostMutate<{ changed: boolean }>("schedule.delete", { id }),
};

