import type {
  HostInvokeResult,
  HostProcedureKind,
  HostRpcErrorPayload,
  HostSubscriptionEvent,
} from "@ai-zen/desktop-shared";
import { HOST_EVENT_CHANNEL } from "@ai-zen/desktop-shared";

export class HostRpcError extends Error {
  readonly hostCode: string | undefined;

  constructor(payload: HostRpcErrorPayload) {
    super(payload.message);
    this.name = "HostRpcError";
    this.hostCode = payload.hostCode;
  }
}

export function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function hostCodeOf(error: unknown): string | undefined {
  if (error instanceof HostRpcError) return error.hostCode;
  if (typeof error === "object" && error !== null) {
    const code = (error as { hostCode?: unknown }).hostCode;
    if (typeof code === "string") return code;
  }
  return undefined;
}

export async function hostQuery<T>(path: string, input?: unknown): Promise<T> {
  return await invoke<T>(path, "query", input);
}

export async function hostMutate<T>(path: string, input?: unknown): Promise<T> {
  return await invoke<T>(path, "mutate", input);
}

async function invoke<T>(path: string, kind: HostProcedureKind, input: unknown): Promise<T> {
  const result: HostInvokeResult = await window.electronAPI.host.invoke(path, kind, input);
  if (!result.ok) throw new HostRpcError(result.error);
  return result.value as T;
}

let sequence = 0;

export interface SubscriptionHandlers<T> {
  onData: (data: T) => void;
  onError?: (error: HostRpcErrorPayload) => void;
  onComplete?: () => void;
}

export async function hostSubscribe<T>(
  path: string,
  input: unknown,
  handlers: SubscriptionHandlers<T>,
): Promise<() => void> {
  const id = `sub-${Date.now()}-${++sequence}`;
  const listener = (payload: unknown): void => {
    const event = payload as HostSubscriptionEvent;
    if (event.id !== id) return;
    if (event.kind === "data") handlers.onData(event.data as T);
    else if (event.kind === "error") handlers.onError?.(event.error ?? { message: "订阅失败" });
    else handlers.onComplete?.();
  };
  window.electronAPI.on(HOST_EVENT_CHANNEL, listener);
  try {
    await window.electronAPI.host.subscribe(id, path, input);
  } catch (error) {
    window.electronAPI.off(HOST_EVENT_CHANNEL, listener);
    handlers.onError?.({ message: errorText(error) });
  }
  return () => {
    window.electronAPI.off(HOST_EVENT_CHANNEL, listener);
    void window.electronAPI.host.unsubscribe(id);
  };
}
