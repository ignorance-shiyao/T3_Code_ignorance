import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  buildFleetGraph,
  deriveHostMetrics,
  fleetThreadKey,
  HOST_METRICS_STALE_MS,
  type FleetEnvironmentInput,
  type FleetThreadInput,
} from "./fleetGraph";

const NOW_MS = Date.parse("2026-12-13T12:00:00.000Z");

const ENV_LOCAL = "env-local" as EnvironmentId;
const ENV_REMOTE = "env-remote" as EnvironmentId;
const PROJ_A = "proj-a" as ProjectId;
const PROJ_B = "proj-b" as ProjectId;

function makeEnv(
  id: EnvironmentId,
  overrides: Partial<FleetEnvironmentInput> = {},
): FleetEnvironmentInput {
  return {
    environmentId: id,
    label: id === ENV_LOCAL ? "MacBook Pro" : "GPU Box",
    connected: true,
    relayManaged: id === ENV_REMOTE,
    resources: null,
    resourcesReceivedAt: 0,
    ...overrides,
  };
}

function makeThread(id: string, overrides: Partial<FleetThreadInput> = {}): FleetThreadInput {
  return {
    environmentId: ENV_LOCAL,
    id: id as ThreadId,
    projectId: PROJ_A,
    projectName: "t3code-web",
    title: `Thread ${id}`,
    modelName: "claude-sonnet-4",
    branch: "custom",
    updatedAt: "2026-12-13T11:55:00.000Z",
    archivedAt: null,
    deletedAt: null,
    settledAt: null,
    settledOverride: null,
    snoozedUntil: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    hasActionableProposedPlan: false,
    runningSubagentCount: 0,
    remoteWorking: false,
    latestRunStatus: "completed",
    runtimeStatus: "idle",
    parentThreadId: null,
    relationshipToParent: null,
    delegatedFrom: null,
    ...overrides,
  };
}

describe("fleetGraph", () => {
  it("groups live threads by machine and keeps parent-child lineage + cross-machine dashed edges", () => {
    const parent = makeThread("parent-1", {
      title: "Refactor optical engine",
      runtimeStatus: "running",
      runningSubagentCount: 1,
    });
    const localChild = makeThread("child-local", {
      title: "Write unit tests",
      runtimeStatus: "running",
      parentThreadId: "parent-1" as ThreadId,
      relationshipToParent: "subagent",
    });
    const remoteChild = makeThread("child-remote", {
      environmentId: ENV_REMOTE,
      projectId: PROJ_B,
      projectName: "worker-gpu",
      title: "Run benchmark on GPU box",
      hasPendingApprovals: true,
      delegatedFrom: {
        environmentId: ENV_LOCAL,
        threadId: "parent-1" as ThreadId,
        title: "Refactor optical engine",
      },
    });
    const idleRecent = makeThread("idle-1", {
      title: "Settled yesterday",
      updatedAt: "2026-12-13T10:00:00.000Z",
    });

    const graph = buildFleetGraph({
      environments: [makeEnv(ENV_LOCAL), makeEnv(ENV_REMOTE)],
      threads: [parent, localChild, remoteChild, idleRecent],
      range: "live",
      groupByProject: true,
      environmentFilter: "all",
      searchQuery: "",
      pinnedKeys: new Set(),
      customPositions: {},
      nowMs: NOW_MS,
    });

    expect(graph.hubs).toHaveLength(2);
    expect(graph.cards.map((c) => c.threadId)).toEqual(["parent-1", "child-local", "child-remote"]);
    expect(graph.frames).toHaveLength(2);
    expect(graph.shelfThreads.map((t) => t.id)).toEqual(["idle-1"]);
    expect(graph.summary).toEqual({
      totalNodes: 3,
      runningCount: 2,
      attentionCount: 1,
      onlineHosts: 2,
      totalHosts: 2,
    });

    const remoteEdge = graph.edges.find(
      (e) => e.toKey === fleetThreadKey(ENV_REMOTE, "child-remote" as ThreadId),
    );
    expect(remoteEdge?.remote).toBe(true);
    expect(remoteEdge?.attention).toBe(true);

    const localEdge = graph.edges.find(
      (e) => e.toKey === fleetThreadKey(ENV_LOCAL, "child-local" as ThreadId),
    );
    expect(localEdge?.remote).toBe(false);
    expect(localEdge?.fromKey).toBe(fleetThreadKey(ENV_LOCAL, "parent-1" as ThreadId));
  });

  it("preserves ancestor context when search matches only a child thread", () => {
    const parent = makeThread("root-a", {
      title: "Main orchestrator",
      runtimeStatus: "running",
    });
    const child = makeThread("sub-b", {
      title: "Fix WebGL2 shader",
      runtimeStatus: "running",
      parentThreadId: "root-a" as ThreadId,
      relationshipToParent: "subagent",
    });
    const unrelated = makeThread("other-c", {
      title: "Update README",
      runtimeStatus: "running",
    });

    const graph = buildFleetGraph({
      environments: [makeEnv(ENV_LOCAL)],
      threads: [parent, child, unrelated],
      range: "live",
      groupByProject: false,
      environmentFilter: "all",
      searchQuery: "webgl2",
      pinnedKeys: new Set(),
      customPositions: {},
      nowMs: NOW_MS,
    });

    expect(graph.cards.map((c) => c.threadId)).toEqual(["root-a", "sub-b"]);
  });

  it("keeps project options in scope when task search hides all of their cards", () => {
    const input = {
      environments: [makeEnv(ENV_LOCAL), makeEnv(ENV_REMOTE)],
      threads: [
        makeThread("task-a", { title: "Inspect alpha", runtimeStatus: "running" }),
        makeThread("task-b", {
          title: "Review beta",
          runtimeStatus: "running",
          projectId: PROJ_B,
          projectName: "worker-gpu",
        }),
        makeThread("remote-task", {
          environmentId: ENV_REMOTE,
          runtimeStatus: "running",
          projectId: "remote-only" as ProjectId,
        }),
        makeThread("idle-shelf", { projectId: "shelf-only" as ProjectId }),
      ],
      range: "live" as const,
      groupByProject: true,
      environmentFilter: ENV_LOCAL,
      pinnedKeys: new Set<string>(),
      customPositions: {},
      nowMs: NOW_MS,
    };

    const partial = buildFleetGraph({ ...input, searchQuery: "alpha" });
    expect(partial.cards.map((card) => card.threadId)).toEqual(["task-a"]);
    expect(partial.projects.map(({ projectId, count }) => [projectId, count])).toEqual([
      [PROJ_A, 1],
      [PROJ_B, 0],
    ]);

    const empty = buildFleetGraph({ ...input, searchQuery: "no such task" });
    expect(empty.summary.totalNodes).toBe(0);
    expect(empty.projects.map(({ projectId, count }) => [projectId, count])).toEqual([
      [PROJ_A, 0],
      [PROJ_B, 0],
    ]);
  });

  it("includes pinned idle threads in live mode and respects 24h window", () => {
    const recentIdle = makeThread("recent-1", {
      updatedAt: "2026-12-13T06:00:00.000Z",
    });
    const oldIdle = makeThread("old-1", {
      updatedAt: "2026-12-08T06:00:00.000Z",
    });

    const liveWithPin = buildFleetGraph({
      environments: [makeEnv(ENV_LOCAL)],
      threads: [recentIdle, oldIdle],
      range: "live",
      groupByProject: false,
      environmentFilter: "all",
      searchQuery: "",
      pinnedKeys: new Set([fleetThreadKey(ENV_LOCAL, "old-1" as ThreadId)]),
      customPositions: {},
      nowMs: NOW_MS,
    });
    expect(liveWithPin.cards.map((c) => c.threadId)).toEqual(["old-1"]);
    expect(liveWithPin.cards[0]?.isPinned).toBe(true);

    const dayGraph = buildFleetGraph({
      environments: [makeEnv(ENV_LOCAL)],
      threads: [recentIdle, oldIdle],
      range: "24h",
      groupByProject: false,
      environmentFilter: "all",
      searchQuery: "",
      pinnedKeys: new Set(),
      customPositions: {},
      nowMs: NOW_MS,
    });
    expect(dayGraph.cards.map((c) => c.threadId)).toEqual(["recent-1"]);
  });

  it("derives real CPU and RAM percentages and marks snapshots stale after 35s", () => {
    const fresh = deriveHostMetrics(
      {
        sampledAt: NOW_MS - 5_000,
        cpuUtilization: 0.426,
        cpuCount: 12,
        availableMemoryBytes: 8 * 1024 ** 3,
        totalMemoryBytes: 32 * 1024 ** 3,
      },
      NOW_MS - 5_000,
      NOW_MS,
    );
    expect(fresh).toEqual({
      cpuPercent: 43,
      cpuCount: 12,
      memoryUsedPercent: 75,
      memoryUsedGb: 24,
      memoryTotalGb: 32,
      fresh: true,
    });

    const stale = deriveHostMetrics(
      {
        sampledAt: NOW_MS - HOST_METRICS_STALE_MS - 2_000,
        cpuUtilization: 0.1,
        cpuCount: 8,
        availableMemoryBytes: 4 * 1024 ** 3,
        totalMemoryBytes: 16 * 1024 ** 3,
      },
      NOW_MS - HOST_METRICS_STALE_MS - 2_000,
      NOW_MS,
    );
    expect(stale?.fresh).toBe(false);
  });

  it("places multiple projects side-by-side without overlapping frames and builds color legend", () => {
    const t1 = makeThread("p1-a", {
      projectId: "proj-alpha" as ProjectId,
      projectName: "Alpha",
      runtimeStatus: "running",
    });
    const t2 = makeThread("p2-a", {
      projectId: "proj-beta" as ProjectId,
      projectName: "Beta",
      runtimeStatus: "running",
    });
    const t3 = makeThread("p3-a", {
      projectId: "proj-gamma" as ProjectId,
      projectName: "Gamma",
      runtimeStatus: "running",
    });

    const graph = buildFleetGraph({
      environments: [makeEnv(ENV_LOCAL)],
      threads: [t1, t2, t3],
      range: "live",
      groupByProject: true,
      environmentFilter: "all",
      searchQuery: "",
      pinnedKeys: new Set(),
      customPositions: {},
      nowMs: NOW_MS,
    });

    expect(graph.frames).toHaveLength(3);
    expect(graph.projects).toHaveLength(3);
    const [f0, f1, f2] = graph.frames;
    expect(f0!.x + f0!.w).toBeLessThan(f1!.x);
    expect(f1!.x + f1!.w).toBeLessThan(f2!.x);
    expect(f0!.y).toBe(f1!.y);
    expect(f1!.y).toBe(f2!.y);
  });
});

describe("Fleet project layout", () => {
  const build = (
    threads: readonly FleetThreadInput[],
    viewportWidth: number,
    collapsedProjectKeys: ReadonlySet<string> = new Set(),
  ) =>
    buildFleetGraph({
      environments: [makeEnv(ENV_LOCAL)],
      threads,
      range: "7d",
      groupByProject: true,
      environmentFilter: "all",
      searchQuery: "",
      pinnedKeys: new Set(),
      customPositions: {},
      nowMs: NOW_MS,
      viewportWidth,
      collapsedProjectKeys,
    });

  it("adds columns to fill the canvas without letting neighboring project frames overlap", () => {
    const threads = Array.from({ length: 8 }, (_, i) =>
      makeThread(`item-${i}`, { projectId: `project-${i}` as ProjectId }),
    );
    const narrow = build(threads, 420);
    const wide = build(threads, 1700);
    expect(new Set(narrow.frames.map((frame) => frame.x)).size).toBe(1);
    expect(new Set(wide.frames.map((frame) => frame.x)).size).toBeGreaterThan(3);
    expect(wide.bounds.height).toBeLessThan(narrow.bounds.height);
    for (const a of wide.frames) {
      for (const b of wide.frames) {
        if (a.key === b.key) continue;
        expect(a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y).toBe(
          false,
        );
      }
    }
  });

  it("keeps each task with its own project and reconnects visible lineage to a collapsed parent project", () => {
    const parent = makeThread("orchestrator", { runtimeStatus: "running" });
    const child = makeThread("benchmark", {
      projectId: PROJ_B,
      projectName: "Benchmark",
      parentThreadId: parent.id,
    });
    const threads = [parent, child, makeThread("review")];
    const full = build(threads, 1200);
    const parentFrame = full.frames.find((frame) => frame.projectId === PROJ_A)!;
    expect(full.frames.map((frame) => frame.count)).toEqual([2, 1]);
    expect(
      full.edges.find((edge) => edge.toKey === fleetThreadKey(ENV_LOCAL, child.id))?.fromKey,
    ).toBe(fleetThreadKey(ENV_LOCAL, parent.id));

    const collapsed = build(threads, 1200, new Set([parentFrame.key]));
    expect(collapsed.cards.map((card) => card.threadId)).toEqual([child.id]);
    expect(collapsed.frames.find((frame) => frame.key === parentFrame.key)?.count).toBe(2);
    expect(collapsed.summary.totalNodes).toBe(3);
    expect(collapsed.summary.runningCount).toBe(1);
    expect(collapsed.shelfThreads).toEqual(full.shelfThreads);
    expect(
      collapsed.edges.find((edge) => edge.toKey === fleetThreadKey(ENV_LOCAL, child.id))?.fromKey,
    ).toBe(parentFrame.key);
  });
});
