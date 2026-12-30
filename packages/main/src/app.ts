import { app, BrowserWindow, dialog, ipcMain, Menu, nativeTheme } from "electron";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type {
  ConnectionSettings,
  HostInvokeResult,
  HostProcedureKind,
  HostSubscriptionEvent,
} from "@ai-zen/desktop-shared";
import { CONNECTION_STATE_CHANNEL, HOST_EVENT_CHANNEL } from "@ai-zen/desktop-shared";

import { AI_ZEN_DIR } from "./config.js";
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
  private lastSelectedDir: string | null = null;

  async start(): Promise<void> {
    await app.whenReady();

    nativeTheme.themeSource = "system";
    Menu.setApplicationMenu(null);

    this.registerIpc();
    this.createMainWindow();

    void this.connection.start().catch((error: unknown) => {
      console.error(`连接启动失败：${String(error)}`);
    });

    app.on("activate", () => {
      if (BrowserWindow.getAllWindows().length === 0) this.createMainWindow();
    });
    app.on("window-all-closed", () => {
      if (process.platform !== "darwin") app.quit();
    });
    app.on("will-quit", () => {
      this.connection.dispose();
    });
  }

  private pushConnectionState(state: unknown): void {
    this.mainWindow?.webContents.send(CONNECTION_STATE_CHANNEL, state);
  }

  private pushHostEvent(event: HostSubscriptionEvent): void {
    this.mainWindow?.webContents.send(HOST_EVENT_CHANNEL, event);
  }

  private createMainWindow(): void {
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
  }

  private registerIpc(): void {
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
