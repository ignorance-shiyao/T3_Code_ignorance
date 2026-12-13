import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { collectActivityItems, deriveActivityBadge } from "./activityCenter.logic";

const envId = EnvironmentId.make("env-1");
const projId = ProjectId.make("proj-1");

describe("collectActivityItems", () => {
  it("classifies needs-you, running, failed threads and low-quota alerts in priority order", () => {
    const result = collectActivityItems({
      threads: [
        {
          id: ThreadId.make("t-arch"),
          environmentId: envId,
          projectId: projId,
          title: "Archived",
          archivedAt: "2026-12-01T00:00:00Z",
          hasPendingApprovals: true,
        },
        {
          id: ThreadId.make("t-run"),
          environmentId: envId,
          projectId: projId,
          title: "Running turn",
          latestRun: { status: "running" },
          updatedAt: "2026-12-12T10:00:00Z",
        },
        {
          id: ThreadId.make("t-need"),
          environmentId: envId,
          projectId: projId,
          title: "Waiting approval",
          hasPendingApprovals: true,
          latestRun: { status: "waiting" },
          updatedAt: "2026-12-12T11:00:00Z",
        },
        {
          id: ThreadId.make("t-fail"),
          environmentId: envId,
          projectId: projId,
          title: "Failed build",
          latestRun: { status: "failed" },
          runtime: { lastError: "Command exited with code 1" },
          updatedAt: "2026-12-12T09:00:00Z",
        },
      ],
      projectTitleOf: () => "Alpha",
      quotaAlerts: [
        { driverId: "claudeAgent", label: "Claude", remainingPercent: 5 },
        { driverId: "codex", label: "Codex", remainingPercent: 60 },
      ],
    });

    expect(result.counts).toEqual({
      needs_you: 1,
      running: 1,
      failed: 1,
      low_quota: 1,
    });
    expect(result.items.map((item) => item.category)).toEqual([
      "needs_you",
      "running",
      "failed",
      "low_quota",
    ]);
    expect(result.items[0]?.title).toBe("Waiting approval");
    expect(result.items[2]?.subtitle).toBe("Command exited with code 1");
  });

  it("deduplicates overlapping quiet and live threads and respects dismissed fingerprints", () => {
    const dupThread = {
      id: ThreadId.make("t-dup"),
      environmentId: envId,
      projectId: projId,
      title: "Duplicate failed thread",
      latestRun: { status: "failed" },
      runtime: { lastError: "You've hit your usage limit" },
      updatedAt: "2026-12-12T12:00:00Z",
    };
    const first = collectActivityItems({
      threads: [dupThread, { ...dupThread }],
      projectTitleOf: () => "Alpha",
      quotaAlerts: [
        { driverId: "codex", label: "Codex", remainingPercent: 0 },
        { driverId: "codex", label: "Codex", remainingPercent: 5 },
      ],
    });
    expect(first.counts.failed).toBe(1);
    expect(first.counts.low_quota).toBe(1);
    expect(first.items).toHaveLength(2);

    const dismissedKey = first.items[0]!.dismissKey;
    const afterDismiss = collectActivityItems({
      threads: [dupThread],
      projectTitleOf: () => "Alpha",
      quotaAlerts: [{ driverId: "codex", label: "Codex", remainingPercent: 0 }],
      dismissedKeys: new Set([dismissedKey]),
    });
    expect(afterDismiss.counts.failed).toBe(0);
    expect(afterDismiss.dismissedCount).toBe(1);
  });

  it("keeps badge count synchronized with total active items including running threads", () => {
    const idleWithUrgent = deriveActivityBadge({
      needs_you: 0,
      running: 0,
      failed: 1,
      low_quota: 2,
    });
    expect(idleWithUrgent).toEqual({ count: 3, urgent: true });

    const runningWithUrgent = deriveActivityBadge({
      needs_you: 0,
      running: 1,
      failed: 1,
      low_quota: 2,
    });
    expect(runningWithUrgent).toEqual({ count: 4, urgent: true });

    const runningOnly = deriveActivityBadge({
      needs_you: 0,
      running: 2,
      failed: 0,
      low_quota: 0,
    });
    expect(runningOnly).toEqual({ count: 2, urgent: false });
  });
});
