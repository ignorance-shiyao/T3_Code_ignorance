import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";

export type ActivityCategory = "needs_you" | "running" | "failed" | "low_quota";

export interface ActivityThreadInput {
  readonly id: ThreadId;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly title: string;
  readonly archivedAt?: string | null;
  readonly settledAt?: string | null;
  readonly hasPendingApprovals?: boolean;
  readonly hasPendingUserInput?: boolean;
  readonly latestRun?: { readonly status: string } | null;
  readonly runtime?: { readonly lastError?: string | null } | null;
  readonly updatedAt?: string | null;
}

export interface ActivityQuotaAlertInput {
  readonly driverId: string;
  readonly label: string;
  readonly remainingPercent: number;
}

export interface ActivityItem {
  readonly id: string;
  readonly dismissKey: string;
  readonly category: ActivityCategory;
  readonly title: string;
  readonly subtitle: string;
  readonly environmentId?: EnvironmentId;
  readonly threadId?: ThreadId;
  readonly remainingPercent?: number;
  readonly updatedAt?: string;
}

const RUNNING_STATUSES = new Set(["preparing", "queued", "starting", "running", "waiting"]);
const FAILED_STATUSES = new Set(["failed", "interrupted", "cancelled", "rolled_back"]);

export function collectActivityItems(input: {
  readonly threads: readonly ActivityThreadInput[];
  readonly projectTitleOf: (environmentId: EnvironmentId, projectId: ProjectId) => string;
  readonly quotaAlerts: readonly ActivityQuotaAlertInput[];
  readonly dismissedKeys?: ReadonlySet<string> | undefined;
}): {
  readonly items: readonly ActivityItem[];
  readonly counts: Record<ActivityCategory, number>;
  readonly dismissedCount: number;
} {
  // Deduplicate overlapping quiet + live shells (later entry wins).
  const uniqueThreads = new Map<string, ActivityThreadInput>();
  for (const thread of input.threads) {
    uniqueThreads.set(`${thread.environmentId}:${thread.id}`, thread);
  }

  const uniqueQuotas = new Map<string, ActivityQuotaAlertInput>();
  for (const alert of input.quotaAlerts) {
    const existing = uniqueQuotas.get(alert.driverId);
    if (!existing || alert.remainingPercent < existing.remainingPercent) {
      uniqueQuotas.set(alert.driverId, alert);
    }
  }

  const dismissed = input.dismissedKeys;
  let dismissedCount = 0;

  const needsYou: ActivityItem[] = [];
  const running: ActivityItem[] = [];
  const failed: ActivityItem[] = [];
  const lowQuota: ActivityItem[] = [];

  const pushIfActive = (bucket: ActivityItem[], item: ActivityItem) => {
    if (dismissed?.has(item.dismissKey)) {
      dismissedCount += 1;
      return;
    }
    bucket.push(item);
  };

  for (const [threadKey, thread] of uniqueThreads) {
    if (thread.archivedAt != null) continue;
    const projectLabel = input.projectTitleOf(thread.environmentId, thread.projectId);
    const runStatus = thread.latestRun?.status;
    const id = `thread:${threadKey}`;
    if (thread.hasPendingApprovals || thread.hasPendingUserInput) {
      pushIfActive(needsYou, {
        id,
        dismissKey: `${id}:needs_you:${thread.updatedAt ?? ""}`,
        category: "needs_you",
        title: thread.title,
        subtitle: projectLabel,
        environmentId: thread.environmentId,
        threadId: thread.id,
        ...(thread.updatedAt ? { updatedAt: thread.updatedAt } : {}),
      });
      continue;
    }
    if (runStatus && RUNNING_STATUSES.has(runStatus)) {
      pushIfActive(running, {
        id,
        dismissKey: `${id}:running:${thread.updatedAt ?? ""}`,
        category: "running",
        title: thread.title,
        subtitle: projectLabel,
        environmentId: thread.environmentId,
        threadId: thread.id,
        ...(thread.updatedAt ? { updatedAt: thread.updatedAt } : {}),
      });
      continue;
    }
    if (thread.settledAt != null) continue;
    if ((runStatus && FAILED_STATUSES.has(runStatus)) || thread.runtime?.lastError) {
      pushIfActive(failed, {
        id,
        dismissKey: `${id}:failed:${thread.updatedAt ?? ""}:${thread.runtime?.lastError ?? runStatus ?? ""}`,
        category: "failed",
        title: thread.title,
        subtitle: thread.runtime?.lastError?.slice(0, 80) || projectLabel,
        environmentId: thread.environmentId,
        threadId: thread.id,
        ...(thread.updatedAt ? { updatedAt: thread.updatedAt } : {}),
      });
    }
  }

  for (const alert of uniqueQuotas.values()) {
    if (alert.remainingPercent <= 15) {
      const id = `quota:${alert.driverId}`;
      pushIfActive(lowQuota, {
        id,
        dismissKey: `${id}:low_quota:${alert.remainingPercent}`,
        category: "low_quota",
        title: alert.label,
        subtitle: `${alert.remainingPercent}%`,
        remainingPercent: alert.remainingPercent,
      });
    }
  }

  const byUpdatedDesc = (a: ActivityItem, b: ActivityItem) =>
    (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "");
  needsYou.sort(byUpdatedDesc);
  running.sort(byUpdatedDesc);
  failed.sort(byUpdatedDesc);
  lowQuota.sort((a, b) => (a.remainingPercent ?? 100) - (b.remainingPercent ?? 100));

  const visibleFailed = failed.slice(0, 8);
  return {
    items: [...needsYou, ...running, ...visibleFailed, ...lowQuota],
    counts: {
      needs_you: needsYou.length,
      running: running.length,
      failed: visibleFailed.length,
      low_quota: lowQuota.length,
    },
    dismissedCount,
  };
}

export function deriveActivityBadge(counts: Readonly<Record<ActivityCategory, number>>): {
  readonly count: number;
  readonly urgent: boolean;
} {
  const urgentCount = counts.needs_you + counts.failed + counts.low_quota;
  return {
    count: urgentCount + counts.running,
    urgent: urgentCount > 0,
  };
}
