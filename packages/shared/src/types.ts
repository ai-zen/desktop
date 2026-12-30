// Shared IPC contract between the Electron main process and the renderer.
// Business data types are imported from the 2.0 SDK (type-only; nothing here is bundled).

import type { AgentNS } from "@ai-zen/agents-core";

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
}

// ==================== UI helpers shared by main and render ====================

export type MessageRole =
  | AgentNS.Role.User
  | AgentNS.Role.Assistant
  | AgentNS.Role.System
  | AgentNS.Role.Tool
  | AgentNS.Role.Function
  | AgentNS.Role.Unknown;

export interface MessageStreamView {
  text: string;
  reasoning: string;
}

export type SessionRowLite = {
  id: string;
  name: string;
  pinned: boolean;
};

export const HOST_EVENT_CHANNEL = "host:event";
export const CONNECTION_STATE_CHANNEL = "connection:state";
export const WINDOW_MAXIMIZE_CHANNEL = "window:maximizeChange";

declare global {
  interface Window {
    electronAPI: ElectronAPI;
  }
}
