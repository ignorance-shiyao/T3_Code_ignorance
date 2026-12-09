import type { ScopedThreadRef } from "@t3tools/contracts";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { useGT, useLocale } from "gt-react";
import { useState } from "react";

import { formatContextWindowTokens } from "../../lib/contextWindow";
import { cn } from "../../lib/utils";
import { useThreadProjection } from "../../state/entities";
import type { ContextUsageBreakdown, ContextUsageRowKind } from "./ThreadDetailsContext.logic";
import {
  buildThreadContextInsights,
  formatDurationCompact,
  type InsightCategoryKey,
  type TimingPhaseKey,
} from "./ThreadDetailsContextInsights.logic";

const CONTEXT_ZH = {
  used: "已使用",
  remaining: "剩余空间",
  cachedReuse: "缓存复用上下文",
  newInput: "本步新增输入",
  systemBaseline: "系统提示与内置工具",
  userMessages: "用户消息",
  tools: "工具调用与输出",
  reasoning: "思考过程",
  assistantReplies: "助手回复",
  autoCompact: "自动压缩阈值",
} as const;

const CATEGORY_COLOR: Record<InsightCategoryKey, string> = {
  system: "#ea580c",
  user: "#2563eb",
  tools: "#0d9488",
  reasoning: "#7c3aed",
  assistant: "#4f46e5",
};

const TIMING_COLOR: Record<TimingPhaseKey, string> = {
  tools: "color-mix(in srgb, #14b8a6 56%, var(--muted-foreground) 20%)",
  reasoning: "color-mix(in srgb, #8b5cf6 54%, var(--muted-foreground) 22%)",
  assistant: "color-mix(in srgb, #e11d48 50%, var(--muted-foreground) 26%)",
  wait: "color-mix(in srgb, var(--info) 56%, var(--muted-foreground) 22%)",
};

const CONTEXT_ROW_DOT_COLOR: Record<ContextUsageRowKind, string> = {
  cachedInput: "color-mix(in srgb, var(--info) 62%, var(--muted-foreground) 18%)",
  uncachedInput: "color-mix(in srgb, var(--foreground) 38%, transparent)",
  input: "color-mix(in srgb, var(--foreground) 38%, transparent)",
  output: "color-mix(in srgb, var(--success) 58%, var(--muted-foreground) 18%)",
  reasoningOutput: "color-mix(in srgb, var(--muted-foreground) 55%, transparent)",
};

export function ThreadDetailsContextBody({
  usage,
  breakdown,
  remainingTokens,
  threshold,
  thresholdPercent,
  tick,
  threadRef,
}: {
  readonly usage: ContextWindowSnapshot;
  readonly breakdown: ContextUsageBreakdown;
  readonly remainingTokens: number | null;
  readonly threshold: number | null;
  readonly thresholdPercent: number | null;
  readonly tick: number | null;
  readonly threadRef?: ScopedThreadRef | undefined;
}) {
  const gt = useGT();
  const isZh = useLocale().toLowerCase().startsWith("zh");
  const [contextHover, setContextHover] = useState<string | null>(null);
  const [timingHover, setTimingHover] = useState<string | null>(null);
  const [trendMode, setTrendMode] = useState<"full" | "delta">("full");
  const [showTimingLine, setShowTimingLine] = useState(true);
  const [hoveredTurnIndex, setHoveredTurnIndex] = useState<number | null>(null);

  const projection = useThreadProjection(threadRef ?? null)?.projection ?? null;
  const model = threadRef !== undefined ? buildThreadContextInsights(usage, projection) : null;

  const hasComposition =
    model !== null && model.hasVisibleContent && model.currentSlices.length > 0;
  const hasTrend = model !== null && model.trendPoints.length >= 2;
  const hasTiming = model !== null && model.totalActiveMs > 0;
  const hasSessionTotal = model !== null && model.totalBilledTokens > usage.usedTokens;

  const rowLabels: Record<ContextUsageRowKind, string> = {
    input: gt({ context: "latest model call input tokens" })`Input`,
    cachedInput: gt({ context: "cached input tokens" })`Cached input`,
    uncachedInput: gt({ context: "uncached new input tokens" })`New input`,
    output: gt({ context: "latest model call output tokens" })`Output`,
    reasoningOutput: gt({ context: "reasoning subset of output tokens" })`Includes reasoning`,
  };

  const categoryLabels: Record<InsightCategoryKey, string> = {
    system: isZh
      ? CONTEXT_ZH.systemBaseline
      : gt({ context: "context insights system and unshown baseline" })`System & baseline`,
    user: isZh ? CONTEXT_ZH.userMessages : gt({ context: "context insights user messages" })`User`,
    tools: isZh ? CONTEXT_ZH.tools : gt({ context: "context insights tools combined" })`Tools`,
    reasoning: isZh
      ? CONTEXT_ZH.reasoning
      : gt({ context: "context insights model reasoning" })`Reasoning`,
    assistant: isZh
      ? CONTEXT_ZH.assistantReplies
      : gt({ context: "context insights assistant replies" })`Assistant`,
  };

  const timingLabels: Record<TimingPhaseKey, string> = {
    tools: gt({ context: "timing stats tool execution" })`Tools`,
    reasoning: gt({ context: "timing stats model reasoning" })`Reasoning`,
    assistant: gt({ context: "timing stats model reply" })`Reply`,
    wait: gt({ context: "timing stats wait and overhead" })`Wait`,
  };

  const compositionDenom =
    model !== null &&
    model.currentMaxTokens !== null &&
    model.currentMaxTokens > model.currentUsedTokens
      ? model.currentMaxTokens
      : Math.max(1, model?.currentUsedTokens ?? usage.usedTokens);

  const trendPoints = model?.trendPoints ?? [];
  const trendValues = trendPoints.map((p) =>
    trendMode === "full" ? p.usedTokens : Math.abs(p.deltaTokens),
  );
  const maxTrendTokens = Math.max(1, ...trendValues);
  const maxTrendMs = Math.max(1, ...trendPoints.map((p) => p.durationMs));
  const activeTrendPoint =
    hoveredTurnIndex !== null
      ? (trendPoints[hoveredTurnIndex] ?? null)
      : (trendPoints[trendPoints.length - 1] ?? null);

  const usedPercentExact =
    usage.maxTokens !== null && usage.maxTokens > 0
      ? Math.min(100, (usage.usedTokens / usage.maxTokens) * 100)
      : null;
  const remainingPercentExact =
    usedPercentExact !== null ? Math.max(0, 100 - usedPercentExact) : null;
  const hasCacheSplit =
    breakdown.cachedInputTokens !== null &&
    breakdown.uncachedInputTokens !== null &&
    breakdown.cacheHitPercent !== null;

  return (
    <>
      {/* Top summary row: 已使用 xx.x%  |  193.9k / 512.0k */}
      {usedPercentExact !== null && usage.maxTokens !== null ? (
        <div className="flex items-baseline justify-between gap-2 text-xs tabular-nums">
          <span className="font-semibold text-foreground">
            {isZh ? CONTEXT_ZH.used : gt`Used`} {usedPercentExact.toFixed(1)}%
          </span>
          <span className="text-muted-foreground">
            {formatContextWindowTokens(usage.usedTokens)} /{" "}
            {formatContextWindowTokens(usage.maxTokens)}
          </span>
        </div>
      ) : null}

      {/* Multi-segment colored composition bar */}
      {hasComposition && model ? (
        <div
          className="relative flex h-2 w-full gap-px overflow-hidden rounded-full bg-muted-foreground/15 dark:bg-muted-foreground/20"
          onMouseLeave={() => setContextHover(null)}
        >
          {model.currentSlices.map((slice) => {
            const widthPct = Math.max(0.8, (slice.tokens / compositionDenom) * 100);
            return (
              <span
                key={slice.key}
                className="h-full transition-opacity duration-150"
                style={{
                  width: `${widthPct}%`,
                  backgroundColor: CATEGORY_COLOR[slice.key],
                  opacity: contextHover !== null && contextHover !== slice.key ? 0.28 : 0.92,
                }}
                onMouseEnter={() => setContextHover(slice.key)}
              />
            );
          })}
          {tick !== null ? (
            <span
              aria-hidden
              className="pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground/75"
              style={{ left: `clamp(1px, ${tick}%, calc(100% - 1px))` }}
            />
          ) : null}
        </div>
      ) : null}

      {/* Single-column structured composition breakdown (with square swatches + % of window) */}
      {hasComposition && model ? (
        <div className="flex flex-col gap-1.5 pt-0.5 text-xs">
          {model.currentSlices.map((slice) => {
            const shareOfWindow =
              compositionDenom > 0 ? ((slice.tokens / compositionDenom) * 100).toFixed(1) : "0.0";
            return (
              <div
                key={slice.key}
                className={cn(
                  "flex items-center justify-between gap-2 transition-opacity",
                  contextHover !== null && contextHover !== slice.key && "opacity-35",
                )}
                onMouseEnter={() => setContextHover(slice.key)}
                onMouseLeave={() => setContextHover(null)}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    aria-hidden
                    className="size-2.5 shrink-0 rounded-xs"
                    style={{ backgroundColor: CATEGORY_COLOR[slice.key] }}
                  />
                  <span className="truncate text-foreground/85">{categoryLabels[slice.key]}</span>
                </span>
                <span className="flex shrink-0 items-baseline gap-2.5 tabular-nums">
                  <span className="text-muted-foreground">
                    {formatContextWindowTokens(slice.tokens)}
                  </span>
                  <span className="w-11 text-right font-semibold text-foreground">
                    {shareOfWindow}%
                  </span>
                </span>
              </div>
            );
          })}
          {remainingTokens !== null && remainingPercentExact !== null ? (
            <div className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden
                  className="size-2.5 shrink-0 rounded-xs border border-border/80 bg-muted/60"
                />
                <span className="truncate text-muted-foreground">
                  {isZh ? CONTEXT_ZH.remaining : gt`Remaining`}
                </span>
              </span>
              <span className="flex shrink-0 items-baseline gap-2.5 tabular-nums">
                <span className="text-muted-foreground">
                  {formatContextWindowTokens(remainingTokens)}
                </span>
                <span className="w-11 text-right font-semibold text-foreground">
                  {remainingPercentExact.toFixed(1)}%
                </span>
              </span>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* Dual-color cache reuse vs new input bar */}
      {hasCacheSplit ? (
        <div className="flex flex-col gap-1.5 border-t border-border/40 pt-2.5">
          <div className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-muted-foreground/15">
            {breakdown.cacheHitPercent > 0 ? (
              <span
                className="h-full rounded-l-full"
                style={{
                  width: `${breakdown.cacheHitPercent}%`,
                  backgroundColor: "#2563eb",
                }}
              />
            ) : null}
            {breakdown.cacheHitPercent < 100 ? (
              <span
                className="h-full rounded-r-full"
                style={{
                  width: `${100 - breakdown.cacheHitPercent}%`,
                  backgroundColor: "#c2410c",
                }}
              />
            ) : null}
          </div>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
              <span
                aria-hidden
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: "#2563eb" }}
              />
              <span className="truncate">
                {isZh ? CONTEXT_ZH.cachedReuse : rowLabels.cachedInput}
              </span>
            </span>
            <span className="flex shrink-0 items-baseline gap-2.5 tabular-nums">
              <span className="text-muted-foreground">
                {formatContextWindowTokens(breakdown.cachedInputTokens)}
              </span>
              <span className="w-11 text-right font-semibold text-foreground">
                {breakdown.cacheHitPercent}%
              </span>
            </span>
          </div>
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
              <span
                aria-hidden
                className="size-2 shrink-0 rounded-full"
                style={{ backgroundColor: "#c2410c" }}
              />
              <span className="truncate">
                {isZh ? CONTEXT_ZH.newInput : rowLabels.uncachedInput}
              </span>
            </span>
            <span className="flex shrink-0 items-baseline gap-2.5 tabular-nums">
              <span className="text-muted-foreground">
                {formatContextWindowTokens(breakdown.uncachedInputTokens)}
              </span>
              <span className="w-11 text-right font-semibold text-foreground">
                {Math.max(0, 100 - breakdown.cacheHitPercent)}%
              </span>
            </span>
          </div>
        </div>
      ) : breakdown.rows.length > 0 ? (
        <div className="grid grid-cols-2 gap-x-3 gap-y-1 border-t border-border/40 pt-2 text-3xs">
          {breakdown.rows.map((row) => (
            <div key={row.kind} className="flex items-center justify-between gap-1.5">
              <span className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
                <span
                  aria-hidden
                  className="size-1.5 shrink-0 rounded-full"
                  style={{ backgroundColor: CONTEXT_ROW_DOT_COLOR[row.kind] }}
                />
                <span className="truncate">{rowLabels[row.kind]}</span>
              </span>
              <span className="shrink-0 font-medium text-foreground/85 tabular-nums">
                {formatContextWindowTokens(row.tokens)}
              </span>
            </div>
          ))}
        </div>
      ) : null}

      {threshold !== null && threshold > 0 ? (
        <div className="flex items-center justify-between gap-2 border-t border-border/35 pt-1.5 text-3xs text-muted-foreground tabular-nums">
          <span>
            {isZh
              ? CONTEXT_ZH.autoCompact
              : gt({ context: "auto compact threshold label" })`Auto-compact`}
          </span>
          <span>
            {thresholdPercent !== null
              ? `${formatContextWindowTokens(threshold)} (${thresholdPercent}%)`
              : formatContextWindowTokens(threshold)}
          </span>
        </div>
      ) : null}

      {/* Context trend across turns */}
      {hasTrend ? (
        <div className="flex flex-col gap-1.5 border-t border-border/35 pt-2">
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-2xs text-muted-foreground">{gt`Trend`}</span>
            <div className="flex items-center gap-1 text-3xs">
              <button
                type="button"
                className={cn(
                  "rounded-sm px-1.5 py-0.5 font-medium transition-colors",
                  showTimingLine
                    ? "bg-foreground/10 text-foreground"
                    : "text-muted-foreground hover:text-foreground",
                )}
                onClick={() => setShowTimingLine((v) => !v)}
              >
                {gt`Duration`}
              </button>
              <div className="flex overflow-hidden rounded-sm bg-foreground/5 p-0.5">
                <button
                  type="button"
                  className={cn(
                    "rounded-xs px-1.5 py-0.5 font-medium transition-colors",
                    trendMode === "full"
                      ? "bg-background text-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                  onClick={() => setTrendMode("full")}
                >
                  {gt`Full`}
                </button>
                <button
                  type="button"
                  className={cn(
                    "rounded-xs px-1.5 py-0.5 font-medium transition-colors",
                    trendMode === "delta"
                      ? "bg-background text-foreground shadow-2xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                  onClick={() => setTrendMode("delta")}
                >
                  {gt`Delta`}
                </button>
              </div>
            </div>
          </div>

          {activeTrendPoint ? (
            <div className="flex items-center justify-between gap-2 text-3xs text-muted-foreground tabular-nums">
              <span>{`T${activeTrendPoint.turnIndex}`}</span>
              <span className="truncate">
                {`${formatContextWindowTokens(activeTrendPoint.usedTokens)} (${activeTrendPoint.deltaTokens >= 0 ? "+" : "-"}${formatContextWindowTokens(Math.abs(activeTrendPoint.deltaTokens))})${activeTrendPoint.durationMs > 0 ? ` · ${formatDurationCompact(activeTrendPoint.durationMs)}` : ""}`}
              </span>
            </div>
          ) : null}

          <div className="flex items-stretch gap-1.5">
            <div className="flex flex-col justify-between py-0.5 text-end text-3xs text-muted-foreground/75 tabular-nums">
              <span>{formatContextWindowTokens(maxTrendTokens)}</span>
              <span>0</span>
            </div>
            <svg
              viewBox="0 0 220 56"
              className="h-14 w-full flex-1 overflow-hidden"
              onMouseLeave={() => setHoveredTurnIndex(null)}
            >
              {[1, 28, 55].map((y) => (
                <line
                  key={y}
                  x1={0}
                  x2={220}
                  y1={y}
                  y2={y}
                  stroke="currentColor"
                  strokeWidth={0.75}
                  className="text-border/35"
                />
              ))}
              {trendPoints.map((point, idx) => {
                const count = trendPoints.length;
                const innerW = 216;
                const slot = innerW / count;
                const barW = Math.min(12, Math.max(2, slot - 1.8));
                const x = 2 + idx * slot + (slot - barW) / 2;
                const val = trendMode === "full" ? point.usedTokens : Math.abs(point.deltaTokens);
                const totalH = Math.max(2, (val / maxTrendTokens) * 50);
                const segDenom = Math.max(
                  1,
                  point.segments.reduce((acc, s) => acc + s.tokens, 0),
                );
                let currentY = 55;
                const dimmed = hoveredTurnIndex !== null && hoveredTurnIndex !== idx;
                return (
                  <g
                    key={point.turnIndex}
                    className="cursor-pointer transition-opacity duration-100"
                    style={{ opacity: dimmed ? 0.3 : 0.85 }}
                    onMouseEnter={() => setHoveredTurnIndex(idx)}
                  >
                    {point.segments.map((seg) => {
                      const segH = (seg.tokens / segDenom) * totalH;
                      currentY -= segH;
                      return (
                        <rect
                          key={seg.key}
                          x={x}
                          y={currentY}
                          width={barW}
                          height={Math.max(0.5, segH)}
                          rx={1}
                          style={{ fill: CATEGORY_COLOR[seg.key] }}
                        />
                      );
                    })}
                  </g>
                );
              })}
              {showTimingLine ? (
                <polyline
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.15}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  className="pointer-events-none text-foreground/50"
                  points={trendPoints
                    .map((point, idx) => {
                      const count = trendPoints.length;
                      const slot = 216 / count;
                      const cx = 2 + idx * slot + slot / 2;
                      const cy = 53 - (point.durationMs / maxTrendMs) * 46;
                      return `${cx.toFixed(1)},${cy.toFixed(1)}`;
                    })
                    .join(" ")}
                />
              ) : null}
            </svg>
          </div>
        </div>
      ) : null}

      {/* Timing & session totals */}
      {(hasTiming || hasSessionTotal) && model ? (
        <div className="flex flex-col gap-1.5 border-t border-border/35 pt-2">
          {hasTiming ? (
            <>
              <div className="flex items-center justify-between gap-2 text-2xs tabular-nums">
                <span className="text-muted-foreground">{gt`Timing`}</span>
                <span className="text-foreground/80">
                  {model.outputTokensPerSecond !== null
                    ? gt`${{ duration: formatDurationCompact(model.totalActiveMs) }} · ${{ speed: model.outputTokensPerSecond }} tok/s`
                    : formatDurationCompact(model.totalActiveMs)}
                </span>
              </div>
              {model.timingRibbon.length > 0 ? (
                <div
                  className="flex h-1.5 w-full overflow-hidden rounded-full bg-muted-foreground/15 dark:bg-muted-foreground/20"
                  onMouseLeave={() => setTimingHover(null)}
                >
                  {model.timingRibbon.map((band) => (
                    <span
                      key={band.id}
                      className="h-full transition-opacity duration-150"
                      style={{
                        width: `${band.widthPercent}%`,
                        backgroundColor: TIMING_COLOR[band.key],
                        opacity: timingHover !== null && timingHover !== band.key ? 0.25 : 0.82,
                      }}
                      onMouseEnter={() => setTimingHover(band.key)}
                    />
                  ))}
                </div>
              ) : null}
              <div className="grid grid-cols-2 gap-x-3 gap-y-1 text-3xs">
                {model.timingSlices.map((slice) => (
                  <div
                    key={slice.key}
                    className={cn(
                      "flex items-center justify-between gap-1.5 transition-opacity",
                      timingHover !== null && timingHover !== slice.key && "opacity-35",
                    )}
                    onMouseEnter={() => setTimingHover(slice.key)}
                    onMouseLeave={() => setTimingHover(null)}
                  >
                    <span className="flex min-w-0 items-center gap-1.5">
                      <span
                        aria-hidden
                        className="size-1.5 shrink-0 rounded-full"
                        style={{ backgroundColor: TIMING_COLOR[slice.key] }}
                      />
                      <span className="truncate text-muted-foreground">
                        {timingLabels[slice.key]}
                      </span>
                    </span>
                    <span className="shrink-0 text-foreground/80 tabular-nums">
                      {`${formatDurationCompact(slice.durationMs)} · ${Math.round(slice.sharePercent)}%`}
                    </span>
                  </div>
                ))}
              </div>
            </>
          ) : null}

          {hasSessionTotal ? (
            <div className="flex items-center justify-between gap-2 text-3xs text-muted-foreground tabular-nums">
              <span>{gt`Session total`}</span>
              <span>
                {model.cacheHitPercent !== null
                  ? `${formatContextWindowTokens(model.totalBilledTokens)} · ${Math.round(model.cacheHitPercent)}% ${gt`cached`}`
                  : formatContextWindowTokens(model.totalBilledTokens)}
              </span>
            </div>
          ) : null}
        </div>
      ) : null}
    </>
  );
}
