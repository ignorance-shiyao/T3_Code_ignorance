import { describe, expect, it } from "vite-plus/test";

import { collectPeriodExtras, computeTrailingStreak } from "./UsageAnalyticsCharts";
import { makeCustomUsageWindow } from "./UsageCustomDateRangePopover";

const bucket = (day: string, hourStart: string, records: number) => ({
  day,
  hourStart,
  provider: "claude",
  model: "m",
  totals: {
    uncachedInputTokens: 10,
    cachedInputTokens: 20,
    cacheCreationTokens: 5,
    outputTokens: 7,
    reasoningTokens: 0,
  },
  costUsd: 1,
  cacheSavingsUsd: 0.5,
  costSource: "modelPriced",
  records,
  unpricedRecords: 0,
  sessions: 1,
});

describe("collectPeriodExtras", () => {
  it("sums cache savings, input, output and records per day across environments", () => {
    const environments = [
      {
        summary: {
          buckets: [
            bucket("2026-12-08", "2026-12-08T10", 2),
            bucket("2026-12-08", "2026-12-08T11", 3),
          ],
        },
      },
      { summary: { buckets: [bucket("2026-12-09", "2026-12-09T09", 4)] } },
      { summary: null },
    ] as never;

    const byDay = collectPeriodExtras(environments, "day");
    expect(byDay.get("2026-12-08")).toEqual({
      cacheSavingsUsd: 1,
      inputTokens: 70,
      outputTokens: 14,
      records: 5,
    });
    expect(byDay.get("2026-12-09")?.records).toBe(4);
    expect(collectPeriodExtras(environments, "hour").get("2026-12-08T11")?.records).toBe(3);
  });
});

describe("computeTrailingStreak", () => {
  it("counts consecutive active days and tolerates today having no usage yet", () => {
    expect(computeTrailingStreak([0, 10, 20, 30])).toBe(3);
    expect(computeTrailingStreak([0, 10, 20, 0])).toBe(2);
    expect(computeTrailingStreak([10, 20, 0, 0])).toBe(0);
    expect(computeTrailingStreak([])).toBe(0);
  });
});

describe("makeCustomUsageWindow", () => {
  it("falls back safely instead of throwing when persisted dates are corrupted", () => {
    const fallback = makeCustomUsageWindow("not-a-date", "2026-99-99");
    expect(fallback.sinceDay).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(fallback.untilDay).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});
