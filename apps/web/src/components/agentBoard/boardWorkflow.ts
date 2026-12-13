import type { BoardRole, BoardTask, BoardWorkflowStep } from "./boardState";

export const DEFAULT_MAX_ATTEMPTS = 6;
export const DEFAULT_MAX_CONCURRENT_RUNS = 3;

export const ROLE_PROMPTS: Record<BoardRole, string> = {
  plan: "Analyze the requirements, identify impacted files and edge cases, and output a concise actionable plan. Do not modify source files.",
  implementation: "Implement the requested change and report verification results.",
  review:
    "Review the implementation. Report findings and evidence. Leave the source files unchanged.",
  test: "Run relevant checks and report commands, results, and gaps.",
  fix: "Fix the reported issues with minimal targeted changes and re-verify.",
};

export type WorkflowTemplateKey = "full" | "plan_build_verify" | "fast" | "review";

export function buildWorkflowTemplate(
  key: WorkflowTemplateKey,
  roleLabels: Record<BoardRole, string>,
): BoardWorkflowStep[] {
  const step = (id: string, role: BoardRole): BoardWorkflowStep => ({
    id,
    role,
    stageLabel: roleLabels[role],
    instruction: ROLE_PROMPTS[role],
  });

  if (key === "fast") {
    return [step("step-impl", "implementation"), step("step-test", "test")];
  }
  if (key === "review") {
    return [step("step-impl", "implementation"), step("step-review", "review")];
  }
  if (key === "plan_build_verify") {
    return [
      step("step-plan", "plan"),
      step("step-impl", "implementation"),
      step("step-review", "review"),
      step("step-test", "test"),
    ];
  }
  return [
    step("step-impl", "implementation"),
    step("step-review", "review"),
    step("step-test", "test"),
  ];
}

export function nextWorkflowStep(
  steps: readonly BoardWorkflowStep[],
  currentRole: BoardRole | undefined,
): BoardWorkflowStep | null {
  if (steps.length === 0) return null;
  if (!currentRole) return steps[0] ?? null;
  const idx = steps.findIndex((step) => step.role === currentRole);
  if (idx < 0 || idx + 1 >= steps.length) return null;
  return steps[idx + 1] ?? null;
}

export interface HandoffMessageLike {
  readonly role: string;
  readonly text: string;
}

/**
 * Extracts a concise, real handoff summary from the previous stage's latest assistant message.
 * Returns null when no real assistant output exists yet (never fabricates content).
 */
export function extractStageHandoffSummary(
  messages: readonly HandoffMessageLike[] | undefined,
  maxChars = 1200,
): string | null {
  if (!messages || messages.length === 0) return null;
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const msg = messages[i];
    if (!msg || msg.role !== "assistant") continue;
    const trimmed = msg.text.trim();
    if (trimmed.length === 0) continue;
    if (trimmed.length <= maxChars) return trimmed;
    return `${trimmed.slice(0, maxChars).trimEnd()}\n…`;
  }
  return null;
}

export interface BoardBudgetStatus {
  readonly attemptsUsed: number;
  readonly maxAttempts: number;
  readonly attemptLimitReached: boolean;
  readonly runningCount: number;
  readonly maxConcurrent: number;
  readonly concurrencyLimitReached: boolean;
}

export function evaluateBoardBudget(
  task: Pick<BoardTask, "attempts" | "maxAttempts">,
  runningCount: number,
  maxConcurrent = DEFAULT_MAX_CONCURRENT_RUNS,
  harnessMaxAttempts?: number | undefined,
): BoardBudgetStatus {
  const maxAttempts = task.maxAttempts ?? harnessMaxAttempts ?? DEFAULT_MAX_ATTEMPTS;
  const attemptsUsed = task.attempts.length;
  return {
    attemptsUsed,
    maxAttempts,
    attemptLimitReached: attemptsUsed >= maxAttempts,
    runningCount,
    maxConcurrent,
    concurrencyLimitReached: runningCount >= maxConcurrent,
  };
}

export function buildAttemptPrompt(input: {
  readonly instruction: string;
  readonly goal: string;
  readonly acceptance: string;
  readonly handoffSummary?: string | undefined;
  readonly returnReason?: string | undefined;
  readonly harnessRules?: string | undefined;
  readonly harnessChecklist?: readonly string[] | undefined;
}): string {
  const checklistLines = (input.harnessChecklist ?? [])
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => `- ${line}`);
  return [
    input.instruction.trim(),
    input.goal.trim(),
    input.harnessRules?.trim()
      ? `Execution rules (Agent Harness)\n${input.harnessRules.trim()}`
      : "",
    input.acceptance.trim() ? `Acceptance criteria\n${input.acceptance.trim()}` : "",
    checklistLines.length > 0 ? `Harness acceptance checklist\n${checklistLines.join("\n")}` : "",
    input.handoffSummary?.trim()
      ? `Previous stage handoff summary\n${input.handoffSummary.trim()}`
      : "",
    input.returnReason?.trim() ? `Return reason\n${input.returnReason.trim()}` : "",
  ]
    .filter(Boolean)
    .join("\n\n");
}
