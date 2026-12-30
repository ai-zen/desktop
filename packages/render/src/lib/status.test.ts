import { describe, expect, it } from "vitest";

import {
  TokenRateMeter,
  displayContent,
  effortLabel,
  laneText,
  phaseLine,
  sessionStatusOf,
  sessionLabel,
} from "./status.js";
import { emptyMirrorSnapshot } from "./sessionMirror.js";
import type { Message, SessionMirrorSnapshot } from "./sessionMirror.js";

function snapshotOf(patch: Partial<SessionMirrorSnapshot>): SessionMirrorSnapshot {
  return { ...emptyMirrorSnapshot("s1"), ...patch };
}

describe("message text merging", () => {
  it("laneText avoids duplicating whole and delta text", () => {
    expect(laneText("", "abc")).toBe("abc");
    expect(laneText("abc", "")).toBe("abc");
    expect(laneText("abc", "abc")).toBe("abc");
    expect(laneText("abc", "abcdef")).toBe("abcdef");
    expect(laneText("abcdef", "def")).toBe("abcdef");
    expect(laneText("ab", "cd")).toBe("abcd");
  });

  it("displayContent appends stream chunks only while in flight", () => {
    const writing = { id: "a1", created_at: 1, role: "assistant", status: "writing", content: "" } as unknown as Message;
    expect(displayContent(writing, { text: "hello", reasoning: "" })).toBe("hello");
    const completed = { ...writing, status: "completed", content: "done" } as unknown as Message;
    expect(displayContent(completed, { text: "ignored", reasoning: "" })).toBe("done");
  });
});

describe("phaseLine", () => {
  it("reports handoff and working phases", () => {
    expect(phaseLine(snapshotOf({ handing_off: true }), () => ({ text: "", reasoning: "" }))).toBe(
      "正在交接",
    );
    expect(
      phaseLine(
        snapshotOf({
          status: { state: "working" },
          messages: [
            {
              id: "a1",
              created_at: 1,
              role: "assistant",
              status: "writing",
              reasoning: { text: "thinking" },
            } as never,
          ],
        }),
        () => ({ text: "", reasoning: "thinking" }),
      ),
    ).toBe("正在思考");
  });
});

describe("sessionStatusOf", () => {
  it("resolves model, reasoning levels, usage and gates", () => {
    const status = sessionStatusOf({
      snapshot: snapshotOf({
        session: {
          id: "s1",
          workspace_id: "w1",
          name: "S",
          name_source: "user",
          pinned: false,
          agent_id: "default",
          model_id: null,
          reasoning_level: "high",
          lineage: null,
          created_at: 1,
          updated_at: 2,
          ext: {},
          alive: true,
          queued: 0,
          handing_off: false,
          attended: true,
        } as never,
        status: { state: "idle" },
        input_paused: true,
        messages: [
          {
            id: "a1",
            created_at: 1,
            role: "assistant",
            usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 },
          } as never,
        ],
      }),
      streamOf: () => ({ text: "", reasoning: "" }),
      models: [
        {
          id: "m1",
          name: "Model One",
          endpoint_id: "e",
          model_name: "x",
          family: "chat-completions",
          vision: false,
          reasoning_levels: ["low", "high"],
          context_window: 1000,
          default_params: {},
        } as never,
      ],
      agentDocument: { model_id: "m1" },
      defaultModel: "m1",
      rate: { live: null, average: 12.5, running: false },
    });
    expect(status.model).toEqual({ model_id: null, name: "Model One", source: "agent" });
    expect(status.thinking).toEqual({
      levels: ["low", "high"],
      selected: "high",
      source: "manual",
    });
    expect(status.last_tokens).toBe(15);
    expect(status.total_tokens).toBe(15);
    expect(status.context_window).toBe(1000);
    expect(status.rateText).toContain("12.5");
    expect(status.gatesText).toContain("收信闸已关");
    expect(status.statusText).toBe("空闲");
  });
});

describe("TokenRateMeter", () => {
  it("estimates live and average rates", () => {
    const meter = new TokenRateMeter();
    meter.begin(0);
    meter.addDelta("hello world", 0);
    meter.addDelta(" more text", 1000);
    expect(meter.snapshot(1000).live).not.toBeNull();
    meter.setExact(20);
    meter.finish(1000);
    expect(meter.snapshot(1000).average).toBeCloseTo(20, 0);
  });
});

describe("labels", () => {
  it("formats default names as date-time and archived handoffs with a prefix", () => {
    expect(
      sessionLabel({
        name: "2026-01-01T00:00:00.000Z",
        name_source: "default",
        created_at: Date.UTC(2026, 0, 1),
      }),
    ).toContain("2026");
    expect(sessionLabel({ name: "Old", name_source: "handoff", created_at: 0 })).toBe("存档 · Old");
    expect(effortLabel("high")).toBe("高");
  });
});
