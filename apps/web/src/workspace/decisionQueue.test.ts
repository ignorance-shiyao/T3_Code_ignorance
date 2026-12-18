import { describe, expect, it } from "vite-plus/test";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";

import { buildDecisionQueue } from "./decisionQueue";

const envA = "env-a" as EnvironmentId;
const projA = "proj-a" as ProjectId;

describe("buildDecisionQueue", () => {
  it("deduplicates threads, orders deterministically by priority, and respects dismissed keys", () => {
    const result = buildDecisionQueue({
      threads: [
        {
          id: "t-failed" as ThreadId,
          environmentId: envA,
          projectId: projA,
          title: "Broken build",
          latestRun: { status: "failed" },
          runtime: { lastError: "Exit code 1" },
          updatedAt: "2026-12-12T10:00:00Z",
        },
        {
          id: "t-approval" as ThreadId,
          environmentId: envA,
          projectId: projA,
          title: "Quiet snapshot",
          hasPendingApprovals: false,
          updatedAt: "2026-12-12T09:00:00Z",
        },
        {
          id: "t-approval" as ThreadId,
          environmentId: envA,
          projectId: projA,
          title: "Run rm -rf?",
          hasPendingApprovals: true,
          updatedAt: "2026-12-12T10:05:00Z",
        },
        {
          id: "t-question" as ThreadId,
          environmentId: envA,
          projectId: projA,
          title: "Choose DB",
          hasPendingUserInput: true,
          updatedAt: "2026-12-12T10:06:00Z",
        },
        {
          id: "t-settled" as ThreadId,
          environmentId: envA,
          projectId: projA,
          title: "Old settled failure",
          settledAt: "2026-12-12T10:00:00Z",
          latestRun: { status: "failed" },
        },
      ],
      quotaAlerts: [
        { driverId: "codex", label: "Codex", remainingPercent: 5 },
        { driverId: "codex", label: "Codex", remainingPercent: 12 },
      ],
      projectTitleOf: () => "Demo",
    });

    expect(result.items.map((item) => item.kind)).toEqual([
      "approval",
      "question",
      "failed",
      "low_quota",
    ]);
    expect(result.items[0]?.title).toBe("Run rm -rf?");
    expect(result.items[3]?.remainingPercent).toBe(5);

    const dismissed = new Set([result.items[2]!.dismissKey]);
    const filtered = buildDecisionQueue({
      threads: [
        {
          id: "t-failed" as ThreadId,
          environmentId: envA,
          projectId: projA,
          title: "Broken build",
          latestRun: { status: "failed" },
          runtime: { lastError: "Exit code 1" },
          updatedAt: "2026-12-12T10:00:00Z",
        },
      ],
      quotaAlerts: [],
      projectTitleOf: () => "Demo",
      dismissedKeys: dismissed,
    });

    expect(filtered.items).toHaveLength(0);
    expect(filtered.dismissedCount).toBe(1);

    // Snoozed items are hidden until expiry and reappear automatically after expiry.
    const snoozeKey = result.items[0]!.dismissKey;
    const whileSnoozed = buildDecisionQueue({
      threads: [
        {
          id: "t-approval" as ThreadId,
          environmentId: envA,
          projectId: projA,
          title: "Run rm -rf?",
          hasPendingApprovals: true,
          updatedAt: "2026-12-12T10:05:00Z",
        },
      ],
      quotaAlerts: [],
      projectTitleOf: () => "Demo",
      snoozedUntilByKey: { [snoozeKey]: 2_000 },
      nowMs: 1_000,
    });
    expect(whileSnoozed.items).toHaveLength(0);
    expect(whileSnoozed.snoozedCount).toBe(1);

    const afterExpiry = buildDecisionQueue({
      threads: [
        {
          id: "t-approval" as ThreadId,
          environmentId: envA,
          projectId: projA,
          title: "Run rm -rf?",
          hasPendingApprovals: true,
          updatedAt: "2026-12-12T10:05:00Z",
        },
      ],
      quotaAlerts: [],
      projectTitleOf: () => "Demo",
      snoozedUntilByKey: { [snoozeKey]: 2_000 },
      nowMs: 3_000,
    });
    expect(afterExpiry.items).toHaveLength(1);
    expect(afterExpiry.snoozedCount).toBe(0);
  });

  it("keeps a pending question visible when an approval on the same thread with the same updatedAt is dismissed", () => {
    const thread = {
      id: "t-both" as ThreadId,
      environmentId: envA,
      projectId: projA,
      title: "Approval then question",
      hasPendingApprovals: true,
      hasPendingUserInput: true,
      updatedAt: "2026-12-16T12:00:00Z",
    };

    const initial = buildDecisionQueue({
      threads: [thread],
      quotaAlerts: [],
      projectTitleOf: () => "Demo",
    });
    expect(initial.items).toHaveLength(1);
    expect(initial.items[0]?.kind).toBe("approval");

    const afterDismissApproval = buildDecisionQueue({
      threads: [thread],
      quotaAlerts: [],
      projectTitleOf: () => "Demo",
      dismissedKeys: new Set([initial.items[0]!.dismissKey]),
    });

    expect(afterDismissApproval.items).toHaveLength(1);
    expect(afterDismissApproval.items[0]?.kind).toBe("question");
    expect(afterDismissApproval.items[0]?.dismissKey).not.toBe(initial.items[0]!.dismissKey);
  });
});
