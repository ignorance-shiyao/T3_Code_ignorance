import { CommandId, MessageId, ThreadId } from "@t3tools/contracts";
import type { EnvironmentId, ModelSelection, ProjectId, RunId } from "@t3tools/contracts";
import type { OrchestrationV2ShellThreadStatus } from "@t3tools/contracts";

import { randomUUID } from "../../lib/utils";

export const boardStatuses = ["todo", "running", "review", "blocked", "done"] as const;
export type BoardStatus = (typeof boardStatuses)[number];
export const boardRoles = ["plan", "implementation", "review", "test", "fix"] as const;
export type BoardRole = (typeof boardRoles)[number];
export type BoardPriority = "high" | "medium" | "low";

export interface BoardAttempt {
  readonly threadId: ThreadId;
  readonly commandId: CommandId;
  readonly messageId: MessageId;
  readonly model: ModelSelection;
  readonly role: BoardRole;
  readonly text: string;
  readonly worktree: boolean;
  readonly runId?: RunId;
  readonly sourceWorktreePath?: string;
  readonly createdAt: string;
  readonly error?: string;
  readonly launch: "pending" | "accepted" | "uncertain" | "rejected";
}

export interface BoardWorkflowStep {
  readonly id: string;
  readonly role: BoardRole;
  readonly stageLabel: string;
  readonly instruction: string;
  readonly modelKey?: string;
  readonly modelSelection?: ModelSelection;
}

export interface BoardTask {
  readonly id: string;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly title: string;
  readonly goal: string;
  readonly acceptance: string;
  readonly decision: "open" | "done" | "returned";
  readonly completedAt?: string | undefined;
  readonly returnReason?: string;
  readonly handoffSummary?: string | undefined;
  readonly maxAttempts?: number | undefined;
  readonly nextRole?: BoardRole | null;
  readonly priority?: BoardPriority;
  readonly scheduledAt?: string | null;
  readonly createdAt?: string;
  readonly tags?: readonly string[];
  readonly workflowSteps?: readonly BoardWorkflowStep[];
  readonly attempts: readonly BoardAttempt[];
}

export function makeAttempt(
  input: Omit<BoardAttempt, "threadId" | "commandId" | "messageId" | "launch" | "createdAt">,
): BoardAttempt {
  return {
    ...input,
    threadId: ThreadId.make(randomUUID()),
    commandId: CommandId.make(randomUUID()),
    messageId: MessageId.make(randomUUID()),
    createdAt: new Date().toISOString(),
    launch: "pending",
  };
}

export function boardProgress(task: BoardTask, status: BoardStatus): number {
  if (status === "done") return 100;
  const steps = task.workflowSteps;
  if (steps && steps.length > 0) {
    const activeIdx = activeWorkflowStepIndex(task, steps, status);
    if (status === "review") {
      return Math.min(95, Math.round(((activeIdx + 0.85) / steps.length) * 100));
    }
    if (status === "running") {
      return Math.min(90, Math.round(((activeIdx + 0.45) / steps.length) * 100));
    }
    if (status === "blocked") {
      return Math.min(85, Math.round(((activeIdx + 0.2) / steps.length) * 100));
    }
    return Math.round((activeIdx / steps.length) * 100);
  }
  if (status === "review") return 80;
  if (status === "running") return task.attempts.length > 1 ? 65 : 45;
  if (status === "blocked") return task.attempts.length > 0 ? 35 : 10;
  return task.attempts.length > 0 ? 20 : 0;
}

export function activeWorkflowStepIndex(
  task: BoardTask,
  steps: readonly BoardWorkflowStep[],
  status: BoardStatus,
): number {
  if (steps.length === 0) return 0;
  if (status === "done") return steps.length;
  if (task.nextRole) {
    const nextIdx = steps.findIndex((step) => step.role === task.nextRole);
    if (nextIdx >= 0) return nextIdx;
  }
  const latest = task.attempts.at(-1);
  if (!latest) return 0;
  const latestIdx = steps.findIndex((step) => step.role === latest.role);
  return latestIdx >= 0 ? latestIdx : 0;
}

export function canDropBoardTask(sourceStatus: BoardStatus, targetStatus: BoardStatus): boolean {
  if (sourceStatus === targetStatus) return false;
  if (targetStatus === "done") return sourceStatus === "review" || sourceStatus === "todo";
  if (targetStatus === "todo") return sourceStatus === "done" || sourceStatus === "review";
  if (targetStatus === "running") return sourceStatus === "todo" || sourceStatus === "blocked";
  return false;
}

function formatLocalDay(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function computeSevenDayCompleted(tasks: readonly BoardTask[], now = new Date()) {
  const days: Array<{ id: string; label: string; count: number }> = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    const iso = formatLocalDay(date);
    days.push({ id: iso, label: iso.slice(5), count: 0 });
  }
  const byDay = new Map(days.map((d) => [d.id, d]));
  for (const task of tasks) {
    if (task.decision !== "done") continue;
    const rawTs = task.completedAt ?? task.attempts.at(-1)?.createdAt ?? task.createdAt;
    if (!rawTs) continue;
    const parsed = new Date(rawTs);
    if (Number.isNaN(parsed.getTime())) continue;
    const bucket = byDay.get(formatLocalDay(parsed));
    if (bucket) bucket.count += 1;
  }
  const max = Math.max(1, ...days.map((d) => d.count));
  return days.map((d) => ({
    ...d,
    height: d.count > 0 ? Math.max(24, Math.round((d.count / max) * 100)) : 12,
  }));
}

export function boardStatus(
  task: BoardTask,
  status?: OrchestrationV2ShellThreadStatus,
): BoardStatus {
  if (task.decision === "done") return "done";
  const attempt = task.attempts.at(-1);
  if (!attempt || task.decision === "returned") return "todo";
  switch (status) {
    case "completed":
      return "review";
    case "failed":
    case "interrupted":
    case "cancelled":
    case "rolled_back":
      return "blocked";
    case "preparing":
    case "queued":
    case "starting":
    case "running":
    case "waiting":
      return "running";
    default:
      return attempt.launch === "accepted" ? "running" : "blocked";
  }
}

export function dispatchAction(
  task: BoardTask,
  runStatus?: OrchestrationV2ShellThreadStatus,
): "assign" | "confirm" | "reassign" | null {
  const status = boardStatus(task, runStatus);
  if (status === "todo") return "assign";
  if (status !== "blocked") return null;
  const launch = task.attempts.at(-1)?.launch;
  return (runStatus === undefined || runStatus === "idle") &&
    (launch === "pending" || launch === "uncertain")
    ? "confirm"
    : "reassign";
}

export function replaceAttempt(task: BoardTask, attempt: BoardAttempt): BoardTask {
  return {
    ...task,
    decision: "open",
    nextRole: null,
    attempts: [
      ...task.attempts.filter((previous) => previous.threadId !== attempt.threadId),
      attempt,
    ],
  };
}

const storageKey = "t3.agent-board.v1";
const roleModelsStorageKey = "t3.agent-board.role-models.v1";
const roleModelSelectionsStorageKey = "t3.agent-board.role-model-selections.v1";
const changeEvent = "t3-agent-board-change";

export type RoleModelDefaults = Partial<Record<BoardRole, string>>;
export type RoleModelSelectionDefaults = Partial<Record<BoardRole, ModelSelection>>;

function isValidModelSelection(value: unknown): value is ModelSelection {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Record<string, unknown>;
  if (typeof candidate.instanceId !== "string" || candidate.instanceId.length === 0) return false;
  if (typeof candidate.model !== "string" || candidate.model.length === 0) return false;
  if (candidate.options !== undefined && !Array.isArray(candidate.options)) return false;
  return true;
}

export function readRoleModelSelectionDefaults(): RoleModelSelectionDefaults {
  try {
    const raw = localStorage.getItem(roleModelSelectionsStorageKey);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const result: RoleModelSelectionDefaults = {};
    for (const role of boardRoles) {
      const value = (parsed as Record<string, unknown>)[role];
      if (isValidModelSelection(value)) {
        result[role] = value;
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function saveRoleModelSelectionDefault(role: BoardRole, selection: ModelSelection): void {
  if (!selection.instanceId || !selection.model) return;
  try {
    const current = readRoleModelSelectionDefaults();
    localStorage.setItem(
      roleModelSelectionsStorageKey,
      JSON.stringify({ ...current, [role]: selection }),
    );
  } catch {
    // Ignore storage quota errors.
  }
}

export function readRoleModelDefaults(): RoleModelDefaults {
  try {
    const raw = localStorage.getItem(roleModelsStorageKey);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return {};
    const result: RoleModelDefaults = {};
    for (const role of boardRoles) {
      const value = (parsed as Record<string, unknown>)[role];
      if (typeof value === "string" && value.length > 0) {
        result[role] = value;
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function saveRoleModelDefault(role: BoardRole, modelKey: string): void {
  if (!modelKey) return;
  try {
    const current = readRoleModelDefaults();
    localStorage.setItem(roleModelsStorageKey, JSON.stringify({ ...current, [role]: modelKey }));
  } catch {
    // Ignore storage quota errors.
  }
}

export function boardSnapshot(): string {
  try {
    return localStorage.getItem(storageKey) ?? "[]";
  } catch {
    return "unavailable";
  }
}

export function parseBoard(snapshot: string): readonly BoardTask[] {
  const value: unknown = JSON.parse(snapshot);
  if (
    !Array.isArray(value) ||
    value.some(
      (task) =>
        typeof task?.id !== "string" ||
        typeof task?.environmentId !== "string" ||
        typeof task?.projectId !== "string" ||
        typeof task?.title !== "string" ||
        typeof task?.goal !== "string" ||
        typeof task?.acceptance !== "string" ||
        !["open", "done", "returned"].includes(task.decision) ||
        (task.completedAt != null && typeof task.completedAt !== "string") ||
        (task.nextRole != null && !boardRoles.includes(task.nextRole)) ||
        (task.handoffSummary != null && typeof task.handoffSummary !== "string") ||
        (task.maxAttempts != null &&
          (typeof task.maxAttempts !== "number" ||
            !Number.isFinite(task.maxAttempts) ||
            task.maxAttempts < 1)) ||
        (task.priority != null && !["high", "medium", "low"].includes(task.priority)) ||
        (task.scheduledAt != null && typeof task.scheduledAt !== "string") ||
        (task.createdAt != null && typeof task.createdAt !== "string") ||
        (task.tags != null &&
          (!Array.isArray(task.tags) ||
            task.tags.some((tag: unknown) => typeof tag !== "string"))) ||
        (task.workflowSteps != null && !Array.isArray(task.workflowSteps)) ||
        !Array.isArray(task.attempts) ||
        task.attempts.some(
          (run: BoardAttempt) =>
            typeof run?.threadId !== "string" ||
            typeof run?.commandId !== "string" ||
            typeof run?.messageId !== "string" ||
            typeof run?.model?.instanceId !== "string" ||
            typeof run?.model?.model !== "string" ||
            typeof run?.text !== "string" ||
            typeof run?.createdAt !== "string" ||
            typeof run?.worktree !== "boolean" ||
            !boardRoles.includes(run.role) ||
            !["pending", "accepted", "uncertain", "rejected"].includes(run.launch),
        ),
    )
  )
    throw new Error("Invalid task board data");
  return value;
}

export function subscribeBoard(notify: () => void) {
  function onStorage(event: StorageEvent) {
    if (event.key === storageKey || event.key === null) notify();
  }
  window.addEventListener("storage", onStorage);
  window.addEventListener(changeEvent, notify);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(changeEvent, notify);
  };
}

export async function updateBoard<A>(
  update: (tasks: readonly BoardTask[]) => {
    readonly tasks: readonly BoardTask[];
    readonly result: A;
  },
): Promise<A> {
  if (!navigator.locks) throw new Error("Local task locking is unavailable in this client.");
  return navigator.locks.request(storageKey, () => {
    const before = parseBoard(localStorage.getItem(storageKey) ?? "[]");
    const { tasks, result } = update(before);
    localStorage.setItem(storageKey, JSON.stringify(tasks));
    window.dispatchEvent(new Event(changeEvent));
    return result;
  });
}

export async function withTaskLock(taskId: string, action: () => Promise<void>): Promise<boolean> {
  if (!navigator.locks) throw new Error("Task locking is unavailable in this client.");
  return navigator.locks.request(
    `${storageKey}.task.${taskId}`,
    { ifAvailable: true },
    async (lock) => {
      if (!lock) return false;
      await action();
      return true;
    },
  );
}
