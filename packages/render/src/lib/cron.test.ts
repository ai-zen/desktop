import { describe, expect, it } from "vitest";

import { nextCronTime, parseCron, validateTimezone } from "./cron.js";

describe("cron preview", () => {
  it("finds the next matching minute in a timezone", () => {
    const after = Date.UTC(2026, 0, 1, 10, 30, 0);
    const next = nextCronTime("0 12 * * *", "UTC", after);
    expect(next).toBe(Date.UTC(2026, 0, 1, 12, 0, 0));
  });

  it("rejects malformed expressions and timezones", () => {
    expect(() => parseCron("not a cron")).toThrow();
    expect(() => validateTimezone("No/SuchZone")).toThrow();
  });
});
