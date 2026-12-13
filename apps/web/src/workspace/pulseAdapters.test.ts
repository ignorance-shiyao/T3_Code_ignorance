import { describe, expect, it } from "vite-plus/test";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";

import { aggregatePulseByProject, readPulseAdaptersSafely } from "./pulseAdapters";

const env1 = "env-1" as EnvironmentId;
const projA = "proj-a" as ProjectId;
const projB = "proj-b" as ProjectId;

describe("pulseAdapters", () => {
  it("aggregates active/running/needs-you threads and degrades failing adapters to offline", async () => {
    const rows = aggregatePulseByProject({
      threads: [
        {
          id: "t-1" as ThreadId,
          environmentId: env1,
          projectId: projA,
          title: "Running work",
          latestRun: { status: "running" },
        },
        {
          id: "t-2" as ThreadId,
          environmentId: env1,
          projectId: projB,
          title: "Waiting approval",
          hasPendingApprovals: true,
        },
      ],
      boardTasks: [],
      projectTitleOf: (_e, p) => (p === projA ? "Alpha" : "Beta"),
    });

    expect(rows.map((r) => r.projectTitle)).toEqual(["Alpha", "Beta"]);
    expect(rows[0]?.runningThreads).toBe(1);
    expect(rows[1]?.needsYouThreads).toBe(1);

    const metrics = await readPulseAdaptersSafely([
      {
        id: "disabled-gw",
        label: "Disabled Gateway",
        enabled: false,
        read: async () => ({
          adapterId: "disabled-gw",
          label: "Disabled Gateway",
          status: "ok",
          dataKind: "actual",
          summary: "ok",
        }),
      },
      {
        id: "broken-gw",
        label: "Broken Gateway",
        enabled: true,
        read: async () => {
          throw new Error("ECONNREFUSED");
        },
      },
    ]);

    expect(metrics).toEqual([
      {
        adapterId: "broken-gw",
        label: "Broken Gateway",
        status: "offline",
        dataKind: "unavailable",
        summary: "offline",
      },
    ]);
  });
});
