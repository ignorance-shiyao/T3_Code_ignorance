import { EnvironmentId, ProjectId, ProviderInstanceId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import { makeAttempt, type BoardRole, type BoardTask } from "./boardState";
import {
  buildAttemptPrompt,
  buildWorkflowTemplate,
  evaluateBoardBudget,
  extractStageHandoffSummary,
  nextWorkflowStep,
} from "./boardWorkflow";

const roleLabels: Record<BoardRole, string> = {
  plan: "Plan",
  implementation: "Implementation",
  review: "Review",
  test: "Testing",
  fix: "Fix",
};

const baseTask: BoardTask = {
  id: "task-1",
  environmentId: EnvironmentId.make("env-1"),
  projectId: ProjectId.make("proj-1"),
  title: "Multi-stage task",
  goal: "Add handoff summary",
  acceptance: "Tests pass",
  decision: "open",
  attempts: [],
};

describe("boardWorkflow", () => {
  it("builds 4-stage plan_build_verify template and advances sequentially", () => {
    const steps = buildWorkflowTemplate("plan_build_verify", roleLabels);
    expect(steps.map((s) => s.role)).toEqual(["plan", "implementation", "review", "test"]);
    expect(nextWorkflowStep(steps, "plan")?.role).toBe("implementation");
    expect(nextWorkflowStep(steps, "implementation")?.role).toBe("review");
    expect(nextWorkflowStep(steps, "review")?.role).toBe("test");
    expect(nextWorkflowStep(steps, "test")).toBeNull();
  });

  it("extracts latest non-empty assistant output and truncates safely", () => {
    expect(extractStageHandoffSummary([])).toBeNull();
    expect(extractStageHandoffSummary([{ role: "user", text: "hi" }])).toBeNull();
    expect(
      extractStageHandoffSummary([
        { role: "assistant", text: "First draft" },
        { role: "user", text: "follow up" },
        { role: "assistant", text: "   " },
      ]),
    ).toBe("First draft");

    const longText = "a".repeat(200);
    const truncated = extractStageHandoffSummary([{ role: "assistant", text: longText }], 50);
    expect(truncated).toBe(`${"a".repeat(50)}\n…`);
  });

  it("evaluates per-task attempt budget and global concurrency guardrails", () => {
    const attempt = makeAttempt({
      role: "implementation",
      model: { instanceId: ProviderInstanceId.make("codex"), model: "m" },
      text: "go",
      worktree: true,
    });
    const limitedTask: BoardTask = {
      ...baseTask,
      maxAttempts: 2,
      attempts: [attempt, attempt],
    };
    const budget = evaluateBoardBudget(limitedTask, 3, 3);
    expect(budget.attemptLimitReached).toBe(true);
    expect(budget.concurrencyLimitReached).toBe(true);
    expect(budget.attemptsUsed).toBe(2);
    expect(budget.maxAttempts).toBe(2);
  });

  it("assembles prompt with stage handoff summary, harness rules, checklist, and return reason", () => {
    const prompt = buildAttemptPrompt({
      instruction: "Review changes",
      goal: "Ship feature",
      acceptance: "All tests pass",
      handoffSummary: "Modified 2 files and ran vitest.",
      returnReason: "Check edge cases",
      harnessRules: "Only modify apps/web and run vp lint.",
      harnessChecklist: ["Typecheck passes", "Production build updated"],
    });
    expect(prompt).toContain(
      "Execution rules (Agent Harness)\nOnly modify apps/web and run vp lint.",
    );
    expect(prompt).toContain(
      "Harness acceptance checklist\n- Typecheck passes\n- Production build updated",
    );
    expect(prompt).toContain("Previous stage handoff summary\nModified 2 files and ran vitest.");
    expect(prompt).toContain("Return reason\nCheck edge cases");

    const budgetFromHarness = evaluateBoardBudget(baseTask, 0, 3, 4);
    expect(budgetFromHarness.maxAttempts).toBe(4);
  });
});
