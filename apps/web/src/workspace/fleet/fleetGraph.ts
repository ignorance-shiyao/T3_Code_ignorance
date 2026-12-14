import type { EnvironmentId, HostResourcesSnapshot, ProjectId, ThreadId } from "@t3tools/contracts";

export type FleetTimeRange = "live" | "24h" | "7d";

export type FleetNodeStatus = "approval" | "input" | "running" | "failed" | "done";

export interface FleetEnvironmentInput {
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly connected: boolean;
  readonly relayManaged: boolean;
  readonly resources: HostResourcesSnapshot | null;
  readonly resourcesReceivedAt: number;
}

export interface FleetThreadInput {
  readonly environmentId: EnvironmentId;
  readonly id: ThreadId;
  readonly projectId: ProjectId;
  readonly projectName: string;
  readonly title: string;
  readonly modelName: string | null;
  readonly branch: string | null;
  readonly updatedAt: string;
  readonly archivedAt: string | null;
  readonly deletedAt: string | null;
  readonly settledAt: string | null;
  readonly settledOverride: "settled" | "active" | null;
  readonly snoozedUntil: string | null;
  readonly hasPendingApprovals: boolean;
  readonly hasPendingUserInput: boolean;
  readonly hasActionableProposedPlan: boolean;
  readonly runningSubagentCount: number;
  readonly remoteWorking: boolean;
  readonly latestRunStatus: string | null;
  readonly runtimeStatus: string | null;
  readonly parentThreadId: ThreadId | null;
  readonly relationshipToParent: string | null;
  readonly delegatedFrom: {
    readonly environmentId: EnvironmentId;
    readonly threadId: ThreadId;
    readonly title: string;
  } | null;
}

export interface FleetPoint {
  readonly x: number;
  readonly y: number;
}

export interface FleetBoardPrefs {
  readonly range: FleetTimeRange;
  readonly groupByProject: boolean;
  readonly environmentFilter: EnvironmentId | "all";
  readonly pinnedKeys: ReadonlyArray<string>;
  readonly positions: Readonly<Record<string, FleetPoint>>;
}

export interface FleetHostMetrics {
  readonly cpuPercent: number | null;
  readonly cpuCount: number;
  readonly memoryUsedPercent: number | null;
  readonly memoryUsedGb: number | null;
  readonly memoryTotalGb: number | null;
  readonly fresh: boolean;
}

export interface FleetHubNode {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly label: string;
  readonly connected: boolean;
  readonly relayManaged: boolean;
  readonly activeCount: number;
  readonly attentionCount: number;
  readonly totalVisibleCount: number;
  readonly metrics: FleetHostMetrics | null;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface FleetProjectFrame {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly projectId: ProjectId;
  readonly projectName: string;
  readonly color: string;
  readonly count: number;
  readonly attentionCount: number;
  readonly activeCount: number;
  readonly collapsed: boolean;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface FleetCardNode {
  readonly key: string;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
  readonly projectId: ProjectId;
  readonly projectName: string;
  readonly projectColor: string;
  readonly title: string;
  readonly modelName: string | null;
  readonly branch: string | null;
  readonly updatedAt: string;
  readonly status: FleetNodeStatus;
  readonly isLive: boolean;
  readonly isPinned: boolean;
  readonly runningSubagentCount: number;
  readonly parentKey: string | null;
  readonly parentIsRemote: boolean;
  readonly relationshipToParent: string | null;
  readonly delegatedFromTitle: string | null;
  readonly depth: number;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface FleetEdge {
  readonly id: string;
  readonly fromKey: string;
  readonly toKey: string;
  readonly path: string;
  readonly color: string;
  readonly active: boolean;
  readonly remote: boolean;
  readonly attention: boolean;
}

export interface FleetProjectLegendItem {
  readonly projectId: ProjectId;
  readonly projectName: string;
  readonly color: string;
  readonly count: number;
}

export interface FleetGraphResult {
  readonly hubs: ReadonlyArray<FleetHubNode>;
  readonly frames: ReadonlyArray<FleetProjectFrame>;
  readonly cards: ReadonlyArray<FleetCardNode>;
  readonly edges: ReadonlyArray<FleetEdge>;
  readonly projects: ReadonlyArray<FleetProjectLegendItem>;
  readonly shelfThreads: ReadonlyArray<FleetThreadInput>;
  readonly bounds: {
    readonly left: number;
    readonly top: number;
    readonly width: number;
    readonly height: number;
  };
  readonly summary: {
    readonly totalNodes: number;
    readonly runningCount: number;
    readonly attentionCount: number;
    readonly onlineHosts: number;
    readonly totalHosts: number;
  };
}

export const FLEET_STORAGE_KEY = "t3code:fleet-canvas:v1";
export const HOST_METRICS_STALE_MS = 35_000;

export const HUB_WIDTH = 264;
export const HUB_HEIGHT = 64;
export const CARD_WIDTH = 224;
export const CARD_HEIGHT = 82;
const HOST_COLUMN_GAP = 56;
const CARD_GAP_X = 14;
const CARD_GAP_Y = 12;
const CHILD_INDENT_X = 20;
const FRAME_PAD_X = 12;
const FRAME_HEAD_Y = 28;
const FRAME_PAD_BOTTOM = 12;
const FRAME_GAP_X = 18;
const FRAME_GAP_Y = 18;

const PROJECT_PALETTE = [
  "#3B82F6",
  "#10B981",
  "#8B5CF6",
  "#F59E0B",
  "#EC4899",
  "#06B6D4",
  "#6366F1",
  "#84CC16",
] as const;

export function projectColorForId(projectId: string): string {
  let hash = 2166136261;
  for (let i = 0; i < projectId.length; i += 1) {
    hash ^= projectId.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const index = Math.abs(hash) % PROJECT_PALETTE.length;
  return PROJECT_PALETTE[index] ?? PROJECT_PALETTE[0];
}

const ACTIVE_RUN_STATUSES = new Set(["preparing", "queued", "starting", "running", "waiting"]);
const FAILED_RUN_STATUSES = new Set(["failed", "error", "errored"]);

const DAY_MS = 24 * 60 * 60 * 1000;

export function fleetThreadKey(environmentId: EnvironmentId, threadId: ThreadId): string {
  return `${environmentId}::${threadId}`;
}

export function fleetHubKey(environmentId: EnvironmentId): string {
  return `hub::${environmentId}`;
}

export const DEFAULT_FLEET_PREFS: FleetBoardPrefs = {
  range: "live",
  groupByProject: true,
  environmentFilter: "all",
  pinnedKeys: [],
  positions: {},
};

export function readFleetPrefs(): FleetBoardPrefs {
  if (typeof localStorage === "undefined") return DEFAULT_FLEET_PREFS;
  try {
    const raw = localStorage.getItem(FLEET_STORAGE_KEY);
    if (!raw) return DEFAULT_FLEET_PREFS;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return DEFAULT_FLEET_PREFS;
    }
    const record = parsed as Record<string, unknown>;
    const range: FleetTimeRange =
      record.range === "live" || record.range === "24h" || record.range === "7d"
        ? record.range
        : "live";
    const groupByProject =
      typeof record.groupByProject === "boolean" ? record.groupByProject : true;
    const environmentFilter =
      typeof record.environmentFilter === "string" && record.environmentFilter.length > 0
        ? (record.environmentFilter as EnvironmentId | "all")
        : "all";
    const pinnedKeys = Array.isArray(record.pinnedKeys)
      ? record.pinnedKeys.filter((item): item is string => typeof item === "string")
      : [];
    const positions: Record<string, FleetPoint> = {};
    if (
      record.positions &&
      typeof record.positions === "object" &&
      !Array.isArray(record.positions)
    ) {
      for (const [k, v] of Object.entries(record.positions as Record<string, unknown>)) {
        if (
          v &&
          typeof v === "object" &&
          typeof (v as { x?: unknown }).x === "number" &&
          typeof (v as { y?: unknown }).y === "number" &&
          Number.isFinite((v as { x: number }).x) &&
          Number.isFinite((v as { y: number }).y)
        ) {
          positions[k] = {
            x: (v as { x: number }).x,
            y: (v as { y: number }).y,
          };
        }
      }
    }
    return { range, groupByProject, environmentFilter, pinnedKeys, positions };
  } catch {
    return DEFAULT_FLEET_PREFS;
  }
}

export function writeFleetPrefs(prefs: FleetBoardPrefs): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(FLEET_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors.
  }
}

export function deriveHostMetrics(
  resources: HostResourcesSnapshot | null,
  receivedAt: number,
  nowMs: number,
): FleetHostMetrics | null {
  if (!resources) return null;
  const sampleTs = Math.max(resources.sampledAt, receivedAt);
  const fresh = sampleTs > 0 && nowMs - sampleTs <= HOST_METRICS_STALE_MS;
  const cpuPercent =
    resources.cpuUtilization !== null && Number.isFinite(resources.cpuUtilization)
      ? Math.max(0, Math.min(100, Math.round(resources.cpuUtilization * 100)))
      : null;
  const totalBytes = resources.totalMemoryBytes;
  const availBytes = resources.availableMemoryBytes;
  let memoryUsedPercent: number | null = null;
  let memoryUsedGb: number | null = null;
  let memoryTotalGb: number | null = null;
  if (totalBytes > 0) {
    const usedBytes = Math.max(0, totalBytes - availBytes);
    memoryUsedPercent = Math.max(0, Math.min(100, Math.round((usedBytes / totalBytes) * 100)));
    const gb = 1024 * 1024 * 1024;
    memoryUsedGb = Math.round((usedBytes / gb) * 10) / 10;
    memoryTotalGb = Math.round((totalBytes / gb) * 10) / 10;
  }
  return {
    cpuPercent,
    cpuCount: resources.cpuCount,
    memoryUsedPercent,
    memoryUsedGb,
    memoryTotalGb,
    fresh,
  };
}

export function classifyThreadStatus(thread: FleetThreadInput): FleetNodeStatus {
  if (thread.hasPendingApprovals) return "approval";
  if (thread.hasPendingUserInput || thread.hasActionableProposedPlan) return "input";
  if (
    thread.remoteWorking ||
    thread.runningSubagentCount > 0 ||
    (thread.runtimeStatus !== null && ACTIVE_RUN_STATUSES.has(thread.runtimeStatus)) ||
    (thread.latestRunStatus !== null && ACTIVE_RUN_STATUSES.has(thread.latestRunStatus))
  ) {
    return "running";
  }
  if (
    (thread.latestRunStatus !== null && FAILED_RUN_STATUSES.has(thread.latestRunStatus)) ||
    (thread.runtimeStatus !== null && FAILED_RUN_STATUSES.has(thread.runtimeStatus))
  ) {
    return "failed";
  }
  return "done";
}

export function isThreadLiveForFleet(thread: FleetThreadInput): boolean {
  const status = classifyThreadStatus(thread);
  return status === "approval" || status === "input" || status === "running";
}

function isThreadSettledOrSnoozed(thread: FleetThreadInput, nowMs: number): boolean {
  if (thread.settledOverride === "settled") return true;
  if (thread.settledOverride !== "active" && thread.settledAt !== null) return true;
  if (thread.snoozedUntil !== null) {
    const until = Date.parse(thread.snoozedUntil);
    if (Number.isFinite(until) && until > nowMs) return true;
  }
  return false;
}

function resolveParentRef(
  thread: FleetThreadInput,
): { readonly key: string; readonly remote: boolean } | null {
  if (thread.delegatedFrom) {
    return {
      key: fleetThreadKey(thread.delegatedFrom.environmentId, thread.delegatedFrom.threadId),
      remote: thread.delegatedFrom.environmentId !== thread.environmentId,
    };
  }
  if (thread.parentThreadId) {
    return {
      key: fleetThreadKey(thread.environmentId, thread.parentThreadId),
      remote: false,
    };
  }
  return null;
}

function buildConnectorPath(
  from: { readonly x: number; readonly y: number; readonly w: number; readonly h: number },
  to: { readonly x: number; readonly y: number; readonly w: number; readonly h: number },
): string {
  const ax = from.x + from.w / 2;
  const ay = from.y + from.h / 2;
  const bx = to.x + to.w / 2;
  const by = to.y + to.h / 2;
  const verticalGap = Math.abs(ay - by) >= (from.h + to.h) / 2 - 8;
  if (verticalGap) {
    const dy = by >= ay ? 1 : -1;
    const startY = ay + (dy * from.h) / 2;
    const endY = by - (dy * to.h) / 2;
    const midY = (startY + endY) / 2;
    return `M ${ax} ${startY} C ${ax} ${midY}, ${bx} ${midY}, ${bx} ${endY}`;
  }
  const dx = bx >= ax ? 1 : -1;
  const startX = ax + (dx * from.w) / 2;
  const endX = bx - (dx * to.w) / 2;
  const midX = (startX + endX) / 2;
  return `M ${startX} ${ay} C ${midX} ${ay}, ${midX} ${by}, ${endX} ${by}`;
}

function buildProjectConnector(hub: FleetHubNode, frame: FleetProjectFrame): string {
  const fromX = hub.x + hub.w / 2;
  const fromY = hub.y + hub.h;
  if (frame.y <= fromY + 28) return buildConnectorPath(hub, { ...frame, h: FRAME_HEAD_Y });
  const channelX = frame.x - FRAME_GAP_X / 2;
  const channelY = fromY + 12;
  const headerY = frame.y + FRAME_HEAD_Y / 2;
  return `M ${fromX} ${fromY} V ${channelY} H ${channelX} V ${headerY} H ${frame.x}`;
}

function statusSortRank(status: FleetNodeStatus): number {
  switch (status) {
    case "approval":
      return 0;
    case "input":
      return 1;
    case "running":
      return 2;
    case "failed":
      return 3;
    case "done":
      return 4;
  }
}

export function buildFleetGraph(input: {
  readonly environments: ReadonlyArray<FleetEnvironmentInput>;
  readonly threads: ReadonlyArray<FleetThreadInput>;
  readonly range: FleetTimeRange;
  readonly groupByProject: boolean;
  readonly environmentFilter: EnvironmentId | "all";
  readonly searchQuery: string;
  readonly pinnedKeys: ReadonlySet<string>;
  readonly customPositions: Readonly<Record<string, FleetPoint>>;
  readonly nowMs: number;
  readonly viewportWidth?: number;
  readonly collapsedProjectKeys?: ReadonlySet<string>;
}): FleetGraphResult {
  const {
    environments,
    threads,
    range,
    groupByProject,
    environmentFilter,
    searchQuery,
    pinnedKeys,
    customPositions,
    nowMs,
    viewportWidth = 960,
    collapsedProjectKeys = new Set<string>(),
  } = input;

  const activeThreads = threads.filter((t) => t.archivedAt === null && t.deletedAt === null);
  const allByKey = new Map<string, FleetThreadInput>();
  for (const thread of activeThreads) {
    allByKey.set(fleetThreadKey(thread.environmentId, thread.id), thread);
  }

  const cutoffMs = range === "24h" ? nowMs - DAY_MS : range === "7d" ? nowMs - 7 * DAY_MS : 0;

  const envScoped = activeThreads.filter(
    (t) => environmentFilter === "all" || t.environmentId === environmentFilter,
  );

  // Determine which threads belong on the canvas for the active time window.
  const includedKeys = new Set<string>();
  const shelfThreads: FleetThreadInput[] = [];

  for (const thread of envScoped) {
    const key = fleetThreadKey(thread.environmentId, thread.id);
    const pinned = pinnedKeys.has(key);
    const live = isThreadLiveForFleet(thread);
    const settled = isThreadSettledOrSnoozed(thread, nowMs);
    const updatedMs = Date.parse(thread.updatedAt);

    let onCanvas = false;
    if (pinned) {
      onCanvas = true;
    } else if (range === "live") {
      onCanvas = live && !settled;
    } else {
      onCanvas = !settled && (live || (Number.isFinite(updatedMs) && updatedMs >= cutoffMs));
    }

    if (onCanvas) {
      includedKeys.add(key);
    } else if (!settled) {
      shelfThreads.push(thread);
    }
  }

  // Pull in direct parents of visible children so lineage remains intact.
  const initialKeys = [...includedKeys];
  for (const key of initialKeys) {
    let cursor = allByKey.get(key);
    let guard = 0;
    while (cursor && guard < 8) {
      guard += 1;
      const parentRef = resolveParentRef(cursor);
      if (!parentRef) break;
      const parent = allByKey.get(parentRef.key);
      if (!parent) break;
      if (environmentFilter !== "all" && parent.environmentId !== environmentFilter) break;
      includedKeys.add(parentRef.key);
      cursor = parent;
    }
  }

  // Search filter that preserves ancestors of matching nodes.
  const normalizedQuery = searchQuery.trim().toLowerCase();
  let visibleKeys = includedKeys;
  if (normalizedQuery.length > 0) {
    const matched = new Set<string>();
    for (const key of includedKeys) {
      const thread = allByKey.get(key);
      if (!thread) continue;
      const haystack =
        `${thread.title} ${thread.projectName} ${thread.modelName ?? ""} ${thread.branch ?? ""}`.toLowerCase();
      if (haystack.includes(normalizedQuery)) {
        matched.add(key);
        let cursor: FleetThreadInput | undefined = thread;
        let guard = 0;
        while (cursor && guard < 8) {
          guard += 1;
          const parentRef = resolveParentRef(cursor);
          if (!parentRef || !includedKeys.has(parentRef.key)) break;
          matched.add(parentRef.key);
          cursor = allByKey.get(parentRef.key);
        }
      }
    }
    visibleKeys = matched;
  }

  const visibleEnvs = environments.filter(
    (env) => environmentFilter === "all" || env.environmentId === environmentFilter,
  );

  // Ensure every environment that owns a visible thread has a hub column.
  const envMap = new Map<EnvironmentId, FleetEnvironmentInput>();
  for (const env of visibleEnvs) {
    envMap.set(env.environmentId, env);
  }
  for (const key of visibleKeys) {
    const thread = allByKey.get(key);
    if (thread && !envMap.has(thread.environmentId)) {
      envMap.set(thread.environmentId, {
        environmentId: thread.environmentId,
        label: thread.environmentId,
        connected: false,
        relayManaged: false,
        resources: null,
        resourcesReceivedAt: 0,
      });
    }
  }

  // Build parent -> children map within visible nodes.
  const childrenByParent = new Map<string, FleetThreadInput[]>();
  const sameEnvParent = new Map<string, string>();
  for (const key of visibleKeys) {
    const thread = allByKey.get(key);
    if (!thread) continue;
    const parentRef = resolveParentRef(thread);
    if (parentRef && visibleKeys.has(parentRef.key)) {
      const parentThread = allByKey.get(parentRef.key);
      if (
        parentThread &&
        parentThread.environmentId === thread.environmentId &&
        (!groupByProject || parentThread.projectId === thread.projectId)
      ) {
        sameEnvParent.set(key, parentRef.key);
        const list = childrenByParent.get(parentRef.key) ?? [];
        list.push(thread);
        childrenByParent.set(parentRef.key, list);
      }
    }
  }

  const sortThreads = (list: FleetThreadInput[]) =>
    list.toSorted((a, b) => {
      const rankDiff =
        statusSortRank(classifyThreadStatus(a)) - statusSortRank(classifyThreadStatus(b));
      if (rankDiff !== 0) return rankDiff;
      return b.updatedAt.localeCompare(a.updatedAt);
    });

  const hubs: FleetHubNode[] = [];
  const frames: FleetProjectFrame[] = [];
  const cards: FleetCardNode[] = [];
  const cardByKey = new Map<string, FleetCardNode>();
  const hubByEnv = new Map<EnvironmentId, FleetHubNode>();
  const frameByThread = new Map<string, FleetProjectFrame>();
  const frameSlotWidth = CARD_WIDTH + FRAME_PAD_X * 2 + CHILD_INDENT_X * 2;
  const widthPerHost = (Math.max(1, viewportWidth) - 56) / Math.min(2, Math.max(1, envMap.size));
  const frameSlots = Math.max(
    1,
    Math.floor((widthPerHost + FRAME_GAP_X) / (frameSlotWidth + FRAME_GAP_X)),
  );
  let runningCount = 0;
  let attentionTotal = 0;

  let colX = 32;
  const hubY = 24;
  const projectLegendMap = new Map<ProjectId, { name: string; color: string; count: number }>();
  // Keep project options scoped to the time window and environment even when search hides their cards.
  for (const key of includedKeys) {
    const thread = allByKey.get(key);
    if (!thread) continue;
    const visibleCount = visibleKeys.has(key) ? 1 : 0;
    const existing = projectLegendMap.get(thread.projectId);
    if (existing) {
      existing.count += visibleCount;
    } else {
      projectLegendMap.set(thread.projectId, {
        name: thread.projectName,
        color: projectColorForId(thread.projectId),
        count: visibleCount,
      });
    }
  }

  for (const env of envMap.values()) {
    const envThreads: FleetThreadInput[] = [];
    for (const key of visibleKeys) {
      const thread = allByKey.get(key);
      if (thread && thread.environmentId === env.environmentId) {
        envThreads.push(thread);
      }
    }

    let activeCount = 0;
    let attentionCount = 0;
    for (const thread of envThreads) {
      const st = classifyThreadStatus(thread);
      if (st === "running") activeCount += 1;
      if (st === "approval" || st === "input") attentionCount += 1;
    }

    runningCount += activeCount;
    attentionTotal += attentionCount;

    const roots = sortThreads(
      envThreads.filter(
        (thread) => !sameEnvParent.has(fleetThreadKey(thread.environmentId, thread.id)),
      ),
    );

    const flattenSubtree = (
      thread: FleetThreadInput,
      depth: number,
    ): Array<{ readonly thread: FleetThreadInput; readonly depth: number }> => {
      const key = fleetThreadKey(thread.environmentId, thread.id);
      const out: Array<{ readonly thread: FleetThreadInput; readonly depth: number }> = [
        { thread, depth },
      ];
      const children = sortThreads(childrenByParent.get(key) ?? []);
      for (const child of children) {
        out.push(...flattenSubtree(child, depth + 1));
      }
      return out;
    };

    const makeCard = (
      thread: FleetThreadInput,
      depth: number,
      defaultX: number,
      defaultY: number,
    ): FleetCardNode => {
      const key = fleetThreadKey(thread.environmentId, thread.id);
      const status = classifyThreadStatus(thread);
      const parentRef = resolveParentRef(thread);
      const customPos = customPositions[key];
      const card: FleetCardNode = {
        key,
        environmentId: thread.environmentId,
        threadId: thread.id,
        projectId: thread.projectId,
        projectName: thread.projectName,
        projectColor: projectColorForId(thread.projectId),
        title: thread.title,
        modelName: thread.modelName,
        branch: thread.branch,
        updatedAt: thread.updatedAt,
        status,
        isLive: isThreadLiveForFleet(thread),
        isPinned: pinnedKeys.has(key),
        runningSubagentCount: thread.runningSubagentCount,
        parentKey: parentRef && visibleKeys.has(parentRef.key) ? parentRef.key : null,
        parentIsRemote: parentRef?.remote ?? false,
        relationshipToParent: thread.relationshipToParent,
        delegatedFromTitle: thread.delegatedFrom?.title ?? null,
        depth,
        x: customPos ? customPos.x : defaultX,
        y: customPos ? customPos.y : defaultY,
        w: CARD_WIDTH,
        h: CARD_HEIGHT,
      };
      cards.push(card);
      cardByKey.set(key, card);
      return card;
    };

    const contentTopY = hubY + HUB_HEIGHT + 28;
    let contentMaxRight = colX + HUB_WIDTH;

    if (groupByProject && roots.length > 0) {
      const projectBuckets = new Map<ProjectId, { name: string; roots: FleetThreadInput[] }>();
      for (const root of roots) {
        const bucket = projectBuckets.get(root.projectId) ?? {
          name: root.projectName,
          roots: [],
        };
        bucket.roots.push(root);
        projectBuckets.set(root.projectId, bucket);
      }

      const entries = [...projectBuckets.entries()];
      const maxFrameCols = Math.min(entries.length, frameSlots);
      const colBottomY = Array.from({ length: maxFrameCols }, () => contentTopY);

      for (const [projectId, bucket] of entries) {
        let bestCol = 0;
        for (let c = 1; c < maxFrameCols; c += 1) {
          if ((colBottomY[c] ?? 0) < (colBottomY[bestCol] ?? 0)) {
            bestCol = c;
          }
        }
        const frameLeft = colX + bestCol * (frameSlotWidth + FRAME_GAP_X);
        const frameTop = colBottomY[bestCol] ?? contentTopY;
        const flatItems = bucket.roots.flatMap((root) => flattenSubtree(root, 0));

        const key = `frame::${env.environmentId}::${projectId}`;
        const collapsed = normalizedQuery.length === 0 && collapsedProjectKeys.has(key);
        let yCursor = frameTop + FRAME_HEAD_Y;
        let maxIndent = 0;
        let groupActive = 0;
        let groupAttention = 0;
        for (const item of flatItems) {
          const status = classifyThreadStatus(item.thread);
          if (status === "running") groupActive++;
          if (status === "approval" || status === "input") groupAttention++;
          if (!collapsed) {
            const indent = Math.min(item.depth, 2) * CHILD_INDENT_X;
            maxIndent = Math.max(maxIndent, indent);
            makeCard(item.thread, item.depth, frameLeft + FRAME_PAD_X + indent, yCursor);
            yCursor += CARD_HEIGHT + CARD_GAP_Y;
          }
        }

        const frameW = CARD_WIDTH + maxIndent + FRAME_PAD_X * 2;
        const frameH = collapsed
          ? FRAME_HEAD_Y + 4
          : yCursor - CARD_GAP_Y - frameTop + FRAME_PAD_BOTTOM;
        const frame = {
          key,
          environmentId: env.environmentId,
          projectId,
          projectName: bucket.name,
          color: projectColorForId(projectId),
          count: flatItems.length,
          attentionCount: groupAttention,
          activeCount: groupActive,
          collapsed,
          x: frameLeft,
          y: frameTop,
          w: frameW,
          h: frameH,
        };
        frames.push(frame);
        for (const item of flatItems) {
          frameByThread.set(fleetThreadKey(item.thread.environmentId, item.thread.id), frame);
        }
        colBottomY[bestCol] = frameTop + frameH + FRAME_GAP_Y;
        contentMaxRight = Math.max(contentMaxRight, frameLeft + frameW);
      }
    } else if (roots.length > 0) {
      const gridCols = roots.length >= 3 ? 3 : Math.max(1, roots.length);
      const colBottomY = Array.from({ length: gridCols }, () => contentTopY);
      const slotW = CARD_WIDTH + CARD_GAP_X;

      for (const root of roots) {
        let bestCol = 0;
        for (let c = 1; c < gridCols; c += 1) {
          if ((colBottomY[c] ?? 0) < (colBottomY[bestCol] ?? 0)) {
            bestCol = c;
          }
        }
        const cellX = colX + bestCol * slotW;
        let cellY = colBottomY[bestCol] ?? contentTopY;
        const flatItems = flattenSubtree(root, 0);
        for (const item of flatItems) {
          const indent = Math.min(item.depth, 2) * CHILD_INDENT_X;
          makeCard(item.thread, item.depth, cellX + indent, cellY);
          cellY += CARD_HEIGHT + CARD_GAP_Y;
          contentMaxRight = Math.max(contentMaxRight, cellX + indent + CARD_WIDTH);
        }
        colBottomY[bestCol] = cellY;
      }
    }

    const hKey = fleetHubKey(env.environmentId);
    const customHubPos = customPositions[hKey];
    const centeredHubX = Math.round(colX + Math.max(0, (contentMaxRight - colX - HUB_WIDTH) / 2));
    const hubNode: FleetHubNode = {
      key: hKey,
      environmentId: env.environmentId,
      label: env.label,
      connected: env.connected,
      relayManaged: env.relayManaged,
      activeCount,
      attentionCount,
      totalVisibleCount: envThreads.length,
      metrics: deriveHostMetrics(env.resources, env.resourcesReceivedAt, nowMs),
      x: customHubPos ? customHubPos.x : centeredHubX,
      y: customHubPos ? customHubPos.y : hubY,
      w: HUB_WIDTH,
      h: HUB_HEIGHT,
    };
    hubs.push(hubNode);
    hubByEnv.set(env.environmentId, hubNode);

    colX = Math.max(colX + HUB_WIDTH, contentMaxRight) + HOST_COLUMN_GAP;
  }

  const edges: FleetEdge[] = [];
  const frameHead = (frame: FleetProjectFrame) => ({ ...frame, h: FRAME_HEAD_Y });
  for (const frame of frames) {
    const hub = hubByEnv.get(frame.environmentId);
    if (!hub) continue;
    edges.push({
      id: `edge::${hub.key}->${frame.key}`,
      fromKey: hub.key,
      toKey: frame.key,
      path: buildProjectConnector(hub, frame),
      color: frame.color,
      active: frame.activeCount > 0,
      remote: false,
      attention: frame.attentionCount > 0,
    });
  }
  for (const card of cards) {
    const parent = card.parentKey ? cardByKey.get(card.parentKey) : undefined;
    const parentFrame = card.parentKey ? frameByThread.get(card.parentKey) : undefined;
    const ownFrame = frameByThread.get(card.key);
    const anchor =
      parent ??
      (parentFrame?.collapsed ? frameHead(parentFrame) : undefined) ??
      (ownFrame ? frameHead(ownFrame) : hubByEnv.get(card.environmentId));
    if (!anchor) continue;
    edges.push({
      id: `edge::${anchor.key}->${card.key}`,
      fromKey: anchor.key,
      toKey: card.key,
      path: buildConnectorPath(anchor, card),
      color: card.projectColor,
      active: card.status === "running",
      remote: (parent !== undefined || parentFrame?.collapsed === true) && card.parentIsRemote,
      attention: card.status === "approval" || card.status === "input",
    });
  }

  const allBoxes: Array<{
    readonly x: number;
    readonly y: number;
    readonly w: number;
    readonly h: number;
  }> = [...hubs, ...frames, ...cards];
  const bounds =
    allBoxes.length === 0
      ? { left: 0, top: 0, width: 800, height: 480 }
      : (() => {
          const left = Math.min(...allBoxes.map((b) => b.x));
          const top = Math.min(...allBoxes.map((b) => b.y));
          const right = Math.max(...allBoxes.map((b) => b.x + b.w));
          const bottom = Math.max(...allBoxes.map((b) => b.y + b.h));
          return {
            left,
            top,
            width: Math.max(1, right - left),
            height: Math.max(1, bottom - top),
          };
        })();

  const sortedShelf = shelfThreads
    .toSorted((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 30);

  const projects: FleetProjectLegendItem[] = [...projectLegendMap.entries()]
    .map(([projectId, info]) => ({
      projectId,
      projectName: info.name,
      color: info.color,
      count: info.count,
    }))
    .toSorted((a, b) => b.count - a.count || a.projectName.localeCompare(b.projectName));

  return {
    hubs,
    frames,
    cards,
    edges,
    projects,
    shelfThreads: sortedShelf,
    bounds,
    summary: {
      totalNodes: visibleKeys.size,
      runningCount,
      attentionCount: attentionTotal,
      onlineHosts: hubs.filter((h) => h.connected).length,
      totalHosts: hubs.length,
    },
  };
}
