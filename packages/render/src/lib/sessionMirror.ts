import type { AgentNS } from "@ai-zen/agents-core";
import type {
  SessionUpdate,
  SessionUpdateFrame,
  SessionView,
} from "@ai-zen/agents-sdk";

export type Message = AgentNS.Message;
type SessionRowView = SessionView;

export type WholeMessage = Extract<SessionUpdate, { sessionUpdate: "user_message" }>["message"];
type InboxEntry = Extract<SessionUpdate, { sessionUpdate: "_inbox" }>["entries"][number];
type NoticeRowView = Extract<SessionUpdate, { sessionUpdate: "_notice" }>["notice"];
type FormRow = Extract<SessionUpdate, { sessionUpdate: "_form" }>["forms"][number];
type AsyncTaskRowView = Extract<SessionUpdate, { sessionUpdate: "_async_tasks" }>["tasks"][number];

type MirrorState = Omit<
  Extract<SessionUpdate, { sessionUpdate: "state_update" }>,
  "sessionUpdate"
>;

export interface MessageStream {
  readonly text: string;
  readonly reasoning: string;
}

export type StreamEnd = { readonly kind: "lost" | "completed"; readonly cause?: unknown };

export interface SessionOpenView {
  readonly session: SessionRowView;
  readonly messages: readonly WholeMessage[];
  readonly inbox: readonly InboxEntry[];
}

export interface SessionMirrorSnapshot {
  readonly session_id: string;
  readonly session: SessionRowView | null;
  readonly messages: readonly WholeMessage[];
  readonly status: MirrorState | null;
  readonly input_paused: boolean | null;
  readonly output_paused: boolean | null;
  readonly alive: boolean | null;
  readonly handing_off: boolean;
  readonly inbox: readonly InboxEntry[];
  readonly forms: readonly FormRow[];
  readonly async_tasks: readonly AsyncTaskRowView[];
  readonly notices: readonly NoticeRowView[];
  readonly open_request: string | null;
  readonly end: StreamEnd | null;
}

export function emptyMirrorSnapshot(session_id: string): SessionMirrorSnapshot {
  return {
    session_id,
    session: null,
    messages: [],
    status: null,
    input_paused: null,
    output_paused: null,
    alive: null,
    handing_off: false,
    inbox: [],
    forms: [],
    async_tasks: [],
    notices: [],
    open_request: null,
    end: null,
  };
}

const EMPTY_STREAM: MessageStream = { text: "", reasoning: "" };

export class SessionMirror {
  private messagesValue: WholeMessage[] = [];
  private streamsValue = new Map<string, MessageStream>();
  private statusValue: MirrorState | null = null;
  private inputPausedValue: boolean | null = null;
  private outputPausedValue: boolean | null = null;
  private aliveValue: boolean | null = null;
  private handingOffValue = false;
  private inboxValue: InboxEntry[] = [];
  private formsValue: FormRow[] = [];
  private asyncTasksValue: AsyncTaskRowView[] = [];
  private noticesValue: NoticeRowView[] = [];
  private openRequestValue: string | null = null;
  private endValue: StreamEnd | null = null;
  private rowValue: SessionRowView | null = null;
  private opened = false;
  private readonly buffered: SessionUpdate[] = [];

  constructor(readonly session_id: string) {}

  get messages(): readonly WholeMessage[] {
    return this.messagesValue;
  }

  get session(): SessionRowView | null {
    return this.rowValue;
  }

  get status(): MirrorState | null {
    return this.statusValue;
  }

  get alive(): boolean | null {
    return this.aliveValue;
  }

  get forms(): readonly FormRow[] {
    return this.formsValue;
  }

  get ended(): StreamEnd | null {
    return this.endValue;
  }

  streamOf(message_id: string): MessageStream {
    return this.streamsValue.get(message_id) ?? EMPTY_STREAM;
  }

  applyOpen(view: SessionOpenView): void {
    this.messagesValue = [...view.messages];
    this.inboxValue = [...view.inbox];
    this.applyRow(view.session);
    if (this.opened) return;
    this.opened = true;
    for (const update of this.buffered.splice(0)) this.dispatch(update);
  }

  apply(frame: SessionUpdateFrame): void {
    if (frame.session_id !== this.session_id) return;
    if (!this.opened) {
      this.buffered.push(frame.update);
      return;
    }
    this.dispatch(frame.update);
  }

  end(kind: "lost" | "completed", cause?: unknown): void {
    if (this.endValue !== null) return;
    this.endValue = cause === undefined ? { kind } : { kind, cause };
    this.aliveValue = false;
    this.statusValue = null;
  }

  snapshot(): SessionMirrorSnapshot {
    return {
      session_id: this.session_id,
      session: this.rowValue,
      messages: this.messagesValue,
      status: this.statusValue,
      input_paused: this.inputPausedValue,
      output_paused: this.outputPausedValue,
      alive: this.aliveValue,
      handing_off: this.handingOffValue,
      inbox: this.inboxValue,
      forms: this.formsValue,
      async_tasks: this.asyncTasksValue,
      notices: this.noticesValue,
      open_request: this.openRequestValue,
      end: this.endValue,
    };
  }

  replaceForms(forms: readonly FormRow[]): void {
    this.formsValue = [...forms];
  }

  removeNotice(id: string): void {
    this.noticesValue = this.noticesValue.filter((notice) => notice.id !== id);
  }

  clearNotices(): void {
    this.noticesValue = [];
  }

  private dispatch(update: SessionUpdate): void {
    switch (update.sessionUpdate) {
      case "user_message":
      case "agent_message":
        this.putMessage(update.message);
        return;
      case "agent_message_chunk":
        this.appendStream(update.message_id, "text", update.content.text);
        return;
      case "agent_thought_chunk":
        this.appendStream(update.message_id, "reasoning", update.content.text);
        return;
      case "state_update": {
        const next: MirrorState = { state: update.state };
        if (update.stopReason !== undefined) next.stopReason = update.stopReason;
        if (update.error !== undefined) next.error = update.error;
        this.statusValue = next;
        return;
      }
      case "_message_removed":
        this.removeSpan(update.message_id, update.removed);
        return;
      case "_notice":
        this.putNotice(update.notice);
        return;
      case "_handoff":
        this.handingOffValue = update.handing_off;
        return;
      case "_request_open":
        this.openRequestValue = update.message_id;
        return;
      case "_inbox":
        this.inboxValue = [...update.entries];
        return;
      case "_paused":
        if (update.side === "input") this.inputPausedValue = update.paused;
        else this.outputPausedValue = update.paused;
        return;
      case "_session":
        this.applyRow(update.session);
        return;
      case "_form":
        this.formsValue = [...update.forms];
        return;
      case "_async_tasks":
        this.asyncTasksValue = [...update.tasks];
        return;
      default: {
        const unhandled: never = update;
        throw new Error(`the mirror did not handle this event: ${JSON.stringify(unhandled)}`);
      }
    }
  }

  private putMessage(message: WholeMessage): void {
    const id = message.id;
    if (id === undefined) {
      this.messagesValue = [...this.messagesValue, message];
      return;
    }
    const index = this.messagesValue.findIndex((item) => item.id === id);
    if (index < 0) {
      this.messagesValue = [...this.messagesValue, message];
      return;
    }
    const next = [...this.messagesValue];
    next[index] = message;
    this.messagesValue = next;
  }

  private appendStream(message_id: string, side: "text" | "reasoning", text: string): void {
    const current = this.streamsValue.get(message_id) ?? EMPTY_STREAM;
    this.streamsValue.set(message_id, {
      text: side === "text" ? current.text + text : current.text,
      reasoning: side === "reasoning" ? current.reasoning + text : current.reasoning,
    });
  }

  private removeSpan(message_id: string, removed: number): void {
    const index = this.messagesValue.findIndex((item) => item.id === message_id);
    if (index < 0) return;
    const dropped = this.messagesValue.slice(index, index + removed);
    for (const message of dropped) {
      if (message.id !== undefined) this.streamsValue.delete(message.id);
    }
    this.messagesValue = [
      ...this.messagesValue.slice(0, index),
      ...this.messagesValue.slice(index + removed),
    ];
  }

  private putNotice(notice: NoticeRowView): void {
    const index = this.noticesValue.findIndex((item) => item.id === notice.id);
    if (index < 0) {
      this.noticesValue = [...this.noticesValue, notice];
      return;
    }
    const next = [...this.noticesValue];
    next[index] = notice;
    this.noticesValue = next;
  }

  private applyRow(view: SessionRowView | null): void {
    if (view === null) {
      this.rowValue = null;
      this.aliveValue = false;
      this.statusValue = null;
      this.inputPausedValue = null;
      this.outputPausedValue = null;
      this.handingOffValue = false;
      this.messagesValue = [];
      this.streamsValue.clear();
      this.inboxValue = [];
      this.formsValue = [];
      this.asyncTasksValue = [];
      this.openRequestValue = null;
      return;
    }
    this.rowValue = view;
    this.aliveValue = view.alive;
    this.handingOffValue = view.handing_off;
    this.inputPausedValue = view.input_paused ?? null;
    this.outputPausedValue = view.output_paused ?? null;
  }
}
