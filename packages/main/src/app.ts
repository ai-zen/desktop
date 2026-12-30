import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  Notification,
  Tray,
} from "electron";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type {
  AttentionItem,
  ConnectionSettings,
  HostInvokeResult,
  HostProcedureKind,
  HostSubscriptionEvent,
} from "@ai-zen/desktop-shared";
import {
  ATTENTION_OPEN_CHANNEL,
  CONNECTION_STATE_CHANNEL,
  HOST_EVENT_CHANNEL,
  MINI_FOCUS_CHANNEL,
} from "@ai-zen/desktop-shared";

import { AI_ZEN_DIR, HOST_PATHS } from "./config.js";
import { ConnectionController } from "./connection/controller.js";
import { readSettingsFor, writeSettingsFor } from "./connection/settings.js";
import {
  createHostLayer,
  hostErrorPayload,
  probeConnection,
  type HostLayer,
} from "./server/hostLayer.js";

const __dirname = fileURLToPath(new URL(".", import.meta.url));

export class DesktopApp {
  private readonly connection = new ConnectionController<HostLayer>({
    dataRoot: AI_ZEN_DIR,
    readSettings: () => readSettingsFor(AI_ZEN_DIR),
    writeSettings: (settings) => writeSettingsFor(AI_ZEN_DIR, settings),
    createLayer: (options) =>
      createHostLayer({
        dataRoot: options.dataRoot,
        mode: options.mode,
        ...(options.url === undefined ? {} : { url: options.url }),
        ...(options.token === undefined ? {} : { token: options.token }),
      }),
    testConnection: (candidate) =>
      probeConnection({
        dataRoot: AI_ZEN_DIR,
        url: candidate.url,
        ...(candidate.token === undefined ? {} : { token: candidate.token }),
      }),
    onStateChange: (state) => this.pushConnectionState(state),
  });

  private mainWindow: BrowserWindow | null = null;
  private miniWindow: BrowserWindow | null = null;
  private tray: Tray | null = null;
  private lastSelectedDir: string | null = null;
  private activeSession: { session_id: string; name: string } | null = null;
  private attentionItems: AttentionItem[] = [];
  private attentionSeeded = false;
  private readonly notifiedAttention = new Set<string>();

  async start(): Promise<void> {
    await app.whenReady();

    nativeTheme.themeSource = "system";
    Menu.setApplicationMenu(null);

    this.registerIpc();
    this.createMainWindow();
    this.createTray();
    this.registerShortcut();

    void this.connection.start().catch((error: unknown) => {
      console.error(`连接启动失败：${String(error)}`);
    });

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) this.createMainWindow();
      this.showMainWindow();
    });
    app.on("window-all-closed", () => {
      if (process.platform !== "darwin") app.quit();
    });
    app.on("will-quit", () => {
      globalShortcut.unregisterAll();
      this.tray?.destroy();
      this.tray = null;
      this.connection.dispose();
    });
  }

  private pushConnectionState(state: unknown): void {
    this.mainWindow?.webContents.send(CONNECTION_STATE_CHANNEL, state);
  }

  private pushHostEvent(event: HostSubscriptionEvent): void {
    this.mainWindow?.webContents.send(HOST_EVENT_CHANNEL, event);
  }

  private notifyAttention(item: AttentionItem): void {
    if (!Notification.isSupported()) return;
    try {
      const notification = new Notification({
        title: `AI-Zen · ${item.title}`,
        body: item.session_name ? `${item.session_name}：${item.detail}` : item.detail,
      });
      notification.on("click", () => this.openAttention(item));
      notification.show();
    } catch (error) {
      console.error(`发送系统通知失败：${String(error)}`);
    }
  }

  private createMainWindow(): BrowserWindow {
    const win = new BrowserWindow({
      width: 1200,
      height: 800,
      frame: false,
      backgroundMaterial: "mica",
      webPreferences: {
        preload: join(__dirname, "preload.js"),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    this.mainWindow = win;

    if (process.env.NODE_ENV === "development") {
      win.loadURL("http://localhost:5173");
      win.webContents.openDevTools({ mode: "detach" });
    } else {
      win.loadFile(join(__dirname, "static", "index.html"));
    }

    win.on("maximize", () => {
      win.webContents.send("window:maximizeChange", true);
    });
    win.on("unmaximize", () => {
      win.webContents.send("window:maximizeChange", false);
    });
    win.on("closed", () => {
      if (this.mainWindow === win) this.mainWindow = null;
    });
    return win;
  }

  private showMainWindow(): void {
    const win = this.mainWindow ?? this.createMainWindow();
    if (win === null) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }

  private createTray(): void {
    try {
      const icon = nativeImage.createFromDataURL(
        "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAANElEQVR4nGNgGLTAounbf2RMtkaSDCKkmaAhFBlArGachgwDAwY+Fog1BK9mfAYRrZHuAAAQViygpKFbQAAAAABJRU5ErkJggg==",
      );
      this.tray = new Tray(icon);
      this.tray.on("click", () => this.showMainWindow());
      this.updateTray();
    } catch (error) {
      console.error(`创建托盘失败：${String(error)}`);
    }
  }

  private updateTray(): void {
    const count = this.attentionItems.filter((item) => item.silent !== true).length;
    if (this.tray !== null) {
      this.tray.setToolTip(count > 0 ? `AI-Zen Desktop · 需要你 ${count} 项` : "AI-Zen Desktop");
      const items = this.attentionItems.slice(0, 12);
      this.tray.setContextMenu(
        Menu.buildFromTemplate([
          ...items.map((item) => ({
            label: `${item.title}：${item.detail}`.slice(0, 80),
            click: () => this.openAttention(item),
          })),
          ...(items.length > 0 ? [{ type: "separator" as const }] : []),
          { label: "打开主窗口", click: () => this.showMainWindow() },
          { label: "快速提问", click: () => this.showMiniWindow() },
          { type: "separator" },
          { label: "退出", click: () => app.quit() },
        ]),
      );
    }
    if (typeof app.setBadgeCount === "function") {
      try {
        app.setBadgeCount(count);
      } catch {
        // badge count is not supported on every desktop environment
      }
    }
  }

  private openAttention(item: AttentionItem): void {
    this.showMainWindow();
    if (item.session_id !== null) {
      this.mainWindow?.webContents.send(ATTENTION_OPEN_CHANNEL, { session_id: item.session_id });
    }
  }

  private registerShortcut(): void {
    try {
      const registered = globalShortcut.register("CommandOrControl+Shift+Space", () => {
        this.toggleMiniWindow();
      });
      if (!registered) console.warn("全局快捷键 CommandOrControl+Shift+Space 注册失败（可能被占用）");
    } catch (error) {
      console.error(`注册全局快捷键失败：${String(error)}`);
    }
  }

  private toggleMiniWindow(): void {
    if (this.miniWindow !== null && this.miniWindow.isVisible()) {
      this.miniWindow.hide();
      return;
    }
    this.showMiniWindow();
  }

  private showMiniWindow(): void {
    const win = this.miniWindow ?? this.createMiniWindow();
    if (win === null) return;
    win.center();
    win.show();
    win.focus();
    win.webContents.send(MINI_FOCUS_CHANNEL);
  }

  private createMiniWindow(): BrowserWindow | null {
    const win = new BrowserWindow({
      width: 520,
      height: 190,
      frame: false,
      resizable: false,
      skipTaskbar: true,
      alwaysOnTop: true,
      show: false,
      backgroundColor: "#1b1b1f",
      webPreferences: {
        preload: join(__dirname, "preload.js"),
        contextIsolation: true,
        nodeIntegration: false,
      },
    });
    this.miniWindow = win;
    if (process.env.NODE_ENV === "development") {
      void win.loadURL("http://localhost:5173/?mini=1");
    } else {
      void win.loadFile(join(__dirname, "static", "index.html"), { query: { mini: "1" } });
    }
    win.on("blur", () => {
      if (!win.isDestroyed() && win.isVisible()) win.hide();
    });
    win.on("closed", () => {
      if (this.miniWindow === win) this.miniWindow = null;
    });
    return win;
  }

  private registerIpc(): void {
    ipcMain.handle("app:info", () => ({
      data_root: AI_ZEN_DIR,
      memory_file: HOST_PATHS.memoryFile,
      database_file: HOST_PATHS.databaseFile,
      host_log: join(HOST_PATHS.logs, "app.log"),
      host_file: HOST_PATHS.hostFile,
    }));

    ipcMain.handle("attention:update", (_event, items: AttentionItem[]) => {
      if (!Array.isArray(items)) return;
      const incoming = items.filter((item) => typeof item?.id === "string");
      const fresh = incoming.filter(
        (item) => item.silent !== true && !this.notifiedAttention.has(item.id),
      );
      for (const item of incoming) {
        if (item.silent === true) continue;
        this.notifiedAttention.add(item.id);
      }
      this.attentionItems = incoming;
      const currentIds = new Set(incoming.map((item) => item.id));
      for (const id of [...this.notifiedAttention]) {
        if (!currentIds.has(id)) this.notifiedAttention.delete(id);
      }
      this.updateTray();
      if (!this.attentionSeeded) {
        this.attentionSeeded = true;
        return;
      }
      for (const item of fresh) this.notifyAttention(item);
    });

    ipcMain.handle("mini:context", () => this.activeSession);
    ipcMain.on("mini:setActive", (_event, session_id: string, name: string) => {
      this.activeSession = session_id === "" ? null : { session_id, name };
    });
    ipcMain.on("mini:hide", () => {
      this.miniWindow?.hide();
    });

    ipcMain.handle("connection:get", () => this.connection.get());
    ipcMain.handle("connection:save", (_event, settings: ConnectionSettings) =>
      this.connection.save(settings),
    );
    ipcMain.handle(
      "connection:test",
      (_event, candidate: { url: string; token?: string }) => this.connection.test(candidate),
    );
    ipcMain.handle("connection:state", () => this.connection.state());
    ipcMain.handle("connection:reconnect", () => this.connection.reconnect());

    ipcMain.handle(
      "host:invoke",
      async (_event, path: string, kind: HostProcedureKind, input: unknown): Promise<HostInvokeResult> => {
        try {
          const layer = this.connection.layer();
          return { ok: true, value: await layer.invoke(path, kind, input) };
        } catch (error) {
          return { ok: false, error: hostErrorPayload(error) };
        }
      },
    );

    ipcMain.handle(
      "host:subscribe",
      (_event, id: string, path: string, input: unknown): void => {
        let layer: HostLayer;
        try {
          layer = this.connection.layer();
        } catch (error) {
          this.pushHostEvent({ id, kind: "error", error: hostErrorPayload(error) });
          return;
        }
        try {
          layer.subscribe(id, path, input, (event) => this.pushHostEvent(event));
        } catch (error) {
          this.pushHostEvent({ id, kind: "error", error: hostErrorPayload(error) });
        }
      },
    );

    ipcMain.handle("host:unsubscribe", (_event, id: string): void => {
      try {
        this.connection.layer().unsubscribe(id);
      } catch {
        // connection already gone; main-side subscriptions died with the layer
      }
    });

    ipcMain.handle("window:minimize", (event) => {
      BrowserWindow.fromWebContents(event.sender)?.minimize();
    });
    ipcMain.handle("window:maximize", (event) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (win?.isMaximized()) win.unmaximize();
      else win?.maximize();
    });
    ipcMain.handle("window:close", (event) => {
      BrowserWindow.fromWebContents(event.sender)?.close();
    });
    ipcMain.handle("window:isMaximized", (event) => {
      return BrowserWindow.fromWebContents(event.sender)?.isMaximized() ?? false;
    });

    ipcMain.handle("dialog:defaultDirectory", () => app.getPath("desktop"));

    ipcMain.handle("dialog:selectDirectory", async (event) => {
      const win = BrowserWindow.fromWebContents(event.sender);
      if (!win) return null;
      const result = await dialog.showOpenDialog(win, {
        title: "选择工作空间目录",
        defaultPath: this.lastSelectedDir ?? app.getPath("desktop"),
        properties: ["openDirectory", "createDirectory"],
      });
      if (result.canceled || result.filePaths.length === 0) return null;
      this.lastSelectedDir = result.filePaths[0] ?? null;
      return this.lastSelectedDir;
    });
  }
}
