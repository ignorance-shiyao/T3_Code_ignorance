import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { DEFAULT_PROVIDER_INTERACTION_MODE } from "@t3tools/contracts";
import type {
  ModelSelection,
  OrchestrationV2ShellThreadStatus,
  RuntimeMode,
  ServerProvider,
} from "@t3tools/contracts";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/models";
import * as Cause from "effect/Cause";
import * as Option from "effect/Option";
import { AsyncResult, Atom } from "effect/reactivity";
import {
  CalendarIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  ClockIcon,
  ExternalLinkIcon,
  GitBranchIcon,
  GripVerticalIcon,
  LayoutGridIcon,
  ListChecksIcon,
  ListIcon,
  LoaderCircleIcon,
  PanelsTopLeftIcon,
  PencilIcon,
  PlayCircleIcon,
  PlusIcon,
  RotateCcwIcon,
  SearchIcon,
  SquareIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { useGT, useLocale } from "gt-react";
import { type FormEvent, useEffect, useState, useSyncExternalStore } from "react";

import { randomUUID } from "../../lib/utils";
import { useProjects } from "../../state/entities";
import { useEnvironmentProviders } from "../../state/environments";
import {
  environmentThreadShells,
  environmentThreadStateAtom,
  threadEnvironment,
} from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { BoardModelChip, BoardModelPicker } from "./BoardModelPicker";
import { EmbeddedRunHistory } from "./EmbeddedRunHistory";
import {
  type BoardPriority,
  type BoardRole,
  type BoardStatus,
  type BoardTask,
  type BoardWorkflowStep,
  activeWorkflowStepIndex,
  boardProgress,
  boardSnapshot,
  boardStatus,
  boardStatuses,
  canDropBoardTask,
  computeSevenDayCompleted,
  dispatchAction,
  makeAttempt,
  parseBoard,
  readRoleModelDefaults,
  readRoleModelSelectionDefaults,
  replaceAttempt,
  saveRoleModelDefault,
  saveRoleModelSelectionDefault,
  subscribeBoard,
  updateBoard,
  withTaskLock,
} from "./boardState";

const ROLE_PROMPTS: Record<BoardRole, string> = {
  implementation: "Implement the requested change and report verification results.",
  review:
    "Review the implementation. Report findings and evidence. Leave the source files unchanged.",
  test: "Run relevant checks and report commands, results, and gaps.",
};

interface BoardSelectOption {
  readonly value: string;
  readonly label: string;
  readonly dotClass?: string;
}

function BoardSelect({
  value,
  options,
  onChange,
  placeholder,
  compact = false,
  className = "",
}: {
  readonly value: string;
  readonly options: readonly BoardSelectOption[];
  readonly onChange: (value: string) => void;
  readonly placeholder?: string;
  readonly compact?: boolean;
  readonly className?: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find((opt) => opt.value === value);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            className={`inline-flex items-center justify-between gap-2 rounded-lg border border-input bg-background text-left shadow-xs transition-colors hover:border-ring/60 focus-visible:border-ring focus-visible:outline-none ${
              compact ? "h-8 px-2.5 text-xs font-medium" : "h-9 w-full px-3 text-sm"
            } ${className}`}
          />
        }
      >
        <span className="flex min-w-0 items-center gap-2 truncate">
          {selected?.dotClass && (
            <span className={`size-2 shrink-0 rounded-full ${selected.dotClass}`} />
          )}
          <span
            className={selected ? "truncate text-foreground" : "truncate text-muted-foreground"}
          >
            {selected?.label ?? placeholder ?? ""}
          </span>
        </span>
        <ChevronDownIcon
          aria-hidden="true"
          className={`size-3.5 shrink-0 text-muted-foreground transition-transform ${open ? "rotate-180" : ""}`}
        />
      </PopoverTrigger>
      <PopoverPopup align="start" sideOffset={6} className="w-56">
        <div className="max-h-60 overflow-y-auto">
          {options.map((opt) => {
            const active = opt.value === value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => {
                  onChange(opt.value);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-xs transition-colors ${
                  active
                    ? "bg-primary/10 font-semibold text-primary"
                    : "text-foreground hover:bg-accent"
                }`}
              >
                <span className="flex min-w-0 items-center gap-2 truncate">
                  {opt.dotClass && (
                    <span className={`size-2 shrink-0 rounded-full ${opt.dotClass}`} />
                  )}
                  <span className="truncate">{opt.label}</span>
                </span>
                {active && (
                  <CheckIcon aria-hidden="true" className="size-3.5 shrink-0 text-primary" />
                )}
              </button>
            );
          })}
        </div>
      </PopoverPopup>
    </Popover>
  );
}

function formatIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function addDaysIso(days: number): string {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return formatIsoDate(d);
}

function BoardDatePicker({
  value,
  onChange,
}: {
  readonly value: string;
  readonly onChange: (value: string) => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const [viewYear, setViewYear] = useState(() => {
    const parsed = value ? new Date(`${value}T00:00:00`) : new Date();
    return Number.isNaN(parsed.getTime()) ? new Date().getFullYear() : parsed.getFullYear();
  });
  const [viewMonth, setViewMonth] = useState(() => {
    const parsed = value ? new Date(`${value}T00:00:00`) : new Date();
    return Number.isNaN(parsed.getTime()) ? new Date().getMonth() : parsed.getMonth();
  });
  const todayStr = todayIsoDate();
  const weekdayFormatter = new Intl.DateTimeFormat(locale, { weekday: "narrow", timeZone: "UTC" });
  const weekdays = [0, 1, 2, 3, 4, 5, 6].map((dayOffset) => ({
    id: dayOffset,
    label: weekdayFormatter.format(new Date(Date.UTC(2026, 0, 4 + dayOffset))),
  }));
  const monthLabel = new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "short",
  }).format(new Date(viewYear, viewMonth, 1));

  const firstDayOfMonth = new Date(viewYear, viewMonth, 1).getDay();
  const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
  const cells: Array<{ key: string; iso: string | null; day: number | null }> = [];
  for (let i = 0; i < firstDayOfMonth; i += 1) {
    cells.push({ key: `pad-${i}`, iso: null, day: null });
  }
  for (let d = 1; d <= daysInMonth; d += 1) {
    const iso = `${viewYear}-${String(viewMonth + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    cells.push({ key: iso, iso, day: d });
  }

  function shiftMonth(delta: number) {
    const next = new Date(viewYear, viewMonth + delta, 1);
    setViewYear(next.getFullYear());
    setViewMonth(next.getMonth());
  }

  const presets = [
    { label: gt`Today`, iso: addDaysIso(0) },
    { label: gt`Tomorrow`, iso: addDaysIso(1) },
    { label: gt`In 3 days`, iso: addDaysIso(3) },
    { label: gt`Next week`, iso: addDaysIso(7) },
  ];

  return (
    <div className="relative">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <button
              type="button"
              className="inline-flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-input bg-background px-3 pr-8 text-left text-sm shadow-xs transition-colors hover:border-ring/60 focus-visible:border-ring focus-visible:outline-none"
            />
          }
        >
          <span className="flex items-center gap-2 tabular-nums">
            <CalendarIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
            <span className={value ? "text-foreground" : "text-muted-foreground"}>
              {value || gt`Select date`}
            </span>
          </span>
          {!value ? (
            <ChevronDownIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
          ) : null}
        </PopoverTrigger>
        <PopoverPopup align="start" sideOffset={6} className="w-68">
          <div className="mb-2.5 flex flex-wrap gap-1.5">
            {presets.map((preset) => (
              <button
                key={preset.iso}
                type="button"
                onClick={() => {
                  onChange(preset.iso);
                  setOpen(false);
                }}
                className={`rounded-md border px-2 py-0.5 text-2xs font-medium transition-colors ${
                  value === preset.iso
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border/80 bg-muted/40 text-muted-foreground hover:border-border hover:text-foreground"
                }`}
              >
                {preset.label}
              </button>
            ))}
          </div>
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              aria-label={gt`Previous month`}
              onClick={() => shiftMonth(-1)}
              className="inline-flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <ChevronLeftIcon aria-hidden="true" className="size-4" />
            </button>
            <span className="text-xs font-semibold tabular-nums text-foreground">{monthLabel}</span>
            <button
              type="button"
              aria-label={gt`Next month`}
              onClick={() => shiftMonth(1)}
              className="inline-flex size-7 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <ChevronRightIcon aria-hidden="true" className="size-4" />
            </button>
          </div>
          <div className="mb-1 grid grid-cols-7 text-center text-2xs font-medium text-muted-foreground">
            {weekdays.map((wd) => (
              <span key={wd.id} className="py-1">
                {wd.label}
              </span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-0.5 text-center text-xs tabular-nums">
            {cells.map((cell) =>
              cell.iso ? (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => {
                    onChange(cell.iso!);
                    setOpen(false);
                  }}
                  className={`flex h-7 items-center justify-center rounded-lg transition-colors ${
                    value === cell.iso
                      ? "bg-primary font-semibold text-primary-foreground"
                      : cell.iso === todayStr
                        ? "bg-primary/10 font-semibold text-primary hover:bg-primary/20"
                        : "text-foreground hover:bg-accent"
                  }`}
                >
                  {cell.day}
                </button>
              ) : (
                <span key={cell.key} />
              ),
            )}
          </div>
          {value && (
            <div className="mt-2 flex justify-end border-t border-border/60 pt-2">
              <button
                type="button"
                onClick={() => {
                  onChange("");
                  setOpen(false);
                }}
                className="text-2xs font-medium text-muted-foreground hover:text-foreground"
              >
                {gt`Clear`}
              </button>
            </div>
          )}
        </PopoverPopup>
      </Popover>
      {value ? (
        <button
          type="button"
          aria-label={gt`Clear`}
          onClick={() => onChange("")}
          className="absolute top-1/2 right-2 inline-flex size-5 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
        >
          <XIcon aria-hidden="true" className="size-3" />
        </button>
      ) : null}
    </div>
  );
}

const control =
  "w-full rounded-lg border border-input bg-background px-3 py-2 text-sm shadow-xs transition-colors focus-visible:border-ring focus-visible:outline-none";
const focusButton =
  "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";
const scopedKey = (environment: string, id: string) => JSON.stringify([environment, id]);

const statusAppearance = {
  todo: {
    Icon: CircleDashedIcon,
    color: "text-muted-foreground",
    dot: "bg-muted-foreground/60",
    pill: "bg-muted text-muted-foreground",
  },
  running: {
    Icon: LoaderCircleIcon,
    color: "text-primary",
    dot: "bg-primary",
    pill: "bg-primary/10 text-primary",
  },
  review: {
    Icon: ListChecksIcon,
    color: "text-warning",
    dot: "bg-warning",
    pill: "bg-warning/12 text-warning",
  },
  blocked: {
    Icon: CircleAlertIcon,
    color: "text-destructive",
    dot: "bg-destructive",
    pill: "bg-destructive/10 text-destructive",
  },
  done: {
    Icon: CircleCheckIcon,
    color: "text-success",
    dot: "bg-success",
    pill: "bg-success/12 text-success",
  },
} satisfies Record<
  BoardStatus,
  { Icon: typeof CircleDashedIcon; color: string; dot: string; pill: string }
>;

const roleBadgeClass: Record<BoardRole, string> = {
  implementation: "bg-info/12 text-info",
  review: "bg-warning/12 text-warning",
  test: "bg-success/12 text-success",
};

const priorityBadgeClass: Record<BoardPriority, string> = {
  high: "bg-destructive/12 text-destructive",
  medium: "bg-warning/15 text-warning",
  low: "bg-primary/10 text-primary",
};

const priorityCode: Record<BoardPriority, string> = {
  high: "P0",
  medium: "P1",
  low: "P2",
};

type WorkflowTemplateKey = "full" | "fast" | "review";

function buildWorkflowTemplate(
  key: WorkflowTemplateKey,
  roleLabels: Record<BoardRole, string>,
): BoardWorkflowStep[] {
  if (key === "fast") {
    return [
      {
        id: "step-impl",
        role: "implementation",
        stageLabel: roleLabels.implementation,
        instruction: "Implement the requested change and report verification results.",
      },
      {
        id: "step-test",
        role: "test",
        stageLabel: roleLabels.test,
        instruction: "Run relevant checks and report commands, results, and gaps.",
      },
    ];
  }
  if (key === "review") {
    return [
      {
        id: "step-impl",
        role: "implementation",
        stageLabel: roleLabels.implementation,
        instruction: "Implement the requested change and report verification results.",
      },
      {
        id: "step-review",
        role: "review",
        stageLabel: roleLabels.review,
        instruction:
          "Review the implementation. Report findings and evidence. Leave the source files unchanged.",
      },
    ];
  }
  return [
    {
      id: "step-impl",
      role: "implementation",
      stageLabel: roleLabels.implementation,
      instruction: "Implement the requested change and report verification results.",
    },
    {
      id: "step-review",
      role: "review",
      stageLabel: roleLabels.review,
      instruction:
        "Review the implementation. Report findings and evidence. Leave the source files unchanged.",
    },
    {
      id: "step-test",
      role: "test",
      stageLabel: roleLabels.test,
      instruction: "Run relevant checks and report commands, results, and gaps.",
    },
  ];
}

function todayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function modelChoices(providers: readonly ServerProvider[] | undefined) {
  return (providers ?? []).flatMap((provider) =>
    provider.enabled &&
    provider.installed &&
    provider.status !== "error" &&
    provider.status !== "disabled" &&
    provider.auth.status !== "unauthenticated" &&
    provider.availability !== "unavailable"
      ? provider.models.map((model) => ({
          key: scopedKey(provider.instanceId, model.slug),
          label: `${provider.displayName ?? provider.driver} · ${model.name}`,
          selection: {
            instanceId: provider.instanceId,
            model: model.slug,
          } satisfies ModelSelection,
        }))
      : [],
  );
}

function readTasks(snapshot: string) {
  try {
    return parseBoard(snapshot);
  } catch {
    return null;
  }
}

// Single live snapshot atom avoids leaking an Atom.family entry on every board mutation.
const boardSnapshotAtom = Atom.make((get) => {
  if (typeof window !== "undefined") {
    const unsubscribe = subscribeBoard(() => {
      get.setSelf(boardSnapshot());
    });
    get.addFinalizer(unsubscribe);
  }
  return boardSnapshot();
});

// Read thread details only when the shell cannot identify the original run.
const boardRunStatusesAtom = Atom.make((get) => {
  const snapshot = get(boardSnapshotAtom);
  const states = new Map<string, OrchestrationV2ShellThreadStatus>();
  const shells = new Map(
    [
      ...get(environmentThreadShells.quietThreadShellsAtom),
      ...get(environmentThreadShells.threadShellsAtom),
    ].map((thread) => [scopedKey(thread.environmentId, thread.id), thread]),
  );
  for (const task of readTasks(snapshot) ?? []) {
    const attempt = task.attempts.at(-1);
    if (!attempt || task.decision !== "open" || attempt.launch === "rejected") continue;
    const current = shells.get(scopedKey(task.environmentId, attempt.threadId));
    if (current?.latestRun && attempt.runId === current.latestRun.runId) {
      states.set(task.id, current.latestRun.status);
      continue;
    }
    const detail = get(environmentThreadStateAtom(task.environmentId, attempt.threadId));
    if (!AsyncResult.isSuccess(detail)) continue;
    const projection = Option.getOrUndefined(detail.value.data);
    const run = projection?.runs.find((item) => item.userMessageId === attempt.messageId);
    if (run) states.set(task.id, run.status);
  }
  return states;
});

type BoardSortMode = "manual" | "priority" | "scheduled";

const PRIORITY_RANK: Record<BoardPriority, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

export function AgentBoardPage() {
  const gt = useGT();
  const snapshot = useSyncExternalStore(subscribeBoard, boardSnapshot, () => "[]");
  const tasks = readTasks(snapshot);
  const projects = useProjects().filter((project) => !project.archivedAt && !project.isScratch);
  const providers = useEnvironmentProviders();
  const live = useAtomValue(environmentThreadShells.threadShellsAtom);
  const quiet = useAtomValue(environmentThreadShells.quietThreadShellsAtom);
  const threads = new Map(
    [...quiet, ...live].map((thread) => [scopedKey(thread.environmentId, thread.id), thread]),
  );
  const [filter, setFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState<BoardPriority | "">("");
  const [searchQuery, setSearchQuery] = useState("");
  const [sortMode, setSortMode] = useState<BoardSortMode>("manual");
  const [viewMode, setViewMode] = useState<"board" | "list">("board");
  const [narrowStatus, setNarrowStatus] = useState<BoardStatus>("todo");
  const [selected, setSelected] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState("");
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverStatus, setDragOverStatus] = useState<BoardStatus | null>(null);
  const [dragOverTaskId, setDragOverTaskId] = useState<string | null>(null);
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn);
  const labels = {
    todo: gt`To do`,
    running: gt`In progress`,
    review: gt`Awaiting review`,
    blocked: gt`Blocked`,
    done: gt`Done`,
  };
  const priorityLabels: Record<BoardPriority, string> = {
    high: gt`High`,
    medium: gt`Medium`,
    low: gt`Low`,
  };
  const roleShortLabels: Record<BoardRole, string> = {
    implementation: gt`Implementation`,
    review: gt`Review`,
    test: gt`Testing`,
  };
  const projectKey = (item: EnvironmentProject) => scopedKey(item.environmentId, item.id);
  function shell(task: BoardTask) {
    const run = task.attempts.at(-1);
    return run ? threads.get(scopedKey(task.environmentId, run.threadId)) : undefined;
  }
  const statuses = useAtomValue(boardRunStatusesAtom);
  const projectByKey = new Map(projects.map((project) => [projectKey(project), project]));
  const active = tasks?.find((task) => task.id === selected);
  const activeProject =
    active && projectByKey.get(scopedKey(active.environmentId, active.projectId));
  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredRaw = (tasks ?? []).filter((task) => {
    if (filter !== "" && scopedKey(task.environmentId, task.projectId) !== filter) return false;
    if (priorityFilter !== "" && (task.priority ?? "medium") !== priorityFilter) return false;
    if (normalizedQuery.length > 0) {
      const haystack = [task.title, task.goal, task.acceptance, ...(task.tags ?? [])]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(normalizedQuery)) return false;
    }
    return true;
  });
  const filtered =
    sortMode === "manual"
      ? filteredRaw
      : filteredRaw.toSorted((left, right) => {
          if (sortMode === "priority") {
            return (
              PRIORITY_RANK[left.priority ?? "medium"] - PRIORITY_RANK[right.priority ?? "medium"]
            );
          }
          const leftDate = left.scheduledAt ?? "9999-99-99";
          const rightDate = right.scheduledAt ?? "9999-99-99";
          return leftDate.localeCompare(rightDate);
        });
  const hasActiveFilters = filter !== "" || priorityFilter !== "" || normalizedQuery.length > 0;

  const countsByStatus = {
    todo: 0,
    running: 0,
    review: 0,
    blocked: 0,
    done: 0,
  };
  for (const task of filtered) {
    countsByStatus[boardStatus(task, statuses.get(task.id))] += 1;
  }

  async function createTaskFromModal(payload: {
    projectKeyValue: string;
    title: string;
    goal: string;
    acceptance: string;
    priority: BoardPriority;
    scheduledAt: string | null;
    workflowSteps: BoardWorkflowStep[];
    autoStart: boolean;
  }) {
    const project = projectByKey.get(payload.projectKeyValue);
    const title = payload.title.trim();
    const goal = payload.goal.trim();
    const acceptance = payload.acceptance.trim() || goal;
    if (!project || !title || !goal) {
      setError(gt`Choose a project and fill in all task fields.`);
      return false;
    }
    const task: BoardTask = {
      id: randomUUID(),
      environmentId: project.environmentId,
      projectId: project.id,
      title,
      goal,
      acceptance,
      priority: payload.priority,
      scheduledAt: payload.scheduledAt,
      createdAt: new Date().toISOString(),
      workflowSteps: payload.workflowSteps,
      decision: "open",
      nextRole: null,
      attempts: [],
    };
    try {
      await updateBoard((current) => ({ tasks: [...current, task], result: undefined }));
      setCreating(false);
      if (filter !== "" && filter !== projectKey(project)) {
        setFilter(projectKey(project));
      }
      setNarrowStatus("todo");
      setSelected(task.id);
      setError("");
      if (payload.autoStart) {
        const firstStep = payload.workflowSteps[0];
        const choices = modelChoices(providers.get(project.environmentId));
        const role: BoardRole = firstStep?.role ?? "implementation";
        const preferred = project.defaultModelSelection;
        const preferredKey = preferred ? scopedKey(preferred.instanceId, preferred.model) : "";
        const stepSelection = firstStep?.modelSelection;
        const stepSelectionValid =
          stepSelection !== undefined &&
          choices.some(
            (c) =>
              c.selection.instanceId === stepSelection.instanceId &&
              c.selection.model === stepSelection.model,
          );
        const chosenKey =
          (firstStep?.modelKey && choices.some((c) => c.key === firstStep.modelKey)
            ? firstStep.modelKey
            : "") ||
          preferredKey ||
          choices[0]?.key ||
          "";
        const fallbackChoice = choices.find((c) => c.key === chosenKey)?.selection;
        const resolvedModel: ModelSelection | undefined = stepSelectionValid
          ? stepSelection
          : preferred && chosenKey === preferredKey
            ? preferred
            : fallbackChoice;
        if (!resolvedModel) {
          setError(gt`No available models in this environment.`);
        } else {
          void withTaskLock(task.id, async () => {
            const attempt = makeAttempt({
              model: resolvedModel,
              role,
              worktree: role === "implementation",
              text: [
                firstStep?.instruction || ROLE_PROMPTS[role],
                task.goal,
                `Acceptance criteria\n${task.acceptance}`,
              ]
                .filter(Boolean)
                .join("\n\n"),
            });
            await updateBoard((current) => ({
              tasks: current.map((item) =>
                item.id === task.id
                  ? replaceAttempt(item, { ...attempt, launch: "pending" })
                  : item,
              ),
              result: undefined,
            }));
            const result = await startTurn({
              environmentId: project.environmentId,
              input: {
                commandId: attempt.commandId,
                threadId: attempt.threadId,
                message: {
                  messageId: attempt.messageId,
                  role: "user",
                  text: attempt.text,
                  attachments: [],
                },
                modelSelection: attempt.model,
                runtimeMode: "approval-required",
                interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
                createdAt: attempt.createdAt,
                bootstrap: {
                  createThread: {
                    projectId: project.id,
                    title: task.title,
                    modelSelection: attempt.model,
                    runtimeMode: "approval-required",
                    interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
                    branch: null,
                    worktreePath: null,
                    createdAt: attempt.createdAt,
                  },
                  ...(attempt.worktree
                    ? { prepareWorktree: { projectCwd: project.workspaceRoot, baseBranch: "HEAD" } }
                    : {}),
                },
              },
            });
            const failure = result._tag === "Failure" ? Cause.squash(result.cause) : null;
            const runId =
              result._tag === "Success" && "projection" in result.value
                ? result.value.projection.runs.find((r) => r.userMessageId === attempt.messageId)
                    ?.id
                : undefined;
            await updateBoard((current) => ({
              tasks: current.map((item) =>
                item.id === task.id
                  ? replaceAttempt(item, {
                      ...attempt,
                      launch: failure === null ? "accepted" : "uncertain",
                      ...(failure instanceof Error
                        ? { error: failure.message.slice(0, 1000) }
                        : {}),
                      ...(runId === undefined ? {} : { runId }),
                    })
                  : item,
              ),
              result: undefined,
            }));
            if (failure !== null) {
              setError(
                failure instanceof Error
                  ? failure.message
                  : gt`Dispatch was not confirmed. Retry uses the same request.`,
              );
            }
          });
        }
      }
      return true;
    } catch {
      setError(gt`Could not save the task on this device.`);
      return false;
    }
  }

  async function handleDrop(targetStatus: BoardStatus, targetTaskId?: string) {
    const sourceId = draggingId;
    setDraggingId(null);
    setDragOverStatus(null);
    setDragOverTaskId(null);
    if (!sourceId || !tasks) return;
    const task = tasks.find((item) => item.id === sourceId);
    if (!task) return;
    const sourceStatus = boardStatus(task, statuses.get(task.id));

    // Reorder within the same column
    if (sourceStatus === targetStatus && targetTaskId && targetTaskId !== sourceId) {
      await updateBoard((current) => {
        const list = [...current];
        const fromIdx = list.findIndex((item) => item.id === sourceId);
        const toIdx = list.findIndex((item) => item.id === targetTaskId);
        if (fromIdx === -1 || toIdx === -1) return { tasks: current, result: undefined };
        const [moved] = list.splice(fromIdx, 1);
        if (!moved) return { tasks: current, result: undefined };
        list.splice(toIdx, 0, moved);
        return { tasks: list, result: undefined };
      });
      return;
    }

    if (!canDropBoardTask(sourceStatus, targetStatus)) return;

    // Drop into Done
    if (targetStatus === "done" && (sourceStatus === "review" || sourceStatus === "todo")) {
      const completedAt = new Date().toISOString();
      await updateBoard((current) => ({
        tasks: current.map((item) =>
          item.id === task.id ? { ...item, decision: "done" as const, completedAt } : item,
        ),
        result: undefined,
      }));
      setError("");
      return;
    }

    // Drop into To do (reopen or return)
    if (targetStatus === "todo" && (sourceStatus === "done" || sourceStatus === "review")) {
      await updateBoard((current) => ({
        tasks: current.map((item) =>
          item.id === task.id
            ? { ...item, decision: "returned" as const, nextRole: null, completedAt: undefined }
            : item,
        ),
        result: undefined,
      }));
      setError("");
      return;
    }

    // Drop into In progress => quick dispatch with remembered/default role & model
    if (targetStatus === "running" && (sourceStatus === "todo" || sourceStatus === "blocked")) {
      setCreating(false);
      setSelected(task.id);
      const action = dispatchAction(task, statuses.get(task.id));
      if (action === "confirm") {
        setError(gt`Dispatch needs confirmation. Retry checks the same request.`);
        return;
      }
      const project = projectByKey.get(scopedKey(task.environmentId, task.projectId));
      const choices = modelChoices(providers.get(task.environmentId));
      const latest = task.attempts.at(-1);
      const role: BoardRole = task.nextRole ?? latest?.role ?? "implementation";
      const rememberedSelection = readRoleModelSelectionDefaults()[role];
      const rememberedSelectionValid =
        rememberedSelection !== undefined &&
        choices.some(
          (c) =>
            c.selection.instanceId === rememberedSelection.instanceId &&
            c.selection.model === rememberedSelection.model,
        );
      const remembered = readRoleModelDefaults()[role];
      const preferred = project?.defaultModelSelection;
      const preferredKey = preferred ? scopedKey(preferred.instanceId, preferred.model) : "";
      const chosenKey =
        (remembered && choices.some((c) => c.key === remembered) ? remembered : "") ||
        (latest &&
        choices.some((c) => c.key === scopedKey(latest.model.instanceId, latest.model.model))
          ? scopedKey(latest.model.instanceId, latest.model.model)
          : "") ||
        preferredKey ||
        choices[0]?.key ||
        "";
      const fallbackChoice = choices.find((c) => c.key === chosenKey)?.selection;
      const selection: ModelSelection | undefined = rememberedSelectionValid
        ? rememberedSelection
        : preferred && chosenKey === preferredKey
          ? preferred
          : latest &&
              choices.some((c) => c.key === scopedKey(latest.model.instanceId, latest.model.model))
            ? latest.model
            : fallbackChoice;
      if (!project || !selection) {
        setError(gt`No available models in this environment.`);
        return;
      }
      setError("");
      const locked = await withTaskLock(task.id, async () => {
        const worktree = role === "implementation";
        const attempt = makeAttempt({
          model: selection,
          role,
          worktree,
          text: [
            ROLE_PROMPTS[role],
            task.goal,
            `Acceptance criteria\n${task.acceptance}`,
            task.returnReason ? `Return reason\n${task.returnReason}` : "",
          ]
            .filter(Boolean)
            .join("\n\n"),
        });
        await updateBoard((current) => ({
          tasks: current.map((item) =>
            item.id === task.id ? replaceAttempt(item, { ...attempt, launch: "pending" }) : item,
          ),
          result: undefined,
        }));
        const result = await startTurn({
          environmentId: project.environmentId,
          input: {
            commandId: attempt.commandId,
            threadId: attempt.threadId,
            message: {
              messageId: attempt.messageId,
              role: "user",
              text: attempt.text,
              attachments: [],
            },
            modelSelection: attempt.model,
            runtimeMode: "approval-required",
            interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
            createdAt: attempt.createdAt,
            bootstrap: {
              createThread: {
                projectId: project.id,
                title: task.title,
                modelSelection: attempt.model,
                runtimeMode: "approval-required",
                interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
                branch: null,
                worktreePath: null,
                createdAt: attempt.createdAt,
              },
              ...(attempt.worktree
                ? { prepareWorktree: { projectCwd: project.workspaceRoot, baseBranch: "HEAD" } }
                : {}),
            },
          },
        });
        const failure = result._tag === "Failure" ? Cause.squash(result.cause) : null;
        const runId =
          result._tag === "Success" && "projection" in result.value
            ? result.value.projection.runs.find((r) => r.userMessageId === attempt.messageId)?.id
            : undefined;
        await updateBoard((current) => ({
          tasks: current.map((item) =>
            item.id === task.id
              ? replaceAttempt(item, {
                  ...attempt,
                  launch: failure === null ? "accepted" : "uncertain",
                  ...(failure instanceof Error ? { error: failure.message.slice(0, 1000) } : {}),
                  ...(runId === undefined ? {} : { runId }),
                })
              : item,
          ),
          result: undefined,
        }));
        if (failure !== null) {
          setError(
            failure instanceof Error
              ? failure.message
              : gt`Dispatch was not confirmed. Retry uses the same request.`,
          );
        }
      });
      if (!locked) {
        setError(gt`This task is being updated in another window.`);
      }
    }
  }

  const totalCount = filtered.length;
  const inProgressCount = countsByStatus.running;
  const pendingCount = countsByStatus.todo;
  const doneCount = countsByStatus.done;
  const completionRate = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0;
  const trendBars = computeSevenDayCompleted(filtered);
  const draggingTask = draggingId ? (tasks ?? []).find((item) => item.id === draggingId) : null;
  const draggingSourceStatus = draggingTask
    ? boardStatus(draggingTask, statuses.get(draggingTask.id))
    : null;

  return (
    <main className="flex h-dvh min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 bg-background/95 px-5 py-3 backdrop-blur-xs sm:px-6">
        <div className="flex items-center gap-2.5">
          <span className="flex size-8 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <PanelsTopLeftIcon aria-hidden="true" className="size-4" />
          </span>
          <h1 className="text-base font-semibold tracking-tight text-foreground sm:text-lg">
            {gt`Task board`}
          </h1>
        </div>
        <Button
          disabled={!tasks || projects.length === 0}
          onClick={() => {
            setCreating(true);
            setError("");
          }}
        >
          <PlusIcon aria-hidden="true" className="size-4" />
          {gt`New task`}
        </Button>
      </header>
      {(error || !tasks) && (
        <p
          role="alert"
          className="border-b border-destructive/20 bg-destructive/5 px-6 py-2.5 text-sm text-destructive"
        >
          {error || gt`Could not read the saved task board.`}
        </p>
      )}
      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto bg-muted/20 p-5 sm:p-6">
          {/* KPI Summary Row */}
          <div className="mb-5 grid grid-cols-2 gap-3 xl:grid-cols-5">
            <div className="rounded-xl border border-border/65 bg-card px-4 py-3 shadow-2xs transition-colors hover:border-border">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">{gt`Total`}</span>
                <span className="inline-flex size-6 items-center justify-center rounded-lg bg-primary/10 text-primary">
                  <PanelsTopLeftIcon aria-hidden="true" className="size-3.5" />
                </span>
              </div>
              <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                {totalCount}
              </div>
            </div>
            <div className="rounded-xl border border-border/65 bg-card px-4 py-3 shadow-2xs transition-colors hover:border-border">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">{labels.running}</span>
                <span className="inline-flex size-6 items-center justify-center rounded-lg bg-info/12 text-info">
                  <PlayCircleIcon aria-hidden="true" className="size-3.5" />
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                  {inProgressCount}
                </span>
                {countsByStatus.review > 0 ? (
                  <span className="text-2xs font-medium text-warning tabular-nums">
                    +{countsByStatus.review} {labels.review}
                  </span>
                ) : null}
              </div>
            </div>
            <div className="rounded-xl border border-border/65 bg-card px-4 py-3 shadow-2xs transition-colors hover:border-border">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">{labels.todo}</span>
                <span className="inline-flex size-6 items-center justify-center rounded-lg bg-warning/12 text-warning">
                  <ClockIcon aria-hidden="true" className="size-3.5" />
                </span>
              </div>
              <div className="mt-2 flex items-baseline gap-2">
                <span className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                  {pendingCount}
                </span>
                {countsByStatus.blocked > 0 ? (
                  <span className="text-2xs font-medium text-destructive tabular-nums">
                    +{countsByStatus.blocked} {labels.blocked}
                  </span>
                ) : null}
              </div>
            </div>
            <div className="rounded-xl border border-border/65 bg-card px-4 py-3 shadow-2xs transition-colors hover:border-border">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">{labels.done}</span>
                <span className="inline-flex size-6 items-center justify-center rounded-lg bg-success/12 text-success">
                  <CircleCheckIcon aria-hidden="true" className="size-3.5" />
                </span>
              </div>
              <div className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                {doneCount}
              </div>
            </div>
            <div className="col-span-2 flex flex-col justify-between rounded-xl border border-border/65 bg-card px-4 py-3 shadow-2xs transition-colors hover:border-border xl:col-span-1">
              <div className="flex items-center justify-between text-xs font-medium text-muted-foreground">
                <span>{gt`7-day completions`}</span>
                <span className="font-semibold text-success tabular-nums">{completionRate}%</span>
              </div>
              <div className="mt-2 flex h-7 items-end gap-1">
                {trendBars.map((bar) => (
                  <div
                    key={bar.id}
                    aria-label={`${bar.label}: ${bar.count}`}
                    className={`flex-1 rounded-t-xs transition-colors ${
                      bar.count > 0 ? "bg-primary/75 hover:bg-primary" : "bg-muted"
                    }`}
                    style={{ height: `${bar.height}%` }}
                  />
                ))}
              </div>
            </div>
          </div>

          {/* Filter & View Toolbar */}
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative min-w-44 max-w-64 flex-1">
                <SearchIcon
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(event) => setSearchQuery(event.target.value)}
                  placeholder={gt`Search tasks...`}
                  aria-label={gt`Search tasks`}
                  className="h-8 w-full rounded-lg border border-input bg-card pr-3 pl-8 text-xs text-foreground shadow-xs transition-colors placeholder:text-muted-foreground hover:border-ring/60 focus-visible:border-ring focus-visible:outline-none"
                />
              </div>
              <BoardSelect
                compact
                className="min-w-36 max-w-56"
                value={filter}
                onChange={setFilter}
                options={[
                  { value: "", label: gt`All projects` },
                  ...projects.map((project) => ({
                    value: projectKey(project),
                    label: project.title,
                  })),
                ]}
              />
              <BoardSelect
                compact
                className="min-w-32"
                value={priorityFilter}
                onChange={(next) => setPriorityFilter(next as BoardPriority | "")}
                options={[
                  {
                    value: "",
                    label: gt`All priorities`,
                  },
                  {
                    value: "high",
                    label: `P0 · ${priorityLabels.high}`,
                    dotClass: "bg-destructive",
                  },
                  {
                    value: "medium",
                    label: `P1 · ${priorityLabels.medium}`,
                    dotClass: "bg-warning",
                  },
                  { value: "low", label: `P2 · ${priorityLabels.low}`, dotClass: "bg-primary" },
                ]}
              />
              <BoardSelect
                compact
                className="min-w-32"
                value={sortMode}
                onChange={(next) => setSortMode(next as BoardSortMode)}
                options={[
                  { value: "manual", label: gt`Manual order` },
                  { value: "priority", label: gt`Sort by priority` },
                  { value: "scheduled", label: gt`Sort by schedule` },
                ]}
              />
              {hasActiveFilters ? (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setFilter("");
                    setPriorityFilter("");
                    setSearchQuery("");
                  }}
                >
                  {gt`Clear filters`}
                </Button>
              ) : null}
            </div>
            <div className="inline-flex items-center rounded-lg border border-border/80 bg-card p-0.5 shadow-xs">
              <button
                type="button"
                aria-label={gt`List view`}
                onClick={() => setViewMode("list")}
                className={`inline-flex size-8 items-center justify-center rounded-md transition-colors ${viewMode === "list" ? "bg-primary/12 text-primary" : "text-muted-foreground hover:text-foreground"}`}
              >
                <ListIcon aria-hidden="true" className="size-4" />
              </button>
              <button
                type="button"
                aria-label={gt`Board view`}
                onClick={() => setViewMode("board")}
                className={`inline-flex size-8 items-center justify-center rounded-md transition-colors ${viewMode === "board" ? "bg-primary/12 text-primary" : "text-muted-foreground hover:text-foreground"}`}
              >
                <LayoutGridIcon aria-hidden="true" className="size-4" />
              </button>
            </div>
          </div>

          {viewMode === "list" ? (
            <div className="overflow-x-auto rounded-xl border border-border/80 bg-card shadow-xs">
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b border-border/70 bg-muted/40 text-muted-foreground">
                    <th className="px-3.5 py-2.5 font-medium">{gt`Priority`}</th>
                    <th className="px-3.5 py-2.5 font-medium">{gt`Title`}</th>
                    <th className="px-3.5 py-2.5 font-medium">{gt`Project`}</th>
                    <th className="px-3.5 py-2.5 font-medium">{gt`Status`}</th>
                    <th className="px-3.5 py-2.5 font-medium">{gt`Progress`}</th>
                    <th className="px-3.5 py-2.5 font-medium">{gt`Scheduled`}</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-8 text-center text-muted-foreground">
                        {gt`No tasks`}
                      </td>
                    </tr>
                  ) : (
                    filtered.map((task) => {
                      const st = boardStatus(task, statuses.get(task.id));
                      const pct = boardProgress(task, st);
                      const prio = task.priority ?? "medium";
                      return (
                        <tr
                          key={task.id}
                          onClick={() => {
                            setSelected(task.id);
                            setError("");
                          }}
                          className={`cursor-pointer border-b border-border/50 transition-colors last:border-b-0 hover:bg-muted/35 ${selected === task.id ? "bg-primary/5" : ""}`}
                        >
                          <td className="px-3.5 py-2.5">
                            <span
                              className={`inline-flex rounded-md px-1.5 py-0.5 text-2xs font-bold ${priorityBadgeClass[prio]}`}
                            >
                              {priorityCode[prio]}
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5 font-medium text-foreground">
                            {task.title}
                          </td>
                          <td className="px-3.5 py-2.5 text-muted-foreground">
                            {projectByKey.get(scopedKey(task.environmentId, task.projectId))
                              ?.title ?? gt`Project unavailable`}
                          </td>
                          <td className="px-3.5 py-2.5">
                            <span
                              className={`inline-flex rounded-full px-2 py-0.5 text-2xs font-medium ${statusAppearance[st].pill}`}
                            >
                              {labels[st]}
                            </span>
                          </td>
                          <td className="px-3.5 py-2.5 tabular-nums font-medium">{pct}%</td>
                          <td className="px-3.5 py-2.5 tabular-nums text-muted-foreground">
                            {task.scheduledAt ?? "-"}
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          ) : (
            <>
              <select
                aria-label={gt`Task status`}
                className={control + " mb-4 lg:hidden"}
                value={narrowStatus}
                onChange={(event) => setNarrowStatus(event.target.value as BoardStatus)}
              >
                {boardStatuses.map((status) => (
                  <option key={status} value={status}>
                    {labels[status]} ({countsByStatus[status]})
                  </option>
                ))}
              </select>
              <div className="grid flex-1 gap-3.5 lg:grid-cols-5">
                {boardStatuses.map((status) => {
                  const { Icon, color } = statusAppearance[status];
                  const column = filtered.filter(
                    (task) => boardStatus(task, statuses.get(task.id)) === status,
                  );
                  const canDropHere =
                    draggingSourceStatus !== null &&
                    (draggingSourceStatus === status ||
                      canDropBoardTask(draggingSourceStatus, status));
                  return (
                    <section
                      key={status}
                      aria-label={labels[status]}
                      onDragOver={(event) => {
                        if (!draggingId || !canDropHere) return;
                        event.preventDefault();
                        if (dragOverStatus !== status) setDragOverStatus(status);
                      }}
                      onDragLeave={() => {
                        if (dragOverStatus === status) setDragOverStatus(null);
                      }}
                      onDrop={(event) => {
                        if (!canDropHere) return;
                        event.preventDefault();
                        void handleDrop(status);
                      }}
                      className={`group/col flex min-h-80 min-w-0 flex-col rounded-2xl border p-2.5 transition-colors ${
                        dragOverStatus === status && canDropHere
                          ? "border-primary bg-primary/5"
                          : "border-border/60 bg-background/60"
                      } ${narrowStatus === status ? "" : "hidden lg:flex"}`}
                    >
                      <h2 className="mb-2.5 flex min-h-7 items-center gap-2 px-1.5 text-xs font-semibold text-foreground">
                        <Icon aria-hidden="true" className={`size-3.5 shrink-0 ${color}`} />
                        <span className="min-w-0 flex-1 truncate">{labels[status]}</span>
                        <span className="rounded-full bg-muted px-2 py-0.5 text-2xs font-semibold text-muted-foreground tabular-nums">
                          {column.length}
                        </span>
                        <button
                          type="button"
                          disabled={!tasks || projects.length === 0}
                          onClick={() => {
                            setCreating(true);
                            setError("");
                          }}
                          aria-label={gt`New task`}
                          className="inline-flex size-6 items-center justify-center rounded-lg text-muted-foreground opacity-60 transition-all hover:bg-muted hover:text-foreground group-hover/col:opacity-100 disabled:opacity-30"
                        >
                          <PlusIcon aria-hidden="true" className="size-3.5" />
                        </button>
                      </h2>
                      {column.length === 0 && (
                        <div className="flex flex-1 items-center justify-center rounded-xl px-3 py-12 text-center text-xs text-muted-foreground/70">
                          {gt`No tasks`}
                        </div>
                      )}
                      <ul className="space-y-2.5">
                        {column.map((task) => {
                          const latestAttempt = task.attempts.at(-1);
                          const taskShell = shell(task);
                          const activeRole = task.nextRole ?? latestAttempt?.role ?? null;
                          const prio = task.priority ?? "medium";
                          const pct = boardProgress(task, status);
                          const waitingForUser =
                            status === "running" &&
                            Boolean(
                              taskShell?.hasPendingApprovals || taskShell?.hasPendingUserInput,
                            );
                          const isOverdue =
                            Boolean(task.scheduledAt) &&
                            status !== "done" &&
                            (task.scheduledAt ?? "") < todayIsoDate();
                          return (
                            <li
                              key={task.id}
                              draggable
                              onDragStart={(event) => {
                                event.dataTransfer.effectAllowed = "move";
                                event.dataTransfer.setData("text/plain", task.id);
                                setDraggingId(task.id);
                              }}
                              onDragEnd={() => {
                                setDraggingId(null);
                                setDragOverStatus(null);
                                setDragOverTaskId(null);
                              }}
                              onDragOver={(event) => {
                                if (!draggingId || draggingId === task.id) return;
                                event.preventDefault();
                                event.stopPropagation();
                                if (dragOverStatus !== status) setDragOverStatus(status);
                                if (dragOverTaskId !== task.id) setDragOverTaskId(task.id);
                              }}
                              onDrop={(event) => {
                                event.preventDefault();
                                event.stopPropagation();
                                void handleDrop(status, task.id);
                              }}
                              className={
                                dragOverTaskId === task.id && draggingId !== task.id
                                  ? "rounded-xl ring-2 ring-primary/60"
                                  : undefined
                              }
                            >
                              <button
                                type="button"
                                aria-pressed={selected === task.id}
                                onClick={() => {
                                  setSelected(task.id);
                                  setError("");
                                }}
                                className={`w-full cursor-grab rounded-xl border bg-card p-3 text-left shadow-xs transition-all hover:border-ring/60 hover:shadow-sm active:cursor-grabbing ${focusButton} ${selected === task.id ? "border-primary ring-2 ring-primary/15" : "border-border/80"} ${draggingId === task.id ? "opacity-50" : ""}`}
                              >
                                <div className="flex items-start gap-2">
                                  <span
                                    className={`mt-0.5 shrink-0 rounded-md px-1.5 py-0.5 text-2xs font-bold ${priorityBadgeClass[prio]}`}
                                  >
                                    {priorityCode[prio]}
                                  </span>
                                  <span className="line-clamp-2 min-w-0 flex-1 text-sm font-semibold leading-snug break-words text-foreground">
                                    {task.title}
                                  </span>
                                </div>
                                <div className="mt-2 flex flex-wrap items-center gap-1.5 text-2xs">
                                  <span className="max-w-full truncate rounded-md bg-muted/70 px-1.5 py-0.5 text-muted-foreground">
                                    {projectByKey.get(scopedKey(task.environmentId, task.projectId))
                                      ?.title ?? gt`Project unavailable`}
                                  </span>
                                  {activeRole && (
                                    <span
                                      className={`rounded-md px-1.5 py-0.5 font-medium ${roleBadgeClass[activeRole]}`}
                                    >
                                      {roleShortLabels[activeRole]}
                                    </span>
                                  )}
                                  {task.attempts.length > 0 && (
                                    <span className="rounded-md bg-muted/60 px-1.5 py-0.5 text-muted-foreground tabular-nums">
                                      #{task.attempts.length}
                                    </span>
                                  )}
                                </div>
                                {status === "todo" && task.goal && (
                                  <p className="mt-2 line-clamp-2 text-xs text-muted-foreground">
                                    {task.goal}
                                  </p>
                                )}
                                <div className="mt-2.5 flex items-center gap-2">
                                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                                    <div
                                      className={`h-full rounded-full transition-all ${pct === 100 ? "bg-success" : "bg-primary"}`}
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                  <span
                                    className={`text-2xs font-semibold tabular-nums ${pct === 100 ? "text-success" : "text-muted-foreground"}`}
                                  >
                                    {pct}%
                                  </span>
                                </div>
                                <div className="mt-2.5 flex items-center justify-between gap-2">
                                  <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                    {latestAttempt ? (
                                      <>
                                        {latestAttempt.worktree && (
                                          <GitBranchIcon
                                            aria-hidden="true"
                                            className="size-3 shrink-0 text-muted-foreground"
                                          />
                                        )}
                                        <BoardModelChip
                                          selection={latestAttempt.model}
                                          providers={providers.get(task.environmentId)}
                                          environmentId={task.environmentId}
                                          className="text-2xs"
                                        />
                                      </>
                                    ) : null}
                                  </div>
                                  {task.scheduledAt && (
                                    <span
                                      className={`inline-flex shrink-0 items-center gap-1 text-2xs tabular-nums ${isOverdue ? "font-medium text-destructive" : "text-muted-foreground"}`}
                                    >
                                      <CalendarIcon
                                        aria-hidden="true"
                                        className="size-3 shrink-0"
                                      />
                                      {task.scheduledAt.slice(5)}
                                    </span>
                                  )}
                                </div>
                                {waitingForUser && (
                                  <span className="mt-2 inline-flex items-center gap-1 rounded-md bg-warning/12 px-1.5 py-0.5 text-2xs font-medium text-warning">
                                    {gt`Respond in thread`}
                                  </span>
                                )}
                                {status === "blocked" && (
                                  <span className="mt-2 block text-xs font-medium text-destructive">
                                    {dispatchAction(task, statuses.get(task.id)) === "confirm"
                                      ? gt`Confirm previous dispatch`
                                      : gt`Assign again`}
                                  </span>
                                )}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    </section>
                  );
                })}
              </div>
            </>
          )}
        </div>
        {active && (
          <aside
            className="w-full shrink-0 overflow-auto border-t border-border/75 bg-background p-4 sm:p-5 lg:w-[480px] lg:border-t-0 lg:border-l xl:w-[520px]"
            aria-label={gt`Task details`}
          >
            <TaskDetails
              key={active.id}
              task={active}
              project={activeProject || undefined}
              providers={providers.get(active.environmentId)}
              shell={shell(active)}
              runStatus={statuses.get(active.id)}
              sourceThreads={[...threads.values()].filter(
                (thread) =>
                  thread.environmentId === active.environmentId &&
                  thread.projectId === active.projectId,
              )}
              statusLabel={labels[boardStatus(active, statuses.get(active.id))]}
              onClose={() => {
                setSelected(null);
                setError("");
              }}
              onDeleted={() => setSelected(null)}
            />
          </aside>
        )}
      </div>
      {creating && (
        <CreateTaskModal
          projects={projects}
          providers={providers}
          defaultProjectKey={filter || (projects[0] ? projectKey(projects[0]) : "")}
          priorityLabels={priorityLabels}
          onClose={() => {
            setCreating(false);
            setError("");
          }}
          onSubmit={createTaskFromModal}
        />
      )}
    </main>
  );
}

function TaskDetails({
  task,
  project,
  providers,
  shell,
  sourceThreads,
  statusLabel,
  runStatus,
  onClose,
  onDeleted,
}: {
  task: BoardTask;
  project: EnvironmentProject | undefined;
  providers: readonly ServerProvider[] | undefined;
  shell: EnvironmentThreadShell | undefined;
  sourceThreads: readonly EnvironmentThreadShell[];
  statusLabel: string;
  runStatus: OrchestrationV2ShellThreadStatus | undefined;
  onClose: () => void;
  onDeleted: () => void;
}) {
  const gt = useGT();
  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn);
  const interruptTurn = useOrchestrationCommand(threadEnvironment.interruptTurn);
  const choices = modelChoices(providers);
  const latest = task.attempts.at(-1);
  const roleLabels: Record<BoardRole, string> = {
    implementation: gt`Implementation`,
    review: gt`Review`,
    test: gt`Testing`,
  };
  const firstStep = task.workflowSteps?.[0];
  const initialRole: BoardRole =
    task.nextRole ?? latest?.role ?? firstStep?.role ?? "implementation";
  const initialStepInstruction = task.workflowSteps?.find(
    (step) => step.role === initialRole,
  )?.instruction;
  const [role, setRole] = useState<BoardRole>(initialRole);
  const [instructions, setInstructions] = useState(
    initialStepInstruction || ROLE_PROMPTS[initialRole],
  );
  const preferredModel = project?.defaultModelSelection ?? null;
  const [pickedModelSelection, setPickedModelSelection] = useState<ModelSelection | null>(() => {
    const savedSelection = readRoleModelSelectionDefaults()[initialRole];
    if (savedSelection) return savedSelection;
    const stepForRole = task.workflowSteps?.find((step) => step.role === initialRole);
    if (stepForRole?.modelSelection) return stepForRole.modelSelection;
    if (latest) return latest.model;
    const savedKey = readRoleModelDefaults()[initialRole];
    if (savedKey) {
      const matched = choices.find((choice) => choice.key === savedKey)?.selection;
      if (matched) return matched;
    }
    return preferredModel;
  });
  const [runtimeMode, setRuntimeMode] = useState<RuntimeMode>("approval-required");
  const [sourceId, setSourceId] = useState(task.nextRole ? (latest?.threadId ?? "") : "");
  const [worktree, setWorktree] = useState(initialRole === "implementation");
  const [returnReason, setReturnReason] = useState("");
  const [showReturnForm, setShowReturnForm] = useState(false);
  const [editing, setEditing] = useState(false);
  const [editTitle, setEditTitle] = useState(task.title);
  const [editGoal, setEditGoal] = useState(task.goal);
  const [editAcceptance, setEditAcceptance] = useState(task.acceptance);
  const [editPriority, setEditPriority] = useState<BoardPriority>(task.priority ?? "medium");
  const [editScheduledAt, setEditScheduledAt] = useState(task.scheduledAt ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const status = boardStatus(task, runStatus);
  const action = dispatchAction(task, runStatus);
  const retrySame = action === "confirm" && latest !== undefined;
  const eligible = action !== null;
  const appearance = statusAppearance[status];
  const StatusIcon = appearance.Icon;
  const pendingInput =
    status === "running" && (shell?.hasPendingApprovals || shell?.hasPendingUserInput);
  const source = sourceThreads.find((thread) => thread.id === sourceId);
  const selection: ModelSelection | undefined =
    pickedModelSelection ?? preferredModel ?? choices[0]?.selection;
  const isSelectionAvailable = (candidate: ModelSelection | undefined) =>
    candidate !== undefined &&
    choices.some(
      (choice) =>
        choice.selection.instanceId === candidate.instanceId &&
        choice.selection.model === candidate.model,
    );
  const unavailable = retrySame
    ? !isSelectionAvailable(latest.model)
    : !isSelectionAvailable(selection);

  const sourceMissing = role !== "implementation" && sourceId !== "" && !source;
  const blockedReason = !project
    ? gt`Project unavailable`
    : unavailable
      ? choices.length === 0
        ? gt`No available models in this environment.`
        : gt`The selected model is unavailable.`
      : !retrySame && sourceMissing
        ? gt`Choose a source thread that still exists.`
        : null;

  function selectRole(next: BoardRole) {
    setRole(next);
    const stepForRole = task.workflowSteps?.find((step) => step.role === next);
    setInstructions(stepForRole?.instruction || ROLE_PROMPTS[next]);
    setWorktree(next === "implementation");
    if (next === "implementation") setSourceId("");
    const rememberedSelection = readRoleModelSelectionDefaults()[next];
    if (rememberedSelection && isSelectionAvailable(rememberedSelection)) {
      setPickedModelSelection(rememberedSelection);
      return;
    }
    if (stepForRole?.modelSelection && isSelectionAvailable(stepForRole.modelSelection)) {
      setPickedModelSelection(stepForRole.modelSelection);
      return;
    }
    const remembered = readRoleModelDefaults()[next];
    const matched = remembered
      ? choices.find((choice) => choice.key === remembered)?.selection
      : undefined;
    if (matched) {
      setPickedModelSelection(matched);
    }
  }

  async function changeTask(update: (current: BoardTask) => BoardTask) {
    return updateBoard((tasks) => {
      const current = tasks.find((item) => item.id === task.id);
      if (!current) throw new Error("Missing task");
      const updated = update(current);
      return {
        tasks: tasks.map((item) => (item.id === task.id ? updated : item)),
        result: updated,
      };
    });
  }

  async function runAction(fn: () => Promise<void>) {
    setError("");
    setBusy(true);
    const locked = await withTaskLock(task.id, fn).catch(() => {
      setError(gt`Could not update the task. Check the saved record before trying again.`);
      return null;
    });
    if (locked === false) setError(gt`This task is being updated in another window.`);
    setBusy(false);
  }

  async function saveEdits(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const nextTitle = editTitle.trim();
    const nextGoal = editGoal.trim();
    const nextAcceptance = editAcceptance.trim();
    if (!nextTitle || !nextGoal || !nextAcceptance) {
      setError(gt`Fill in all required task fields.`);
      return;
    }
    await runAction(async () => {
      await changeTask((current) => ({
        ...current,
        title: nextTitle,
        goal: nextGoal,
        acceptance: nextAcceptance,
        priority: editPriority,
        scheduledAt: editScheduledAt.trim() || null,
      }));
      setEditing(false);
    });
  }

  async function reopenTask() {
    if (status !== "done" || busy) return;
    await runAction(async () => {
      await changeTask((current) => ({
        ...current,
        decision: "returned",
        returnReason: current.returnReason ?? "",
        nextRole: null,
        completedAt: undefined,
      }));
    });
  }

  async function deleteTask() {
    if (busy) return;
    await runAction(async () => {
      await updateBoard((tasks) => ({
        tasks: tasks.filter((item) => item.id !== task.id),
        result: undefined,
      }));
      onDeleted();
    });
  }

  async function dispatch() {
    if (!project || blockedReason || !eligible || busy) return;
    if (!retrySame && selection) {
      saveRoleModelSelectionDefault(role, selection);
      saveRoleModelDefault(role, scopedKey(selection.instanceId, selection.model));
    }
    await runAction(async () => {
      const attempt = retrySame
        ? latest
        : selection
          ? makeAttempt({
              model: selection,
              role,
              worktree,
              text: [
                instructions.trim(),
                task.goal,
                `${gt`Acceptance criteria`}\n${task.acceptance}`,
                task.returnReason ? `${gt`Return reason`}\n${task.returnReason}` : "",
                source ? `${gt`Source thread`}: ${source.title} (${source.id})` : "",
              ]
                .filter(Boolean)
                .join("\n\n"),
              ...(!worktree && source?.worktreePath
                ? { sourceWorktreePath: source.worktreePath }
                : {}),
            })
          : null;
      if (!attempt) return;
      await changeTask((current) => {
        const saved = current.attempts.at(-1);
        if (
          saved?.threadId !== latest?.threadId ||
          saved?.launch !== latest?.launch ||
          current.decision !== task.decision
        ) {
          throw new Error("Task changed in another window");
        }
        return replaceAttempt(current, { ...attempt, launch: "pending" });
      });
      const result = await startTurn({
        environmentId: project.environmentId,
        input: {
          commandId: attempt.commandId,
          threadId: attempt.threadId,
          message: {
            messageId: attempt.messageId,
            role: "user",
            text: attempt.text,
            attachments: [],
          },
          modelSelection: attempt.model,
          runtimeMode,
          interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
          createdAt: attempt.createdAt,
          bootstrap: {
            createThread: {
              projectId: project.id,
              title: task.title,
              modelSelection: attempt.model,
              runtimeMode,
              interactionMode: DEFAULT_PROVIDER_INTERACTION_MODE,
              branch: null,
              worktreePath: attempt.sourceWorktreePath ?? null,
              createdAt: attempt.createdAt,
            },
            ...(attempt.worktree
              ? { prepareWorktree: { projectCwd: project.workspaceRoot, baseBranch: "HEAD" } }
              : {}),
          },
        },
      });
      const failure = result._tag === "Failure" ? Cause.squash(result.cause) : null;
      const runId =
        result._tag === "Success" && "projection" in result.value
          ? result.value.projection.runs.find((run) => run.userMessageId === attempt.messageId)?.id
          : undefined;
      const definitive =
        typeof failure === "object" &&
        failure !== null &&
        "_tag" in failure &&
        (failure._tag === "EnvironmentAuthorizationError" ||
          ("threadIdTaken" in failure && failure.threadIdTaken === true));
      await changeTask((current) =>
        replaceAttempt(current, {
          ...attempt,
          launch: failure === null ? "accepted" : definitive ? "rejected" : "uncertain",
          ...(failure instanceof Error ? { error: failure.message.slice(0, 1000) } : {}),
          ...(runId === undefined ? {} : { runId }),
        }),
      );
      if (failure !== null) {
        const message = failure instanceof Error ? failure.message : "";
        setError(message || gt`Dispatch was not confirmed. Retry uses the same request.`);
      }
    });
  }

  async function interruptRunningAttempt() {
    if (status !== "running" || !latest || busy) return;
    setError("");
    setBusy(true);
    const result = await interruptTurn({
      environmentId: task.environmentId,
      input: { threadId: latest.threadId },
    });
    if (result._tag === "Failure") {
      const failure = Cause.squash(result.cause);
      setError(failure instanceof Error ? failure.message : gt`Failed to stop the running task.`);
    }
    setBusy(false);
  }

  function decide(decision: "done" | "returned", nextRole?: "review" | "test") {
    const reason =
      nextRole === "review"
        ? gt`Send the result for review.`
        : nextRole === "test"
          ? gt`Send the result for testing.`
          : returnReason.trim();
    if (status !== "review" || busy || (decision === "returned" && !reason)) return;
    void runAction(async () => {
      const completedAt = new Date().toISOString();
      await changeTask((current) => {
        if (current.decision !== "open" || current.attempts.at(-1)?.threadId !== latest?.threadId) {
          throw new Error("Task changed in another window");
        }
        return decision === "returned"
          ? {
              ...current,
              decision,
              returnReason: reason,
              nextRole: nextRole ?? null,
              completedAt: undefined,
            }
          : { ...current, decision, completedAt };
      });
      if (nextRole) {
        selectRole(nextRole);
        setWorktree(false);
        setSourceId(shell ? shell.id : "");
        setReturnReason("");
      }
    });
  }

  const prio = task.priority ?? "medium";
  const pct = boardProgress(task, status);
  const steps =
    task.workflowSteps && task.workflowSteps.length > 0
      ? task.workflowSteps
      : buildWorkflowTemplate("full", roleLabels);
  const activeStepIndex = activeWorkflowStepIndex(task, steps, status);

  return (
    <div className="space-y-4 text-sm">
      {/* Unified Task Header */}
      <div className="space-y-2.5 border-b border-border/65 pb-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-2xs font-semibold ${appearance.pill}`}
              >
                <StatusIcon aria-hidden="true" className="size-3" />
                {statusLabel}
              </span>
              <span
                className={`rounded-md px-1.5 py-0.5 text-2xs font-bold ${priorityBadgeClass[prio]}`}
              >
                {priorityCode[prio]}
              </span>
            </div>
            <h2 className="text-base font-semibold leading-snug break-words text-foreground">
              {task.title}
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {status === "running" && latest ? (
              <Button
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => void interruptRunningAttempt()}
              >
                <SquareIcon aria-hidden="true" className="size-3 fill-current" />
                {gt`Stop`}
              </Button>
            ) : null}
            {(status === "todo" || status === "blocked") && !editing && (
              <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
                <PencilIcon aria-hidden="true" className="size-3.5" />
                {gt`Edit`}
              </Button>
            )}
            {status === "done" && (
              <Button size="sm" variant="outline" disabled={busy} onClick={() => void reopenTask()}>
                <RotateCcwIcon aria-hidden="true" className="size-3.5" />
                {gt`Reopen`}
              </Button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label={gt`Close`}
              className="inline-flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <XIcon aria-hidden="true" className="size-4" />
            </button>
          </div>
        </div>
        {pendingInput && shell ? (
          <Link
            className="inline-flex w-full items-center justify-between rounded-lg bg-warning/12 px-2.5 py-1.5 text-xs font-medium text-warning transition-colors hover:bg-warning/20"
            to="/$environmentId/$threadId"
            params={{ environmentId: task.environmentId, threadId: shell.id }}
          >
            <span>{gt`Respond in thread`}</span>
            <ExternalLinkIcon aria-hidden="true" className="size-3.5" />
          </Link>
        ) : status === "running" && latest && latest.launch === "accepted" ? (
          <Link
            className="inline-flex w-full items-center justify-between rounded-lg bg-info/10 px-2.5 py-1.5 text-xs font-medium text-info transition-colors hover:bg-info/18"
            to="/$environmentId/$threadId"
            params={{ environmentId: task.environmentId, threadId: latest.threadId }}
          >
            <span>{gt`Open running thread`}</span>
            <ExternalLinkIcon aria-hidden="true" className="size-3.5" />
          </Link>
        ) : null}
      </div>

      {/* Structured Task Info 2-Column Grid */}
      <div className="grid grid-cols-2 overflow-hidden rounded-xl border border-border/65 bg-muted/25 text-xs">
        <div className="flex items-center justify-between gap-2 border-r border-b border-border/50 px-3 py-2.5">
          <span className="text-muted-foreground">{gt`Project`}</span>
          <span className="truncate font-medium text-foreground">
            {project?.title ?? gt`Project unavailable`}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 border-b border-border/50 px-3 py-2.5">
          <span className="text-muted-foreground">{gt`Priority`}</span>
          <span
            className={`rounded-md px-1.5 py-0.5 text-2xs font-bold ${priorityBadgeClass[prio]}`}
          >
            {priorityCode[prio]}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 border-r border-border/50 px-3 py-2.5">
          <span className="text-muted-foreground">{gt`Scheduled`}</span>
          <span className="font-medium tabular-nums text-foreground">
            {task.scheduledAt ?? "-"}
          </span>
        </div>
        <div className="flex items-center justify-between gap-2 px-3 py-2.5">
          <span className="text-muted-foreground">{gt`Progress`}</span>
          <span
            className={`font-semibold tabular-nums ${pct === 100 ? "text-success" : "text-primary"}`}
          >
            {pct}%
          </span>
        </div>
      </div>

      {/* Execution Progress Stepper */}
      <section className="rounded-xl border border-border/75 bg-card p-3.5">
        <div className="mb-3 flex items-center justify-between text-xs">
          <span className="font-semibold text-foreground">{gt`Agent orchestration`}</span>
          <span className="tabular-nums text-muted-foreground">{pct}%</span>
        </div>
        <div
          className="grid gap-2"
          style={{ gridTemplateColumns: `repeat(${steps.length}, minmax(0, 1fr))` }}
        >
          {steps.map((step, idx) => {
            const completed = idx < activeStepIndex;
            const current = idx === activeStepIndex && status !== "done";
            return (
              <div
                key={step.id}
                className={`flex flex-col items-center rounded-lg border px-2 py-2 text-center transition-colors ${
                  current
                    ? "border-primary/50 bg-primary/8"
                    : completed
                      ? "border-success/35 bg-success/8"
                      : "border-border/60 bg-muted/25"
                }`}
              >
                <span
                  className={`flex size-5 items-center justify-center rounded-full text-2xs font-bold tabular-nums ${
                    completed
                      ? "bg-success text-white"
                      : current
                        ? "bg-primary text-primary-foreground"
                        : "bg-muted text-muted-foreground"
                  }`}
                >
                  {idx + 1}
                </span>
                <span className="mt-1.5 truncate text-2xs font-semibold text-foreground">
                  {step.stageLabel}
                </span>
              </div>
            );
          })}
        </div>
      </section>

      {/* Goal & Acceptance (view or inline edit) */}
      {editing ? (
        <form
          onSubmit={(event) => void saveEdits(event)}
          className="space-y-3 rounded-xl border border-border/80 bg-card p-3"
        >
          <label className="block space-y-1 text-xs font-medium text-muted-foreground">
            <span>{gt`Title`}</span>
            <Input
              value={editTitle}
              onChange={(event) => setEditTitle(event.target.value)}
              required
              maxLength={120}
            />
          </label>
          <label className="block space-y-1 text-xs font-medium text-muted-foreground">
            <span>{gt`Goal`}</span>
            <textarea
              className={control}
              rows={3}
              value={editGoal}
              onChange={(event) => setEditGoal(event.target.value)}
              required
              maxLength={8000}
            />
          </label>
          <label className="block space-y-1 text-xs font-medium text-muted-foreground">
            <span>{gt`Acceptance criteria`}</span>
            <textarea
              className={control}
              rows={3}
              value={editAcceptance}
              onChange={(event) => setEditAcceptance(event.target.value)}
              required
              maxLength={8000}
            />
          </label>
          <div className="grid grid-cols-2 gap-2.5">
            <label className="block space-y-1 text-xs font-medium text-muted-foreground">
              <span>{gt`Priority`}</span>
              <select
                className={control}
                value={editPriority}
                onChange={(event) => setEditPriority(event.target.value as BoardPriority)}
              >
                <option value="high">{gt`High`}</option>
                <option value="medium">{gt`Medium`}</option>
                <option value="low">{gt`Low`}</option>
              </select>
            </label>
            <label className="block space-y-1 text-xs font-medium text-muted-foreground">
              <span>{gt`Scheduled`}</span>
              <input
                type="date"
                className={control}
                value={editScheduledAt}
                onChange={(event) => setEditScheduledAt(event.target.value)}
              />
            </label>
          </div>
          <div className="flex gap-2">
            <Button size="sm" type="submit" disabled={busy}>{gt`Save`}</Button>
            <Button
              size="sm"
              type="button"
              variant="ghost"
              onClick={() => {
                setEditTitle(task.title);
                setEditGoal(task.goal);
                setEditAcceptance(task.acceptance);
                setEditPriority(task.priority ?? "medium");
                setEditScheduledAt(task.scheduledAt ?? "");
                setEditing(false);
              }}
            >{gt`Cancel`}</Button>
          </div>
        </form>
      ) : (
        <dl className="space-y-3 rounded-xl border border-border/70 bg-card/60 p-3 break-words">
          <div>
            <dt className="text-xs font-medium text-muted-foreground">{gt`Goal`}</dt>
            <dd className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed">
              {task.goal}
            </dd>
          </div>
          <div className="border-t border-border/50 pt-2.5">
            <dt className="text-xs font-medium text-muted-foreground">{gt`Acceptance criteria`}</dt>
            <dd className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed">
              {task.acceptance}
            </dd>
          </div>
          {task.returnReason && (
            <div className="border-t border-border/50 pt-2.5">
              <dt className="text-xs font-medium text-warning">{gt`Return reason`}</dt>
              <dd className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed">
                {task.returnReason}
              </dd>
            </div>
          )}
        </dl>
      )}

      {(error || shell?.runtime?.lastError || (status === "blocked" && latest?.error)) && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/8 p-2.5 text-xs break-words text-destructive"
        >
          {error || shell?.runtime?.lastError || latest?.error}
        </p>
      )}

      {/* Dispatch section */}
      {eligible && (
        <section className="space-y-3 rounded-xl border border-border/80 bg-card p-3.5">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            {action === "confirm"
              ? gt`Confirm previous dispatch`
              : action === "reassign"
                ? gt`Assign again`
                : gt`Assign task`}
          </h3>
          {retrySame ? (
            <p className="text-xs text-muted-foreground">{gt`Dispatch needs confirmation. Retry checks the same request.`}</p>
          ) : (
            <>
              <label className="block space-y-1 text-xs font-medium text-muted-foreground">
                <span>{gt`Role`}</span>
                <select
                  className={control}
                  value={role}
                  onChange={(event) => selectRole(event.target.value as BoardRole)}
                >
                  {Object.entries(roleLabels).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <div className="space-y-1 text-xs font-medium text-muted-foreground">
                <span>{gt`Model`}</span>
                <BoardModelPicker
                  environmentId={task.environmentId}
                  projectId={task.projectId}
                  providers={providers}
                  value={selection ?? null}
                  fallbackSelection={preferredModel}
                  disabled={busy}
                  popupAlign="end"
                  onChange={(nextSelection) => {
                    setPickedModelSelection(nextSelection);
                    saveRoleModelSelectionDefault(role, nextSelection);
                    saveRoleModelDefault(
                      role,
                      scopedKey(nextSelection.instanceId, nextSelection.model),
                    );
                  }}
                />
              </div>
              <label className="block space-y-1 text-xs font-medium text-muted-foreground">
                <span>{gt`Instructions`}</span>
                <textarea
                  className={control}
                  rows={3}
                  value={instructions}
                  maxLength={8000}
                  onChange={(event) => setInstructions(event.target.value)}
                />
              </label>
              {role !== "implementation" && (
                <label className="block space-y-1 text-xs font-medium text-muted-foreground">
                  <span>{gt`Source thread`}</span>
                  <select
                    className={control}
                    value={sourceId}
                    onChange={(event) => setSourceId(event.target.value)}
                  >
                    <option value="">{gt`No source thread`}</option>
                    {sourceThreads.map((thread) => (
                      <option key={thread.id} value={thread.id}>
                        {thread.title}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-xs">
                <label className="flex items-center gap-2 text-foreground">
                  <input
                    type="checkbox"
                    checked={worktree}
                    onChange={(event) => setWorktree(event.target.checked)}
                  />
                  {gt`New Git worktree`}
                </label>
                <div className="inline-flex rounded-lg bg-muted p-0.5">
                  <button
                    type="button"
                    onClick={() => setRuntimeMode("approval-required")}
                    className={`rounded-md px-2 py-1 text-2xs font-medium transition-colors ${runtimeMode === "approval-required" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground"}`}
                  >
                    {gt`Supervised`}
                  </button>
                  <button
                    type="button"
                    onClick={() => setRuntimeMode("auto-accept-edits")}
                    className={`rounded-md px-2 py-1 text-2xs font-medium transition-colors ${runtimeMode === "auto-accept-edits" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground"}`}
                  >
                    {gt`Auto-accept`}
                  </button>
                </div>
              </div>
            </>
          )}
          {blockedReason && (
            <p role="status" className="text-xs text-destructive">
              {blockedReason}
            </p>
          )}
          <Button
            disabled={busy || blockedReason !== null}
            className="w-full"
            onClick={() => void dispatch()}
          >
            {status === "blocked" ? gt`Retry dispatch` : gt`Dispatch task`}
          </Button>
        </section>
      )}

      {/* Review & Handoff section */}
      {status === "review" && (
        <section className="space-y-3 rounded-xl border border-border/75 bg-card p-3.5 shadow-2xs">
          <div className="grid grid-cols-3 gap-2">
            <Button size="sm" disabled={busy} onClick={() => decide("done")}>
              {gt`Mark complete`}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !shell}
              onClick={() => decide("returned", "review")}
            >
              {gt`Send for review`}
            </Button>
            <Button
              size="sm"
              variant="outline"
              disabled={busy || !shell}
              onClick={() => decide("returned", "test")}
            >
              {gt`Send for testing`}
            </Button>
          </div>
          {showReturnForm ? (
            <div className="space-y-2 border-t border-border/60 pt-3">
              <label className="block space-y-1 text-xs font-medium text-muted-foreground">
                <span>{gt`Return reason`}</span>
                <textarea
                  className={control}
                  rows={2}
                  value={returnReason}
                  maxLength={2000}
                  onChange={(event) => setReturnReason(event.target.value)}
                />
              </label>
              <div className="flex items-center justify-end gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setShowReturnForm(false);
                    setReturnReason("");
                  }}
                >
                  {gt`Cancel`}
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || !returnReason.trim()}
                  onClick={() => decide("returned")}
                >
                  {gt`Return task`}
                </Button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setShowReturnForm(true)}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-dashed border-border/75 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:border-border hover:bg-muted/40 hover:text-foreground"
            >
              <RotateCcwIcon aria-hidden="true" className="size-3" />
              {gt`Return task`}
            </button>
          )}
        </section>
      )}

      {/* Embedded collapsible run history */}
      <EmbeddedRunHistory
        task={task}
        project={project}
        providers={providers}
        shell={shell}
        roleLabels={roleLabels}
        roleBadgeClass={roleBadgeClass}
      />

      {/* Danger zone: delete */}
      <div className="flex items-center justify-end border-t border-border/60 pt-3">
        {confirmDelete ? (
          <div className="flex items-center gap-2">
            <Button
              size="sm"
              variant="destructive"
              disabled={busy}
              onClick={() => void deleteTask()}
            >
              {gt`Confirm delete`}
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setConfirmDelete(false)}>
              {gt`Cancel`}
            </Button>
          </div>
        ) : (
          <Button size="sm" variant="ghost-destructive" onClick={() => setConfirmDelete(true)}>
            <Trash2Icon aria-hidden="true" className="size-3.5" />
            {gt`Delete task`}
          </Button>
        )}
      </div>
    </div>
  );
}

function CreateTaskModal({
  projects,
  providers,
  defaultProjectKey,
  priorityLabels,
  onClose,
  onSubmit,
}: {
  projects: readonly EnvironmentProject[];
  providers: ReadonlyMap<string, readonly ServerProvider[]>;
  defaultProjectKey: string;
  priorityLabels: Record<BoardPriority, string>;
  onClose: () => void;
  onSubmit: (payload: {
    projectKeyValue: string;
    title: string;
    goal: string;
    acceptance: string;
    priority: BoardPriority;
    scheduledAt: string | null;
    workflowSteps: BoardWorkflowStep[];
    autoStart: boolean;
  }) => Promise<boolean>;
}) {
  const gt = useGT();
  const [projectKeyValue, setProjectKeyValue] = useState(defaultProjectKey);
  const [title, setTitle] = useState("");
  const [goal, setGoal] = useState("");
  const [acceptance, setAcceptance] = useState("");
  const [priority, setPriority] = useState<BoardPriority>("high");
  const [scheduledAt, setScheduledAt] = useState("");
  const roleLabels: Record<BoardRole, string> = {
    implementation: gt`Implementation`,
    review: gt`Review`,
    test: gt`Testing`,
  };
  const [templateKey, setTemplateKey] = useState<WorkflowTemplateKey>("full");
  const [steps, setSteps] = useState<BoardWorkflowStep[]>(() =>
    buildWorkflowTemplate("full", roleLabels),
  );
  const [autoStart, setAutoStart] = useState(true);
  const [dragStepIdx, setDragStepIdx] = useState<number | null>(null);
  const [openPickerStepId, setOpenPickerStepId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const selectedProject = projects.find(
    (p) => scopedKey(p.environmentId, p.id) === projectKeyValue,
  );
  const envProviders = selectedProject ? providers.get(selectedProject.environmentId) : undefined;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to window keydown for Escape modal dismiss
  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape" || event.defaultPrevented || openPickerStepId !== null) return;
      onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose, openPickerStepId]);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    await onSubmit({
      projectKeyValue,
      title,
      goal,
      acceptance,
      priority,
      scheduledAt: scheduledAt.trim() || null,
      workflowSteps: steps,
      autoStart,
    });
    setSubmitting(false);
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={gt`New task`}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-xs"
    >
      <div className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-border/80 bg-background shadow-2xl">
        <div className="flex items-center justify-between border-b border-border/70 px-5 py-3.5">
          <div className="flex items-center gap-2.5 text-base font-semibold text-foreground">
            <span className="flex size-6 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <PlusIcon aria-hidden="true" className="size-4" />
            </span>
            {gt`New task`}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={gt`Close`}
            className="inline-flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <XIcon aria-hidden="true" className="size-4" />
          </button>
        </div>

        <form
          onSubmit={(event) => void handleSubmit(event)}
          className="flex min-h-0 flex-1 flex-col"
        >
          <div className="flex-1 space-y-3.5 overflow-y-auto px-5 py-4">
            <label className="block space-y-1.5 text-xs font-semibold text-foreground">
              <span>
                {gt`Title`} <span className="text-destructive">*</span>
              </span>
              <Input
                name="title"
                required
                maxLength={120}
                value={title}
                onChange={(event) => setTitle(event.target.value)}
              />
            </label>

            <label className="block space-y-1.5 text-xs font-semibold text-foreground">
              <span>
                {gt`Goal`} <span className="text-destructive">*</span>
              </span>
              <div className="relative">
                <textarea
                  className={control + " pb-6"}
                  name="goal"
                  rows={3}
                  required
                  maxLength={500}
                  value={goal}
                  onChange={(event) => setGoal(event.target.value)}
                />
                <span className="pointer-events-none absolute right-2.5 bottom-2 text-2xs tabular-nums text-muted-foreground">
                  {goal.length} / 500
                </span>
              </div>
            </label>

            <label className="block space-y-1.5 text-xs font-semibold text-foreground">
              <span>{gt`Acceptance criteria`}</span>
              <textarea
                className={control}
                name="acceptance"
                rows={2}
                maxLength={2000}
                value={acceptance}
                onChange={(event) => setAcceptance(event.target.value)}
              />
            </label>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5 text-xs font-semibold text-foreground">
                <span>
                  {gt`Priority`} <span className="text-destructive">*</span>
                </span>
                <BoardSelect
                  value={priority}
                  onChange={(next) => setPriority(next as BoardPriority)}
                  options={[
                    {
                      value: "high",
                      label: `P0 · ${priorityLabels.high}`,
                      dotClass: "bg-destructive",
                    },
                    {
                      value: "medium",
                      label: `P1 · ${priorityLabels.medium}`,
                      dotClass: "bg-warning",
                    },
                    { value: "low", label: `P2 · ${priorityLabels.low}`, dotClass: "bg-primary" },
                  ]}
                />
              </div>

              <div className="space-y-1.5 text-xs font-semibold text-foreground">
                <span>
                  {gt`Project`} <span className="text-destructive">*</span>
                </span>
                <BoardSelect
                  value={projectKeyValue}
                  onChange={setProjectKeyValue}
                  placeholder={gt`Choose a project`}
                  options={projects.map((project) => ({
                    value: scopedKey(project.environmentId, project.id),
                    label: project.title,
                  }))}
                />
              </div>

              <div className="space-y-1.5 text-xs font-semibold text-foreground sm:col-span-2">
                <span>{gt`Scheduled`}</span>
                <BoardDatePicker value={scheduledAt} onChange={setScheduledAt} />
              </div>
            </div>

            {/* Multi-agent orchestration steps */}
            <div className="space-y-2 pt-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">
                  {gt`Agent orchestration`}
                </span>
                <BoardSelect
                  compact
                  value={templateKey}
                  onChange={(next) => {
                    const nextKey = next as WorkflowTemplateKey;
                    setTemplateKey(nextKey);
                    setSteps(buildWorkflowTemplate(nextKey, roleLabels));
                  }}
                  options={[
                    {
                      value: "full",
                      label: gt`Full 3-stage workflow`,
                    },
                    {
                      value: "fast",
                      label: gt`Fast 2-stage workflow`,
                    },
                    {
                      value: "review",
                      label: gt`Implementation + Review`,
                    },
                  ]}
                />
              </div>
              <div className="space-y-2">
                {steps.map((step, idx) => (
                  <div
                    key={step.id}
                    draggable
                    onDragStart={() => setDragStepIdx(idx)}
                    onDragEnd={() => setDragStepIdx(null)}
                    onDragOver={(event) => event.preventDefault()}
                    onDrop={(event) => {
                      event.preventDefault();
                      if (dragStepIdx === null || dragStepIdx === idx) return;
                      setSteps((prev) => {
                        const next = [...prev];
                        const [moved] = next.splice(dragStepIdx, 1);
                        if (!moved) return prev;
                        next.splice(idx, 0, moved);
                        return next;
                      });
                      setDragStepIdx(null);
                    }}
                    className={`flex items-center gap-2 rounded-xl border border-border/80 bg-card px-2.5 py-2 transition-colors hover:border-ring/50 ${dragStepIdx === idx ? "opacity-50" : ""}`}
                  >
                    <GripVerticalIcon
                      aria-hidden="true"
                      className="size-3.5 shrink-0 cursor-grab text-muted-foreground/60"
                    />
                    <span className="inline-flex size-5 shrink-0 items-center justify-center rounded-md border border-border/70 bg-muted/50 text-2xs font-semibold text-muted-foreground tabular-nums">
                      {idx + 1}
                    </span>
                    <span
                      className={`shrink-0 rounded-md px-2 py-0.5 text-2xs font-semibold ${roleBadgeClass[step.role]}`}
                    >
                      {step.stageLabel}
                    </span>
                    <div className="min-w-0 flex-1">
                      <BoardModelPicker
                        compact
                        environmentId={selectedProject?.environmentId ?? null}
                        projectId={selectedProject?.id ?? null}
                        providers={envProviders}
                        value={step.modelSelection ?? null}
                        fallbackSelection={selectedProject?.defaultModelSelection ?? null}
                        popupAlign="start"
                        className="border-transparent bg-transparent shadow-none hover:border-border/80 hover:bg-muted/30"
                        onOpenChange={(open) => {
                          setOpenPickerStepId(open ? step.id : null);
                        }}
                        onChange={(nextSelection) => {
                          setSteps((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? {
                                    ...item,
                                    modelSelection: nextSelection,
                                    modelKey: scopedKey(
                                      nextSelection.instanceId,
                                      nextSelection.model,
                                    ),
                                  }
                                : item,
                            ),
                          );
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70 bg-muted/25 px-5 py-3.5">
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-foreground">
              <input
                type="checkbox"
                checked={autoStart}
                onChange={(event) => setAutoStart(event.target.checked)}
                className="size-4 accent-primary"
              />
              <span>{gt`Start orchestration immediately`}</span>
            </label>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" onClick={onClose}>
                {gt`Cancel`}
              </Button>
              <Button type="submit" disabled={submitting}>
                {gt`Save task`}
              </Button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
