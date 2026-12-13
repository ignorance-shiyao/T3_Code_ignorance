import type { EnvironmentId, ProjectId } from "@t3tools/contracts";

import type { ActivityThreadInput } from "../components/activity/activityCenter.logic";
import type { BoardTask } from "../components/agentBoard/boardState";

export type PulseDataKind = "actual" | "estimated" | "unavailable";

export interface PulseExternalMetric {
  readonly adapterId: string;
  readonly label: string;
  readonly status: "ok" | "degraded" | "offline";
  readonly dataKind: PulseDataKind;
  readonly summary: string;
}

export interface PulseExternalAdapter {
  readonly id: string;
  readonly label: string;
  readonly enabled: boolean;
  readonly read: () => Promise<PulseExternalMetric>;
}

export interface ProjectPulseSummary {
  readonly projectKey: string;
  readonly projectTitle: string;
  readonly activeThreads: number;
  readonly runningThreads: number;
  readonly needsYouThreads: number;
  readonly openBoardTasks: number;
  readonly totalAttempts: number;
}

const RUNNING_STATUSES = new Set(["preparing", "queued", "starting", "running", "waiting"]);

export function aggregatePulseByProject(input: {
  readonly threads: readonly ActivityThreadInput[];
  readonly boardTasks: readonly BoardTask[];
  readonly projectTitleOf: (environmentId: EnvironmentId, projectId: ProjectId) => string;
}): readonly ProjectPulseSummary[] {
  const uniqueThreads = new Map<string, ActivityThreadInput>();
  for (const thread of input.threads) {
    uniqueThreads.set(`${thread.environmentId}:${thread.id}`, thread);
  }

  const map = new Map<
    string,
    {
      projectKey: string;
      projectTitle: string;
      activeThreads: number;
      runningThreads: number;
      needsYouThreads: number;
      openBoardTasks: number;
      totalAttempts: number;
    }
  >();

  const ensure = (envId: EnvironmentId, projId: ProjectId) => {
    const key = `${envId}:${projId}`;
    let entry = map.get(key);
    if (!entry) {
      entry = {
        projectKey: key,
        projectTitle: input.projectTitleOf(envId, projId) || String(projId),
        activeThreads: 0,
        runningThreads: 0,
        needsYouThreads: 0,
        openBoardTasks: 0,
        totalAttempts: 0,
      };
      map.set(key, entry);
    }
    return entry;
  };

  for (const thread of uniqueThreads.values()) {
    if (thread.archivedAt != null) continue;
    const entry = ensure(thread.environmentId, thread.projectId);
    entry.activeThreads += 1;
    if (thread.hasPendingApprovals || thread.hasPendingUserInput) {
      entry.needsYouThreads += 1;
    }
    if (thread.latestRun?.status && RUNNING_STATUSES.has(thread.latestRun.status)) {
      entry.runningThreads += 1;
    }
  }

  for (const task of input.boardTasks) {
    const entry = ensure(task.environmentId, task.projectId);
    if (task.decision !== "done") {
      entry.openBoardTasks += 1;
    }
    entry.totalAttempts += task.attempts.length;
  }

  return [...map.values()].toSorted((a, b) => {
    if (b.runningThreads !== a.runningThreads) return b.runningThreads - a.runningThreads;
    if (b.needsYouThreads !== a.needsYouThreads) return b.needsYouThreads - a.needsYouThreads;
    if (b.openBoardTasks !== a.openBoardTasks) return b.openBoardTasks - a.openBoardTasks;
    return b.activeThreads - a.activeThreads;
  });
}

export async function readPulseAdaptersSafely(
  adapters: readonly PulseExternalAdapter[],
): Promise<readonly PulseExternalMetric[]> {
  const results: PulseExternalMetric[] = [];
  for (const adapter of adapters) {
    if (!adapter.enabled) continue;
    try {
      results.push(await adapter.read());
    } catch {
      results.push({
        adapterId: adapter.id,
        label: adapter.label,
        status: "offline",
        dataKind: "unavailable",
        summary: "offline",
      });
    }
  }
  return results;
}
