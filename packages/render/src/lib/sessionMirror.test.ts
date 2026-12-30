import { describe, expect, it } from "vitest";

import { SessionMirror } from "./sessionMirror.js";
import type { SessionUpdateFrame } from "@ai-zen/agents-sdk";

const baseSession = {
  id: "s1",
  workspace_id: "w1",
  name: "Session",
  name_source: "user",
  pinned: false,
  agent_id: "default",
  model_id: null,
  reasoning_level: null,
  lineage: null,
  created_at: 1,
  updated_at: 2,
  ext: {},
  alive: true,
  queued: 0,
  handing_off: false,
  attended: false,
};

function openView() {
  return {
    session: baseSession as never,
    messages: [{ id: "m1", created_at: 1, role: "user", content: "hello" } as never],
    inbox: [],
  };
}

function frame(update: SessionUpdateFrame["update"]): SessionUpdateFrame {
  return { session_id: "s1", update } as SessionUpdateFrame;
}

describe("SessionMirror", () => {
  it("applies open then streams chunks and whole messages", () => {
    const mirror = new SessionMirror("s1");
    mirror.applyOpen(openView());
    expect(mirror.messages).toHaveLength(1);
    mirror.apply(
      frame({ sessionUpdate: "state_update", state: "working", stopReason: undefined } as never),
    );
    mirror.apply(
      frame({
        sessionUpdate: "agent_message",
        message: { id: "a1", created_at: 2, role: "assistant", status: "writing" } as never,
      }),
    );
    mirror.apply(
      frame({
        sessionUpdate: "agent_message_chunk",
        message_id: "a1",
        content: { type: "text", text: "Hel" },
      }),
    );
    mirror.apply(
      frame({
        sessionUpdate: "agent_thought_chunk",
        message_id: "a1",
        content: { type: "text", text: "think" },
      }),
    );
    expect(mirror.streamOf("a1")).toEqual({ text: "Hel", reasoning: "think" });
    expect(mirror.snapshot().status?.state).toBe("working");
    expect(mirror.messages.map((message) => message.id)).toEqual(["m1", "a1"]);
  });

  it("buffers frames that arrive before applyOpen", () => {
    const mirror = new SessionMirror("s1");
    mirror.apply(frame({ sessionUpdate: "_inbox", entries: [] }));
    mirror.apply(frame({ sessionUpdate: "_paused", side: "input", paused: true }));
    expect(mirror.snapshot().input_paused).toBeNull();
    mirror.applyOpen(openView());
    expect(mirror.snapshot().input_paused).toBe(true);
  });

  it("tracks inbox, forms, async tasks, notices, handoff and session removal", () => {
    const mirror = new SessionMirror("s1");
    mirror.applyOpen(openView());
    mirror.apply(
      frame({
        sessionUpdate: "_inbox",
        entries: [
          { message_id: "i1", created_at: 1, priority: "high", content: "queued" } as never,
        ],
      }),
    );
    mirror.apply(
      frame({
        sessionUpdate: "_form",
        forms: [{ id: "f1", session_id: "s1", message: "ask", blocking: true, created_at: 1 } as never],
      }),
    );
    mirror.apply(
      frame({ sessionUpdate: "_async_tasks", tasks: [{ task_id: "t1", command: "sleep 1" }] }),
    );
    mirror.apply(
      frame({
        sessionUpdate: "_notice",
        notice: { id: "n1", level: "info", code: "x", message: "hi", duration_ms: null, created_at: 1 },
      }),
    );
    mirror.apply(frame({ sessionUpdate: "_handoff", handing_off: true }));
    const snapshot = mirror.snapshot();
    expect(snapshot.inbox).toHaveLength(1);
    expect(snapshot.forms).toHaveLength(1);
    expect(snapshot.async_tasks).toHaveLength(1);
    expect(snapshot.notices).toHaveLength(1);
    expect(snapshot.handing_off).toBe(true);

    mirror.apply(frame({ sessionUpdate: "_session", session: null }));
    expect(mirror.session).toBeNull();
    expect(mirror.messages).toHaveLength(0);
    expect(mirror.alive).toBe(false);
  });

  it("removes a message span on rewind", () => {
    const mirror = new SessionMirror("s1");
    mirror.applyOpen(openView());
    mirror.apply(
      frame({
        sessionUpdate: "_message_removed",
        message_id: "m1",
        removed: 1,
      }),
    );
    expect(mirror.messages).toHaveLength(0);
  });
});
