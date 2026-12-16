import "./FleetPage.css";
import { RegistryContext, useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import type { EnvironmentId, HostResourcesSnapshot, ThreadId } from "@t3tools/contracts";
import { Atom } from "effect/reactivity";
import { useGT, useLocale } from "gt-react";
import {
  AlertCircleIcon,
  ArrowUpRightIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ChevronUpIcon,
  CpuIcon,
  FolderKanbanIcon,
  GitBranchIcon,
  HandIcon,
  HelpCircleIcon,
  LayersIcon,
  LoaderCircleIcon,
  Maximize2Icon,
  MinusIcon,
  NetworkIcon,
  PinIcon,
  PinOffIcon,
  PlusIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SearchIcon,
  ServerIcon,
  XIcon,
} from "lucide-react";
import { useContext, useEffect, useId, useRef, useState } from "react";

import { Button } from "../../components/ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "../../components/ui/select";
import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import { observeResize } from "../../lib/observeResize";
import { useProjects } from "../../state/entities";
import { useEnvironments } from "../../state/environments";
import { serverEnvironment } from "../../state/server";
import { environmentThreadShells } from "../../state/threads";
import {
  T3GlassLens,
  T3GlassPanelLayer,
  T3GlassToolbarLayer,
  useWebGL2GlassActive,
} from "../liquid-glass-ui/T3LiquidGlassAdapter";
import {
  buildFleetGraph,
  fleetThreadKey,
  readFleetPrefs,
  writeFleetPrefs,
  type FleetBoardPrefs,
  type FleetCardNode,
  type FleetEnvironmentInput,
  type FleetNodeStatus,
  type FleetThreadInput,
  type FleetTimeRange,
} from "./fleetGraph";

interface ViewportState {
  readonly x: number;
  readonly y: number;
  readonly scale: number;
}

const MIN_SCALE = 0.2;
const MAX_SCALE = 1.65;

function nearestCanvasFocusOffset(start: number, end: number, min: number, max: number): number {
  if (max <= min) return 0;
  if (end - start > max - min) {
    // Oversized cards can cover the available viewport without being centered again.
    if (start > min) return min - start;
    return end < max ? max - end : 0;
  }
  if (start < min) return min - start;
  return end > max ? max - end : 0;
}

const fleetHostResourcesAtom = Atom.family((environmentIdsKey: string) =>
  Atom.make((get) => {
    const ids = environmentIdsKey === "" ? [] : (environmentIdsKey.split("\n") as EnvironmentId[]);
    const map = new Map<
      EnvironmentId,
      { readonly resources: HostResourcesSnapshot | null; readonly receivedAt: number }
    >();
    for (const environmentId of ids) {
      const result = get(serverEnvironment.hostResources({ environmentId, input: {} }));
      map.set(environmentId, {
        resources: result._tag === "Success" ? result.value : null,
        receivedAt: result._tag === "Success" ? result.timestamp : 0,
      });
    }
    return map;
  }),
);

function clampScale(scale: number): number {
  return Math.max(MIN_SCALE, Math.min(MAX_SCALE, Math.round(scale * 100) / 100));
}

function zoomAt(view: ViewportState, scale: number, x: number, y: number): ViewportState {
  const next = clampScale(scale);
  const ratio = next / view.scale;
  return {
    x: x - (x - view.x) * ratio,
    y: y - (y - view.y) * ratio,
    scale: next,
  };
}

function formatRelativeTime(iso: string, nowMs: number): string {
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return "";
  const diffSec = Math.max(0, Math.floor((nowMs - ts) / 1000));
  if (diffSec < 60) return "<1m";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  return `${Math.floor(diffHr / 24)}d`;
}

function statusBadgeClass(status: FleetNodeStatus): string {
  switch (status) {
    case "approval":
      return "bg-destructive/15 text-destructive border-destructive/30";
    case "input":
      return "bg-warning/15 text-warning border-warning/30";
    case "running":
      return "bg-primary/15 text-primary border-primary/30";
    case "failed":
      return "bg-destructive/10 text-destructive border-destructive/25";
    case "done":
      return "bg-muted text-muted-foreground border-border/60";
  }
}

export interface FleetLinkedBoardTask {
  readonly taskId: string;
  readonly title: string;
  readonly role: string;
}

export function FleetPage({
  embedded = false,
  linkedBoardTasks,
  onOpenBoardTask,
}: {
  readonly embedded?: boolean;
  readonly linkedBoardTasks?: ReadonlyMap<string, FleetLinkedBoardTask>;
  readonly onOpenBoardTask?: (taskId: string) => void;
} = {}) {
  const gt = useGT();
  const locale = useLocale();
  const projectScopeId = useId();
  const zoomStatusId = useId();
  const navigate = useNavigate();
  const registry = useContext(RegistryContext);
  const webglGlassActive = useWebGL2GlassActive();
  const nowMs = Date.parse(useNowMinute());

  const { environments } = useEnvironments();
  const projects = useProjects();
  const liveShells = useAtomValue(environmentThreadShells.threadShellsAtom);
  const quietShells = useAtomValue(environmentThreadShells.quietThreadShellsAtom);

  const [prefs, setPrefs] = useState<FleetBoardPrefs>(() => readFleetPrefs());
  const [searchQuery, setSearchQuery] = useState("");
  const [requestedProjectIds, setRequestedProjectIds] = useState<readonly string[]>([]);
  const [selectedCardKey, setSelectedCardKey] = useState<string | null>(null);
  const threadCardElements = useRef(new Map<string, HTMLDivElement>());
  const [shelfOpen, setShelfOpen] = useState(false);
  const shelfId = useId();
  const shelfToggleRef = useRef<HTMLButtonElement>(null);
  const [canvasWidth, setCanvasWidth] = useState(960);
  const [collapsedProjects, setCollapsedProjects] = useState<ReadonlySet<string>>(() => new Set());
  const [viewport, setViewport] = useState<ViewportState>({ x: 20, y: 16, scale: 1 });

  const canvasRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- viewport width tracks the canvas element, including embedded layouts
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    return observeResize(canvas, (entries) => {
      const width = entries[0]?.contentRect.width;
      if (width && width > 0) setCanvasWidth(Math.round(width));
    });
  }, []);
  const dragStateRef = useRef<
    | {
        readonly mode: "pan";
        readonly startX: number;
        readonly startY: number;
        readonly origX: number;
        readonly origY: number;
      }
    | {
        readonly mode: "node";
        readonly key: string;
        readonly startX: number;
        readonly startY: number;
        readonly origX: number;
        readonly origY: number;
        moved: boolean;
      }
    | null
  >(null);

  const updatePrefs = (updater: (prev: FleetBoardPrefs) => FleetBoardPrefs) => {
    setPrefs((prev) => {
      const next = updater(prev);
      writeFleetPrefs(next);
      return next;
    });
  };

  const connectedEnvIds = environments
    .filter((env) => env.connection.phase === "connected")
    .map((env) => env.environmentId);
  const connectedEnvKey = connectedEnvIds.join("\n");
  const hostResourcesMap = useAtomValue(fleetHostResourcesAtom(connectedEnvKey));

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- polls hostResources on a 15s timer while the Fleet view is mounted
  useEffect(() => {
    if (connectedEnvKey === "") return;
    const ids = connectedEnvKey.split("\n") as EnvironmentId[];
    const refreshAll = () => {
      for (const environmentId of ids) {
        registry.refresh(serverEnvironment.hostResources({ environmentId, input: {} }));
      }
    };
    refreshAll();
    const timer = window.setInterval(refreshAll, 15_000);
    return () => window.clearInterval(timer);
  }, [connectedEnvKey, registry]);

  const projectNameMap = new Map<string, string>();
  for (const project of projects) {
    projectNameMap.set(`${project.environmentId}::${project.id}`, project.title);
  }

  const envInputs: ReadonlyArray<FleetEnvironmentInput> = environments.map((env) => {
    const res = hostResourcesMap.get(env.environmentId);
    return {
      environmentId: env.environmentId,
      label: env.label,
      connected: env.connection.phase === "connected",
      relayManaged: env.relayManaged,
      resources: res?.resources ?? null,
      resourcesReceivedAt: res?.receivedAt ?? 0,
    };
  });

  const dedupShells = new Map<string, (typeof liveShells)[number]>();
  for (const shell of [...quietShells, ...liveShells]) {
    dedupShells.set(fleetThreadKey(shell.environmentId, shell.id), shell);
  }
  const threadInputs: FleetThreadInput[] = [];
  for (const shell of dedupShells.values()) {
    const projectName =
      projectNameMap.get(`${shell.environmentId}::${shell.projectId}`) ?? shell.projectId;
    threadInputs.push({
      environmentId: shell.environmentId,
      id: shell.id,
      projectId: shell.projectId,
      projectName,
      title: shell.title,
      modelName: shell.modelSelection?.model ?? null,
      branch: shell.branch,
      updatedAt: shell.updatedAt,
      archivedAt: shell.archivedAt,
      deletedAt: shell.deletedAt,
      settledAt: shell.settledAt,
      settledOverride: shell.settledOverride,
      snoozedUntil: shell.snoozedUntil,
      hasPendingApprovals: shell.hasPendingApprovals,
      hasPendingUserInput: shell.hasPendingUserInput,
      hasActionableProposedPlan: shell.hasActionableProposedPlan,
      runningSubagentCount: shell.runningSubagentCount ?? 0,
      remoteWorking: shell.remoteWorking === true,
      latestRunStatus: shell.latestRun?.status ?? null,
      runtimeStatus: shell.runtime?.status ?? null,
      parentThreadId: shell.lineage.parentThreadId,
      relationshipToParent: shell.lineage.relationshipToParent,
      delegatedFrom: shell.delegatedFrom
        ? {
            environmentId: shell.delegatedFrom.environmentId,
            threadId: shell.delegatedFrom.threadId,
            title: shell.delegatedFrom.title,
          }
        : null,
    });
  }

  const pinnedSet = new Set(prefs.pinnedKeys);

  const graph = buildFleetGraph({
    environments: envInputs,
    threads: threadInputs,
    range: prefs.range,
    groupByProject: prefs.groupByProject,
    environmentFilter: prefs.environmentFilter,
    searchQuery,
    pinnedKeys: pinnedSet,
    customPositions: prefs.positions,
    nowMs,
    viewportWidth: canvasWidth,
    collapsedProjectKeys: collapsedProjects,
  });

  const focusedProjects = graph.projects.filter((project) =>
    requestedProjectIds.includes(project.projectId),
  );
  const focusedProjectIds = new Set(focusedProjects.map((project) => project.projectId));
  const projectsLabel = gt`Projects`;
  const allProjectsLabel = gt`All`;
  const projectScope = focusedProjects.length
    ? new Intl.ListFormat(locale, { style: "long", type: "conjunction" }).format(
        focusedProjects.map((project) => project.projectName),
      )
    : allProjectsLabel;
  const projectOptionValue = (id: string) => `project:${id}`;
  const projectFilterItems = [
    { value: "", label: allProjectsLabel },
    ...graph.projects.map((project) => ({
      value: projectOptionValue(project.projectId),
      label: project.projectName,
    })),
  ];
  const selectedCard = graph.cards.find((c) => c.key === selectedCardKey) ?? null;

  const parentCardOfSelected =
    selectedCard?.parentKey && selectedCard.parentKey !== selectedCard.key
      ? graph.cards.find((card) => card.key === selectedCard.parentKey)
      : undefined;
  const childCardsOfSelected = selectedCard
    ? graph.cards.filter((c) => c.parentKey === selectedCard.key)
    : [];

  const closeInspectorButton = useRef<HTMLButtonElement>(null);
  const openInspectorFrame = useRef<number | null>(null);
  const showThreadInspector = (key: string, focusByKeyboard: boolean) => {
    setSelectedCardKey(key);
    if (openInspectorFrame.current !== null) cancelAnimationFrame(openInspectorFrame.current);
    openInspectorFrame.current = requestAnimationFrame(() => {
      openInspectorFrame.current = null;
      const close = closeInspectorButton.current;
      if (!close) return;
      if (focusByKeyboard) close.focus({ preventScroll: true });
      const canvas = canvasRef.current;
      const card = threadCardElements.current.get(key);
      if (
        !canvas?.parentElement ||
        !card ||
        getComputedStyle(canvas.parentElement).flexDirection !== "column"
      )
        return;
      const view = canvas.getBoundingClientRect();
      const bounds = card.getBoundingClientRect();
      const offset = (a: number, b: number, min: number, max: number) => {
        if (b - a > max - min) return (min + max - a - b) / 2;
        if (a < min) return min - a;
        return b > max ? max - b : 0;
      };
      const dx = offset(bounds.left, bounds.right, view.left + 2, view.right - 2);
      const dy = offset(bounds.top, bounds.bottom, view.top + 2, view.bottom - 2);
      if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
        setViewport((current) => ({ ...current, x: current.x + dx, y: current.y + dy }));
      }
    });
  };
  const revealFocusedThreadCard = (event: React.FocusEvent<HTMLDivElement>) => {
    const card = event.currentTarget;
    const focused = event.target;
    if (dragStateRef.current || !focused.matches(":focus-visible")) return;
    requestAnimationFrame(() => {
      const canvas = canvasRef.current;
      if (
        !canvas?.contains(card) ||
        focused.ownerDocument.activeElement !== focused ||
        dragStateRef.current
      )
        return;
      const view = canvas.getBoundingClientRect();
      const bounds = card.getBoundingClientRect();
      const scrollX = canvas.scrollLeft;
      const scrollY = canvas.scrollTop;
      const child = focused === card ? null : focused.getBoundingClientRect();
      const minX = view.left + 4;
      const maxX = view.right - 4;
      const minY = view.top + 4;
      const maxY = view.bottom - 4;
      // An oversized card can span the viewport without exposing its focused control.
      // Use the child in unscrolled coordinates so native focus scrolling does not overshoot.
      const x =
        child && bounds.width > maxX - minX
          ? nearestCanvasFocusOffset(child.left + scrollX, child.right + scrollX, minX, maxX)
          : nearestCanvasFocusOffset(bounds.left, bounds.right, minX, maxX) - scrollX;
      const y =
        child && bounds.height > maxY - minY
          ? nearestCanvasFocusOffset(child.top + scrollY, child.bottom + scrollY, minY, maxY)
          : nearestCanvasFocusOffset(bounds.top, bounds.bottom, minY, maxY) - scrollY;
      if (canvas.scrollLeft) canvas.scrollLeft = 0;
      if (canvas.scrollTop) canvas.scrollTop = 0;
      if (Math.abs(x) > 0.5 || Math.abs(y) > 0.5) {
        setViewport((current) => ({ ...current, x: current.x + x, y: current.y + y }));
      }
    });
  };
  const closeThreadInspector = () => {
    const returnKey = selectedCardKey;
    setSelectedCardKey(null);
    if (!returnKey) return;
    requestAnimationFrame(() => {
      const origin = threadCardElements.current.get(returnKey) ?? searchInputRef.current;
      origin?.focus({ preventScroll: true });
    });
  };
  const isSearching = searchQuery.trim().length > 0;
  const clearSearch = () => {
    setSearchQuery("");
    searchInputRef.current?.focus();
  };
  const zoomFromCenter = (delta: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const x = canvas.clientWidth / 2;
    const y = canvas.clientHeight / 2;
    setViewport((view) => zoomAt(view, view.scale + delta, x, y));
  };

  const toggleProject = (key: string) => {
    if (isSearching) return;
    const frame = graph.frames.find((item) => item.key === key);
    if (!frame) return;
    if (
      !frame.collapsed &&
      selectedCard?.environmentId === frame.environmentId &&
      selectedCard.projectId === frame.projectId
    ) {
      setSelectedCardKey(null);
    }
    setCollapsedProjects((prev) => {
      const next = new Set(prev);
      if (prev.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const collapseAllProjectsRef = useRef<HTMLButtonElement>(null);
  const expandAllProjectsRef = useRef<HTMLButtonElement>(null);

  const focusOppositeBulkAction = (
    event: React.MouseEvent<HTMLButtonElement>,
    next: HTMLButtonElement | null,
  ) => {
    const source = event.currentTarget;
    if (event.detail !== 0 || document.activeElement !== source) return;
    // Both controls stay mounted; wait for the new disabled states before moving focus.
    requestAnimationFrame(() => {
      const active = document.activeElement;
      if (
        source.disabled &&
        next?.isConnected &&
        !next.disabled &&
        (active === source || active === document.body)
      ) {
        next.focus();
      }
    });
  };

  const collapseAllProjects = (event: React.MouseEvent<HTMLButtonElement>) => {
    setCollapsedProjects((prev) => new Set([...prev, ...graph.frames.map((frame) => frame.key)]));
    setSelectedCardKey(null);
    focusOppositeBulkAction(event, expandAllProjectsRef.current);
  };

  const expandAllProjects = (event: React.MouseEvent<HTMLButtonElement>) => {
    setCollapsedProjects((prev) => {
      const next = new Set(prev);
      for (const frame of graph.frames) next.delete(frame.key);
      return next;
    });
    focusOppositeBulkAction(event, collapseAllProjectsRef.current);
  };

  const fitCanvas = () => {
    const el = canvasRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const pad = Math.min(48, rect.width * 0.08, rect.height * 0.08);
    const scaleX = (rect.width - pad * 2) / Math.max(1, graph.bounds.width);
    const scaleY = (rect.height - pad * 2) / Math.max(1, graph.bounds.height);
    const nextScale = clampScale(Math.min(1, scaleX, scaleY));
    const offsetX = Math.round(
      (rect.width - graph.bounds.width * nextScale) / 2 - graph.bounds.left * nextScale,
    );
    const offsetY = Math.round(
      Math.max(24, (rect.height - graph.bounds.height * nextScale) / 2) -
        graph.bounds.top * nextScale,
    );
    setViewport({ x: offsetX, y: offsetY, scale: nextScale });
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- subscribes to window keyboard shortcuts for canvas search, zoom, fit, and Escape
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.isComposing || event.keyCode === 229) return;
      const target = event.target as HTMLElement | null;
      const isEditable =
        target !== null &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      // The project selector and its portal handle their own keyboard navigation and Escape.
      if (
        event.defaultPrevented ||
        target?.closest("[data-fleet-project-picker], [data-fleet-project-option]")
      ) {
        return;
      }
      if (event.key === "Escape") {
        if (isEditable) {
          target.blur();
        } else if (target?.closest("[data-fleet-thread-inspector]")) {
          closeThreadInspector();
        } else {
          setSelectedCardKey(null);
        }
        return;
      }
      if (isEditable || event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "/") {
        event.preventDefault();
        searchInputRef.current?.focus();
      } else if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        zoomFromCenter(0.12);
      } else if (event.key === "-") {
        event.preventDefault();
        zoomFromCenter(-0.12);
      } else if (event.key === "0") {
        event.preventDefault();
        setViewport({ x: 24, y: 24, scale: 1 });
      } else if (event.key === "f" || event.key === "F") {
        event.preventDefault();
        fitCanvas();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  const openThread = (environmentId: EnvironmentId, threadId: ThreadId) => {
    void navigate({
      to: "/$environmentId/$threadId",
      params: { environmentId, threadId },
    });
  };

  const togglePin = (key: string) => {
    updatePrefs((prev) => {
      const exists = prev.pinnedKeys.includes(key);
      return {
        ...prev,
        pinnedKeys: exists ? prev.pinnedKeys.filter((k) => k !== key) : [...prev.pinnedKeys, key],
      };
    });
  };

  const resetPositions = () => {
    updatePrefs((prev) => ({ ...prev, positions: {} }));
    setViewport({ x: 24, y: 24, scale: 1 });
  };

  const handleRefreshResources = () => {
    for (const environmentId of connectedEnvIds) {
      registry.refresh(serverEnvironment.hostResources({ environmentId, input: {} }));
    }
  };

  const handleCanvasPointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest("[data-fleet-interactive='true']")) return;
    dragStateRef.current = {
      mode: "pan",
      startX: event.clientX,
      startY: event.clientY,
      origX: viewport.x,
      origY: viewport.y,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handleNodePointerDown = (
    event: React.PointerEvent<HTMLDivElement>,
    key: string,
    x: number,
    y: number,
  ) => {
    if (event.button !== 0) return;
    const target = event.target as HTMLElement;
    if (target.closest("button")) return;
    event.stopPropagation();
    dragStateRef.current = {
      mode: "node",
      key,
      startX: event.clientX,
      startY: event.clientY,
      origX: x,
      origY: y,
      moved: false,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (drag.mode === "pan") {
      setViewport((v) => ({ ...v, x: drag.origX + dx, y: drag.origY + dy }));
      return;
    }
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) {
      drag.moved = true;
    }
    if (!drag.moved) return;
    const nextX = Math.round(drag.origX + dx / viewport.scale);
    const nextY = Math.round(drag.origY + dy / viewport.scale);
    updatePrefs((prev) => ({
      ...prev,
      positions: {
        ...prev.positions,
        [drag.key]: { x: nextX, y: nextY },
      },
    }));
  };

  const handlePointerUp = () => {
    dragStateRef.current = null;
  };

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if (event.ctrlKey || event.metaKey) {
      event.preventDefault();
      const factor = event.deltaY < 0 ? 1.08 : 0.92;
      const rect = event.currentTarget.getBoundingClientRect();
      const x = event.clientX - rect.left;
      const y = event.clientY - rect.top;
      setViewport((v) => zoomAt(v, v.scale * factor, x, y));
    } else {
      setViewport((v) => ({
        ...v,
        x: v.x - event.deltaX,
        y: v.y - event.deltaY,
      }));
    }
  };

  const statusLabel = (status: FleetNodeStatus): string => {
    switch (status) {
      case "approval":
        return gt`Approval`;
      case "input":
        return gt`Input`;
      case "running":
        return gt`Running`;
      case "failed":
        return gt`Failed`;
      case "done":
        return gt`Done`;
    }
  };

  const rangeOptions: ReadonlyArray<{ readonly value: FleetTimeRange; readonly label: string }> = [
    { value: "live", label: gt`Live` },
    { value: "24h", label: gt`24h` },
    { value: "7d", label: gt`7d` },
  ];

  const hasCustomPositions = Object.keys(prefs.positions).length > 0;

  return (
    <div
      data-fleet-topology-surface=""
      className="ade-workspace-canvas relative flex h-full min-h-0 flex-1 flex-col overflow-hidden bg-background"
    >
      {/* Top Floating Toolbar */}
      <header
        data-glass-host={!embedded && webglGlassActive ? "" : undefined}
        className={cn(
          "relative z-20 flex shrink-0 flex-wrap items-center justify-between gap-2.5 border-b border-border/70 px-5 py-2.5",
          embedded ? "bg-muted/30" : "ade-page-header ade-glass-bar py-3",
        )}
      >
        {!embedded ? <T3GlassToolbarLayer /> : null}
        <div className="relative z-10 flex items-center gap-2.5">
          {!embedded ? (
            <div className="flex size-8 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <NetworkIcon className="size-4" />
            </div>
          ) : null}
          <div>
            <div className="flex items-center gap-2">
              {!embedded ? (
                <h1 className="text-sm font-semibold tracking-tight text-foreground">
                  {gt`Fleet Canvas`}
                </h1>
              ) : null}
              <span className="rounded-full bg-muted px-2 py-0.5 text-2xs font-medium text-muted-foreground tabular-nums">
                {gt`${graph.summary.onlineHosts}/${graph.summary.totalHosts} hosts · ${graph.summary.runningCount} running`}
              </span>
              {graph.summary.attentionCount > 0 ? (
                <span className="rounded-full bg-destructive/15 px-2 py-0.5 text-2xs font-medium text-destructive tabular-nums">
                  {gt`${graph.summary.attentionCount} needs you`}
                </span>
              ) : null}
            </div>
            {!embedded ? (
              <p className="text-2xs text-muted-foreground">
                {gt`Multi-host agent topology, lineage edges, and real host telemetry.`}
              </p>
            ) : null}
          </div>
        </div>

        <div className="relative z-10 flex flex-wrap items-center gap-2">
          {/* Time Range Switcher */}
          <div
            role="radiogroup"
            aria-label={gt`Time range`}
            data-glass-host={webglGlassActive ? "" : undefined}
            className="relative isolate inline-flex items-center rounded-lg border border-border/70 bg-muted/50 p-0.5"
          >
            <T3GlassLens value={prefs.range} />
            {rangeOptions.map((option) => (
              <button
                key={option.value}
                type="button"
                role="radio"
                aria-checked={prefs.range === option.value}
                onClick={() => updatePrefs((prev) => ({ ...prev, range: option.value }))}
                className={cn(
                  "relative rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                  prefs.range === option.value
                    ? webglGlassActive
                      ? "text-foreground"
                      : "bg-background text-foreground shadow-2xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {option.label}
              </button>
            ))}
          </div>

          {/* Environment Filter */}
          {environments.length > 1 ? (
            <select
              data-fleet-host-filter=""
              aria-label={gt`Filter by host`}
              value={prefs.environmentFilter}
              onChange={(event) =>
                updatePrefs((prev) => ({
                  ...prev,
                  environmentFilter: event.target.value as EnvironmentId | "all",
                }))
              }
              className="h-8 rounded-lg border border-border/70 bg-background px-2.5 text-xs text-foreground outline-none focus:border-primary"
            >
              <option value="all">{gt`All hosts`}</option>
              {environments.map((env) => (
                <option key={env.environmentId} value={env.environmentId}>
                  {env.label}
                </option>
              ))}
            </select>
          ) : null}

          {/* Project Grouping Toggle */}
          <Button
            size="sm"
            variant={prefs.groupByProject ? "default" : "outline"}
            onClick={() =>
              updatePrefs((prev) => ({ ...prev, groupByProject: !prev.groupByProject }))
            }
          >
            <FolderKanbanIcon className="size-3.5" />
            {gt`Projects`}
          </Button>

          {/* Search */}
          <div className="relative flex items-center">
            <SearchIcon className="pointer-events-none absolute left-2.5 size-3.5 text-muted-foreground" />
            <input
              ref={searchInputRef}
              data-fleet-search=""
              type="text"
              value={searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
              placeholder={gt`Search agents (/)`}
              className="h-8 w-36 rounded-lg border border-border/70 bg-background pr-7 pl-8 text-xs text-foreground outline-none placeholder:text-muted-foreground focus:border-primary sm:w-44"
            />
            {searchQuery ? (
              <button
                type="button"
                aria-label={gt`Clear search`}
                onClick={clearSearch}
                className="absolute right-2 text-muted-foreground hover:text-foreground"
              >
                <XIcon className="size-3.5" />
              </button>
            ) : null}
          </div>

          {/* Zoom & Layout Controls */}
          <span id={zoomStatusId} role="status" aria-atomic="true" className="sr-only">
            {Math.round(viewport.scale * 100)}%
          </span>
          <div className="inline-flex items-center rounded-lg border border-border/70 bg-background/80 p-0.5">
            <button
              type="button"
              aria-label={gt`Zoom out`}
              onClick={() => zoomFromCenter(-0.12)}
              className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <MinusIcon className="size-3.5" />
            </button>
            <button
              type="button"
              aria-label={gt`Reset zoom`}
              aria-describedby={zoomStatusId}
              onClick={() => setViewport({ x: 24, y: 24, scale: 1 })}
              className="px-1.5 text-2xs font-medium text-muted-foreground tabular-nums hover:text-foreground"
            >
              {Math.round(viewport.scale * 100)}%
            </button>
            <button
              type="button"
              aria-label={gt`Zoom in`}
              onClick={() => zoomFromCenter(0.12)}
              className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <PlusIcon className="size-3.5" />
            </button>
            <button
              type="button"
              aria-label={gt`Fit to canvas (F)`}
              onClick={fitCanvas}
              className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
            >
              <Maximize2Icon className="size-3.5" />
            </button>
          </div>

          {hasCustomPositions ? (
            <Button
              size="sm"
              variant="outline"
              aria-label={gt`Reset card positions`}
              onClick={resetPositions}
            >
              <RotateCcwIcon className="size-3.5" />
              {gt`Reset`}
            </Button>
          ) : null}

          <Button
            size="icon-sm"
            variant="ghost"
            onClick={handleRefreshResources}
            aria-label={gt`Refresh host telemetry`}
          >
            <RefreshCwIcon className="size-3.5" />
          </Button>
        </div>
      </header>

      {/* Project focus and disclosure controls */}
      {graph.frames.length > 0 ||
      graph.projects.length > 1 ||
      (isSearching && graph.projects.length > 0) ? (
        <div
          data-surface-subheader=""
          className="relative z-10 flex shrink-0 flex-wrap items-center gap-1.5 border-b border-border/50 bg-background/80 px-3 py-1.5 sm:px-5"
        >
          {graph.frames.length > 0 ? (
            <div className="flex shrink-0 items-center gap-1">
              <Button
                size="sm"
                variant="ghost"
                ref={collapseAllProjectsRef}
                onClick={collapseAllProjects}
                disabled={isSearching || graph.frames.every((frame) => frame.collapsed)}
              >
                <ChevronRightIcon className="size-3.5" />
                {gt`Collapse all`}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                ref={expandAllProjectsRef}
                onClick={expandAllProjects}
                disabled={isSearching || graph.frames.every((frame) => !frame.collapsed)}
              >
                <ChevronDownIcon className="size-3.5" />
                {gt`Expand all`}
              </Button>
            </div>
          ) : null}
          <span id={projectScopeId} className="sr-only">
            {projectScope}
          </span>
          <Select<string, true>
            items={projectFilterItems}
            multiple
            value={
              focusedProjects.length
                ? focusedProjects.map((project) => projectOptionValue(project.projectId))
                : [""]
            }
            onValueChange={(values, details) => {
              // Base UI can reconcile its mounted items to an empty list when the host changes.
              // Only a deliberate item activation should update the requested projects.
              if (details.reason !== "item-press") return;
              if (
                (values.includes("") && focusedProjects.length > 0) ||
                (values.length === 0 && focusedProjects.length === 0)
              ) {
                setRequestedProjectIds([]);
                return;
              }
              const available = new Set<string>(graph.projects.map((project) => project.projectId));
              const selected = graph.projects
                .filter((project) => values.includes(projectOptionValue(project.projectId)))
                .map((project) => project.projectId);
              // Host and time filters scope this menu, not the underlying requested selections.
              setRequestedProjectIds((previous) => [
                ...previous.filter((projectId) => !available.has(projectId)),
                ...selected,
              ]);
            }}
          >
            <SelectTrigger
              aria-label={projectsLabel}
              aria-describedby={projectScopeId}
              data-fleet-project-picker=""
              className="w-full min-w-0 sm:w-56"
              size="sm"
            >
              <span className="flex min-w-0 flex-1 items-center gap-2">
                {focusedProjects.length === 1 ? (
                  <span
                    aria-hidden="true"
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: focusedProjects[0]?.color }}
                  />
                ) : null}
                <span className="min-w-0 flex-1 truncate">
                  {focusedProjects.length > 1
                    ? `${projectsLabel} (${focusedProjects.length})`
                    : (focusedProjects[0]?.projectName ?? allProjectsLabel)}
                </span>
                <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">
                  {focusedProjects.length
                    ? focusedProjects.reduce((total, project) => total + project.count, 0)
                    : graph.summary.totalNodes}
                </span>
              </span>
            </SelectTrigger>
            <SelectPopup alignItemWithTrigger={false} className="max-w-[min(22rem,90vw)]">
              <SelectItem
                className="group"
                data-fleet-project-option=""
                value=""
                label={allProjectsLabel}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="flex items-center gap-2">
                    <CheckIcon
                      aria-hidden="true"
                      className="size-3.5 opacity-0 group-data-selected:opacity-100"
                    />
                    {allProjectsLabel}
                  </span>
                  <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">
                    {graph.summary.totalNodes}
                  </span>
                </span>
              </SelectItem>
              {graph.projects.map((project) => (
                <SelectItem
                  key={project.projectId}
                  className="group"
                  data-fleet-project-option=""
                  value={projectOptionValue(project.projectId)}
                  label={project.projectName}
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <CheckIcon
                      aria-hidden="true"
                      className="size-3.5 opacity-0 group-data-selected:opacity-100"
                    />
                    <span
                      aria-hidden="true"
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: project.color }}
                    />
                    <span className="min-w-0 flex-1 truncate">{project.projectName}</span>
                    <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">
                      {project.count}
                    </span>
                  </span>
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
      ) : null}

      {/* Main Interactive Topology Canvas */}
      <div data-fleet-topology-split="" className="relative flex min-h-0 flex-1 overflow-hidden">
        <div
          ref={canvasRef}
          data-fleet-canvas=""
          onPointerDown={handleCanvasPointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onWheel={handleWheel}
          className="relative min-h-0 flex-1 cursor-grab overflow-hidden active:cursor-grabbing select-none"
          style={{
            backgroundImage:
              "radial-gradient(circle, color-mix(in srgb, var(--color-border) 65%, transparent) 1px, transparent 1px)",
            backgroundSize: `${Math.max(14, Math.round(24 * viewport.scale))}px ${Math.max(14, Math.round(24 * viewport.scale))}px`,
            backgroundPosition: `${viewport.x}px ${viewport.y}px`,
          }}
        >
          {/* Transformed World Layer */}
          <div
            data-fleet-viewport=""
            className="pointer-events-none absolute top-0 left-0 origin-top-left transition-none"
            style={{
              transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.scale})`,
            }}
          >
            {/* SVG Connector Lines */}
            <svg
              aria-hidden="true"
              className="pointer-events-none absolute top-0 left-0 overflow-visible"
              width={Math.max(1600, graph.bounds.left + graph.bounds.width + 240)}
              height={Math.max(1200, graph.bounds.top + graph.bounds.height + 240)}
            >
              {graph.edges.map((edge) => (
                <path
                  key={edge.id}
                  d={edge.path}
                  fill="none"
                  stroke={
                    edge.attention
                      ? "var(--color-destructive)"
                      : edge.active
                        ? edge.color
                        : `color-mix(in srgb, ${edge.color} 45%, var(--color-border))`
                  }
                  strokeWidth={edge.active || edge.attention ? 2 : 1.4}
                  strokeDasharray={edge.remote ? "6 4" : undefined}
                  strokeOpacity={edge.active || edge.attention ? 0.9 : 0.65}
                />
              ))}
            </svg>

            {graph.frames.map((frame) => {
              const dimmed = focusedProjectIds.size > 0 && !focusedProjectIds.has(frame.projectId);
              const linked =
                selectedCard?.projectId === frame.projectId &&
                selectedCard.environmentId === frame.environmentId;
              const name = frame.projectName;
              return (
                <div
                  key={frame.key}
                  data-fleet-project={frame.key}
                  className={cn(
                    "pointer-events-none absolute rounded-2xl border border-dashed transition-opacity",
                    dimmed && "opacity-30",
                    linked && "ring-2 ring-primary/45",
                  )}
                  style={{
                    left: frame.x,
                    top: frame.y,
                    width: frame.w,
                    height: frame.h,
                    backgroundColor: `color-mix(in srgb, ${frame.color} 8%, transparent)`,
                    borderColor: `color-mix(in srgb, ${frame.color} 48%, transparent)`,
                  }}
                >
                  <button
                    type="button"
                    data-fleet-interactive="true"
                    aria-expanded={!frame.collapsed}
                    aria-label={frame.collapsed ? gt`Expand ${{ name }}` : gt`Collapse ${{ name }}`}
                    disabled={isSearching}
                    onClick={() => toggleProject(frame.key)}
                    className="pointer-events-auto flex h-7 w-full min-w-0 items-center gap-1.5 rounded-t-2xl px-2.5 text-left text-2xs font-semibold hover:bg-accent/70 focus-visible:outline-2 focus-visible:outline-primary disabled:pointer-events-none"
                  >
                    {frame.collapsed ? (
                      <ChevronRightIcon className="size-3 shrink-0 text-muted-foreground" />
                    ) : (
                      <ChevronDownIcon className="size-3 shrink-0 text-muted-foreground" />
                    )}
                    <span
                      aria-hidden="true"
                      className="size-2 shrink-0 rounded-full"
                      style={{ backgroundColor: frame.color }}
                    />
                    <span className="min-w-0 flex-1 truncate">{frame.projectName}</span>
                    {frame.attentionCount > 0 ? (
                      <AlertCircleIcon className="size-3 shrink-0 text-destructive" />
                    ) : frame.activeCount > 0 ? (
                      <span className="size-2 shrink-0 rounded-full bg-success" />
                    ) : null}
                    <span className="shrink-0 rounded-full bg-background/85 px-1.5 text-3xs tabular-nums">
                      {frame.count}
                    </span>
                  </button>
                </div>
              );
            })}

            {/* Host / Machine Hubs */}
            {graph.hubs.map((hub) => (
              <div
                key={hub.key}
                data-fleet-interactive="true"
                onPointerDown={(event) => handleNodePointerDown(event, hub.key, hub.x, hub.y)}
                className="ade-glass-surface pointer-events-auto absolute flex flex-col justify-between rounded-xl border border-border/80 bg-card/95 px-3 py-2 shadow-sm transition-shadow hover:shadow-md"
                style={{
                  left: hub.x,
                  top: hub.y,
                  width: hub.w,
                  height: hub.h,
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={cn(
                        "size-2 shrink-0 rounded-full",
                        hub.connected ? "bg-success" : "bg-muted-foreground/40",
                      )}
                    />
                    <ServerIcon className="size-3.5 shrink-0 text-muted-foreground" />
                    <span className="truncate text-xs font-semibold text-foreground">
                      {hub.label}
                    </span>
                    {hub.relayManaged ? (
                      <span className="rounded bg-muted px-1.5 py-0.5 text-3xs font-medium text-muted-foreground">
                        {gt`Remote`}
                      </span>
                    ) : null}
                  </div>
                  <span className="shrink-0 text-2xs text-muted-foreground tabular-nums">
                    {gt`${hub.activeCount} active`}
                  </span>
                </div>

                {/* Real Host CPU / RAM Meters (only when snapshot is fresh) */}
                {hub.metrics && hub.metrics.fresh ? (
                  <div className="flex items-center gap-3 pt-1">
                    {hub.metrics.cpuPercent !== null ? (
                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        <CpuIcon className="size-3 shrink-0 text-muted-foreground" />
                        <span className="text-3xs text-muted-foreground">CPU</span>
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                          <div
                            className={cn(
                              "h-full rounded-full transition-all",
                              hub.metrics.cpuPercent >= 85 ? "bg-destructive" : "bg-primary",
                            )}
                            style={{ width: `${hub.metrics.cpuPercent}%` }}
                          />
                        </div>
                        <span className="w-7 text-right text-3xs font-medium text-foreground tabular-nums">
                          {hub.metrics.cpuPercent}%
                        </span>
                      </div>
                    ) : null}
                    {hub.metrics.memoryUsedPercent !== null ? (
                      <div className="flex min-w-0 flex-1 items-center gap-1.5">
                        <span className="text-3xs text-muted-foreground">RAM</span>
                        <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted">
                          <div
                            className={cn(
                              "h-full rounded-full transition-all",
                              hub.metrics.memoryUsedPercent >= 85
                                ? "bg-destructive"
                                : "bg-primary/80",
                            )}
                            style={{ width: `${hub.metrics.memoryUsedPercent}%` }}
                          />
                        </div>
                        <span className="w-7 text-right text-3xs font-medium text-foreground tabular-nums">
                          {hub.metrics.memoryUsedPercent}%
                        </span>
                      </div>
                    ) : null}
                  </div>
                ) : (
                  <div className="flex items-center justify-between pt-1 text-3xs text-muted-foreground">
                    <span>{hub.connected ? gt`Connected · awaiting telemetry` : gt`Offline`}</span>
                    <span className="tabular-nums">{gt`${hub.totalVisibleCount} shown`}</span>
                  </div>
                )}
              </div>
            ))}

            {/* Thread / Agent Cards */}
            {graph.cards.map((card) => {
              const selected = card.key === selectedCardKey;
              const dimmed = focusedProjectIds.size > 0 && !focusedProjectIds.has(card.projectId);
              return (
                <div
                  key={card.key}
                  data-fleet-thread={card.key}
                  data-fleet-interactive="true"
                  ref={(element) => {
                    if (element) threadCardElements.current.set(card.key, element);
                    else threadCardElements.current.delete(card.key);
                  }}
                  role="group"
                  aria-label={card.title || gt`Untitled thread`}
                  tabIndex={0}
                  onFocus={revealFocusedThreadCard}
                  onKeyDown={(event) => {
                    if (
                      event.target !== event.currentTarget ||
                      (event.key !== "Enter" && event.key !== " ")
                    )
                      return;
                    event.preventDefault();
                    showThreadInspector(card.key, true);
                  }}
                  onPointerDown={(event) => handleNodePointerDown(event, card.key, card.x, card.y)}
                  onClick={() => {
                    if (dragStateRef.current?.mode === "node" && dragStateRef.current.moved) return;
                    showThreadInspector(card.key, false);
                  }}
                  className={cn(
                    "pointer-events-auto absolute flex cursor-pointer flex-col justify-between overflow-hidden rounded-xl border bg-card px-2.5 py-2 shadow-xs transition-all hover:shadow-md focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                    dimmed && "opacity-30",
                    selected
                      ? "border-primary ring-2 ring-primary/25"
                      : card.status === "approval"
                        ? "border-destructive/50"
                        : card.status === "running"
                          ? "border-primary/40"
                          : "border-border/80",
                  )}
                  style={{
                    left: card.x,
                    top: card.y,
                    width: card.w,
                    height: card.h,
                  }}
                >
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex min-w-0 items-center gap-1">
                      <span
                        className={cn(
                          "inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-3xs font-medium leading-none",
                          statusBadgeClass(card.status),
                        )}
                      >
                        {card.status === "running" ? (
                          <LoaderCircleIcon className="size-2.5 animate-spin" />
                        ) : card.status === "approval" ? (
                          <HandIcon className="size-2.5" />
                        ) : card.status === "input" ? (
                          <HelpCircleIcon className="size-2.5" />
                        ) : card.status === "failed" ? (
                          <AlertCircleIcon className="size-2.5" />
                        ) : null}
                        {statusLabel(card.status)}
                      </span>
                      {card.parentIsRemote ? (
                        <span className="rounded bg-muted px-1 py-0.5 text-3xs leading-none text-muted-foreground">
                          {gt`Delegated`}
                        </span>
                      ) : card.relationshipToParent === "subagent" ? (
                        <span className="rounded bg-muted px-1 py-0.5 text-3xs leading-none text-muted-foreground">
                          {gt`Subagent`}
                        </span>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-0.5">
                      <button
                        type="button"
                        aria-label={card.isPinned ? gt`Unpin from canvas` : gt`Pin to canvas`}
                        onClick={(event) => {
                          event.stopPropagation();
                          togglePin(card.key);
                        }}
                        className={cn(
                          "flex size-5 items-center justify-center rounded-md transition-colors hover:bg-accent",
                          card.isPinned ? "text-primary" : "text-muted-foreground",
                        )}
                      >
                        {card.isPinned ? (
                          <PinOffIcon className="size-3" />
                        ) : (
                          <PinIcon className="size-3" />
                        )}
                      </button>
                      <button
                        type="button"
                        aria-label={gt`Open thread`}
                        onClick={(event) => {
                          event.stopPropagation();
                          openThread(card.environmentId, card.threadId);
                        }}
                        className="flex size-5 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
                      >
                        <ArrowUpRightIcon className="size-3" />
                      </button>
                    </div>
                  </div>

                  <p className="truncate text-xs font-medium leading-tight text-foreground">
                    {card.title || gt`Untitled thread`}
                  </p>

                  <div className="flex items-center justify-between gap-1.5 text-3xs text-muted-foreground">
                    <div className="flex min-w-0 items-center gap-1">
                      <span
                        aria-hidden="true"
                        className="size-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: card.projectColor }}
                      />
                      <span className="truncate font-medium">{card.projectName}</span>
                      {card.modelName ? (
                        <span className="truncate opacity-70">· {card.modelName}</span>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-1 tabular-nums">
                      {card.runningSubagentCount > 0 ? (
                        <span className="text-primary">+{card.runningSubagentCount}</span>
                      ) : null}
                      <span>{formatRelativeTime(card.updatedAt, nowMs)}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Empty State Overlay */}
          {graph.cards.length === 0 && graph.frames.length === 0 ? (
            <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-6">
              <div className="pointer-events-auto flex max-w-md flex-col items-center gap-3 rounded-2xl border border-border/70 bg-card/90 p-6 text-center shadow-sm">
                <div className="flex size-10 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                  <NetworkIcon className="size-5" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-sm font-semibold text-foreground">
                    {isSearching
                      ? gt`No matching agents on canvas`
                      : prefs.range === "live"
                        ? gt`No live agents running right now`
                        : gt`No recent agents in this time window`}
                  </h2>
                  <p className="text-xs text-muted-foreground">
                    {isSearching
                      ? gt`Try clearing your search filter or switching to a wider time window.`
                      : gt`Switch to 24h or 7d to inspect recent topology, or pin threads from the shelf below.`}
                  </p>
                </div>
                <div
                  data-fleet-interactive="true"
                  className="flex flex-wrap items-center justify-center gap-2"
                >
                  {isSearching ? (
                    <Button size="sm" variant="outline" onClick={clearSearch}>
                      {gt`Clear search`}
                    </Button>
                  ) : null}
                  {prefs.range === "live" ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => updatePrefs((prev) => ({ ...prev, range: "24h" }))}
                    >
                      {gt`Show 24h`}
                    </Button>
                  ) : null}
                  {graph.shelfThreads.length > 0 ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={(event) => {
                        setShelfOpen(true);
                        if (event.detail === 0) {
                          requestAnimationFrame(() =>
                            shelfToggleRef.current?.focus({ preventScroll: true }),
                          );
                        }
                      }}
                    >
                      {gt`Open shelf (${graph.shelfThreads.length})`}
                    </Button>
                  ) : null}
                </div>
              </div>
            </div>
          ) : null}
        </div>

        {/* Right Quick-Peek Inspector Drawer */}
        {selectedCard ? (
          <aside
            data-fleet-thread-inspector=""
            data-fleet-topology-inspector=""
            data-glass-host={webglGlassActive ? "" : undefined}
            className="ade-glass-surface relative z-10 flex min-h-0 shrink-0 flex-col border-border/70 bg-card/95"
          >
            <T3GlassPanelLayer tint={0.86} blur={6} />
            <div className="relative z-10 flex shrink-0 items-center justify-between gap-2 border-b border-border/70 px-3 py-2">
              <div className="flex min-w-0 flex-1 items-center gap-2">
                <h2 className="min-w-0 truncate text-sm font-semibold leading-snug text-foreground">
                  {selectedCard.title || gt`Untitled thread`}
                </h2>
                <span
                  className={cn(
                    "inline-flex shrink-0 items-center rounded-full border px-2 py-0.5 text-2xs font-medium",
                    statusBadgeClass(selectedCard.status),
                  )}
                >
                  {statusLabel(selectedCard.status)}
                </span>
              </div>
              <button
                type="button"
                ref={closeInspectorButton}
                aria-label={gt`Close inspector`}
                onClick={closeThreadInspector}
                className="flex size-7 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
              >
                <XIcon className="size-4" />
              </button>
            </div>

            {parentCardOfSelected ? (
              <div
                data-fleet-parent-nav=""
                className="relative z-10 flex shrink-0 items-center gap-2 border-b border-border/70 px-3 py-1.5 text-xs"
              >
                <span className="shrink-0 text-2xs text-muted-foreground">{gt`Parent thread`}</span>
                <button
                  type="button"
                  className="min-w-0 truncate rounded text-left font-medium text-primary hover:underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                  onClick={(event) => {
                    showThreadInspector(parentCardOfSelected.key, event.detail === 0);
                  }}
                >
                  {parentCardOfSelected.title || gt`Untitled thread`}
                </button>
              </div>
            ) : null}

            <div className="relative z-10 min-h-0 flex-1 overflow-y-auto">
              <div className="space-y-4 p-4">
                <p className="text-xs text-muted-foreground">{selectedCard.projectName}</p>

                <dl className="space-y-2 rounded-xl border border-border/60 bg-background/60 p-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-muted-foreground">{gt`Host`}</dt>
                    <dd className="truncate font-medium text-foreground">
                      {graph.hubs.find((h) => h.environmentId === selectedCard.environmentId)
                        ?.label ?? selectedCard.environmentId}
                    </dd>
                  </div>
                  {selectedCard.modelName ? (
                    <div className="flex items-center justify-between gap-2">
                      <dt className="text-muted-foreground">{gt`Model`}</dt>
                      <dd className="truncate font-medium text-foreground">
                        {selectedCard.modelName}
                      </dd>
                    </div>
                  ) : null}
                  {selectedCard.branch ? (
                    <div className="flex items-center justify-between gap-2">
                      <dt className="flex items-center gap-1 text-muted-foreground">
                        <GitBranchIcon className="size-3" />
                        {gt`Branch`}
                      </dt>
                      <dd className="truncate font-mono text-2xs text-foreground">
                        {selectedCard.branch}
                      </dd>
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between gap-2">
                    <dt className="text-muted-foreground">{gt`Updated`}</dt>
                    <dd className="text-foreground tabular-nums">
                      {formatRelativeTime(selectedCard.updatedAt, nowMs)}
                    </dd>
                  </div>
                </dl>

                {!parentCardOfSelected && selectedCard.delegatedFromTitle ? (
                  <div className="rounded-xl border border-border/60 bg-muted/40 p-3 text-xs">
                    <div className="text-2xs font-medium text-muted-foreground">{gt`Delegated from`}</div>
                    <div className="mt-1 font-medium text-foreground">
                      {selectedCard.delegatedFromTitle}
                    </div>
                  </div>
                ) : null}

                {(() => {
                  const linked = linkedBoardTasks?.get(selectedCard.key);
                  if (!linked) return null;
                  return (
                    <div className="rounded-xl border border-primary/25 bg-primary/5 p-3 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-2xs font-medium text-primary">
                          {gt`Linked task · ${linked.role}`}
                        </span>
                        {onOpenBoardTask ? (
                          <button
                            type="button"
                            onClick={() => onOpenBoardTask(linked.taskId)}
                            className="text-2xs font-medium text-primary hover:underline"
                          >
                            {gt`View on board`}
                          </button>
                        ) : null}
                      </div>
                      <div className="mt-1 font-medium text-foreground">{linked.title}</div>
                    </div>
                  );
                })()}

                {childCardsOfSelected.length > 0 ? (
                  <div className="space-y-1.5">
                    <div className="text-2xs font-medium text-muted-foreground">
                      {gt`Child agents (${childCardsOfSelected.length})`}
                    </div>
                    <div className="space-y-1.5">
                      {childCardsOfSelected.map((child: FleetCardNode) => (
                        <button
                          key={child.key}
                          type="button"
                          onClick={(event) => {
                            showThreadInspector(child.key, event.detail === 0);
                          }}
                          className="flex w-full items-center justify-between gap-2 rounded-lg border border-border/60 bg-background/60 px-2.5 py-2 text-left text-xs hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                        >
                          <span className="truncate font-medium text-foreground">
                            {child.title}
                          </span>
                          <span className="shrink-0 text-3xs text-muted-foreground">
                            {statusLabel(child.status)}
                          </span>
                        </button>
                      ))}
                    </div>
                  </div>
                ) : null}
              </div>
            </div>

            <div className="relative z-10 flex shrink-0 items-center gap-2 border-t border-border/70 px-3 py-2.5">
              <Button
                size="sm"
                className="flex-1"
                onClick={() => openThread(selectedCard.environmentId, selectedCard.threadId)}
              >
                <ArrowUpRightIcon className="size-3.5" />
                {gt`Open thread`}
              </Button>
              <Button size="sm" variant="outline" onClick={() => togglePin(selectedCard.key)}>
                {selectedCard.isPinned ? (
                  <>
                    <PinOffIcon className="size-3.5" />
                    {gt`Unpin`}
                  </>
                ) : (
                  <>
                    <PinIcon className="size-3.5" />
                    {gt`Pin`}
                  </>
                )}
              </Button>
            </div>
          </aside>
        ) : null}
      </div>

      {/* Bottom Collapsible Unpinned Shelf */}
      <footer
        data-fleet-thread-shelf=""
        data-glass-host={webglGlassActive ? "" : undefined}
        className="relative z-20 shrink-0 border-t border-border/70 bg-card/90"
        onKeyDown={(event) => {
          if (
            !shelfOpen ||
            event.key !== "Escape" ||
            event.defaultPrevented ||
            event.nativeEvent.isComposing
          )
            return;
          event.preventDefault();
          setShelfOpen(false);
          shelfToggleRef.current?.focus({ preventScroll: true });
        }}
      >
        <T3GlassToolbarLayer />
        <button
          ref={shelfToggleRef}
          type="button"
          aria-expanded={shelfOpen}
          aria-controls={shelfId}
          onClick={() => setShelfOpen((open) => !open)}
          className="relative z-10 flex w-full items-center justify-between px-5 py-2 text-xs text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring focus-visible:-outline-offset-2"
        >
          <span className="flex items-center gap-2 font-medium">
            <LayersIcon className="size-3.5" />
            {gt`Off-canvas threads`}
            <span className="rounded-full bg-muted px-1.5 py-0.5 text-3xs tabular-nums">
              {graph.shelfThreads.length}
            </span>
          </span>
          {shelfOpen ? (
            <ChevronDownIcon className="size-4" />
          ) : (
            <ChevronUpIcon className="size-4" />
          )}
        </button>

        <div
          id={shelfId}
          hidden={!shelfOpen}
          className={cn(
            "relative z-10 gap-2 overflow-x-auto border-t border-border/60 px-5 py-2.5",
            shelfOpen ? "flex" : "hidden",
          )}
        >
          {!shelfOpen ? null : graph.shelfThreads.length === 0 ? (
            <span className="text-xs text-muted-foreground">
              {gt`All active threads are already on the canvas.`}
            </span>
          ) : (
            graph.shelfThreads.map((thread) => {
              const key = fleetThreadKey(thread.environmentId, thread.id);
              return (
                <div
                  key={key}
                  className="flex w-60 shrink-0 items-center justify-between gap-2 rounded-xl border border-border/70 bg-background px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-foreground">
                      {thread.title || gt`Untitled thread`}
                    </div>
                    <div className="truncate text-3xs text-muted-foreground">
                      {thread.projectName} · {formatRelativeTime(thread.updatedAt, nowMs)}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      aria-label={gt`Pin to canvas`}
                      onClick={(event) => {
                        // Pinning can remove this shelf row. Keep keyboard focus on the disclosure.
                        if (event.detail === 0)
                          shelfToggleRef.current?.focus({ preventScroll: true });
                        togglePin(key);
                      }}
                      className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                    >
                      <PinIcon className="size-3.5" />
                    </button>
                    <button
                      type="button"
                      aria-label={gt`Open thread`}
                      onClick={() => openThread(thread.environmentId, thread.id)}
                      className="flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-accent hover:text-foreground"
                    >
                      <ArrowUpRightIcon className="size-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </footer>
    </div>
  );
}
