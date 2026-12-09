import { describe, expect, it } from "vite-plus/test";

import { collectPeriodExtras } from "./UsageAnalyticsCharts";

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
