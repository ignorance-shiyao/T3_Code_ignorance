import { Radio as RadioPrimitive } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group";
import { useAtomValue } from "@effect/atom-react";
import { Link, useNavigate } from "@tanstack/react-router";
import { scopeProjectRef, scopedProjectKey } from "@t3tools/client-runtime/environment";
import { thrownErrorMessage } from "@t3tools/client-runtime/errors";
import {
  isAtomCommandInterrupted,
  squashAtomCommandFailure,
} from "@t3tools/client-runtime/state/runtime";
import { derivePendingThreadRequests } from "@t3tools/client-runtime/state/thread-requests";
import {
  AuthOrchestrationOperateScope,
  type EnvironmentId,
  type ProviderApprovalDecision,
  type RuntimeRequestId,
  type ThreadId,
} from "@t3tools/contracts";
import {
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
} from "@t3tools/shared/usageLimits";
import { useGT } from "gt-react";
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  ArrowUpRightIcon,
  CheckCircle2Icon,
  CheckIcon,
  ClockIcon,
  HandIcon,
  HelpCircleIcon,
  HomeIcon,
  LayersIcon,
  LoaderCircleIcon,
  PanelsTopLeftIcon,
  RotateCcwIcon,
  SendIcon,
  ShieldCheckIcon,
  TerminalIcon,
  XIcon,
} from "lucide-react";
import { useRef, useState, type MouseEvent as ReactMouseEvent } from "react";

import { providerClients } from "../components/settings/providerDriverMeta";
import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { useNowMinute } from "../hooks/useNowMinute";
import { useStableCallback } from "../hooks/useStableCallback";
import { m } from "../i18n/messages";
import { useProjects, useThreadProjection } from "../state/entities";
import { environmentPresentations, environmentSummaries } from "../state/presentation";
import { readEnvironmentScope } from "../state/session";
import { environmentThreadShells, threadEnvironment } from "../state/threads";
import { useOrchestrationCommand } from "../state/use-orchestration-command";
import {
  buildDecisionQueue,
  type DecisionKind,
  type DecisionQueueItem,
  dismissDecisionKey,
  restoreAllDismissedDecisions,
  restoreAllSnoozedDecisions,
  restoreDecisionKey,
  snoozeDecisionKey,
  useBoardTasksSnapshot,
  useDismissedDecisionKeys,
  useSnoozedDecisions,
} from "./decisionQueue";
import {
  T3GlassButton,
  T3GlassLens,
  T3GlassToolbarLayer,
  useWebGL2GlassActive,
} from "./liquid-glass-ui/T3LiquidGlassAdapter";
import { projectEnvironmentLabels } from "./projectEnvironmentLabel";
import { QuickAskBar } from "./QuickAskBar";
import { useUiStyle } from "./uiStyleStore";

const RUNNING_STATUSES = new Set(["preparing", "queued", "starting", "running", "waiting"]);
const OVERVIEW_PREFS_KEY = "t3code:overview-prefs:v1";

interface OverviewPrefs {
  readonly showRunning: boolean;
  readonly showSpaces: boolean;
}

function readOverviewPrefs(): OverviewPrefs {
  try {
    const raw = localStorage.getItem(OVERVIEW_PREFS_KEY);
    if (!raw) return { showRunning: true, showSpaces: true };
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    return {
      showRunning: parsed.showRunning !== false,
      showSpaces: parsed.showSpaces !== false,
    };
  } catch {
    return { showRunning: true, showSpaces: true };
  }
}

interface ActionReceipt {
  readonly id: string;
  readonly message: string;
  readonly timeLabel: string;
  readonly environmentId?: EnvironmentId;
  readonly threadId?: ThreadId;
  readonly undoDismissKey?: string;
}

function buildSnoozePresets(nowMs: number, gt: ReturnType<typeof useGT>) {
  const oneHourMs = 60 * 60 * 1000;
  const oneHourTarget = new Date(nowMs + oneHourMs);

  const laterToday = new Date(nowMs + 3 * oneHourMs);
  const endOfDay = new Date(nowMs);
  endOfDay.setHours(23, 0, 0, 0);
  const laterTarget =
    laterToday.getTime() < endOfDay.getTime()
      ? laterToday
      : endOfDay.getTime() > nowMs + 30 * 60 * 1000
        ? endOfDay
        : null;

  const tomorrowMorning = new Date(nowMs);
  tomorrowMorning.setDate(tomorrowMorning.getDate() + 1);
  tomorrowMorning.setHours(9, 0, 0, 0);

  const fmt = (date: Date) => date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

  const options: { id: string; label: string; durationMs: number }[] = [
    {
      id: "1h",
      label: gt`In 1 hour (${fmt(oneHourTarget)})`,
      durationMs: oneHourMs,
    },
  ];
  if (laterTarget) {
    options.push({
      id: "later_today",
      label: gt`Later today (${fmt(laterTarget)})`,
      durationMs: laterTarget.getTime() - nowMs,
    });
  }
  options.push({
    id: "tomorrow_morning",
    label: gt`Tomorrow morning (${fmt(tomorrowMorning)})`,
    durationMs: tomorrowMorning.getTime() - nowMs,
  });
  return options;
}

function HomeThreadDecisionCard({
  item,
  nowMs,
  onReceipt,
  onDismiss,
  onSnooze,
  onOpenThread,
}: {
  readonly item: DecisionQueueItem;
  readonly nowMs: number;
  readonly onReceipt: (
    message: string,
    target?: { environmentId: EnvironmentId; threadId: ThreadId },
  ) => void;
  readonly onDismiss: (dismissKey: string, reason?: string) => void;
  readonly onSnooze: (dismissKey: string, durationMs?: number, label?: string) => void;
  readonly onOpenThread: (environmentId: EnvironmentId, threadId: ThreadId) => void;
}) {
  const gt = useGT();
  const environmentId = item.environmentId!;
  const threadId = item.threadId!;
  const threadProjection = useThreadProjection({ environmentId, threadId });
  const serverProjection = threadProjection?.projection ?? null;
  const respondToApproval = useOrchestrationCommand(threadEnvironment.respondToApproval, {
    reportFailure: false,
  });
  const respondToUserInput = useOrchestrationCommand(threadEnvironment.respondToUserInput, {
    reportFailure: false,
  });

  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [customReplies, setCustomReplies] = useState<Record<string, string>>({});
  const [showDismissReason, setShowDismissReason] = useState(false);
  const [showSnoozeOptions, setShowSnoozeOptions] = useState(false);
  const [dismissReason, setDismissReason] = useState("");

  const canOperate = readEnvironmentScope(environmentId, AuthOrchestrationOperateScope);
  const pendingRequests = serverProjection ? derivePendingThreadRequests(serverProjection) : null;
  // The queue shell and live projection can update separately. Never present
  // controls for a different kind of request underneath this card's status.
  const activeApproval = item.kind === "approval" ? (pendingRequests?.approvals[0] ?? null) : null;
  const activeUserInput =
    item.kind === "question" ? (pendingRequests?.userInputs[0] ?? null) : null;
  const userInputUnavailable = activeUserInput?.responseCapability === "not_resumable";

  const handleApproval = async (
    requestId: RuntimeRequestId,
    decision: ProviderApprovalDecision,
  ) => {
    if (!canOperate) {
      setErrorText(gt`Read-only permission in this environment.`);
      return;
    }
    setBusyId(requestId);
    setErrorText(null);
    const result = await respondToApproval({
      environmentId,
      input: { threadId, requestId, decision },
    });
    setBusyId(null);
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) {
        setErrorText(gt`Action was interrupted. Check the thread to verify the latest state.`);
      } else {
        const error = squashAtomCommandFailure(result);
        setErrorText(thrownErrorMessage(error, m) ?? gt`Failed to submit approval decision.`);
      }
      return;
    }
    onReceipt(
      decision === "decline"
        ? gt`Declined request for "${item.title}".`
        : gt`Approved request for "${item.title}".`,
      { environmentId, threadId },
    );
  };

  const handleUserInputAnswer = async (
    requestId: RuntimeRequestId,
    questionId: string,
    answer: string,
  ) => {
    if (!canOperate) {
      setErrorText(gt`Read-only permission in this environment.`);
      return;
    }
    if (!activeUserInput || activeUserInput.requestId !== requestId || userInputUnavailable) return;
    const trimmed = answer.trim();
    if (!trimmed) return;
    setBusyId(requestId);
    setErrorText(null);
    const result = await respondToUserInput({
      environmentId,
      input: {
        threadId,
        requestId,
        answers: { [questionId]: trimmed },
      },
    });
    setBusyId(null);
    if (result._tag === "Failure") {
      if (isAtomCommandInterrupted(result)) {
        setErrorText(gt`Action was interrupted. Check the thread to verify the latest state.`);
      } else {
        const error = squashAtomCommandFailure(result);
        setErrorText(thrownErrorMessage(error, m) ?? gt`Failed to submit response.`);
      }
      return;
    }
    onReceipt(gt`Sent reply to "${item.title}".`, { environmentId, threadId });
  };

  const firstQuestion = activeUserInput?.questions[0] ?? null;
  const dismissPresets = [
    { id: "already_handled", label: gt`Already handled` },
    { id: "stale", label: gt`Stale suggestion` },
    { id: "not_relevant", label: gt`Not relevant` },
    { id: "wrong_context", label: gt`Wrong context` },
  ] as const;

  return (
    <article
      data-decision-card={item.dismissKey}
      className="@container/queue-summary ade-glass-surface overflow-hidden rounded-xl border border-border/80 bg-card p-4 shadow-xs"
    >
      <div className="-mx-4 -mt-4 mb-3 flex flex-wrap items-start justify-between gap-3 border-b border-border/60 bg-muted/35 px-4 py-2.5">
        <div className="min-w-0 flex-1 @max-[20rem]/queue-summary:basis-full">
          <div className="flex flex-wrap items-center gap-2">
            {item.kind === "approval" ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-warning/15 px-2 py-0.5 text-2xs font-medium text-warning">
                <ShieldCheckIcon className="size-3" />
                {gt`Approval required`}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1 rounded-full bg-primary/12 px-2 py-0.5 text-2xs font-medium text-primary">
                <HelpCircleIcon className="size-3" />
                {gt`Input needed`}
              </span>
            )}
            {item.subtitle ? (
              <span className="truncate text-xs text-muted-foreground">{item.subtitle}</span>
            ) : null}
          </div>
          <h3
            tabIndex={-1}
            className="mt-1 text-sm font-semibold text-foreground outline-none focus-visible:underline @max-[20rem]/queue-summary:[overflow-wrap:anywhere]"
          >
            {item.title}
          </h3>
        </div>

        <div className="flex items-center gap-1 @max-[20rem]/queue-summary:ms-auto @max-[20rem]/queue-summary:max-w-full @max-[20rem]/queue-summary:flex-wrap @max-[20rem]/queue-summary:justify-end">
          <Button
            type="button"
            size="xs"
            variant="outline"
            className={NARROW_QUEUE_TOUCH_TARGET}
            onClick={() => onOpenThread(environmentId, threadId)}
          >
            <span>{gt`Open thread`}</span>
            <ArrowUpRightIcon className="size-3" />
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            className={NARROW_QUEUE_TOUCH_TARGET}
            aria-label={gt`Ignore`}
            onClick={() => {
              setShowSnoozeOptions(false);
              setShowDismissReason((prev) => !prev);
            }}
          >
            <XIcon className="size-3.5" />
          </Button>
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            className={NARROW_QUEUE_TOUCH_TARGET}
            aria-label={gt`Snooze for 1 hour`}
            onClick={() => {
              setShowDismissReason(false);
              setShowSnoozeOptions((prev) => !prev);
            }}
          >
            <ClockIcon className="size-3.5" />
          </Button>
        </div>
      </div>

      <div>
        {activeApproval ? (
          <div className="space-y-3">
            <div className="rounded-lg border border-border/70 bg-background/80 px-3 py-2 font-mono text-xs text-foreground">
              <div className="flex items-center gap-1.5 text-2xs uppercase tracking-wider text-muted-foreground">
                <TerminalIcon className="size-3 shrink-0" />
                <span>{activeApproval.requestKind}</span>
              </div>
              {activeApproval.detail ? (
                <pre className="mt-1.5 max-h-36 overflow-auto whitespace-pre-wrap break-words rounded-md bg-muted/45 px-2.5 py-1.5 text-xs">
                  {activeApproval.detail}
                </pre>
              ) : null}
            </div>
            {activeApproval.responseCapability === "live" ? (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="xs"
                  disabled={busyId === activeApproval.requestId || !canOperate}
                  onClick={() => void handleApproval(activeApproval.requestId, "accept")}
                >
                  <CheckIcon className="size-3.5" />
                  <span>{gt`Approve`}</span>
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={busyId === activeApproval.requestId || !canOperate}
                  onClick={() => void handleApproval(activeApproval.requestId, "acceptForSession")}
                >
                  <span>{gt`Allow for session`}</span>
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={busyId === activeApproval.requestId || !canOperate}
                  onClick={() => void handleApproval(activeApproval.requestId, "decline")}
                >
                  <span>{gt`Decline`}</span>
                </Button>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                {gt`Open the thread to inspect and respond to this pending request.`}
              </p>
            )}
          </div>
        ) : activeUserInput && activeUserInput.questions.length > 1 ? (
          <div className="space-y-2">
            <div className="rounded-lg border border-border/70 bg-background/80 px-3 py-2 text-xs text-foreground">
              <div className="font-medium text-foreground">
                {gt`${activeUserInput.questions.length} questions require your input`}
              </div>
              <p className="mt-0.5 text-muted-foreground">
                {firstQuestion?.question ??
                  gt`Open the thread to answer all questions in one submission.`}
              </p>
            </div>
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => onOpenThread(environmentId, threadId)}
            >
              <span>{gt`Answer in thread`}</span>
              <ArrowUpRightIcon className="size-3" />
            </Button>
          </div>
        ) : activeUserInput && firstQuestion ? (
          <div className="space-y-2.5">
            <div className="rounded-lg border border-border/70 bg-background/80 px-3 py-2 text-xs text-foreground">
              {firstQuestion.header ? (
                <div className="font-medium text-foreground">{firstQuestion.header}</div>
              ) : null}
              <p className="mt-0.5 text-muted-foreground">{firstQuestion.question}</p>
            </div>
            {firstQuestion.options && firstQuestion.options.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {firstQuestion.options.map((option) => (
                  <Button
                    key={option.label}
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={
                      busyId === activeUserInput.requestId || !canOperate || userInputUnavailable
                    }
                    onClick={() =>
                      void handleUserInputAnswer(
                        activeUserInput.requestId,
                        firstQuestion.id,
                        option.label,
                      )
                    }
                  >
                    {option.label}
                  </Button>
                ))}
              </div>
            ) : null}
            {firstQuestion.allowCustomAnswer !== false ? (
              <form
                className="flex items-center gap-2"
                onSubmit={(event) => {
                  event.preventDefault();
                  const value = customReplies[firstQuestion.id] ?? "";
                  void handleUserInputAnswer(activeUserInput.requestId, firstQuestion.id, value);
                }}
              >
                <Input
                  size="sm"
                  value={customReplies[firstQuestion.id] ?? ""}
                  onChange={(event) =>
                    setCustomReplies((prev) => ({
                      ...prev,
                      [firstQuestion.id]: event.currentTarget.value,
                    }))
                  }
                  placeholder={gt`Write a quick reply...`}
                  disabled={
                    busyId === activeUserInput.requestId || !canOperate || userInputUnavailable
                  }
                />
                <Button
                  type="submit"
                  size="xs"
                  disabled={
                    busyId === activeUserInput.requestId ||
                    !canOperate ||
                    userInputUnavailable ||
                    !(customReplies[firstQuestion.id] ?? "").trim()
                  }
                >
                  <SendIcon className="size-3" />
                  <span>{gt`Reply`}</span>
                </Button>
              </form>
            ) : null}
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            {serverProjection
              ? gt`Open the thread to review the latest state.`
              : gt`Loading live request details...`}
          </p>
        )}

        {errorText ? (
          <p className="mt-2.5 text-xs text-destructive" role="alert">
            {errorText}
          </p>
        ) : null}

        {showSnoozeOptions ? (
          <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-border/60 pt-2.5">
            {buildSnoozePresets(nowMs, gt).map((preset) => (
              <Button
                key={preset.id}
                type="button"
                size="xs"
                variant="outline"
                onClick={() => onSnooze(item.dismissKey, preset.durationMs, preset.label)}
              >
                <ClockIcon className="size-3" />
                <span>{preset.label}</span>
              </Button>
            ))}
          </div>
        ) : null}

        {showDismissReason ? (
          <div className="mt-3 space-y-2 border-t border-border/60 pt-2.5">
            <div className="flex flex-wrap gap-1.5">
              {dismissPresets.map((preset) => (
                <Button
                  key={preset.id}
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => onDismiss(item.dismissKey, preset.label)}
                >
                  {preset.label}
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Input
                size="sm"
                value={dismissReason}
                onChange={(event) => setDismissReason(event.currentTarget.value)}
                placeholder={gt`Optional reason for ignoring...`}
                className="min-w-44 flex-1"
              />
              <Button
                type="button"
                size="xs"
                variant="outline"
                onClick={() => onDismiss(item.dismissKey, dismissReason)}
              >
                {gt`Confirm ignore`}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
    </article>
  );
}

const NARROW_QUEUE_TOUCH_TARGET =
  "@max-[20rem]/queue-summary:pointer-coarse:min-h-11 @max-[20rem]/queue-summary:pointer-coarse:min-w-11";

export function HomePage() {
  const gt = useGT();
  const navigate = useNavigate();
  const { uiStyle, setUiStyle } = useUiStyle();
  const webglGlassActive = useWebGL2GlassActive();
  const live = useAtomValue(environmentThreadShells.threadShellsAtom);
  const quiet = useAtomValue(environmentThreadShells.quietThreadShellsAtom);
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const projects = useProjects();
  const environmentIdentities = useAtomValue(environmentSummaries.identitiesAtom);
  const environmentLabel = projectEnvironmentLabels(projects, environmentIdentities);
  const projectFilterOptions = projects.map((project) => ({
    key: `${project.environmentId}:${project.id}`,
    title: project.title,
    environment: environmentLabel(project),
  }));
  const hasDistinctEnvironmentLabels = projectFilterOptions.some((option) => option.environment);
  const boardTasks = useBoardTasksSnapshot();
  const dismissedKeys = useDismissedDecisionKeys();
  const snoozedUntilByKey = useSnoozedDecisions();
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);

  const [receipts, setReceipts] = useState<readonly ActionReceipt[]>([]);
  const [kindFilter, setKindFilter] = useState<DecisionKind | "all">("all");
  const allKindsRadio = useRef<HTMLElement | null>(null);
  const lastFocusedKindRadio = useRef<HTMLElement | null>(null);
  const needsYouHeading = useRef<HTMLHeadingElement | null>(null);
  const bindKindRadio = useStableCallback((node: HTMLElement | null) => {
    if (!node) return;
    if (node.dataset.queueKind === "all") allKindsRadio.current = node;
    return () => {
      if (allKindsRadio.current === node) allKindsRadio.current = null;
      if (lastFocusedKindRadio.current !== node) return;
      // React detaches the ref before removing the button; check focus after the commit.
      queueMicrotask(() => {
        if (
          lastFocusedKindRadio.current !== node ||
          node.isConnected ||
          document.activeElement !== document.body
        ) {
          return;
        }
        lastFocusedKindRadio.current = null;
        (allKindsRadio.current ?? needsYouHeading.current)?.focus({ preventScroll: true });
      });
    };
  });
  const [projectFilter, setProjectFilter] = useState<string>("all");
  const [overviewPrefs, setOverviewPrefs] = useState<OverviewPrefs>(() => readOverviewPrefs());

  const toggleOverviewSection = (key: keyof OverviewPrefs) => {
    setOverviewPrefs((prev) => {
      const next = { ...prev, [key]: !prev[key] };
      try {
        localStorage.setItem(OVERVIEW_PREFS_KEY, JSON.stringify(next));
      } catch {
        // Ignore storage quota errors.
      }
      return next;
    });
  };

  const projectMap = new Map<string, string>(
    projects.map((p) => [`${p.environmentId}:${p.id}`, p.title] as const),
  );

  // The selector can disappear after a project disconnects. Do not retain an invisible filter.
  const visibleProjectFilter = projectMap.has(projectFilter) ? projectFilter : "all";
  if (visibleProjectFilter !== projectFilter) setProjectFilter(visibleProjectFilter);

  const pools = collectLimitPools(collectLimitAccounts(presentations), now);
  const quotaAlerts = pools.flatMap((pool) => {
    const windows = displayLimitWindows(pool);
    if (windows.length === 0) return [];
    const minPct = windows.reduce(
      (min, w) => Math.min(min, w.remainingPercent),
      windows[0]!.remainingPercent,
    );
    return [
      {
        driverId: String(pool.driver),
        label: providerClients.get(pool.driver)?.label ?? String(pool.driver),
        remainingPercent: minPct,
      },
    ];
  });

  const allThreads = [...quiet, ...live];
  const uniqueThreadMap = new Map<string, (typeof allThreads)[number]>();
  for (const thread of allThreads) {
    uniqueThreadMap.set(`${thread.environmentId}:${thread.id}`, thread);
  }
  const uniqueThreads = [...uniqueThreadMap.values()];

  const queue = buildDecisionQueue({
    threads: uniqueThreads,
    boardTasks,
    quotaAlerts,
    projectTitleOf: (envId, projId) => projectMap.get(`${envId}:${projId}`) ?? "",
    dismissedKeys,
    snoozedUntilByKey,
    nowMs: now,
  });

  const projectQueueItems =
    visibleProjectFilter === "all"
      ? queue.items
      : queue.items.filter(
          (item) =>
            item.environmentId !== undefined &&
            item.projectId !== undefined &&
            `${item.environmentId}:${item.projectId}` === visibleProjectFilter,
        );
  const counts =
    visibleProjectFilter === "all"
      ? queue.counts
      : projectQueueItems.reduce<Record<DecisionKind, number>>(
          (counts, item) => {
            counts[item.kind] += 1;
            return counts;
          },
          { approval: 0, question: 0, board_review: 0, failed: 0, low_quota: 0 },
        );
  const visibleKindFilter = kindFilter === "all" || counts[kindFilter] > 0 ? kindFilter : "all";
  const filteredQueueItems =
    visibleKindFilter === "all"
      ? projectQueueItems
      : projectQueueItems.filter((item) => item.kind === visibleKindFilter);

  const runningThreads = uniqueThreads
    .filter(
      (thread) =>
        thread.archivedAt == null &&
        thread.latestRun?.status != null &&
        RUNNING_STATUSES.has(thread.latestRun.status),
    )
    .toSorted((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""));

  const triageSummary = (event: ReactMouseEvent<HTMLButtonElement>, update: () => void) => {
    const source = event.currentTarget;
    const document = source.ownerDocument;
    if (event.detail === 0 && document.activeElement === source) {
      const next = source.closest("[data-home-queue-summary]")?.nextElementSibling;
      const nextSummary =
        next instanceof HTMLElement && next.hasAttribute("data-home-queue-summary") ? next : null;
      document.defaultView?.requestAnimationFrame(() => {
        if (source.isConnected || document.activeElement !== document.body) return;
        // Leave focus on the card's title/context, not an action repeat-Enter could invoke.
        const target = nextSummary?.isConnected ? nextSummary : needsYouHeading.current;
        target?.focus();
      });
    }
    update();
  };

  const activeProjects = projects.slice(0, 6);

  const pushReceipt = (
    message: string,
    target?: { environmentId: EnvironmentId; threadId: ThreadId; undoDismissKey?: string },
  ) => {
    const timeLabel = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    setReceipts((prev) =>
      [
        {
          id: `${Date.now()}-${prev.length}`,
          message,
          timeLabel,
          ...(target?.environmentId && target?.threadId
            ? { environmentId: target.environmentId, threadId: target.threadId }
            : {}),
          ...(target?.undoDismissKey ? { undoDismissKey: target.undoDismissKey } : {}),
        },
        ...prev,
      ].slice(0, 3),
    );
  };

  const scrollToDecisionCard = (dismissKey: string) => {
    const card = document.querySelector<HTMLElement>(
      `[data-decision-card="${CSS.escape(dismissKey)}"]`,
    );
    if (!card) return;
    card.scrollIntoView({ behavior: "smooth", block: "nearest" });
    const heading = card.querySelector<HTMLElement>("h3") ?? card;
    heading.focus({ preventScroll: true });
  };

  const quickAskProjects = projects.map((project) => ({
    environmentId: project.environmentId,
    id: project.id,
    title: project.title,
    disambiguator: environmentLabel(project),
  }));

  const openThread = (environmentId: EnvironmentId, threadId: ThreadId) => {
    void navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId, threadId },
    });
  };

  return (
    <div className="ade-workspace-canvas flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background">
      <header
        data-glass-host={webglGlassActive ? "" : undefined}
        className="ade-page-header ade-glass-bar relative flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-border/70 px-6 py-4"
      >
        <T3GlassToolbarLayer />
        <div className="relative z-10 flex items-center gap-3">
          <div className="flex size-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <HomeIcon className="size-4" />
          </div>
          <div>
            <h1 className="text-base font-semibold tracking-tight text-foreground">
              {gt`Overview`}
            </h1>
            <p className="text-xs text-muted-foreground">
              {gt`Needs You decisions first, followed by active runs and project spaces.`}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="xs"
            variant={overviewPrefs.showRunning ? "secondary" : "ghost"}
            onClick={() => toggleOverviewSection("showRunning")}
          >
            {gt`Running`}
          </Button>
          <Button
            type="button"
            size="xs"
            variant={overviewPrefs.showSpaces ? "secondary" : "ghost"}
            onClick={() => toggleOverviewSection("showSpaces")}
          >
            {gt`Spaces`}
          </Button>
          <T3GlassButton
            onClick={() => setUiStyle(uiStyle === "liquid-glass" ? "flat" : "liquid-glass")}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-border/80 bg-background/80 px-3.5 text-xs font-semibold text-foreground shadow-2xs transition-colors hover:bg-accent"
          >
            <LayersIcon className="size-3.5" />
            <span>{uiStyle === "liquid-glass" ? gt`Liquid Glass` : gt`T3 Flat`}</span>
          </T3GlassButton>
        </div>
      </header>

      <div className="@container/home-canvas scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto px-6 py-5">
        <div className="mx-auto flex max-w-[1360px] flex-col gap-6 @[1040px]/home-canvas:grid @[1040px]/home-canvas:grid-cols-[280px_minmax(0,1fr)] @[1040px]/home-canvas:items-start">
          <div className="min-w-0 space-y-6 @[1040px]/home-canvas:order-2">
            {receipts.length > 0 ? (
              <div className="space-y-2" role="status" aria-live="polite">
                {receipts.map((receipt) => (
                  <div
                    key={receipt.id}
                    className="ade-glass-surface flex items-center justify-between gap-2 rounded-lg border border-success/30 bg-success/10 px-3 py-2 text-xs text-foreground"
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <CheckCircle2Icon className="size-3.5 shrink-0 text-success" />
                      <span className="truncate">{receipt.message}</span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        {receipt.timeLabel}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      {receipt.undoDismissKey ? (
                        <button
                          type="button"
                          className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline"
                          onClick={() => {
                            restoreDecisionKey(receipt.undoDismissKey!);
                            setReceipts((prev) => prev.filter((entry) => entry.id !== receipt.id));
                          }}
                        >
                          <RotateCcwIcon className="size-3" />
                          <span>{gt`Undo`}</span>
                        </button>
                      ) : null}
                      {receipt.environmentId && receipt.threadId ? (
                        <button
                          type="button"
                          className="inline-flex items-center gap-0.5 font-medium text-primary hover:underline"
                          onClick={() => openThread(receipt.environmentId!, receipt.threadId!)}
                        >
                          <span>{gt`View`}</span>
                          <ArrowUpRightIcon className="size-3" />
                        </button>
                      ) : null}
                      <button
                        type="button"
                        aria-label={gt`Dismiss receipt`}
                        className="text-muted-foreground hover:text-foreground"
                        onClick={() =>
                          setReceipts((prev) => prev.filter((entry) => entry.id !== receipt.id))
                        }
                      >
                        <XIcon className="size-3.5" />
                      </button>
                    </span>
                  </div>
                ))}
              </div>
            ) : null}

            <section aria-labelledby="home-needs-you-heading" className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <HandIcon className="size-4 text-warning" />
                  <h2
                    id="home-needs-you-heading"
                    ref={needsYouHeading}
                    tabIndex={-1}
                    className="text-sm font-semibold text-foreground"
                  >
                    {gt`Needs You`}
                  </h2>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-2xs font-medium tabular-nums text-muted-foreground">
                    {projectQueueItems.length}
                  </span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {queue.snoozedCount > 0 ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => restoreAllSnoozedDecisions()}
                    >
                      <ClockIcon className="size-3" />
                      <span>{gt`Wake snoozed (${queue.snoozedCount})`}</span>
                    </Button>
                  ) : null}
                  {queue.dismissedCount > 0 ? (
                    <Button
                      type="button"
                      size="xs"
                      variant="ghost"
                      onClick={() => restoreAllDismissedDecisions()}
                    >
                      <RotateCcwIcon className="size-3" />
                      <span>{gt`Restore ignored (${queue.dismissedCount})`}</span>
                    </Button>
                  ) : null}
                </div>
              </div>

              {queue.items.length > 0 ? (
                <div
                  data-workspace-filters=""
                  className="flex flex-wrap items-center justify-between gap-2"
                >
                  <RadioGroupPrimitive
                    value={visibleKindFilter}
                    onValueChange={setKindFilter}
                    aria-label={gt`Needs You filter`}
                    onBlur={(event) => {
                      if (
                        event.relatedTarget &&
                        !event.currentTarget.contains(event.relatedTarget)
                      ) {
                        lastFocusedKindRadio.current = null;
                      }
                    }}
                    data-glass-host={webglGlassActive ? "" : undefined}
                    className="relative isolate flex flex-wrap items-center gap-1 text-2xs"
                  >
                    <T3GlassLens value={visibleKindFilter} />
                    {(
                      [
                        { id: "all", label: gt`All`, count: projectQueueItems.length },
                        { id: "approval", label: gt`Approvals`, count: counts.approval },
                        { id: "question", label: gt`Questions`, count: counts.question },
                        { id: "board_review", label: gt`Reviews`, count: counts.board_review },
                        { id: "failed", label: gt`Failed`, count: counts.failed },
                        { id: "low_quota", label: gt`Quotas`, count: counts.low_quota },
                      ] as const
                    )
                      .filter((tab) => tab.id === "all" || tab.count > 0)
                      .map((tab) => (
                        <RadioPrimitive.Root
                          key={tab.id}
                          render={<button type="button" />}
                          nativeButton
                          value={tab.id}
                          data-queue-kind={tab.id}
                          ref={bindKindRadio}
                          onFocus={(event) => {
                            lastFocusedKindRadio.current = event.currentTarget;
                          }}
                          className={
                            visibleKindFilter === tab.id
                              ? "relative inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium text-primary dark:text-foreground"
                              : "relative inline-flex items-center gap-1 rounded-md px-2 py-1 font-medium text-muted-foreground transition-colors hover:text-foreground"
                          }
                        >
                          {visibleKindFilter === tab.id ? (
                            <span
                              data-glass-highlight=""
                              aria-hidden="true"
                              className="pointer-events-none absolute inset-0 rounded-md bg-primary/12 [[data-glass-moving]_&]:opacity-0"
                            />
                          ) : null}
                          <span className="relative z-20 inline-flex items-center gap-1">
                            <span>{tab.label}</span>
                            <span className="tabular-nums opacity-75">{tab.count}</span>
                          </span>
                        </RadioPrimitive.Root>
                      ))}
                  </RadioGroupPrimitive>
                  {projects.length > 1 ? (
                    <select
                      data-home-project-filter=""
                      aria-label={gt`Filter by project`}
                      value={visibleProjectFilter}
                      onChange={(event) => setProjectFilter(event.currentTarget.value)}
                      className={`h-7 rounded-md border border-border bg-background px-2 text-xs text-foreground ${hasDistinctEnvironmentLabels ? "max-w-full" : "max-w-48"}`}
                    >
                      <option value="all">{gt`All projects`}</option>
                      {projectFilterOptions.map(({ key, title, environment }) => (
                        <option key={key} value={key}>
                          {environment ? `${title} · ${environment}` : title}
                        </option>
                      ))}
                    </select>
                  ) : null}
                </div>
              ) : null}

              {filteredQueueItems.length === 0 ? (
                <div className="ade-glass-surface flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 bg-card/60 px-6 py-8 text-center">
                  <CheckCircle2Icon className="size-6 text-success/80" />
                  <p className="mt-2 text-sm font-medium text-foreground">
                    {gt`No pending decisions`}
                  </p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {gt`Approvals, questions, review gates, and quota alerts will appear here.`}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredQueueItems.map((item) => {
                    const reviewProjectKey =
                      item.kind === "board_review" && item.environmentId && item.projectId
                        ? scopedProjectKey(scopeProjectRef(item.environmentId, item.projectId))
                        : null;
                    const reviewSearch =
                      item.boardTaskId && reviewProjectKey && projectMap.has(reviewProjectKey)
                        ? { task: item.boardTaskId, project: reviewProjectKey }
                        : {};
                    if (
                      (item.kind === "approval" || item.kind === "question") &&
                      item.environmentId &&
                      item.threadId
                    ) {
                      return (
                        <HomeThreadDecisionCard
                          key={item.dismissKey}
                          item={item}
                          nowMs={now}
                          onReceipt={pushReceipt}
                          onDismiss={(key, reason) => {
                            dismissDecisionKey(key, reason);
                            pushReceipt(gt`Ignored "${item.title}"`, {
                              environmentId: item.environmentId!,
                              threadId: item.threadId!,
                              undoDismissKey: key,
                            });
                          }}
                          onSnooze={(key, durationMs = 60 * 60 * 1000, label) => {
                            snoozeDecisionKey(key, durationMs);
                            pushReceipt(
                              label
                                ? gt`Snoozed "${item.title}" · ${label}`
                                : gt`Snoozed "${item.title}"`,
                              {
                                environmentId: item.environmentId!,
                                threadId: item.threadId!,
                                undoDismissKey: key,
                              },
                            );
                          }}
                          onOpenThread={openThread}
                        />
                      );
                    }

                    return (
                      <article
                        key={item.dismissKey}
                        data-decision-card={item.dismissKey}
                        data-home-queue-summary=""
                        aria-label={item.title}
                        tabIndex={-1}
                        className="@container/queue-summary ade-glass-surface flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border/80 bg-card px-4 py-3 shadow-xs focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-ring"
                      >
                        <div className="flex min-w-0 flex-1 items-start gap-2.5 @max-[20rem]/queue-summary:basis-full">
                          {item.kind === "board_review" ? (
                            <PanelsTopLeftIcon className="mt-0.5 size-4 shrink-0 text-primary" />
                          ) : item.kind === "failed" ? (
                            <AlertCircleIcon className="mt-0.5 size-4 shrink-0 text-destructive" />
                          ) : (
                            <AlertTriangleIcon className="mt-0.5 size-4 shrink-0 text-warning" />
                          )}
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-sm font-medium text-foreground @max-[20rem]/queue-summary:line-clamp-2 @max-[20rem]/queue-summary:whitespace-normal @max-[20rem]/queue-summary:break-words">
                              {item.title}
                            </div>
                            {item.subtitle ? (
                              <div className="truncate text-xs text-muted-foreground">
                                {item.subtitle}
                              </div>
                            ) : null}
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 @max-[20rem]/queue-summary:ms-auto @max-[20rem]/queue-summary:max-w-full @max-[20rem]/queue-summary:flex-wrap @max-[20rem]/queue-summary:justify-end">
                          {item.kind === "board_review" ? (
                            <Button
                              size="xs"
                              variant="outline"
                              className={NARROW_QUEUE_TOUCH_TARGET}
                              render={<Link to="/agent-board" search={reviewSearch} />}
                            >
                              {gt`Review task`}
                            </Button>
                          ) : item.kind === "low_quota" ? (
                            <Button
                              size="xs"
                              variant="outline"
                              className={NARROW_QUEUE_TOUCH_TARGET}
                              render={<Link to="/usage" />}
                            >
                              {gt`Check usage`}
                            </Button>
                          ) : item.environmentId && item.threadId ? (
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              className={NARROW_QUEUE_TOUCH_TARGET}
                              onClick={() => openThread(item.environmentId!, item.threadId!)}
                            >
                              {gt`Inspect`}
                            </Button>
                          ) : null}
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            className={NARROW_QUEUE_TOUCH_TARGET}
                            aria-label={gt`Snooze for 1 hour`}
                            onClick={(event) =>
                              triageSummary(event, () =>
                                snoozeDecisionKey(item.dismissKey, 60 * 60 * 1000),
                              )
                            }
                          >
                            <ClockIcon className="size-3.5" />
                          </Button>
                          <Button
                            type="button"
                            size="icon-xs"
                            variant="ghost"
                            className={NARROW_QUEUE_TOUCH_TARGET}
                            aria-label={gt`Ignore`}
                            onClick={(event) =>
                              triageSummary(event, () => dismissDecisionKey(item.dismissKey))
                            }
                          >
                            <XIcon className="size-3.5" />
                          </Button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          <aside className="min-w-0 space-y-5 @[1040px]/home-canvas:order-1 @[1040px]/home-canvas:sticky @[1040px]/home-canvas:top-0">
            {filteredQueueItems.length >= 2 ? (
              <section
                data-home-decision-index=""
                aria-label={gt`Today index`}
                className="ade-glass-surface hidden rounded-xl border border-border/75 bg-card p-3.5 shadow-xs @[1040px]/home-canvas:block"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">{gt`Jump to decision`}</span>
                  <span className="rounded-full bg-muted px-1.5 py-0.5 text-2xs tabular-nums text-muted-foreground">
                    {filteredQueueItems.length}
                  </span>
                </div>
                <div className="mt-2 space-y-1">
                  {filteredQueueItems.slice(0, 8).map((item, index) => (
                    <button
                      key={item.dismissKey}
                      type="button"
                      onClick={() => scrollToDecisionCard(item.dismissKey)}
                      className="flex w-full items-center gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                    >
                      <span
                        aria-hidden="true"
                        className={`size-1.5 shrink-0 rounded-full ${
                          item.kind === "approval"
                            ? "bg-warning"
                            : item.kind === "failed"
                              ? "bg-destructive"
                              : "bg-primary"
                        }`}
                      />
                      <span className="min-w-0 flex-1 truncate text-foreground">
                        {`${index + 1}. ${item.title}`}
                      </span>
                    </button>
                  ))}
                </div>
              </section>
            ) : null}

            {overviewPrefs.showRunning ? (
              <section aria-labelledby="home-running-heading" className="space-y-3">
                <div className="flex items-center gap-2">
                  <LoaderCircleIcon
                    className={
                      runningThreads.length > 0
                        ? "size-4 animate-spin text-primary"
                        : "size-4 text-muted-foreground"
                    }
                  />
                  <h2 id="home-running-heading" className="text-sm font-semibold text-foreground">
                    {gt`Running now`}
                  </h2>
                  <span className="rounded-full bg-muted px-2 py-0.5 text-2xs font-medium tabular-nums text-muted-foreground">
                    {runningThreads.length}
                  </span>
                </div>

                {runningThreads.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    {gt`No agents are actively running right now.`}
                  </p>
                ) : (
                  <div className="grid gap-2.5 sm:grid-cols-2 @[1040px]/home-canvas:grid-cols-1">
                    {runningThreads.map((thread) => (
                      <button
                        key={`${thread.environmentId}:${thread.id}`}
                        type="button"
                        onClick={() => openThread(thread.environmentId, thread.id)}
                        className="ade-glass-surface flex items-center justify-between gap-2 rounded-xl border border-border/75 bg-card px-3.5 py-2.5 text-left transition-colors hover:bg-accent/50"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-xs font-medium text-foreground">
                            {thread.title}
                          </div>
                          <div className="truncate text-2xs text-muted-foreground">
                            {projectMap.get(`${thread.environmentId}:${thread.projectId}`) ?? ""}
                          </div>
                        </div>
                        <ArrowUpRightIcon className="size-3.5 shrink-0 text-muted-foreground" />
                      </button>
                    ))}
                  </div>
                )}
              </section>
            ) : null}

            {overviewPrefs.showSpaces && activeProjects.length > 0 ? (
              <section aria-labelledby="home-spaces-heading" className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h2 id="home-spaces-heading" className="text-sm font-semibold text-foreground">
                    {gt`Project spaces`}
                  </h2>
                  <Link to="/spaces" className="text-xs text-primary hover:underline">
                    {gt`View all spaces`}
                  </Link>
                </div>
                <div className="grid gap-2.5 sm:grid-cols-3 @[1040px]/home-canvas:grid-cols-1">
                  {activeProjects.map((project) => {
                    const key = `${project.environmentId}:${project.id}`;
                    const threadCount = uniqueThreads.filter(
                      (t) =>
                        t.archivedAt == null &&
                        t.environmentId === project.environmentId &&
                        t.projectId === project.id,
                    ).length;
                    const taskCount = boardTasks.filter(
                      (t) =>
                        t.environmentId === project.environmentId &&
                        t.projectId === project.id &&
                        t.decision !== "done",
                    ).length;
                    return (
                      <Link
                        key={key}
                        to="/spaces"
                        state={{ spacesEntryContext: { projectKey: key, linkedSearch: "" } }}
                        className="ade-glass-surface flex flex-col justify-between rounded-xl border border-border/75 bg-card p-3.5 transition-colors hover:bg-accent/40"
                      >
                        <div className="truncate text-sm font-medium text-foreground">
                          {project.title}
                        </div>
                        <div className="mt-2 flex items-center gap-3 text-2xs text-muted-foreground tabular-nums">
                          <span>{gt`${threadCount} threads`}</span>
                          <span>{gt`${taskCount} open tasks`}</span>
                        </div>
                      </Link>
                    );
                  })}
                </div>
              </section>
            ) : null}
          </aside>
        </div>
      </div>
      {quickAskProjects.length > 0 ? (
        <div
          data-quick-ask-dock=""
          className="shrink-0 border-t border-border/50 bg-background/85 px-6 py-3 backdrop-blur-md"
        >
          <QuickAskBar
            scope="home"
            dataAttr="home"
            projects={quickAskProjects}
            suggestedProjectKey={visibleProjectFilter !== "all" ? visibleProjectFilter : null}
            className="mx-auto max-w-5xl"
          />
        </div>
      ) : null}
    </div>
  );
}
