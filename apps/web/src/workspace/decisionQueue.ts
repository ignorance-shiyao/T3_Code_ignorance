import { useSyncExternalStore } from "react";
import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";

import type {
  ActivityQuotaAlertInput,
  ActivityThreadInput,
} from "../components/activity/activityCenter.logic";
import {
  boardSnapshot,
  type BoardTask,
  parseBoard,
  subscribeBoard,
} from "../components/agentBoard/boardState";

export type DecisionKind = "approval" | "question" | "board_review" | "failed" | "low_quota";

export interface DecisionQueueItem {
  readonly id: string;
  readonly dismissKey: string;
  readonly kind: DecisionKind;
  readonly priority: number;
  readonly title: string;
  readonly subtitle: string;
  readonly environmentId?: EnvironmentId;
  readonly projectId?: ProjectId;
  readonly threadId?: ThreadId;
  readonly boardTaskId?: string;
  readonly remainingPercent?: number;
  readonly updatedAt?: string;
}

export interface DismissedDecisionRecord {
  readonly key: string;
  readonly reason?: string;
  readonly dismissedAt: string;
}

export const DISMISSED_STORAGE_KEY = "t3code:activity-center:dismissed:v1";
const DISMISSED_META_STORAGE_KEY = "t3code:decision-queue:meta:v1";
const SNOOZED_STORAGE_KEY = "t3code:decision-queue:snoozed:v1";
const CHANGE_EVENT = "t3-decision-queue-change";

const FAILED_STATUSES = new Set(["failed", "interrupted", "cancelled", "rolled_back"]);

const KIND_PRIORITY: Record<DecisionKind, number> = {
  approval: 100,
  question: 95,
  board_review: 80,
  failed: 65,
  low_quota: 50,
};

export function buildDecisionQueue(input: {
  readonly threads: readonly ActivityThreadInput[];
  readonly boardTasks?: readonly BoardTask[];
  readonly quotaAlerts: readonly ActivityQuotaAlertInput[];
  readonly projectTitleOf: (environmentId: EnvironmentId, projectId: ProjectId) => string;
  readonly dismissedKeys?: ReadonlySet<string> | undefined;
  readonly snoozedUntilByKey?: Readonly<Record<string, number>> | undefined;
  readonly nowMs?: number | undefined;
}): {
  readonly items: readonly DecisionQueueItem[];
  readonly counts: Record<DecisionKind, number>;
  readonly dismissedCount: number;
  readonly snoozedCount: number;
} {
  // Deduplicate quiet + live shells by environmentId:threadId (later entry wins).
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
  const snoozed = input.snoozedUntilByKey;
  const nowMs = input.nowMs ?? Date.now();
  let dismissedCount = 0;
  let snoozedCount = 0;
  const items: DecisionQueueItem[] = [];

  const pushIfActive = (item: DecisionQueueItem): boolean => {
    if (dismissed?.has(item.dismissKey)) {
      dismissedCount += 1;
      return false;
    }
    const snoozeUntil = snoozed?.[item.dismissKey];
    if (typeof snoozeUntil === "number" && snoozeUntil > nowMs) {
      snoozedCount += 1;
      return false;
    }
    items.push(item);
    return true;
  };

  for (const [threadKey, thread] of uniqueThreads) {
    if (thread.archivedAt != null) continue;
    const projectLabel = input.projectTitleOf(thread.environmentId, thread.projectId);
    const runStatus = thread.latestRun?.status;
    const baseId = `thread:${threadKey}`;

    if (thread.hasPendingApprovals) {
      const added = pushIfActive({
        id: baseId,
        dismissKey: `${baseId}:approval:${thread.updatedAt ?? ""}`,
        kind: "approval",
        priority: KIND_PRIORITY.approval,
        title: thread.title,
        subtitle: projectLabel,
        environmentId: thread.environmentId,
        projectId: thread.projectId,
        threadId: thread.id,
        ...(thread.updatedAt ? { updatedAt: thread.updatedAt } : {}),
      });
      if (added) continue;
    }

    if (thread.hasPendingUserInput) {
      const added = pushIfActive({
        id: baseId,
        dismissKey: `${baseId}:question:${thread.updatedAt ?? ""}`,
        kind: "question",
        priority: KIND_PRIORITY.question,
        title: thread.title,
        subtitle: projectLabel,
        environmentId: thread.environmentId,
        projectId: thread.projectId,
        threadId: thread.id,
        ...(thread.updatedAt ? { updatedAt: thread.updatedAt } : {}),
      });
      if (added) continue;
    }

    if (thread.hasPendingApprovals || thread.hasPendingUserInput) continue;

    if (thread.settledAt != null) continue;
    if ((runStatus && FAILED_STATUSES.has(runStatus)) || thread.runtime?.lastError) {
      pushIfActive({
        id: baseId,
        dismissKey: `${baseId}:failed:${thread.updatedAt ?? ""}:${thread.runtime?.lastError ?? runStatus ?? ""}`,
        kind: "failed",
        priority: KIND_PRIORITY.failed,
        title: thread.title,
        subtitle: thread.runtime?.lastError?.slice(0, 100) || projectLabel,
        environmentId: thread.environmentId,
        projectId: thread.projectId,
        threadId: thread.id,
        ...(thread.updatedAt ? { updatedAt: thread.updatedAt } : {}),
      });
    }
  }

  const runningThreadKeys = new Set<string>();
  for (const [threadKey, thread] of uniqueThreads) {
    const st = thread.latestRun?.status;
    if (
      st === "preparing" ||
      st === "queued" ||
      st === "starting" ||
      st === "running" ||
      st === "waiting"
    ) {
      runningThreadKeys.add(threadKey);
    }
  }

  for (const task of input.boardTasks ?? []) {
    if (task.decision !== "open" || task.attempts.length === 0) continue;
    const latestAttempt = task.attempts[task.attempts.length - 1]!;
    if (runningThreadKeys.has(`${task.environmentId}:${latestAttempt.threadId}`)) continue;
    const id = `board:${task.id}`;
    const updatedAt = latestAttempt.createdAt || task.createdAt || "";
    const dismissKey = `${id}:in_review:${updatedAt}`;
    const projectLabel = input.projectTitleOf(task.environmentId, task.projectId);
    pushIfActive({
      id,
      dismissKey,
      kind: "board_review",
      priority: KIND_PRIORITY.board_review,
      title: task.title,
      subtitle: projectLabel || task.goal.slice(0, 80),
      environmentId: task.environmentId,
      projectId: task.projectId,
      threadId: latestAttempt.threadId,
      boardTaskId: task.id,
      ...(updatedAt ? { updatedAt } : {}),
    });
  }

  for (const alert of uniqueQuotas.values()) {
    if (alert.remainingPercent <= 15) {
      const id = `quota:${alert.driverId}`;
      pushIfActive({
        id,
        dismissKey: `${id}:low_quota:${alert.remainingPercent}`,
        kind: "low_quota",
        priority: KIND_PRIORITY.low_quota,
        title: alert.label,
        subtitle: `${alert.remainingPercent}%`,
        remainingPercent: alert.remainingPercent,
      });
    }
  }

  items.sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    const timeDiff = (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "");
    if (timeDiff !== 0) return timeDiff;
    return a.id.localeCompare(b.id);
  });

  const counts: Record<DecisionKind, number> = {
    approval: 0,
    question: 0,
    board_review: 0,
    failed: 0,
    low_quota: 0,
  };
  for (const item of items) {
    counts[item.kind] += 1;
  }

  return { items, counts, dismissedCount, snoozedCount };
}

function parseDismissedKeys(raw: string | null): ReadonlySet<string> {
  if (!raw) return new Set();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((entry): entry is string => typeof entry === "string"));
  } catch {
    return new Set();
  }
}

function parseDismissedMeta(raw: string | null): readonly DismissedDecisionRecord[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is DismissedDecisionRecord =>
        Boolean(entry) &&
        typeof entry === "object" &&
        typeof (entry as Record<string, unknown>).key === "string" &&
        typeof (entry as Record<string, unknown>).dismissedAt === "string",
    );
  } catch {
    return [];
  }
}

let cachedRawKeys: string | null | undefined;
let cachedKeysSet: ReadonlySet<string> = new Set();

function getDismissedKeysSnapshot(): ReadonlySet<string> {
  if (typeof localStorage === "undefined") return cachedKeysSet;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(DISMISSED_STORAGE_KEY);
  } catch {
    return cachedKeysSet;
  }
  if (raw !== cachedRawKeys) {
    cachedRawKeys = raw;
    cachedKeysSet = parseDismissedKeys(raw);
  }
  return cachedKeysSet;
}

function emitDismissedChange(): void {
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }
}

export function dismissDecisionKey(dismissKey: string, reason?: string): void {
  if (typeof localStorage === "undefined") return;
  const current = new Set(getDismissedKeysSnapshot());
  current.add(dismissKey);
  try {
    localStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify([...current].slice(-200)));
    if (reason && reason.trim().length > 0) {
      const prevMeta = parseDismissedMeta(localStorage.getItem(DISMISSED_META_STORAGE_KEY));
      const nextMeta: DismissedDecisionRecord[] = [
        ...prevMeta.filter((entry) => entry.key !== dismissKey),
        {
          key: dismissKey,
          reason: reason.trim().slice(0, 160),
          dismissedAt: new Date().toISOString(),
        },
      ].slice(-100);
      localStorage.setItem(DISMISSED_META_STORAGE_KEY, JSON.stringify(nextMeta));
    }
  } catch {
    // Ignore storage quota errors.
  }
  emitDismissedChange();
}

export function restoreDecisionKey(dismissKey: string): void {
  if (typeof localStorage === "undefined") return;
  let changed = false;
  try {
    const currentDismissed = new Set(getDismissedKeysSnapshot());
    if (currentDismissed.delete(dismissKey)) {
      localStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify([...currentDismissed]));
      const prevMeta = parseDismissedMeta(localStorage.getItem(DISMISSED_META_STORAGE_KEY));
      const nextMeta = prevMeta.filter((entry) => entry.key !== dismissKey);
      localStorage.setItem(DISMISSED_META_STORAGE_KEY, JSON.stringify(nextMeta));
      changed = true;
    }
    const currentSnoozed = getSnoozedSnapshot();
    if (Object.hasOwn(currentSnoozed, dismissKey)) {
      const nextSnoozed: Record<string, number> = {};
      for (const [k, v] of Object.entries(currentSnoozed)) {
        if (k !== dismissKey) nextSnoozed[k] = v;
      }
      localStorage.setItem(SNOOZED_STORAGE_KEY, JSON.stringify(nextSnoozed));
      changed = true;
    }
  } catch {
    // Ignore storage quota errors.
  }
  if (changed) emitDismissedChange();
}

export function restoreAllDismissedDecisions(): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(DISMISSED_STORAGE_KEY, JSON.stringify([]));
    localStorage.removeItem(DISMISSED_META_STORAGE_KEY);
  } catch {
    // Ignore storage quota errors.
  }
  emitDismissedChange();
}

let cachedRawSnoozed: string | null | undefined;
let cachedSnoozedMap: Readonly<Record<string, number>> = {};

function parseSnoozedMap(raw: string | null): Readonly<Record<string, number>> {
  if (!raw) return {};
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === "number" && Number.isFinite(v)) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

function getSnoozedSnapshot(): Readonly<Record<string, number>> {
  if (typeof localStorage === "undefined") return cachedSnoozedMap;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(SNOOZED_STORAGE_KEY);
  } catch {
    return cachedSnoozedMap;
  }
  if (raw !== cachedRawSnoozed) {
    cachedRawSnoozed = raw;
    cachedSnoozedMap = parseSnoozedMap(raw);
  }
  return cachedSnoozedMap;
}

export function snoozeDecisionKey(dismissKey: string, durationMs = 60 * 60 * 1000): void {
  if (typeof localStorage === "undefined") return;
  const now = Date.now();
  const next: Record<string, number> = {};
  for (const [k, until] of Object.entries(getSnoozedSnapshot())) {
    if (until > now) next[k] = until;
  }
  next[dismissKey] = now + durationMs;
  try {
    localStorage.setItem(SNOOZED_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors.
  }
  emitDismissedChange();
}

export function restoreAllSnoozedDecisions(): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.removeItem(SNOOZED_STORAGE_KEY);
  } catch {
    // Ignore storage quota errors.
  }
  emitDismissedChange();
}

function subscribeDismissed(notify: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (
      event.key === DISMISSED_STORAGE_KEY ||
      event.key === SNOOZED_STORAGE_KEY ||
      event.key === null
    ) {
      notify();
    }
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGE_EVENT, notify);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGE_EVENT, notify);
  };
}

export function useDismissedDecisionKeys(): ReadonlySet<string> {
  return useSyncExternalStore(subscribeDismissed, getDismissedKeysSnapshot, () => new Set());
}

export function useSnoozedDecisions(): Readonly<Record<string, number>> {
  return useSyncExternalStore(subscribeDismissed, getSnoozedSnapshot, () => ({}));
}

export function useBoardTasksSnapshot(): readonly BoardTask[] {
  const raw = useSyncExternalStore(subscribeBoard, boardSnapshot, () => "[]");
  try {
    return parseBoard(raw);
  } catch {
    return [];
  }
}
