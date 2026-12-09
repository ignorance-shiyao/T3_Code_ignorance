import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import type { OrchestrationV2ProviderTurn, OrchestrationV2TurnItem } from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";

export interface ThreadInsightsProjectionInput {
  readonly providerTurns: ReadonlyArray<OrchestrationV2ProviderTurn>;
  readonly turnItems: ReadonlyArray<OrchestrationV2TurnItem>;
}

export type InsightCategoryKey = "system" | "user" | "reasoning" | "assistant" | "tools";

export type TimingPhaseKey = "tools" | "reasoning" | "assistant" | "wait";

export interface InsightCategorySlice {
  readonly key: InsightCategoryKey;
  readonly tokens: number;
  readonly sharePercent: number;
  readonly estimated: boolean;
}

export interface TimingPhaseSlice {
  readonly key: TimingPhaseKey;
  readonly durationMs: number;
  readonly count: number;
  readonly sharePercent: number;
}

export interface TimingRibbonBand {
  readonly id: string;
  readonly key: TimingPhaseKey;
  readonly leftPercent: number;
  readonly widthPercent: number;
  readonly durationMs: number;
}

export interface ContextTrendPoint {
  readonly turnIndex: number;
  readonly usedTokens: number;
  readonly deltaTokens: number;
  readonly durationMs: number;
  readonly segments: ReadonlyArray<{
    readonly key: InsightCategoryKey;
    readonly tokens: number;
  }>;
}

export interface ThreadContextInsightsModel {
  readonly totalBilledTokens: number;
  readonly cacheHitPercent: number | null;
  readonly tokenSlices: readonly InsightCategorySlice[];
  readonly hasVisibleContent: boolean;
  readonly totalActiveMs: number;
  readonly outputTokensPerSecond: number | null;
  readonly timingSlices: readonly TimingPhaseSlice[];
  readonly timingRibbon: readonly TimingRibbonBand[];
  readonly currentUsedTokens: number;
  readonly currentMaxTokens: number | null;
  readonly currentUsedPercent: number | null;
  readonly currentCacheHitPercent: number | null;
  readonly currentSlices: readonly InsightCategorySlice[];
  readonly trendPoints: readonly ContextTrendPoint[];
}

function estimateTokensFromString(text: string): number {
  if (!text) return 0;
  let asciiChars = 0;
  let nonAsciiChars = 0;
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) <= 0x7f) asciiChars += 1;
    else nonAsciiChars += 1;
  }
  return Math.ceil(asciiChars / 4 + nonAsciiChars / 1.6);
}

function estimateUnknownPayloadTokens(value: unknown): number {
  if (value == null) return 0;
  if (typeof value === "string") return estimateTokensFromString(value);
  try {
    return estimateTokensFromString(JSON.stringify(value));
  } catch {
    return 0;
  }
}

function toEpochMs(value: DateTime.Utc | string | null | undefined): number | null {
  if (value == null) return null;
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return DateTime.toEpochMillis(value);
}

function normalizeSlices(
  raw: Record<InsightCategoryKey, number>,
  targetTotal: number,
  includeSystemBaseline: boolean,
): readonly InsightCategorySlice[] {
  const keys: InsightCategoryKey[] = ["system", "user", "tools", "reasoning", "assistant"];
  const visibleSum = raw.user + raw.tools + raw.reasoning + raw.assistant;
  const effective: Record<InsightCategoryKey, number> = { ...raw };

  if (includeSystemBaseline && targetTotal > visibleSum) {
    effective.system = targetTotal - visibleSum;
  } else if (targetTotal > 0 && visibleSum > targetTotal) {
    const scale = targetTotal / visibleSum;
    effective.system = 0;
    effective.user = Math.round(raw.user * scale);
    effective.tools = Math.round(raw.tools * scale);
    effective.reasoning = Math.round(raw.reasoning * scale);
    effective.assistant = Math.round(raw.assistant * scale);
  }

  const denom = keys.reduce((acc, k) => acc + effective[k], 0);
  if (denom <= 0) return [];
  return keys
    .filter((key) => effective[key] > 0)
    .map((key) => ({
      key,
      tokens: effective[key],
      sharePercent: Math.round((effective[key] / denom) * 1000) / 10,
      estimated: true,
    }));
}

export function formatDurationCompact(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return "0s";
  const totalSeconds = Math.round(ms / 1000);
  if (totalSeconds < 60) {
    return ms < 10_000 ? `${(ms / 1000).toFixed(1)}s` : `${totalSeconds}s`;
  }
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes < 60) {
    return seconds > 0 ? `${minutes}m${seconds}s` : `${minutes}m`;
  }
  const hours = Math.floor(minutes / 60);
  const remMinutes = minutes % 60;
  return remMinutes > 0 ? `${hours}h${remMinutes}m` : `${hours}h`;
}

export function buildThreadContextInsights(
  usage: ContextWindowSnapshot,
  projection: ThreadInsightsProjectionInput | null,
): ThreadContextInsightsModel {
  const turns = projection?.providerTurns ?? [];
  const items = projection?.turnItems ?? [];

  let sumInput = 0;
  let sumCached = 0;
  let sumOutput = 0;
  let hasTurnBilling = false;

  for (const turn of turns) {
    const billed = turn.turnTokenUsage;
    if (billed && billed.usageStatus !== "unavailable") {
      hasTurnBilling = true;
      sumInput += billed.inputTokens ?? 0;
      sumCached += billed.cachedInputTokens ?? 0;
      sumOutput += billed.outputTokens ?? 0;
    } else if (turn.tokenUsage) {
      hasTurnBilling = true;
      sumInput += turn.tokenUsage.inputTokens ?? turn.tokenUsage.usedTokens;
      sumCached += turn.tokenUsage.cachedInputTokens ?? 0;
      sumOutput += turn.tokenUsage.outputTokens ?? 0;
    }
  }

  const latestInput = usage.inputTokens ?? 0;
  const latestCached = usage.cachedInputTokens ?? 0;
  const latestOutput = usage.outputTokens ?? 0;

  const totalBilledTokens = hasTurnBilling
    ? Math.max(usage.usedTokens, sumInput + sumOutput)
    : Math.max(usage.usedTokens, latestInput + latestOutput);

  const cacheHitPercent =
    sumInput > 0 && sumCached > 0
      ? Math.round(Math.min(100, (sumCached / sumInput) * 100) * 100) / 100
      : latestInput > 0 && latestCached > 0
        ? Math.round(Math.min(100, (latestCached / latestInput) * 100) * 100) / 100
        : null;

  const currentCacheHitPercent =
    latestInput > 0 && latestCached > 0
      ? Math.round(Math.min(100, (latestCached / latestInput) * 100) * 10) / 10
      : cacheHitPercent !== null
        ? Math.round(cacheHitPercent * 10) / 10
        : null;

  // Estimate visible content buckets from turnItems (never claims exactness: flagged estimated=true).
  const rawBuckets: Record<InsightCategoryKey, number> = {
    system: 0,
    user: 0,
    reasoning: 0,
    assistant: 0,
    tools: 0,
  };

  const turnItemBuckets = new Map<string, Record<InsightCategoryKey, number>>();
  const ensureTurnBucket = (turnId: string) => {
    let bucket = turnItemBuckets.get(turnId);
    if (!bucket) {
      bucket = { system: 0, user: 0, reasoning: 0, assistant: 0, tools: 0 };
      turnItemBuckets.set(turnId, bucket);
    }
    return bucket;
  };

  const rawTimingSpans: Array<{
    readonly id: string;
    readonly key: TimingPhaseKey;
    readonly start: number;
    readonly end: number;
  }> = [];

  const phaseMs: Record<TimingPhaseKey, number> = {
    tools: 0,
    reasoning: 0,
    assistant: 0,
    wait: 0,
  };
  const phaseCount: Record<TimingPhaseKey, number> = {
    tools: 0,
    reasoning: 0,
    assistant: 0,
    wait: 0,
  };

  for (const item of items) {
    const turnId = item.providerTurnId ? String(item.providerTurnId) : "";
    const tb = turnId ? ensureTurnBucket(turnId) : null;
    const startMs = toEpochMs(item.startedAt);
    // Use completedAt only so later sync/resume touches on updatedAt do not inflate item spans.
    const endMs = toEpochMs(item.completedAt);
    const spanMs = startMs !== null && endMs !== null && endMs > startMs ? endMs - startMs : 0;

    if (item.type === "user_message") {
      const est = estimateTokensFromString(item.text);
      rawBuckets.user += est;
      if (tb) tb.user += est;
    } else if (item.type === "assistant_message") {
      const est = estimateTokensFromString(item.text);
      rawBuckets.assistant += est;
      if (tb) tb.assistant += est;
      if (spanMs > 0 && startMs !== null && endMs !== null) {
        phaseMs.assistant += spanMs;
        phaseCount.assistant += 1;
        rawTimingSpans.push({ id: String(item.id), key: "assistant", start: startMs, end: endMs });
      }
    } else if (item.type === "reasoning") {
      const est = estimateTokensFromString(item.text);
      rawBuckets.reasoning += est;
      if (tb) tb.reasoning += est;
      if (spanMs > 0 && startMs !== null && endMs !== null) {
        phaseMs.reasoning += spanMs;
        phaseCount.reasoning += 1;
        rawTimingSpans.push({ id: String(item.id), key: "reasoning", start: startMs, end: endMs });
      }
    } else if (
      item.type === "command_execution" ||
      item.type === "dynamic_tool" ||
      item.type === "file_change" ||
      item.type === "file_search" ||
      item.type === "web_search"
    ) {
      const record = item as Record<string, unknown>;
      const toolEst =
        estimateUnknownPayloadTokens(record.input) +
        estimateUnknownPayloadTokens(record.command) +
        estimateUnknownPayloadTokens(record.query) +
        estimateUnknownPayloadTokens(record.arguments) +
        estimateUnknownPayloadTokens(record.output) +
        estimateUnknownPayloadTokens(record.result) +
        estimateUnknownPayloadTokens(record.changes) +
        estimateUnknownPayloadTokens(record.diffStr ?? record.newStr) +
        estimateUnknownPayloadTokens(record.pattern) +
        estimateUnknownPayloadTokens(record.patterns) +
        estimateUnknownPayloadTokens(record.results);
      rawBuckets.tools += toolEst;
      if (tb) {
        tb.tools += toolEst;
      }
      if (spanMs > 0 && startMs !== null && endMs !== null) {
        phaseMs.tools += spanMs;
        phaseCount.tools += 1;
        rawTimingSpans.push({ id: String(item.id), key: "tools", start: startMs, end: endMs });
      }
    }
  }

  let totalTurnActiveMs = 0;
  const turnDurations = new Map<string, number>();
  for (const turn of turns) {
    const startMs = toEpochMs(turn.startedAt);
    const endMs = toEpochMs(turn.completedAt);
    if (startMs !== null && endMs !== null && endMs > startMs) {
      const dur = endMs - startMs;
      totalTurnActiveMs += dur;
      turnDurations.set(String(turn.id), dur);
    }
  }

  const accountedPhaseMs = phaseMs.tools + phaseMs.reasoning + phaseMs.assistant;
  if (totalTurnActiveMs > accountedPhaseMs) {
    phaseMs.wait = totalTurnActiveMs - accountedPhaseMs;
    phaseCount.wait = turns.length;
  }
  const totalActiveMs = Math.max(totalTurnActiveMs, accountedPhaseMs);

  const generationMs = phaseMs.assistant + phaseMs.reasoning;
  const outputForSpeed = hasTurnBilling ? sumOutput : latestOutput;
  const outputTokensPerSecond =
    outputForSpeed > 0 && generationMs >= 500
      ? Math.round(outputForSpeed / (generationMs / 1000))
      : null;

  const timingKeys: TimingPhaseKey[] = ["tools", "reasoning", "assistant", "wait"];
  const timingSlices: TimingPhaseSlice[] =
    totalActiveMs > 0
      ? timingKeys
          .filter((key) => phaseMs[key] > 0)
          .map((key) => ({
            key,
            durationMs: phaseMs[key],
            count: phaseCount[key],
            sharePercent: Math.round((phaseMs[key] / totalActiveMs) * 1000) / 10,
          }))
      : [];

  rawTimingSpans.sort((a, b) => a.start - b.start);
  const visibleSpans = rawTimingSpans.slice(-120);
  const ribbonTotal = visibleSpans.reduce((acc, s) => acc + (s.end - s.start), 0);
  let cursor = 0;
  const timingRibbon: TimingRibbonBand[] =
    ribbonTotal > 0
      ? visibleSpans.map((s) => {
          const dur = s.end - s.start;
          const leftPercent = (cursor / ribbonTotal) * 100;
          cursor += dur;
          return {
            id: s.id,
            key: s.key,
            leftPercent,
            widthPercent: (dur / ribbonTotal) * 100,
            durationMs: dur,
          };
        })
      : [];

  const visibleSum =
    rawBuckets.user + rawBuckets.tools + rawBuckets.reasoning + rawBuckets.assistant;
  const hasVisibleContent = visibleSum > 0;
  const tokenSlices = normalizeSlices(rawBuckets, totalBilledTokens, true);
  const currentSlices = normalizeSlices(rawBuckets, usage.usedTokens, true);
  const maxWindowTokens = usage.maxTokens != null && usage.maxTokens > 0 ? usage.maxTokens : null;

  // Build per-turn trend points (full occupancy & delta + turn duration).
  const sortedTurns = [...turns].sort((a, b) => a.ordinal - b.ordinal);
  const allTrendPoints: ContextTrendPoint[] = [];
  let prevUsed = 0;
  let runningEstimate = 0;

  for (let idx = 0; idx < sortedTurns.length; idx += 1) {
    const turn = sortedTurns[idx];
    if (!turn) continue;
    const tb = turnItemBuckets.get(String(turn.id));
    const stepEst = tb ? tb.user + tb.tools + tb.reasoning + tb.assistant : 0;
    runningEstimate += stepEst;

    const billedSum =
      turn.turnTokenUsage && turn.turnTokenUsage.usageStatus !== "unavailable"
        ? (turn.turnTokenUsage.inputTokens ?? 0) + (turn.turnTokenUsage.outputTokens ?? 0)
        : null;
    // Multi-step billed totals can exceed the context window; only fall back to them when plausible.
    const reportedUsed =
      turn.tokenUsage?.usedTokens ??
      (billedSum !== null && (maxWindowTokens === null || billedSum <= maxWindowTokens)
        ? billedSum
        : null);

    const usedTokens =
      reportedUsed ?? (idx === sortedTurns.length - 1 ? usage.usedTokens : runningEstimate);
    if (usedTokens <= 0) continue;

    const deltaTokens = allTrendPoints.length === 0 ? usedTokens : usedTokens - prevUsed;
    prevUsed = usedTokens;

    const segs = normalizeSlices(tb ?? rawBuckets, usedTokens, true).map((s) => ({
      key: s.key,
      tokens: s.tokens,
    }));

    allTrendPoints.push({
      turnIndex: idx + 1,
      usedTokens,
      deltaTokens,
      durationMs: turnDurations.get(String(turn.id)) ?? 0,
      segments: segs,
    });
  }
  const trendPoints = allTrendPoints.slice(-30);

  return {
    totalBilledTokens,
    cacheHitPercent,
    tokenSlices,
    hasVisibleContent,
    totalActiveMs,
    outputTokensPerSecond,
    timingSlices,
    timingRibbon,
    currentUsedTokens: usage.usedTokens,
    currentMaxTokens: maxWindowTokens,
    currentUsedPercent:
      usage.usedPercentage !== null ? Math.round(usage.usedPercentage * 10) / 10 : null,
    currentCacheHitPercent,
    currentSlices,
    trendPoints,
  };
}
