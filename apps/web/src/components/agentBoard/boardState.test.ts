import { EnvironmentId, ProjectId, ProviderInstanceId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import {
  activeWorkflowStepIndex,
  boardStatus,
  canDropBoardTask,
  computeSevenDayCompleted,
  dispatchAction,
  makeAttempt,
  parseBoard,
  readRoleModelSelectionDefaults,
  replaceAttempt,
  saveRoleModelSelectionDefault,
  type BoardTask,
} from "./boardState";

const task: BoardTask = {
  id: "task",
  environmentId: EnvironmentId.make("environment"),
  projectId: ProjectId.make("project"),
  title: "Task",
  goal: "Implement the change",
  acceptance: "Run the focused check",
  decision: "open",
  attempts: [],
};
const input = {
  role: "implementation",
  model: { instanceId: ProviderInstanceId.make("codex"), model: "fixture" },
  text: "Work on the task",
  worktree: true,
} as const;

describe("task lifecycle", () => {
  it("keeps the attempt when a task is returned and records the next independent attempt", () => {
    const first = makeAttempt(input);
    const dispatched = replaceAttempt(task, first);
    expect(boardStatus(dispatched, "waiting")).toBe("running");
    expect(boardStatus(dispatched, "completed")).toBe("review");
    expect(boardStatus(dispatched, "failed")).toBe("blocked");
    const returned = {
      ...dispatched,
      decision: "returned",
      returnReason: "More evidence",
      nextRole: "review",
    } as const;
    expect(boardStatus(returned, "completed")).toBe("todo");
    const persisted = parseBoard(JSON.stringify([returned]))[0];
    expect(persisted?.nextRole).toBe("review");
    const second = makeAttempt({ ...input, role: "review" });
    const [restored] = parseBoard(JSON.stringify([replaceAttempt(returned, second)]));
    expect(restored?.attempts).toEqual([first, second]);
    expect(restored?.returnReason).toBe("More evidence");
    expect(restored?.nextRole).toBe(null);
  });

  it("distinguishes a new attempt, a receipt retry, and a running task", () => {
    const pending = replaceAttempt(task, makeAttempt(input));
    expect(dispatchAction(task)).toBe("assign");
    expect(dispatchAction(pending)).toBe("confirm");
    expect(dispatchAction(pending, "failed")).toBe("reassign");
    expect(dispatchAction(pending, "running")).toBe(null);
    expect(dispatchAction(pending, "completed")).toBe(null);
    expect(dispatchAction({ ...pending, decision: "returned" }, "completed")).toBe("assign");
  });

  it("does not treat a lost launch response as a completed task", () => {
    const attempt = makeAttempt(input);
    const pending = replaceAttempt(task, attempt);
    expect(boardStatus(pending)).toBe("blocked");
    const uncertain = replaceAttempt(pending, { ...attempt, launch: "uncertain" });
    expect(uncertain.attempts).toEqual([{ ...attempt, launch: "uncertain" }]);
    expect(boardStatus(uncertain, "running")).toBe("running");
    expect(boardStatus(uncertain, "done" as never)).toBe("blocked");
    expect(boardStatus({ ...uncertain, decision: "done" }, "failed")).toBe("done");
  });

  it("preserves full modelSelection including reasoning options on workflow steps and role defaults", () => {
    const selection = {
      instanceId: ProviderInstanceId.make("antigravity"),
      model: "gemini-4-neon",
      options: [{ id: "thinkingLevel", value: "high" }],
    };
    const withWorkflow: BoardTask = {
      ...task,
      workflowSteps: [
        {
          id: "step-impl",
          role: "implementation",
          stageLabel: "Implementation",
          instruction: "Implement",
          modelSelection: selection,
        },
      ],
    };
    const [restored] = parseBoard(JSON.stringify([withWorkflow]));
    expect(restored?.workflowSteps?.[0]?.modelSelection).toEqual(selection);

    const storage = new Map<string, string>();
    const prevStorage = globalThis.localStorage;
    Object.defineProperty(globalThis, "localStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => storage.set(k, v),
        removeItem: (k: string) => storage.delete(k),
      },
    });
    try {
      saveRoleModelSelectionDefault("review", selection);
      expect(readRoleModelSelectionDefaults().review).toEqual(selection);
    } finally {
      Object.defineProperty(globalThis, "localStorage", {
        configurable: true,
        value: prevStorage,
      });
    }
  });

  it("derives activeWorkflowStepIndex from actual role attempts instead of attempt count", () => {
    const steps = [
      { id: "s1", role: "implementation", stageLabel: "Impl", instruction: "impl" },
      { id: "s2", role: "review", stageLabel: "Review", instruction: "review" },
      { id: "s3", role: "test", stageLabel: "Test", instruction: "test" },
    ] as const;
    const retriedImpl: BoardTask = {
      ...task,
      attempts: [makeAttempt(input), makeAttempt(input), makeAttempt(input)],
    };
    // Even after 3 implementation attempts, we are still on step 0 (implementation), not step 2!
    expect(activeWorkflowStepIndex(retriedImpl, steps, "running")).toBe(0);
    expect(activeWorkflowStepIndex(retriedImpl, steps, "blocked")).toBe(0);
    expect(activeWorkflowStepIndex({ ...retriedImpl, decision: "done" }, steps, "done")).toBe(3);

    const reviewAttempt = makeAttempt({ ...input, role: "review" });
    const inReview: BoardTask = {
      ...retriedImpl,
      attempts: [...retriedImpl.attempts, reviewAttempt],
    };
    expect(activeWorkflowStepIndex(inReview, steps, "running")).toBe(1);
  });

  it("validates allowed drag-and-drop status transitions", () => {
    expect(canDropBoardTask("todo", "running")).toBe(true);
    expect(canDropBoardTask("blocked", "running")).toBe(true);
    expect(canDropBoardTask("review", "done")).toBe(true);
    expect(canDropBoardTask("todo", "done")).toBe(true);
    expect(canDropBoardTask("done", "todo")).toBe(true);
    expect(canDropBoardTask("review", "todo")).toBe(true);
    expect(canDropBoardTask("todo", "review")).toBe(false);
    expect(canDropBoardTask("running", "done")).toBe(false);
    expect(canDropBoardTask("running", "blocked")).toBe(false);
    expect(canDropBoardTask("todo", "todo")).toBe(false);
  });

  it("counts only completed tasks in 7-day completion trend using local dates", () => {
    const now = new Date(2026, 11, 12, 12, 0, 0); // local 2026-12-12
    const doneToday: BoardTask = {
      ...task,
      id: "done-today",
      decision: "done",
      createdAt: new Date(2026, 11, 12, 0, 30, 0).toISOString(),
    };
    const openToday: BoardTask = {
      ...task,
      id: "open-today",
      decision: "open",
      createdAt: new Date(2026, 11, 12, 9, 0, 0).toISOString(),
    };
    const bars = computeSevenDayCompleted([doneToday, openToday], now);
    expect(bars).toHaveLength(7);
    expect(bars.at(-1)?.id).toBe("2026-12-12");
    expect(bars.at(-1)?.count).toBe(1);
  });
});
