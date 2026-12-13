import { expect, it } from "vite-plus/test";
import { makeTodayHourlyUsageWindow } from "./UsageCustomDateRangePopover";

it("uses real local calendar boundaries without exceeding the hourly service limit", () => {
  const old = process.env.TZ;
  try {
    process.env.TZ = "America/New_York";
    const short = makeTodayHourlyUsageWindow(new Date("2026-03-08T16:00:00Z"));
    expect(short).toMatchObject({
      sinceDay: "2026-03-08",
      untilDay: "2026-03-08",
      timeZone: "America/New_York",
      resolution: "hour",
      sinceTime: "2026-03-08T05:00:00.000Z",
      untilTime: "2026-03-09T04:00:00.000Z",
    });
    const long = makeTodayHourlyUsageWindow(new Date("2026-11-01T17:00:00Z"));
    expect(long).toEqual({
      sinceDay: "2026-11-01",
      untilDay: "2026-11-01",
      timeZone: "America/New_York",
      resolution: "day",
    });
    process.env.TZ = "Asia/Shanghai";
    const standard = makeTodayHourlyUsageWindow(new Date("2026-11-01T17:00:00Z"));
    expect(standard).toMatchObject({
      sinceDay: "2026-11-02",
      untilDay: "2026-11-02",
      resolution: "hour",
      sinceTime: "2026-11-01T16:00:00.000Z",
      untilTime: "2026-11-02T16:00:00.000Z",
    });
  } finally {
    if (old === undefined) delete process.env.TZ;
    else process.env.TZ = old;
  }
});
