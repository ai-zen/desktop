import type { AgentNS } from "@ai-zen/agents-core";
import type { SessionView, TextModelRow } from "@ai-zen/agents-sdk";

import type { Message, MessageStream, SessionMirrorSnapshot } from "./sessionMirror.js";

const REASONING_LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;

const EMPTY_STREAM: MessageStream = { text: "", reasoning: "" };

function contentText(content: AgentNS.MessageContent | undefined): string {
  if (content === undefined || content === null) return "";
  if (typeof content === "string") return content;
  let out = "";
  let imageCount = 0;
  let afterImage = false;
  for (const section of content) {
    if (section.type === "text") {
      if (afterImage && section.text.length > 0) out += "\n";
      out += section.text;
      afterImage = false;
      continue;
    }
    if (section.type === "asset") {
      imageCount += 1;
      const label = `[附件 #${imageCount}]`;
      out += out.length === 0 ? label : `\n${label}`;
      afterImage = true;
    }
  }
  return out;
}

export function laneText(whole: string, delta: string): string {
  const fixed = whole.trim();
  const live = delta.trim();
  if (!live) return fixed;
  if (!fixed) return live;
  if (fixed.endsWith(live)) return fixed;
  if (live.startsWith(fixed)) return live;
  return `${fixed}${live}`;
}

export function isInFlight(message: Message): boolean {
  const status = message.status;
  return status === "pending" || status === "writing";
}

export function displayContent(message: Message, stream: MessageStream | undefined): string {
  const delta = isInFlight(message) ? stream : undefined;
  const whole = contentText(message.content);
  return delta ? laneText(whole, delta.text) : whole.trim();
}

export function displayReasoning(message: Message, stream: MessageStream | undefined): string {
  const delta = isInFlight(message) ? stream : undefined;
  const whole = message.reasoning?.text ?? "";
  return delta ? laneText(whole, delta.reasoning) : whole.trim();
}

// ==================== Rate ====================

const LIVE_WINDOW_MS = 2000;
const MIN_SPAN_MS = 400;
const CJK = /[\u2e80-\u9fff\u3000-\u303f\uff00-\uffef\uac00-\ud7af]/;

function estimateTokens(text: string): number {
  if (!text) return 0;
  let tokens = 0;
  for (const char of text) {
    if (/\s/.test(char)) tokens += 0.1;
    else tokens += CJK.test(char) ? 0.7 : 0.25;
  }
  return tokens;
}

export interface RateSample {
  live: number | null;
  average: number | null;
  running: boolean;
}

export const IDLE_RATE: RateSample = { live: null, average: null, running: false };

interface RatePoint {
  t: number;
  tokens: number;
}

export class TokenRateMeter {
  private samples: RatePoint[] = [];
  private estimated = 0;
  private exact = 0;
  private started_at: number | null = null;
  private firstOutputAt: number | null = null;
  private lastOutputAt: number | null = null;
  private finished = false;
  private averageValue: number | null = null;

  begin(now: number = Date.now()): void {
    this.samples = [];
    this.estimated = 0;
    this.exact = 0;
    this.started_at = now;
    this.firstOutputAt = null;
    this.lastOutputAt = null;
    this.finished = false;
    this.averageValue = null;
  }

  addDelta(text: string, now: number = Date.now()): void {
    const tokens = estimateTokens(text);
    if (tokens <= 0) return;
    if (this.started_at == null) this.begin(now);
    this.estimated += tokens;
    this.firstOutputAt ??= now;
    this.lastOutputAt = now;
    this.samples.push({ t: now, tokens: this.estimated });
    this.trim(now);
  }

  setExact(completionTokens: number | undefined | null): void {
    if (typeof completionTokens !== "number" || !Number.isFinite(completionTokens)) return;
    if (completionTokens < 0) return;
    this.exact = completionTokens;
  }

  finish(now: number = Date.now()): void {
    this.finished = true;
    const tokens = this.exact > 0 ? this.exact : this.estimated;
    const from = this.firstOutputAt ?? this.started_at;
    const to = this.lastOutputAt ?? now;
    if (tokens <= 0 || from == null) {
      this.averageValue = null;
      return;
    }
    const spanMs = to - from;
    this.averageValue = spanMs >= MIN_SPAN_MS ? tokens / (spanMs / 1000) : null;
  }

  snapshot(now: number = Date.now()): RateSample {
    if (this.started_at == null) return IDLE_RATE;
    if (this.finished) return { live: null, average: this.averageValue, running: false };
    return { live: this.liveRate(now), average: null, running: true };
  }

  private liveRate(now: number): number | null {
    if (this.samples.length === 0) return null;
    const from = this.firstOutputAt ?? this.started_at!;
    const windowStart = Math.max(from, now - LIVE_WINDOW_MS);
    const spanMs = now - windowStart;
    if (spanMs < MIN_SPAN_MS) return null;
    let base = 0;
    for (const sample of this.samples) {
      if (sample.t <= windowStart) base = sample.tokens;
      else break;
    }
    return Math.max(0, this.estimated - base) / (spanMs / 1000);
  }

  private trim(now: number): void {
    const cutoff = now - LIVE_WINDOW_MS;
    let keepFrom = 0;
    for (let index = 0; index < this.samples.length; index += 1) {
      if (this.samples[index]!.t <= cutoff) keepFrom = index;
      else break;
    }
    if (keepFrom > 0) this.samples = this.samples.slice(keepFrom);
  }
}

interface RateReading {
  readonly messages: readonly Message[];
  readonly state: AgentNS.AgentState | null;
  streamOf(message_id: string): MessageStream;
}

export class SessionRateSampler {
  private readonly meter = new TokenRateMeter();
  private messageKey = "";
  private seen = { text: 0, reasoning: 0 };
  private running = false;
  private baseline = 0;

  sample(reading: RateReading, now: number = Date.now()): RateSample {
    const busy = reading.state === "working";
    if (busy && !this.running) this.begin(reading, now);
    if (busy || this.running) this.feed(reading, now);
    if (!busy && this.running) this.end(reading, now);
    return this.meter.snapshot(now);
  }

  private begin(reading: RateReading, now: number): void {
    this.running = true;
    this.meter.begin(now);
    this.messageKey = "";
    this.seen = { text: 0, reasoning: 0 };
    this.baseline = completionTokens(reading.messages);
  }

  private feed(reading: RateReading, now: number): void {
    const writing = progressOf(reading);
    if (writing === undefined) return;
    if (writing.id !== this.messageKey) {
      this.messageKey = writing.id;
      this.seen = { text: 0, reasoning: 0 };
    }
    const added =
      writing.text.slice(Math.min(this.seen.text, writing.text.length)) +
      writing.reasoning.slice(Math.min(this.seen.reasoning, writing.reasoning.length));
    if (added !== "") this.meter.addDelta(added, now);
    this.seen = { text: writing.text.length, reasoning: writing.reasoning.length };
  }

  private end(reading: RateReading, now: number): void {
    this.running = false;
    this.meter.setExact(completionTokens(reading.messages) - this.baseline);
    this.meter.finish(now);
  }
}

interface Writing {
  readonly id: string;
  readonly text: string;
  readonly reasoning: string;
}

function progressOf(reading: RateReading): Writing | undefined {
  let message: Message | undefined;
  for (let index = reading.messages.length - 1; index >= 0; index -= 1) {
    if (reading.messages[index]!.role === "assistant") {
      message = reading.messages[index]!;
      break;
    }
  }
  if (message === undefined) return undefined;
  const stream = message.id === undefined ? EMPTY_STREAM : reading.streamOf(message.id);
  const content = contentText(message.content);
  const reasoning = message.reasoning?.text ?? "";
  return {
    id: message.id ?? "",
    text: content.length >= stream.text.length ? content : stream.text,
    reasoning: reasoning.length >= stream.reasoning.length ? reasoning : stream.reasoning,
  };
}

function completionTokens(messages: readonly Message[]): number {
  let total = 0;
  for (const message of messages) {
    const used = message.usage?.completion_tokens;
    if (typeof used === "number" && Number.isFinite(used)) total += used;
  }
  return total;
}

function formatRate(rate: number): string {
  if (!Number.isFinite(rate)) return "";
  if (rate >= 100) return `${Math.round(rate)} tok/s`;
  return `${rate.toFixed(1)} tok/s`;
}

// ==================== Reasoning effort ====================

function levelsOf(model: { reasoning_levels?: readonly string[] } | undefined): string[] {
  const declared = model?.reasoning_levels ?? [];
  return REASONING_LEVELS.filter((level) => declared.includes(level));
}

export function effortLabel(level: string): string {
  switch (level) {
    case "off":
      return "关闭";
    case "minimal":
      return "最低";
    case "low":
      return "低";
    case "medium":
      return "中";
    case "high":
      return "高";
    case "xhigh":
      return "极高";
    case "max":
      return "最高";
    default:
      return level;
  }
}

// ==================== Phase / status ====================

function hasText(content: AgentNS.MessageContent | undefined): boolean {
  if (content === undefined) return false;
  if (typeof content === "string") return content.trim() !== "";
  return content.some((section) => section.type !== "text" || section.text.trim() !== "");
}

function isRequestOpened(message: Message, opened_message_id: string | null): boolean {
  return (
    message.id !== undefined && opened_message_id !== null && message.id === opened_message_id
  );
}

export function phaseLine(
  snapshot: Pick<
    SessionMirrorSnapshot,
    "status" | "messages" | "open_request" | "handing_off"
  >,
  streamOf: (message_id: string) => MessageStream,
): string | null {
  if (snapshot.handing_off) return "正在交接";
  if (snapshot.status?.state !== "working") return null;
  const messages = snapshot.messages;
  const last = messages[messages.length - 1];
  if (last === undefined) return "正在连接模型";
  if (last.role === "tool") return "等待工具结果";
  if (last.role !== "assistant") return "正在连接模型";
  const status = last.status;
  if (status !== "pending" && status !== "writing") return "正在处理";
  const stream = last.id === undefined ? EMPTY_STREAM : streamOf(last.id);
  const calls = last.tool_calls ?? [];
  if (calls.length > 0) {
    return last.finish_reason === "tool_calls" ? "等待工具结果" : "正在调用工具";
  }
  if (hasText(last.content) || stream.text.length > 0) return "正在输出";
  if ((last.reasoning?.text ?? "").length > 0 || stream.reasoning.length > 0) return "正在思考";
  return isRequestOpened(last, snapshot.open_request) ? "等待首个 token" : "正在连接模型";
}

interface ModelView {
  model_id: string | null;
  name: string;
  source: "session" | "agent" | "default";
}

interface ThinkingView {
  levels: string[];
  selected: string | null;
  source: "following_default" | "manual" | "custom" | "not_adjustable";
}

interface SessionStatusView {
  model: ModelView;
  thinking: ThinkingView;
  last_tokens: number | null;
  total_tokens: number | null;
  context_window: number | null;
  phase: string | null;
  statusText: string;
  rateText: string;
  gatesText: string;
}

interface StatusInput {
  snapshot: SessionMirrorSnapshot;
  streamOf: (message_id: string) => MessageStream;
  models: readonly TextModelRow[];
  agentDocument: Record<string, unknown> | null;
  defaultModel: string | null;
  rate: RateSample;
}

export function sessionStatusOf(input: StatusInput): SessionStatusView {
  const { snapshot, models, agentDocument, defaultModel, rate } = input;
  const view = snapshot.session;
  const definitionModel =
    typeof agentDocument?.["model_id"] === "string" ? (agentDocument["model_id"] as string) : null;
  const effectiveId = view?.model_id ?? definitionModel ?? defaultModel ?? null;
  const row = effectiveId === null ? undefined : models.find((model) => model.id === effectiveId);
  const model: ModelView = {
    model_id: view?.model_id ?? null,
    name: row?.name || row?.id || effectiveId || "未设置模型",
    source:
      view?.model_id !== null && view?.model_id !== undefined
        ? "session"
        : definitionModel !== null
          ? "agent"
          : "default",
  };
  const levels = levelsOf(row);
  const selected = view?.reasoning_level ?? null;
  const thinking: ThinkingView =
    levels.length === 0
      ? { levels, selected, source: "not_adjustable" }
      : selected === null
        ? { levels, selected, source: "following_default" }
        : !levels.includes(selected)
          ? { levels, selected, source: "custom" }
          : { levels, selected, source: "manual" };

  const messages = snapshot.messages;
  let totalUsage = 0;
  let hasUsage = false;
  let lastTokens: number | null = null;
  for (const message of messages) {
    if (message.usage !== undefined) {
      hasUsage = true;
      totalUsage += message.usage.total_tokens;
    }
  }
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index]!;
    if (message.role !== "assistant") continue;
    const used = message.usage?.total_tokens;
    if (typeof used === "number" && Number.isFinite(used)) {
      lastTokens = used;
      break;
    }
  }

  const phase = phaseLine(snapshot, input.streamOf);
  const state = snapshot.alive === false ? "未唤醒" : snapshot.status?.state ?? null;
  const statusText =
    snapshot.handing_off
      ? "交接中"
      : snapshot.status?.stopReason === "error"
        ? "出错"
        : state === "working"
          ? phase ?? "运行中"
          : state === "pending"
            ? "排队中"
            : state === "idle"
              ? "空闲"
              : state ?? "未知";

  const rateText = rate.running
    ? rate.live !== null
      ? `⚡ ${formatRate(rate.live)}`
      : ""
    : rate.average !== null
      ? `均速 ${formatRate(rate.average)}`
      : "";

  const gates: string[] = [];
  if (snapshot.input_paused === true) gates.push("收信闸已关");
  if (snapshot.output_paused === true) gates.push("受理闸已关");
  if (snapshot.forms.length > 0) gates.push("待作答");
  if (snapshot.inbox.length > 0) gates.push(`排队 ${snapshot.inbox.length}`);

  return {
    model,
    thinking,
    last_tokens: lastTokens,
    total_tokens: hasUsage ? totalUsage : null,
    context_window: typeof row?.context_window === "number" ? row.context_window : null,
    phase,
    statusText,
    rateText,
    gatesText: gates.join(" · "),
  };
}

// ==================== Session labels ====================

type AutoHandoffMode = "off" | "on" | "smart";

export function autoHandoffOf(view: SessionView | null): AutoHandoffMode {
  const record = view as unknown as Record<string, unknown> | null;
  const top = record?.["auto_handoff"];
  if (top === "off" || top === "on" || top === "smart") return top;
  const bag = view?.ext?.["handoff"];
  if (typeof bag === "object" && bag !== null && !Array.isArray(bag)) {
    const value = (bag as Record<string, unknown>)["auto_handoff"];
    if (value === "off" || value === "on" || value === "smart") return value;
  }
  return view?.lineage === null ? "off" : "smart";
}

export function thresholdsOf(view: SessionView | null): {
  handoff: number | null;
  guard: number | null;
} {
  const record = view as unknown as Record<string, unknown> | null;
  const handoff = record?.["handoff_threshold"];
  const guard = record?.["guard_threshold"];
  return {
    handoff: typeof handoff === "number" ? handoff : null,
    guard: typeof guard === "number" ? guard : null,
  };
}


export function sessionLabel(
  row: Pick<SessionView, "name" | "name_source" | "created_at">,
): string {
  if (row.name_source === "default") return formatDateTime(row.created_at);
  if (row.name_source === "handoff") return `存档 · ${row.name}`;
  return row.name;
}

function formatDateTime(at: number): string {
  const date = new Date(at);
  if (Number.isNaN(date.getTime())) return "-";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}


export function inboxPreview(entry: {
  content: string | unknown[];
}): string {
  const text =
    typeof entry.content === "string"
      ? entry.content
      : contentText(entry.content as AgentNS.MessageContent);
  const collapsed = text.replace(/\s+/g, " ").trim();
  return collapsed.length > 120 ? `${collapsed.slice(0, 120)}…` : collapsed;
}
