import { describe, expect, it } from "vitest";
import { completionTimes } from "@/server/services/analytics-service";
import { formatDuration } from "@/lib/format";

const sent = new Date("2026-12-08T21:55:00Z");
const at = (minutes: number) => new Date(sent.getTime() + minutes * 60_000);
const finished = (openMin: number, doneMin: number, projects = 2) => ({ sentAt: sent, openedAt: at(openMin), completedAt: at(doneMin), projectCount: projects });

describe("completionTimes", () => {
  it("measures open-to-finish and invitation-to-finish for contacts who finished", () => {
    const times = completionTimes([
      finished(10, 11), // 1 min in the check-in
      finished(20, 23, 6), // 3 min
      finished(60, 70, 4), // 10 min
      { sentAt: sent, openedAt: at(5), completedAt: null, projectCount: 3 }, // opened, not finished
      { sentAt: null, openedAt: null, completedAt: null, projectCount: 1 }, // never sent
    ]);
    expect(times.finished).toBe(3);
    expect(times.medianInCheckInMs).toBe(3 * 60_000);
    expect(times.medianFromInviteMs).toBe(23 * 60_000);
    expect(times.medianPerProjectMs).toBe(30_000); // 1 min / 2, 3 min / 6 = 30 s, 10 min / 4
    expect(times.finishedWithinHour).toBe(2);
    expect(times.finishedWithinDay).toBe(3);
    expect(times.buckets.map((b) => [b.label, b.count])).toEqual([
      ["Under 1 min", 0],
      ["1–2 min", 1],
      ["2–5 min", 1],
      ["5–15 min", 1],
      ["15–60 min", 0],
      ["Over an hour", 0],
    ]);
  });

  it("averages the middle two for an even count and is empty with no finishers", () => {
    expect(completionTimes([finished(0, 2), finished(0, 4)]).medianInCheckInMs).toBe(3 * 60_000);
    const none = completionTimes([]);
    expect(none.finished).toBe(0);
    expect(none.medianInCheckInMs).toBeNull();
    expect(none.medianFromInviteMs).toBeNull();
  });

  it("skips a finish with no open or send time rather than guessing", () => {
    const times = completionTimes([{ sentAt: null, openedAt: null, completedAt: at(5), projectCount: 1 }]);
    expect(times.finished).toBe(1);
    expect(times.medianInCheckInMs).toBeNull();
    expect(times.medianFromInviteMs).toBeNull();
  });
});

describe("formatDuration", () => {
  it("reads like a person would say it", () => {
    expect(formatDuration(42_000)).toBe("42 sec");
    expect(formatDuration(3 * 60_000 + 20_000)).toBe("3 min");
    expect(formatDuration(2 * 3_600_000 + 10 * 60_000)).toBe("2 h 10 min");
    expect(formatDuration(36 * 3_600_000)).toBe("1.5 days");
    expect(formatDuration(null)).toBe("—");
  });
});
