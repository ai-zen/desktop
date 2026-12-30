// Shared IPC contract between the Electron main process and the renderer.
// Business data types are imported from the 2.0 SDK (type-only; nothing here is bundled).


// ==================== Connection ====================

export type ConnectionMode = "local" | "remote";

export interface ConnectionSettings {
  mode: ConnectionMode;
  /** Remote server address (ws:// / wss:// / http:// / https://), normalized before it is stored */
  url?: string;
  /** Remote credential. Empty means the local <data root>/v2/run/token for loopback addresses */
  token?: string;
}

export type ConnectionProbe =
  | { ok: true; protocol: number; version: string; elapsedMs: number }
  | { ok: false; message: string };

export type ConnectionState =
  | { status: "unset" }
  | { status: "connecting"; label: string; attempt: number; nextRetryInMs?: number }
  | { status: "ready"; label: string; protocol: number; version: string }
  | { status: "error"; label: string; message: string };

export interface ConnectionControls {
  get: () => Promise<ConnectionSettings>;
  save: (settings: ConnectionSettings) => Promise<{ settings: ConnectionSettings }>;
  test: (candidate: { url: string; token?: string }) => Promise<ConnectionProbe>;
  state: () => Promise<ConnectionState>;
  reconnect: () => Promise<ConnectionState>;
}

// ==================== Host RPC bridge ====================

export type HostProcedureKind = "query" | "mutate";

export interface HostRpcErrorPayload {
  message: string;
  hostCode?: string;
}

export type HostInvokeResult =
  | { ok: true; value: unknown }
  | { ok: false; error: HostRpcErrorPayload };

export type HostSubscriptionEvent =
  | { id: string; kind: "data"; data: unknown }
  | { id: string; kind: "error"; error: HostRpcErrorPayload }
  | { id: string; kind: "complete" };

export interface HostControls {
  invoke: (path: string, kind: HostProcedureKind, input: unknown) => Promise<HostInvokeResult>;
  subscribe: (id: string, path: string, input: unknown) => Promise<void>;
  unsubscribe: (id: string) => Promise<void>;
}

// ==================== App info / attention / mini window ====================

export interface AppInfo {
  data_root: string;
  memory_file: string;
  database_file: string;
  host_log: string;
  host_file: string;
}

export type AttentionKind = "form" | "handoff" | "notice" | "async";

export interface AttentionItem {
  id: string;
  kind: AttentionKind;
  session_id: string | null;
  session_name?: string;
  title: string;
  detail: string;
  level: "info" | "success" | "warning" | "error";
  created_at: number;
  silent?: boolean;
}

export interface AttentionControls {
  update: (items: AttentionItem[]) => Promise<void>;
}

export interface MiniControls {
  setActiveSession: (session_id: string, name: string) => void;
  getContext: () => Promise<{ session_id: string; name: string } | null>;
  hide: () => void;
}

export interface AppControls {
  info: () => Promise<AppInfo>;
  attention: AttentionControls;
  mini: MiniControls;
}

// ==================== Window / dialog ====================

export interface WindowControls {
  minimize: () => Promise<void>;
  maximize: () => Promise<void>;
  close: () => Promise<void>;
  isMaximized: () => Promise<boolean>;
}

export interface ElectronAPI {
  on: (channel: string, callback: (...args: unknown[]) => void) => void;
  off: (channel: string, callback: (...args: unknown[]) => void) => void;
  selectDirectory: () => Promise<string | null>;
  defaultDirectory: () => Promise<string>;
  window: WindowControls;
  connection: ConnectionControls;
  host: HostControls;
  app: AppControls;
}

// ==================== IPC channel names ====================

export const HOST_EVENT_CHANNEL = "host:event";
export const CONNECTION_STATE_CHANNEL = "connection:state";
export const WINDOW_MAXIMIZE_CHANNEL = "window:maximizeChange";
export const ATTENTION_OPEN_CHANNEL = "attention:open";
export const MINI_FOCUS_CHANNEL = "mini:focus";

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}
