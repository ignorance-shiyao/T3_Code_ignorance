import { describe, expect, it } from "vite-plus/test";

import {
  activeRingSegments,
  clampQuotaPercent,
  nextQuotaWindowModeOnClick,
  pickQuotaWindow,
} from "./SidebarFooterQuotaPill.logic";

describe("SidebarFooterQuotaPill.logic", () => {
  const windows = [
    { key: "5h:0", label: "5h", remainingPercent: 95, resetsAt: null },
    { key: "7d:1", label: "7d", remainingPercent: 82, resetsAt: null },
  ] as const;

  it("picks 5h by default and 7d when toggled to weekly", () => {
    expect(pickQuotaWindow(windows, "5h")?.remainingPercent).toBe(95);
    expect(pickQuotaWindow(windows, "weekly")?.remainingPercent).toBe(82);
  });

  it("handles reversed order by matching window labels", () => {
    const reversed = [windows[1], windows[0]] as const;
    expect(pickQuotaWindow(reversed, "5h")?.label).toBe("5h");
    expect(pickQuotaWindow(reversed, "weekly")?.label).toBe("7d");
  });

  it("falls back gracefully when a provider has only one window", () => {
    const single = [windows[0]] as const;
    expect(pickQuotaWindow(single, "5h")?.remainingPercent).toBe(95);
    expect(pickQuotaWindow(single, "weekly")?.remainingPercent).toBe(95);
    expect(pickQuotaWindow([], "5h")).toBeNull();
  });

  it("toggles between 5h and weekly on click and clamps percentages", () => {
    expect(nextQuotaWindowModeOnClick("5h")).toBe("weekly");
    expect(nextQuotaWindowModeOnClick("weekly")).toBe("5h");
    expect(clampQuotaPercent(-5)).toBe(0);
    expect(clampQuotaPercent(108.6)).toBe(100);
    expect(clampQuotaPercent(42.4)).toBe(42);
    expect(activeRingSegments(0)).toBe(0);
    expect(activeRingSegments(5)).toBe(1);
    expect(activeRingSegments(62)).toBe(6);
    expect(activeRingSegments(89)).toBe(9);
    expect(activeRingSegments(100)).toBe(10);
  });
});
