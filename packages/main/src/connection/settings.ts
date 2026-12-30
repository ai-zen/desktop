/**
 * Desktop connection settings at <data root>/desktop/connection.json.
 *
 * This is the only local file the desktop writes. Shape follows the 2.0 CLI connection file:
 * { "mode": "local" } or { "mode": "remote", "url": "wss://...", "token"?: "..." }.
 * Read problems (missing / broken JSON / invalid fields) return null = never configured,
 * which is what drives the first-run guide instead of silently falling back to local.
 */

import { chmodSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

import {
  isLoopbackHost,
  normalizeServerAddress,
} from "@ai-zen/desktop-shared/address";
import type { ConnectionSettings } from "@ai-zen/desktop-shared";

export function connectionSettingsPath(dataRoot: string): string {
  return join(dataRoot, "desktop", "connection.json");
}

export type ConnectionParse =
  | { ok: true; settings: ConnectionSettings }
  | { ok: false; reason: string };

export function parseConnectionSettings(value: unknown): ConnectionParse {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return { ok: false, reason: "连接配置的顶层必须是对象" };
  }
  const record = value as Record<string, unknown>;
  const mode = record["mode"];
  if (mode === "local") return { ok: true, settings: { mode: "local" } };
  if (mode !== "remote") {
    return { ok: false, reason: "mode 字段只能为 local 或 remote" };
  }
  const rawUrl = record["url"] ?? record["serverUrl"];
  if (typeof rawUrl !== "string" || rawUrl.trim() === "") {
    return { ok: false, reason: "选择了远程但未填写地址" };
  }
  let url: string;
  try {
    url = normalizeServerAddress(rawUrl);
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }
  const rawToken = record["token"] ?? record["serverToken"];
  const token = typeof rawToken === "string" && rawToken.trim() !== "" ? rawToken.trim() : undefined;
  return { ok: true, settings: token === undefined ? { mode: "remote", url } : { mode: "remote", url, token } };
}

export function readConnectionSettings(path: string): ConnectionSettings | null {
  let raw: string;
  try {
    raw = readFileSync(path, "utf8");
  } catch {
    return null;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  const result = parseConnectionSettings(parsed);
  return result.ok ? result.settings : null;
}

export function writeConnectionSettings(path: string, settings: ConnectionSettings): void {
  const parsed = parseConnectionSettings(settings);
  if (!parsed.ok) throw new Error(parsed.reason);
  mkdirSync(dirname(path), { recursive: true });
  const temporary = `${path}.${process.pid}.tmp`;
  const body = `${JSON.stringify(
    parsed.settings.mode === "local"
      ? { mode: "local" }
      : {
          mode: "remote",
          url: parsed.settings.url,
          ...(parsed.settings.token === undefined ? {} : { token: parsed.settings.token }),
        },
    null,
    2,
  )}\n`;
  writeFileSync(temporary, body, { encoding: "utf8", mode: 0o600 });
  try {
    renameSync(temporary, path);
  } catch (error) {
    rmSync(temporary, { force: true });
    throw error;
  }
  chmodSync(path, 0o600);
}

export function connectionLabel(settings: ConnectionSettings): string {
  return settings.mode === "local" ? "本机服务端" : settings.url ?? "";
}

export function describeConnection(settings: ConnectionSettings): string {
  return settings.mode === "local"
    ? "本地（发现文件 + 本机令牌）"
    : `远程 ${settings.url ?? ""}${settings.token === undefined ? "（凭证取本机令牌）" : ""}`;
}

export function readSettingsFor(dataRoot: string): ConnectionSettings | null {
  return readConnectionSettings(connectionSettingsPath(dataRoot));
}

export function writeSettingsFor(dataRoot: string, settings: ConnectionSettings): void {
  writeConnectionSettings(connectionSettingsPath(dataRoot), settings);
}

export function localTokenFor(dataRoot: string): string {
  return localToken(pathsFor(dataRoot).tokenFile);
}

export function remoteTokenHint(url: string, tokenFile: string): string {
  return isLoopbackHost(url)
    ? `本机令牌不可读：「${tokenFile}」中没有可用的凭证`
    : `远程地址「${url}」需要填写凭证（本机令牌只用于回环地址）`;
}
  return isLoopbackHost(url)
    ? `本机令牌不可读：「${tokenFile}」中没有可用的凭证`
    : `远程地址「${url}」需要填写凭证（本机令牌只用于回环地址）`;
}
