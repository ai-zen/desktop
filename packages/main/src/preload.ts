import { contextBridge, ipcRenderer } from "electron/renderer";

import type {
  AttentionItem,
  ConnectionSettings,
  HostProcedureKind,
} from "@ai-zen/desktop-shared";

contextBridge.exposeInMainWorld("electronAPI", {
  on: (channel: string, callback: (...args: unknown[]) => void) => {
    ipcRenderer.on(channel, (_event, ...args) => callback(...args));
  },

  off: (channel: string, callback: (...args: unknown[]) => void) => {
    ipcRenderer.removeListener(channel, callback);
  },

  selectDirectory: () => ipcRenderer.invoke("dialog:selectDirectory"),
  defaultDirectory: () => ipcRenderer.invoke("dialog:defaultDirectory"),

  window: {
    minimize: () => ipcRenderer.invoke("window:minimize"),
    maximize: () => ipcRenderer.invoke("window:maximize"),
    close: () => ipcRenderer.invoke("window:close"),
    isMaximized: () => ipcRenderer.invoke("window:isMaximized"),
  },

  connection: {
    get: () => ipcRenderer.invoke("connection:get"),
    save: (settings: ConnectionSettings) => ipcRenderer.invoke("connection:save", settings),
    test: (candidate: { url: string; token?: string }) =>
      ipcRenderer.invoke("connection:test", candidate),
    state: () => ipcRenderer.invoke("connection:state"),
    reconnect: () => ipcRenderer.invoke("connection:reconnect"),
  },

  host: {
    invoke: (path: string, kind: HostProcedureKind, input: unknown) =>
      ipcRenderer.invoke("host:invoke", path, kind, input),
    subscribe: (id: string, path: string, input: unknown) =>
      ipcRenderer.invoke("host:subscribe", id, path, input),
    unsubscribe: (id: string) => ipcRenderer.invoke("host:unsubscribe", id),
  },

  app: {
    info: () => ipcRenderer.invoke("app:info"),
    attention: {
      update: (items: AttentionItem[]) => ipcRenderer.invoke("attention:update", items),
    },
    mini: {
      setActiveSession: (session_id: string, name: string) =>
        ipcRenderer.send("mini:setActive", session_id, name),
      getContext: () => ipcRenderer.invoke("mini:context"),
      hide: () => ipcRenderer.send("mini:hide"),
    },
  },
});
