import { useAtomValue } from "@effect/atom-react";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { Link, useNavigate } from "@tanstack/react-router";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { msg, T, useGT, useMessages } from "gt-react";
import {
  ArrowUpRightIcon,
  BookmarkCheckIcon,
  FolderKanbanIcon,
  HandIcon,
  MessageSquareIcon,
  PanelsTopLeftIcon,
  PlusIcon,
  SlidersHorizontalIcon,
  Trash2Icon,
  UserCheckIcon,
  XIcon,
} from "lucide-react";
import { type FormEvent, type MouseEvent, useLayoutEffect, useRef, useState } from "react";

import { Button } from "../components/ui/button";
import { Input } from "../components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../components/ui/input-group";
import { useNewThreadHandler } from "../hooks/useHandleNewThread";
import { useProjects } from "../state/entities";
import { environmentSummaries } from "../state/presentation";
import { environmentThreadShells } from "../state/threads";
import { useBoardTasksSnapshot } from "./decisionQueue";
import { projectEnvironmentLabels } from "./projectEnvironmentLabel";
import { QuickAskBar } from "./QuickAskBar";
import { resolveEffectiveHarness, updateProjectHarness, useHarnessStore } from "./harnessStore";
import { T3GlassToolbarLayer, useWebGL2GlassActive } from "./liquid-glass-ui/T3LiquidGlassAdapter";
import {
  addSpaceDecision,
  removeSpaceDecision,
  setSpaceLeadThread,
  useSpacesMetadata,
} from "./spacesStore";

const linkedThreadBatchSize = 12;

export type SpaceSectionTab = "all" | "threads" | "tasks" | "handoffs" | "automation";

// Keep selected tab per space across route navigations within the current session.
const persistedSpaceTabs = new Map<string, SpaceSectionTab>();

interface SpaceEditorDraft {
  readonly decision?: string;
  readonly harnessRules?: string | undefined;
  readonly harnessModel?: string | undefined;
  readonly harnessSaved?: boolean;
}

export interface SpacesEntryContext {
  readonly projectKey: string;
  readonly linkedSearch: string;
}

export function SpacesPage({
  initialEntryContext,
  saveEntryContext,
}: {
  readonly initialEntryContext?: SpacesEntryContext | undefined;
  readonly saveEntryContext?: ((context: SpacesEntryContext) => Promise<void>) | undefined;
} = {}) {
  const gt = useGT();
  const m = useMessages();
  const taskDecisionLabels = {
    open: gt`Open`,
    done: gt`Done`,
    returned: gt`Returned`,
  };
  const navigate = useNavigate();
  const openNewThread = useNewThreadHandler();
  const webglGlassActive = useWebGL2GlassActive();
  const projects = useProjects();
  const environmentIdentities = useAtomValue(environmentSummaries.identitiesAtom);
  const live = useAtomValue(environmentThreadShells.threadShellsAtom);
  const quiet = useAtomValue(environmentThreadShells.quietThreadShellsAtom);
  const boardTasks = useBoardTasksSnapshot();
  const spacesMeta = useSpacesMetadata();
  const harnessState = useHarnessStore();

  const [search, setSearch] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  const detailPane = useRef<HTMLElement>(null);
  const [selectedSpaceKey, setSelectedSpaceKey] = useState<string | null>(
    () => initialEntryContext?.projectKey ?? null,
  );
  const [linkedLimits, setLinkedLimits] = useState<ReadonlyMap<string, number>>(() => new Map());
  const [linkedFilter, setLinkedFilter] = useState<{
    scope: string;
    value: string;
    limit: number;
  } | null>(() =>
    initialEntryContext?.linkedSearch
      ? {
          scope: initialEntryContext.projectKey,
          value: initialEntryContext.linkedSearch,
          limit: linkedThreadBatchSize,
        }
      : null,
  );
  const linkedSearchRef = useRef<HTMLInputElement>(null);
  const pendingLinkedFocus = useRef<{ spaceKey: string; threadId: ThreadId } | null>(null);
  const pendingLinkedMoreFocus = useRef<string | null>(null);
  const linkedList = useRef<HTMLDivElement>(null);
  const [draftsBySpace, setDraftsBySpace] = useState<ReadonlyMap<string, SpaceEditorDraft>>(
    () => new Map(),
  );
  const [spaceTabsByKey, setSpaceTabsByKey] = useState<ReadonlyMap<string, SpaceSectionTab>>(
    () => new Map(persistedSpaceTabs),
  );

  const uniqueThreadMap = new Map<string, (typeof live)[number]>();
  for (const thread of [...quiet, ...live]) {
    uniqueThreadMap.set(`${thread.environmentId}:${thread.id}`, thread);
  }
  const uniqueThreads = [...uniqueThreadMap.values()].filter((thread) => thread.archivedAt == null);

  const projectEnvironmentLabel = projectEnvironmentLabels(projects, environmentIdentities);

  const normalizedSearch = search.trim().toLowerCase();
  const filteredProjects = normalizedSearch
    ? projects.filter((project) => project.title.toLowerCase().includes(normalizedSearch))
    : projects;

  const activeProject =
    filteredProjects.find((p) => `${p.environmentId}:${p.id}` === selectedSpaceKey) ??
    filteredProjects[0] ??
    null;
  const activeSpaceKey = activeProject
    ? `${activeProject.environmentId}:${activeProject.id}`
    : null;
  // Only a different project changes the starting position of the shared detail viewport.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reset the DOM scroll position before painting a different space
  useLayoutEffect(() => {
    if (activeSpaceKey && detailPane.current) detailPane.current.scrollTop = 0;
  }, [activeSpaceKey]);
  const clearSearch = () => {
    const selectionExists = projects.some(
      (project) => project.environmentId + ":" + project.id === selectedSpaceKey,
    );
    if (!selectionExists && activeSpaceKey) setSelectedSpaceKey(activeSpaceKey);
    setSearch("");
    searchRef.current?.focus();
  };
  const activeEnvironmentLabel = activeProject ? projectEnvironmentLabel(activeProject) : "";
  const draft = activeSpaceKey ? draftsBySpace.get(activeSpaceKey) : undefined;
  const decisionInput = draft?.decision ?? "";
  const updateDraft = (patch: Partial<SpaceEditorDraft>) => {
    if (!activeSpaceKey) return;
    setDraftsBySpace((previous) => {
      const next = new Map(previous);
      next.set(activeSpaceKey, { ...previous.get(activeSpaceKey), ...patch });
      return next;
    });
  };
  const activeSpaceMeta = activeSpaceKey ? spacesMeta[activeSpaceKey] : undefined;

  const spaceThreads = activeProject
    ? uniqueThreads
        .filter(
          (thread) =>
            thread.environmentId === activeProject.environmentId &&
            thread.projectId === activeProject.id,
        )
        .toSorted((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? ""))
    : [];

  const currentLinkedFilter = activeSpaceKey === linkedFilter?.scope ? linkedFilter : null;
  const linkedSearch = currentLinkedFilter?.value ?? "";
  const linkedQuery = linkedSearch.trim().toLowerCase();
  const matchingLinkedThreads = linkedQuery
    ? spaceThreads.filter((thread) => thread.title.toLowerCase().includes(linkedQuery))
    : spaceThreads;
  const linkedLimit = linkedQuery
    ? (currentLinkedFilter?.limit ?? linkedThreadBatchSize)
    : (activeSpaceKey && linkedLimits.get(activeSpaceKey)) || linkedThreadBatchSize;

  const updateLinkedSearch = (value: string) => {
    if (!activeSpaceKey) return;
    pendingLinkedFocus.current = null;
    pendingLinkedMoreFocus.current = null;
    if (linkedList.current) linkedList.current.scrollTop = 0;
    setLinkedFilter(value ? { scope: activeSpaceKey, value, limit: linkedThreadBatchSize } : null);
  };

  const revealLinkedThreads = () => {
    const next = matchingLinkedThreads[linkedLimit];
    if (!activeSpaceKey || !next) return;
    pendingLinkedFocus.current = { spaceKey: activeSpaceKey, threadId: next.id };
    if (linkedQuery && currentLinkedFilter) {
      setLinkedFilter({ ...currentLinkedFilter, limit: linkedLimit + linkedThreadBatchSize });
    } else {
      setLinkedLimits((previous) =>
        new Map(previous).set(activeSpaceKey, linkedLimit + linkedThreadBatchSize),
      );
    }
  };

  const restoreLinkedBatch = () => {
    if (!activeSpaceKey) return;
    pendingLinkedFocus.current = null;
    const hasMoreAfterCollapse = matchingLinkedThreads.length > linkedThreadBatchSize;
    pendingLinkedMoreFocus.current = hasMoreAfterCollapse ? activeSpaceKey : null;
    if (linkedList.current) {
      linkedList.current.scrollTop = 0;
      // The first row survives collapsing a list that shrank while expanded.
      if (!hasMoreAfterCollapse) {
        linkedList.current
          .querySelector<HTMLAnchorElement>("a[href]")
          ?.focus({ preventScroll: true });
      }
    }
    if (linkedQuery && currentLinkedFilter) {
      setLinkedFilter({ ...currentLinkedFilter, limit: linkedThreadBatchSize });
    } else {
      setLinkedLimits((previous) => {
        const next = new Map(previous);
        next.delete(activeSpaceKey);
        return next;
      });
    }
  };

  const spaceTasks = activeProject
    ? boardTasks.filter(
        (task) =>
          task.environmentId === activeProject.environmentId && task.projectId === activeProject.id,
      )
    : [];

  const spaceNeedsYou = spaceThreads.filter(
    (thread) => thread.hasPendingApprovals || thread.hasPendingUserInput,
  );

  const leadOptions = spaceThreads.filter((thread) => thread.deletedAt == null);
  const configuredLeadId = activeSpaceMeta?.leadThreadId;
  // A missing explicit lead may be temporarily absent from the shell; do not open a different thread.
  const leadThread = configuredLeadId
    ? (leadOptions.find((thread) => thread.id === configuredLeadId) ?? null)
    : (leadOptions[0] ?? null);
  const leadUnavailable = configuredLeadId !== undefined && leadThread === null;

  const handoffEntries = spaceTasks
    .filter((task) => Boolean(task.handoffSummary))
    .map((task) => ({
      id: task.id,
      taskTitle: task.title,
      stage: task.attempts[task.attempts.length - 1]?.role ?? "handoff",
      summary: task.handoffSummary!,
    }));

  const effectiveHarness = activeSpaceKey
    ? resolveEffectiveHarness(harnessState, { projectKey: activeSpaceKey })
    : null;
  const latestActivityTime = spaceThreads[0]?.updatedAt ?? null;
  const openTaskCount = spaceTasks.filter((task) => task.decision !== "done").length;

  const leaveSpace = (open: () => Promise<void>) => {
    if (activeSpaceKey && saveEntryContext) {
      // Save on the current entry without creating another step in Back history.
      void saveEntryContext({ projectKey: activeSpaceKey, linkedSearch }).then(open, open);
    } else {
      void open();
    }
  };

  const activeSpaceTab: SpaceSectionTab = activeSpaceKey
    ? (spaceTabsByKey.get(activeSpaceKey) ?? "all")
    : "all";
  const setActiveSpaceTab = (tab: SpaceSectionTab) => {
    if (!activeSpaceKey) return;
    persistedSpaceTabs.set(activeSpaceKey, tab);
    setSpaceTabsByKey((prev) => {
      const next = new Map(prev);
      next.set(activeSpaceKey, tab);
      return next;
    });
  };
  const showThreadsSection = activeSpaceTab === "all" || activeSpaceTab === "threads";
  const showTasksSection = activeSpaceTab === "all" || activeSpaceTab === "tasks";
  const showHandoffsSection = activeSpaceTab === "all" || activeSpaceTab === "handoffs";
  const showAutomationSection = activeSpaceTab === "automation";

  const openThread = (environmentId: EnvironmentId, threadId: ThreadId) => {
    leaveSpace(() =>
      navigate({
        to: "/$environmentId/$threadId",
        params: { environmentId, threadId },
      }),
    );
  };

  const openProjectBoard = (event: MouseEvent<HTMLAnchorElement>, task?: string) => {
    if (
      !activeSpaceKey ||
      !saveEntryContext ||
      event.defaultPrevented ||
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    )
      return;
    event.preventDefault();
    leaveSpace(() =>
      navigate({
        to: "/agent-board",
        search: { project: activeSpaceKey, ...(task ? { task } : {}) },
      }),
    );
  };

  const handleAddDecision = (event: FormEvent) => {
    event.preventDefault();
    if (!activeSpaceKey || !decisionInput.trim()) return;
    addSpaceDecision(activeSpaceKey, decisionInput, "manual");
    updateDraft({ decision: "" });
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
            <FolderKanbanIcon className="size-4" />
          </div>
          <div>
            <h1 className="text-base font-semibold tracking-tight text-foreground">{gt`Spaces`}</h1>
            <p className="text-xs text-muted-foreground">
              {gt`Persistent project workspaces keeping lead agent, threads, tasks, and key decisions together.`}
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button size="xs" variant="outline" render={<Link to="/agent-board" />}>
            <PanelsTopLeftIcon className="size-3.5" aria-hidden="true" />
            <span>{gt`Task orchestration`}</span>
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <aside
          data-spaces-navigation=""
          data-glass-host={webglGlassActive ? "" : undefined}
          className="relative flex max-h-[min(15rem,38dvh)] min-h-0 w-full shrink-0 flex-col border-b border-border/70 bg-card/40 md:max-h-none md:w-72 md:border-r md:border-b-0"
        >
          <T3GlassToolbarLayer />
          <div className="relative z-10 shrink-0 p-3">
            <InputGroup className="min-w-0">
              <InputGroupInput
                ref={searchRef}
                size="sm"
                role="searchbox"
                value={search}
                onChange={(event) => setSearch(event.currentTarget.value)}
                onKeyDown={(event) => {
                  if (
                    !search ||
                    event.key !== "Escape" ||
                    event.altKey ||
                    event.ctrlKey ||
                    event.metaKey ||
                    event.shiftKey ||
                    event.nativeEvent.isComposing ||
                    event.keyCode === 229
                  )
                    return;
                  event.preventDefault();
                  event.stopPropagation();
                  clearSearch();
                }}
                placeholder={gt`Filter spaces...`}
                aria-label={gt`Filter spaces...`}
              />
              {search ? (
                <InputGroupAddon align="inline-end">
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost-muted"
                    aria-label={gt`Clear search`}
                    onClick={clearSearch}
                  >
                    <XIcon aria-hidden />
                  </Button>
                </InputGroupAddon>
              ) : null}
            </InputGroup>
          </div>

          <div className="relative z-10 min-h-0 flex-1 overflow-y-auto px-2 pb-3">
            {filteredProjects.length === 0 ? (
              <p className="px-2 py-4 text-xs text-muted-foreground">
                {gt`No matching project spaces.`}
              </p>
            ) : (
              <div className="space-y-1">
                {filteredProjects.map((project) => {
                  const key = `${project.environmentId}:${project.id}`;
                  const isSelected = key === activeSpaceKey;
                  const environmentLabel = projectEnvironmentLabel(project);
                  const threadCount = uniqueThreads.filter(
                    (t) => t.environmentId === project.environmentId && t.projectId === project.id,
                  ).length;
                  const openTaskCount = boardTasks.filter(
                    (t) =>
                      t.environmentId === project.environmentId &&
                      t.projectId === project.id &&
                      t.decision !== "done",
                  ).length;
                  return (
                    <button
                      key={key}
                      aria-current={isSelected ? "true" : undefined}
                      type="button"
                      onClick={() => setSelectedSpaceKey(key)}
                      className={`flex w-full flex-col rounded-lg px-3 py-2 text-left focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-ring ${
                        isSelected
                          ? "bg-accent text-accent-foreground"
                          : "text-foreground transition-colors hover:bg-accent/50"
                      }`}
                    >
                      <span className="truncate text-xs font-medium">{project.title}</span>
                      {environmentLabel ? (
                        <span className="mt-0.5 w-full truncate text-2xs text-muted-foreground">
                          {environmentLabel}
                        </span>
                      ) : null}
                      <span className="mt-0.5 flex items-center gap-2 text-2xs text-muted-foreground tabular-nums">
                        <span>{gt`${threadCount} threads`}</span>
                        <span>·</span>
                        <span>{gt`${openTaskCount} tasks`}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </aside>

        <div className="flex min-h-0 flex-1 flex-col">
          <main
            ref={detailPane}
            className="scrollbar-gutter-both min-h-0 flex-1 overflow-y-auto px-6 py-5"
          >
            {!activeProject || !activeSpaceKey ? (
              <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                {gt`Select a project to inspect its persistent space.`}
              </div>
            ) : (
              <div className="mx-auto max-w-4xl space-y-5">
                <section className="@container/space-summary ade-glass-surface rounded-xl border border-border/80 bg-card p-4 shadow-xs">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 @max-[20rem]/space-summary:basis-full">
                      <h2 className="text-base font-semibold text-foreground @max-[20rem]/space-summary:[overflow-wrap:anywhere]">
                        {activeProject.title}
                      </h2>
                      {activeEnvironmentLabel ? (
                        <p className="mt-0.5 text-xs text-muted-foreground [overflow-wrap:anywhere]">
                          {activeEnvironmentLabel}
                        </p>
                      ) : null}
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {gt`${spaceThreads.length} threads · ${spaceTasks.length} tasks`}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 @max-[20rem]/space-summary:max-w-full">
                      <Button
                        type="button"
                        size="xs"
                        variant={leadThread ? "outline" : "default"}
                        onClick={() =>
                          void openNewThread(
                            scopeProjectRef(activeProject.environmentId, activeProject.id),
                          )
                        }
                      >
                        <PlusIcon aria-hidden="true" className="size-3.5" />
                        <span>{gt`New thread`}</span>
                      </Button>
                      {leadThread ? (
                        <Button
                          type="button"
                          size="xs"
                          onClick={() => openThread(leadThread.environmentId, leadThread.id)}
                        >
                          <span>{gt`Open lead thread`}</span>
                          <ArrowUpRightIcon aria-hidden="true" className="size-3.5" />
                        </Button>
                      ) : null}
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-border/60 pt-3">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <UserCheckIcon className="size-4 text-primary" />
                      <span className="font-medium text-foreground">{gt`Lead agent thread`}</span>
                      <span className="hidden sm:inline">
                        {gt`Switching lead thread preserves all space tasks, threads, and decisions.`}
                      </span>
                    </div>
                    {leadOptions.length > 0 ? (
                      <select
                        data-space-lead-select=""
                        aria-label={gt`Lead agent thread`}
                        value={leadThread?.id ?? ""}
                        onChange={(event) => {
                          const nextId = event.currentTarget.value || undefined;
                          setSpaceLeadThread(activeSpaceKey, nextId);
                        }}
                        className="h-7 max-w-64 rounded-md border border-border bg-background px-2 text-xs text-foreground"
                      >
                        {leadUnavailable ? (
                          <option value="" disabled>
                            <T>Thread unavailable</T>
                          </option>
                        ) : null}
                        {leadOptions.map((thread) => (
                          <option key={thread.id} value={thread.id}>
                            {thread.title}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        {leadUnavailable ? <T>Thread unavailable</T> : gt`No threads yet`}
                      </span>
                    )}
                  </div>
                </section>

                <div
                  role="tablist"
                  aria-label={gt`Space sections`}
                  data-space-tabs=""
                  className="flex flex-wrap items-center gap-1.5"
                >
                  {(
                    [
                      { id: "all", label: gt`Overview` },
                      { id: "threads", label: gt`Threads (${spaceThreads.length})` },
                      { id: "tasks", label: gt`Tasks (${spaceTasks.length})` },
                      { id: "handoffs", label: gt`Handoffs & Harness` },
                      { id: "automation", label: gt`Automation` },
                    ] as const
                  ).map((tab, tabIndex, allTabs) => {
                    const selected = activeSpaceTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        onClick={() => setActiveSpaceTab(tab.id)}
                        onKeyDown={(event) => {
                          if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
                          event.preventDefault();
                          const delta = event.key === "ArrowRight" ? 1 : -1;
                          const nextTab =
                            allTabs[(tabIndex + delta + allTabs.length) % allTabs.length]!;
                          setActiveSpaceTab(nextTab.id);
                        }}
                        className={
                          selected
                            ? "rounded-lg bg-primary/12 px-2.5 py-1 text-xs font-medium text-primary dark:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                            : "rounded-lg px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                        }
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                {spaceNeedsYou.length > 0 ? (
                  <section className="ade-glass-surface rounded-xl border border-warning/40 bg-warning/5 p-4">
                    <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                      <HandIcon className="size-3.5 text-warning" />
                      <span>{gt`Needs You in this space (${spaceNeedsYou.length})`}</span>
                    </div>
                    <div className="mt-2 space-y-1.5">
                      {spaceNeedsYou.map((thread) => (
                        <button
                          key={thread.id}
                          type="button"
                          onClick={() => openThread(thread.environmentId, thread.id)}
                          className="flex w-full items-center justify-between gap-2 rounded-lg bg-background/80 px-3 py-2 text-left text-xs transition-colors hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                        >
                          <span className="grid min-w-0 gap-0.5">
                            <span className="truncate font-medium text-foreground">
                              {thread.title}
                            </span>
                            <span className="text-3xs text-muted-foreground">
                              {thread.hasPendingApprovals
                                ? m(msg("Pending Approval"))
                                : m(msg("Awaiting Input"))}
                            </span>
                          </span>
                          <ArrowUpRightIcon
                            aria-hidden
                            className="size-3.5 shrink-0 text-muted-foreground"
                          />
                        </button>
                      ))}
                    </div>
                  </section>
                ) : null}

                {showThreadsSection || showTasksSection ? (
                  <div
                    className={
                      showThreadsSection && showTasksSection
                        ? "grid gap-5 lg:grid-cols-2"
                        : "grid gap-5"
                    }
                  >
                    {showThreadsSection ? (
                      <section className="ade-glass-surface rounded-xl border border-border/80 bg-card p-4 shadow-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <MessageSquareIcon className="size-4 text-muted-foreground" />
                            <h3 className="text-sm font-semibold text-foreground">
                              {gt`Linked threads (${spaceThreads.length})`}
                            </h3>
                          </div>
                        </div>
                        {spaceThreads.length === 0 ? (
                          <p className="mt-3 text-xs text-muted-foreground">
                            {gt`No active threads in this space yet.`}
                          </p>
                        ) : (
                          <>
                            <InputGroup className="mt-3 min-w-0">
                              <InputGroupInput
                                ref={linkedSearchRef}
                                type="search"
                                size="sm"
                                value={linkedSearch}
                                onChange={(event) => updateLinkedSearch(event.currentTarget.value)}
                                onKeyDown={(event) => {
                                  if (
                                    !linkedSearch ||
                                    event.key !== "Escape" ||
                                    event.altKey ||
                                    event.ctrlKey ||
                                    event.metaKey ||
                                    event.shiftKey ||
                                    event.nativeEvent.isComposing ||
                                    event.keyCode === 229
                                  )
                                    return;
                                  event.preventDefault();
                                  event.stopPropagation();
                                  updateLinkedSearch("");
                                }}
                                aria-label={gt`Search threads`}
                                placeholder={gt`Search threads`}
                              />
                              {linkedSearch ? (
                                <InputGroupAddon align="inline-end">
                                  <Button
                                    size="icon-sm"
                                    variant="ghost-muted"
                                    aria-label={gt`Clear search`}
                                    onClick={() => {
                                      updateLinkedSearch("");
                                      linkedSearchRef.current?.focus();
                                    }}
                                  >
                                    <XIcon aria-hidden />
                                  </Button>
                                </InputGroupAddon>
                              ) : null}
                            </InputGroup>
                            {matchingLinkedThreads.length === 0 ? (
                              <p className="mt-3 text-xs text-muted-foreground">{gt`No threads found`}</p>
                            ) : null}
                            <div
                              ref={linkedList}
                              className="mt-3 max-h-64 space-y-1.5 overflow-y-auto empty:mt-0"
                            >
                              {matchingLinkedThreads.slice(0, linkedLimit).map((thread) => (
                                <Link
                                  key={thread.id}
                                  to="/$environmentId/$threadId"
                                  params={{
                                    environmentId: thread.environmentId,
                                    threadId: thread.id,
                                  }}
                                  ref={(row) => {
                                    const pending = pendingLinkedFocus.current;
                                    if (
                                      row &&
                                      pending?.spaceKey === activeSpaceKey &&
                                      pending.threadId === thread.id
                                    ) {
                                      pendingLinkedFocus.current = null;
                                      row.focus();
                                    }
                                  }}
                                  onClick={(event) => {
                                    if (
                                      event.defaultPrevented ||
                                      event.button !== 0 ||
                                      event.metaKey ||
                                      event.ctrlKey ||
                                      event.shiftKey ||
                                      event.altKey
                                    )
                                      return;
                                    event.preventDefault();
                                    openThread(thread.environmentId, thread.id);
                                  }}
                                  className="flex w-full items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/70 px-3 py-2 text-left text-xs transition-colors hover:bg-accent/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                                >
                                  <span className="truncate font-medium text-foreground">
                                    {thread.title}
                                  </span>
                                  {leadThread?.id === thread.id ? (
                                    <span className="shrink-0 rounded-full bg-primary/12 px-1.5 py-0.5 text-3xs font-medium text-primary">
                                      {gt`Lead`}
                                    </span>
                                  ) : null}
                                </Link>
                              ))}
                            </div>
                            {matchingLinkedThreads.length > linkedLimit ||
                            linkedLimit > linkedThreadBatchSize ? (
                              <div className="mt-2 flex flex-wrap items-center gap-2">
                                {matchingLinkedThreads.length > linkedLimit ? (
                                  <Button
                                    type="button"
                                    size="xs"
                                    variant="outline"
                                    ref={(button) => {
                                      if (
                                        button &&
                                        activeSpaceKey !== null &&
                                        pendingLinkedMoreFocus.current === activeSpaceKey
                                      ) {
                                        pendingLinkedMoreFocus.current = null;
                                        button.focus();
                                      }
                                    }}
                                    onClick={revealLinkedThreads}
                                  >
                                    {gt`Show more`}
                                  </Button>
                                ) : null}
                                {linkedLimit > linkedThreadBatchSize ? (
                                  <Button
                                    type="button"
                                    size="xs"
                                    variant="outline"
                                    onClick={restoreLinkedBatch}
                                  >
                                    {gt`Show fewer`}
                                  </Button>
                                ) : null}
                              </div>
                            ) : null}
                          </>
                        )}
                      </section>
                    ) : null}

                    {showTasksSection ? (
                      <section className="ade-glass-surface rounded-xl border border-border/80 bg-card p-4 shadow-xs">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <PanelsTopLeftIcon className="size-4 text-muted-foreground" />
                            <h3 className="text-sm font-semibold text-foreground">
                              {gt`Board tasks (${spaceTasks.length})`}
                            </h3>
                          </div>
                          <Link
                            to="/agent-board"
                            search={activeSpaceKey ? { project: activeSpaceKey } : {}}
                            onClick={(event) => openProjectBoard(event)}
                            className="text-xs text-primary hover:underline"
                          >
                            {gt`Open board`}
                          </Link>
                        </div>
                        {spaceTasks.length === 0 ? (
                          <p className="mt-3 text-xs text-muted-foreground">
                            {gt`No Agent Board tasks linked to this project yet.`}
                          </p>
                        ) : (
                          <div className="mt-3 max-h-64 space-y-2 overflow-y-auto">
                            {spaceTasks.map((task) => (
                              <Link
                                key={task.id}
                                to="/agent-board"
                                search={{
                                  task: task.id,
                                  ...(activeSpaceKey ? { project: activeSpaceKey } : {}),
                                }}
                                onClick={(event) => openProjectBoard(event, task.id)}
                                className="block rounded-lg border border-border/60 bg-background/70 px-3 py-2 text-xs transition-colors hover:bg-accent/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="truncate font-medium text-foreground">
                                    {task.title}
                                  </span>
                                  <span className="shrink-0 rounded-full bg-muted px-2 py-0.5 text-3xs font-medium text-muted-foreground">
                                    {taskDecisionLabels[task.decision]}
                                  </span>
                                </div>
                                {task.goal ? (
                                  <p className="mt-1 line-clamp-2 text-2xs text-muted-foreground">
                                    {task.goal}
                                  </p>
                                ) : null}
                              </Link>
                            ))}
                          </div>
                        )}
                      </section>
                    ) : null}
                  </div>
                ) : null}

                {showHandoffsSection ? (
                  <>
                    <section className="ade-glass-surface rounded-xl border border-border/80 bg-card p-4 shadow-xs">
                      <div className="flex items-center gap-2">
                        <BookmarkCheckIcon className="size-4 text-muted-foreground" />
                        <h3 className="text-sm font-semibold text-foreground">
                          {gt`Key decisions & handoffs`}
                        </h3>
                      </div>

                      <form className="mt-3 flex items-center gap-2" onSubmit={handleAddDecision}>
                        <Input
                          size="sm"
                          value={decisionInput}
                          onChange={(event) => updateDraft({ decision: event.currentTarget.value })}
                          placeholder={gt`Record an architectural decision or handoff note for this space...`}
                          className="flex-1"
                        />
                        <Button type="submit" size="xs" disabled={!decisionInput.trim()}>
                          <PlusIcon className="size-3.5" />
                          <span>{gt`Save`}</span>
                        </Button>
                      </form>

                      {(activeSpaceMeta?.decisions.length ?? 0) === 0 &&
                      handoffEntries.length === 0 ? (
                        <p className="mt-3 text-xs text-muted-foreground">
                          {gt`No recorded decisions or stage handoffs yet.`}
                        </p>
                      ) : (
                        <div className="mt-3 space-y-2">
                          {activeSpaceMeta?.decisions.map((note) => (
                            <div
                              key={note.id}
                              className="flex items-start justify-between gap-2 rounded-lg border border-border/60 bg-background/80 px-3 py-2 text-xs"
                            >
                              <p className="min-w-0 flex-1 whitespace-pre-wrap text-foreground">
                                {note.text}
                              </p>
                              <button
                                type="button"
                                aria-label={gt`Delete decision`}
                                onClick={() => removeSpaceDecision(activeSpaceKey, note.id)}
                                className="shrink-0 text-muted-foreground hover:text-destructive"
                              >
                                <Trash2Icon className="size-3.5" />
                              </button>
                            </div>
                          ))}
                          {handoffEntries.map((entry) => (
                            <div
                              key={entry.id}
                              className="rounded-lg border border-border/60 bg-muted/40 px-3 py-2 text-xs"
                            >
                              <div className="text-2xs font-medium text-muted-foreground">
                                <Link
                                  to="/agent-board"
                                  search={{
                                    task: entry.id,
                                    ...(activeSpaceKey ? { project: activeSpaceKey } : {}),
                                  }}
                                  onClick={(event) => openProjectBoard(event, entry.id)}
                                  className="rounded-sm text-primary underline underline-offset-2 focus-visible:outline-2 focus-visible:outline-ring"
                                >
                                  {entry.taskTitle}
                                </Link>
                                {" · "}
                                {entry.stage}
                              </div>
                              <p className="mt-1 whitespace-pre-wrap text-foreground">
                                {entry.summary}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}
                    </section>

                    <section className="ade-glass-surface rounded-xl border border-border/80 bg-card p-4 shadow-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <SlidersHorizontalIcon className="size-4 text-muted-foreground" />
                          <h3 className="text-sm font-semibold text-foreground">
                            {gt`Catch-up & Agent Harness`}
                          </h3>
                        </div>
                        {latestActivityTime ? (
                          <span className="text-2xs text-muted-foreground tabular-nums">
                            {gt`Source: real threads & tasks`}
                          </span>
                        ) : null}
                      </div>

                      <div className="mt-3 grid gap-2 sm:grid-cols-3">
                        <div className="rounded-lg border border-border/60 bg-background/70 px-3 py-2">
                          <div className="text-2xs text-muted-foreground">{gt`Active threads`}</div>
                          <div className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
                            {spaceThreads.length}
                          </div>
                        </div>
                        <div className="rounded-lg border border-border/60 bg-background/70 px-3 py-2">
                          <div className="text-2xs text-muted-foreground">{gt`Open tasks`}</div>
                          <div className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
                            {openTaskCount}
                          </div>
                        </div>
                        <div className="rounded-lg border border-border/60 bg-background/70 px-3 py-2">
                          <div className="text-2xs text-muted-foreground">{gt`Attempt budget`}</div>
                          <div className="mt-0.5 text-sm font-semibold tabular-nums text-foreground">
                            {effectiveHarness?.maxAttemptsPerTask ?? 6}
                          </div>
                        </div>
                      </div>

                      {effectiveHarness ? (
                        <form
                          className="mt-4 space-y-3 border-t border-border/60 pt-3"
                          onSubmit={(event) => {
                            event.preventDefault();
                            updateProjectHarness(activeSpaceKey, {
                              rulesMarkdown: draft?.harnessRules ?? effectiveHarness.rulesMarkdown,
                              preferredModelHint:
                                draft?.harnessModel ?? effectiveHarness.preferredModelHint,
                            });
                            updateDraft({
                              harnessSaved: true,
                              harnessModel: undefined,
                              harnessRules: undefined,
                            });
                          }}
                        >
                          <div className="space-y-1">
                            <label
                              htmlFor="space-harness-model"
                              className="text-xs font-medium text-foreground"
                            >
                              {gt`Preferred model hint (${effectiveHarness.sources.preferredModelHint})`}
                            </label>
                            <Input
                              id="space-harness-model"
                              size="sm"
                              value={draft?.harnessModel ?? effectiveHarness.preferredModelHint}
                              onChange={(event) => {
                                updateDraft({
                                  harnessModel: event.currentTarget.value,
                                  harnessSaved: false,
                                });
                              }}
                              placeholder={gt`Advisory only (never auto-switches provider)...`}
                            />
                          </div>
                          <div className="space-y-1">
                            <label
                              htmlFor="space-harness-rules"
                              className="text-xs font-medium text-foreground"
                            >
                              {gt`Project execution rules (${effectiveHarness.sources.rulesMarkdown})`}
                            </label>
                            <textarea
                              id="space-harness-rules"
                              rows={3}
                              value={draft?.harnessRules ?? effectiveHarness.rulesMarkdown}
                              onChange={(event) => {
                                updateDraft({
                                  harnessRules: event.currentTarget.value,
                                  harnessSaved: false,
                                });
                              }}
                              placeholder={gt`Specify coding conventions, test commands, or AGENTS.md constraints for this space...`}
                              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-xs text-foreground outline-none focus:border-primary"
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-2xs text-muted-foreground">
                              {draft?.harnessSaved
                                ? gt`Project harness saved.`
                                : gt`Inherits global defaults unless overridden here.`}
                            </span>
                            <Button type="submit" size="xs">
                              {gt`Save harness`}
                            </Button>
                          </div>
                        </form>
                      ) : null}
                    </section>
                  </>
                ) : null}

                {showAutomationSection ? (
                  <section className="ade-glass-surface rounded-xl border border-border/80 bg-card p-4 shadow-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-foreground">
                          {gt`Project workflows & automation`}
                        </h3>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {gt`Manage scheduled tasks and local workflow definitions for this workspace in Workflows.`}
                        </p>
                      </div>
                      <Button size="xs" variant="outline" render={<Link to="/workflows" />}>
                        <span>{gt`Open workflows`}</span>
                        <ArrowUpRightIcon aria-hidden="true" className="size-3.5" />
                      </Button>
                    </div>
                  </section>
                ) : null}
              </div>
            )}
          </main>

          {activeProject && activeSpaceKey ? (
            <div
              data-quick-ask-dock=""
              className="shrink-0 border-t border-border/50 bg-background/85 px-6 py-3 backdrop-blur-md"
            >
              <QuickAskBar
                scope="space"
                dataAttr="space"
                lockProject
                suggestedProjectKey={activeSpaceKey}
                projects={[
                  {
                    environmentId: activeProject.environmentId,
                    id: activeProject.id,
                    title: activeProject.title,
                    disambiguator: activeEnvironmentLabel,
                  },
                ]}
                className="mx-auto max-w-4xl"
              />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}
