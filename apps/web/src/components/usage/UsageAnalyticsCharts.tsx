import {
  formatCount,
  formatDayShort,
  formatHourShort,
  formatPercent,
  formatTokens,
  formatUsd,
} from "@t3tools/shared/usageFormat";
import type { DailyTotals, HourlyTotals, ModelTotals } from "@t3tools/shared/usageMerge";
import type { EnvironmentUsageStatus } from "../../state/usage";
import { T, useGT, useLocale } from "gt-react";
import { useState } from "react";

import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { cacheHitRate, costPerMillionTokens } from "./usageBreakdown";
import { PROVIDER_PRESENTATION } from "./usageProviders";

const CHART_W = 560;
const CHART_H = 144;
const CHART_TOP = 8;

const COLOR_ACTUAL = "color-mix(in oklab, #3b82f6 74%, var(--foreground))";
const COLOR_NO_CACHE = "color-mix(in oklab, var(--muted-foreground) 48%, var(--background))";
const COLOR_INPUT = "color-mix(in oklab, #3b82f6 72%, var(--foreground))";
const COLOR_OUTPUT = "color-mix(in oklab, #10b981 72%, var(--foreground))";

interface SeriesPoint {
  readonly key: string;
  readonly label: string;
  readonly a: number;
  readonly b: number;
}

function buildSmoothAreaPaths(values: readonly number[], maxVal: number) {
  const count = values.length;
  if (count === 0) return { line: "", area: "" };
  const safeMax = maxVal > 0 ? maxVal : 1;
  const pts = values.map((value, index) => ({
    x: count === 1 ? CHART_W / 2 : (index / (count - 1)) * CHART_W,
    y: CHART_H - (value / safeMax) * (CHART_H - CHART_TOP),
  }));
  if (pts.length === 1) {
    const p = pts[0]!;
    return {
      line: `M0,${p.y.toFixed(1)} L${CHART_W},${p.y.toFixed(1)}`,
      area: `M0,${p.y.toFixed(1)} L${CHART_W},${p.y.toFixed(1)} L${CHART_W},${CHART_H} L0,${CHART_H} Z`,
    };
  }
  let line = `M${pts[0]!.x.toFixed(1)},${pts[0]!.y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const p0 = pts[i]!;
    const p1 = pts[i + 1]!;
    const mx = ((p0.x + p1.x) / 2).toFixed(1);
    line += ` C${mx},${p0.y.toFixed(1)} ${mx},${p1.y.toFixed(1)} ${p1.x.toFixed(1)},${p1.y.toFixed(1)}`;
  }
  const area = `${line} L${CHART_W},${CHART_H} L0,${CHART_H} Z`;
  return { line, area };
}

function DualAreaChart({
  points,
  seriesALabel,
  seriesBLabel,
  seriesAColor,
  seriesBColor,
  formatValue,
  ariaLabel,
  heightClass = "h-36",
}: {
  readonly points: readonly SeriesPoint[];
  readonly seriesALabel: string;
  readonly seriesBLabel: string;
  readonly seriesAColor: string;
  readonly seriesBColor: string;
  readonly formatValue: (v: number) => string;
  readonly ariaLabel: string;
  readonly heightClass?: string;
}) {
  const [hoveredIndex, setHoveredIndex] = useState<number | null>(null);
  const maxVal = points.reduce((max, pt) => Math.max(max, pt.a, pt.b), 0);
  const pathsA = buildSmoothAreaPaths(
    points.map((pt) => pt.a),
    maxVal,
  );
  const pathsB = buildSmoothAreaPaths(
    points.map((pt) => pt.b),
    maxVal,
  );
  const hovered = hoveredIndex !== null ? (points[hoveredIndex] ?? null) : null;
  const hoverXPercent =
    hoveredIndex !== null && points.length > 1
      ? (hoveredIndex / (points.length - 1)) * 100
      : hoveredIndex !== null
        ? 50
        : null;

  return (
    <div className="flex min-w-0 flex-col gap-2">
      {/* Legend + live hover readout (always inside header, never clipped) */}
      <div className="flex min-h-4 flex-wrap items-center justify-between gap-x-3 gap-y-1 text-2xs">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span
              aria-hidden
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: seriesAColor }}
            />
            <span>{seriesALabel}</span>
          </span>
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
            <span
              aria-hidden
              className="size-2 shrink-0 rounded-full"
              style={{ backgroundColor: seriesBColor }}
            />
            <span>{seriesBLabel}</span>
          </span>
        </div>
        {hovered ? (
          <span className="text-muted-foreground tabular-nums">
            <span className="font-medium text-foreground">{hovered.label}</span>
            {" · "}
            {seriesALabel} <span className="text-foreground">{formatValue(hovered.a)}</span>
            {" · "}
            {seriesBLabel} <span className="text-foreground">{formatValue(hovered.b)}</span>
          </span>
        ) : null}
      </div>

      {/* Y-axis + SVG plot */}
      <div className="flex items-stretch gap-2">
        <div
          aria-hidden
          className="flex w-14 shrink-0 flex-col justify-between text-right text-3xs text-muted-foreground tabular-nums"
        >
          <span className="whitespace-nowrap">{formatValue(maxVal)}</span>
          <span className="whitespace-nowrap">{formatValue(maxVal / 2)}</span>
          <span>0</span>
        </div>

        <div
          className={`relative min-w-0 flex-1 ${heightClass}`}
          onMouseLeave={() => setHoveredIndex(null)}
        >
          <svg
            viewBox={`0 0 ${CHART_W} ${CHART_H}`}
            preserveAspectRatio="none"
            className="size-full overflow-visible"
            role="img"
            aria-label={ariaLabel}
          >
            <line
              x1={0}
              y1={CHART_TOP}
              x2={CHART_W}
              y2={CHART_TOP}
              stroke="var(--border)"
              strokeOpacity={0.5}
              vectorEffect="non-scaling-stroke"
            />
            <line
              x1={0}
              y1={(CHART_TOP + CHART_H) / 2}
              x2={CHART_W}
              y2={(CHART_TOP + CHART_H) / 2}
              stroke="var(--border)"
              strokeOpacity={0.4}
              vectorEffect="non-scaling-stroke"
            />
            <line
              x1={0}
              y1={CHART_H}
              x2={CHART_W}
              y2={CHART_H}
              stroke="var(--border)"
              strokeOpacity={0.7}
              vectorEffect="non-scaling-stroke"
            />

            <path d={pathsA.area} fill={seriesAColor} fillOpacity={0.14} />
            <path
              d={pathsA.line}
              fill="none"
              stroke={seriesAColor}
              strokeWidth={1.75}
              vectorEffect="non-scaling-stroke"
            />
            <path d={pathsB.area} fill={seriesBColor} fillOpacity={0.16} />
            <path
              d={pathsB.line}
              fill="none"
              stroke={seriesBColor}
              strokeWidth={1.75}
              vectorEffect="non-scaling-stroke"
            />
          </svg>

          {hoverXPercent !== null ? (
            <span
              aria-hidden
              className="pointer-events-none absolute inset-y-0 w-px bg-foreground/25"
              style={{ left: `${hoverXPercent}%` }}
            />
          ) : null}

          {/* Invisible interactive columns for smooth hover */}
          {points.length > 0 ? (
            <div className="absolute inset-0 flex">
              {points.map((pt, index) => (
                <div
                  key={pt.key}
                  className="h-full flex-1"
                  onMouseEnter={() => setHoveredIndex(index)}
                />
              ))}
            </div>
          ) : null}
        </div>
      </div>

      {/* X-axis start / mid / end labels */}
      {points.length > 0 ? (
        <div
          aria-hidden
          className="flex justify-between pl-16 text-3xs text-muted-foreground tabular-nums"
        >
          <span>{points[0]?.label ?? ""}</span>
          <span>{points[Math.floor(points.length / 2)]?.label ?? ""}</span>
          <span>{points[points.length - 1]?.label ?? ""}</span>
        </div>
      ) : null}
    </div>
  );
}

export interface PeriodExtras {
  readonly cacheSavingsUsd: number;
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly records: number;
}

export type PeriodExtrasMap = ReadonlyMap<string, PeriodExtras>;

/** Per-day or per-hour fields the merged totals no longer carry, summed from the raw buckets. */
export function collectPeriodExtras(
  environments: readonly EnvironmentUsageStatus[],
  resolution: "day" | "hour",
): PeriodExtrasMap {
  const byPeriod = new Map<string, PeriodExtras>();
  for (const environment of environments) {
    for (const bucket of environment.summary?.buckets ?? []) {
      const key = resolution === "hour" ? bucket.hourStart : bucket.day;
      if (key === undefined) continue;
      const previous = byPeriod.get(key);
      const { totals } = bucket;
      byPeriod.set(key, {
        cacheSavingsUsd: (previous?.cacheSavingsUsd ?? 0) + bucket.cacheSavingsUsd,
        inputTokens:
          (previous?.inputTokens ?? 0) +
          totals.uncachedInputTokens +
          totals.cachedInputTokens +
          totals.cacheCreationTokens,
        outputTokens: (previous?.outputTokens ?? 0) + totals.outputTokens,
        records: (previous?.records ?? 0) + bucket.records,
      });
    }
  }
  return byPeriod;
}

export function UsageCacheTrendChart({
  days,
  daily,
  hours,
  hourly,
  extras,
  resolution,
  timeZone,
  hour12,
}: {
  readonly days: readonly string[];
  readonly daily: readonly DailyTotals[];
  readonly hours: readonly string[];
  readonly hourly: readonly HourlyTotals[];
  readonly extras: PeriodExtrasMap;
  readonly resolution: "day" | "hour";
  readonly timeZone: string;
  readonly hour12: boolean;
}) {
  const gt = useGT();
  const locale = useLocale();
  const periods = resolution === "hour" ? hours : days;
  const byPeriod = new Map<string, DailyTotals | HourlyTotals>(
    resolution === "hour"
      ? hourly.map((entry) => [entry.hourStart, entry])
      : daily.map((entry) => [entry.day, entry]),
  );

  const points: SeriesPoint[] = periods.map((period) => {
    const entry = byPeriod.get(period);
    const actual = entry?.costUsd ?? 0;
    const withoutCache = actual + (extras.get(period)?.cacheSavingsUsd ?? 0);
    return {
      key: period,
      label:
        resolution === "hour"
          ? formatHourShort(period, timeZone, hour12, locale)
          : formatDayShort(period, locale),
      a: withoutCache,
      b: actual,
    };
  });

  return (
    <DualAreaChart
      points={points}
      seriesALabel={gt`Without cache (est.)`}
      seriesBLabel={gt`Actual cost`}
      seriesAColor={COLOR_NO_CACHE}
      seriesBColor={COLOR_ACTUAL}
      formatValue={(value) => formatUsd(value, locale)}
      ariaLabel={gt`Cache efficiency`}
      heightClass="h-28"
    />
  );
}

export function UsageInputOutputChart({
  days,
  hours,
  extras,
  resolution,
  timeZone,
  hour12,
}: {
  readonly days: readonly string[];
  readonly hours: readonly string[];
  readonly extras: PeriodExtrasMap;
  readonly resolution: "day" | "hour";
  readonly timeZone: string;
  readonly hour12: boolean;
}) {
  const gt = useGT();
  const locale = useLocale();
  const periods = resolution === "hour" ? hours : days;
  const points: SeriesPoint[] = periods.map((period) => {
    return {
      key: period,
      label:
        resolution === "hour"
          ? formatHourShort(period, timeZone, hour12, locale)
          : formatDayShort(period, locale),
      a: extras.get(period)?.inputTokens ?? 0,
      b: extras.get(period)?.outputTokens ?? 0,
    };
  });

  return (
    <div className="flex min-w-0 flex-col gap-3">
      <h2 className="text-xs font-medium text-muted-foreground">
        <T>Input vs output tokens</T>
      </h2>
      <DualAreaChart
        points={points}
        seriesALabel={gt({ context: "input tokens" })`Input`}
        seriesBLabel={gt({ context: "output tokens" })`Output`}
        seriesAColor={COLOR_INPUT}
        seriesBColor={COLOR_OUTPUT}
        formatValue={formatTokens}
        ariaLabel={gt`Input vs output tokens`}
        heightClass="h-40"
      />
    </div>
  );
}

function heatmapLevelColor(value: number, maxVal: number, dimmed = false): string {
  if (value <= 0 || maxVal <= 0) {
    return dimmed
      ? "color-mix(in oklab, var(--foreground) 3%, transparent)"
      : "color-mix(in oklab, var(--foreground) 7%, transparent)";
  }
  const ratio = value / maxVal;
  if (dimmed) {
    if (ratio <= 0.2) return "color-mix(in oklab, var(--muted-foreground) 16%, var(--background))";
    if (ratio <= 0.45) return "color-mix(in oklab, var(--muted-foreground) 24%, var(--background))";
    if (ratio <= 0.72) return "color-mix(in oklab, var(--muted-foreground) 34%, var(--background))";
    return "color-mix(in oklab, var(--muted-foreground) 46%, var(--background))";
  }
  if (ratio <= 0.2) return "color-mix(in oklab, #93c5fd 58%, var(--background))";
  if (ratio <= 0.45) return "color-mix(in oklab, #60a5fa 76%, var(--background))";
  if (ratio <= 0.72) return "color-mix(in oklab, #2563eb 88%, var(--background))";
  return "color-mix(in oklab, #1e3a8a 94%, var(--background))";
}

function computeActivityStats(cells: readonly HeatmapCell[]) {
  let peakCell: HeatmapCell | null = null;
  let activeCount = 0;
  let longestStreak = 0;
  let currentRun = 0;
  for (const cell of cells) {
    if (cell.value > 0) {
      activeCount += 1;
      currentRun += 1;
      if (currentRun > longestStreak) longestStreak = currentRun;
      if (peakCell === null || cell.value > peakCell.value) peakCell = cell;
    } else {
      currentRun = 0;
    }
  }
  let trailingStreak = 0;
  for (let i = cells.length - 1; i >= 0; i -= 1) {
    if ((cells[i]?.value ?? 0) > 0) trailingStreak += 1;
    else break;
  }
  return { peakCell, activeCount, longestStreak, trailingStreak };
}

interface HeatmapCell {
  readonly key: string;
  readonly label: string;
  readonly value: number;
  readonly costUsd: number;
  readonly totalTokens: number;
  readonly records: number;
}

function weekdayMondayIndex(dayIso: string): number {
  const [y, m, d] = dayIso.split("-").map(Number);
  const utcDay = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1)).getUTCDay();
  return (utcDay + 6) % 7; // Mon=0 ... Sun=6
}

interface CalendarWeek {
  readonly id: string;
  readonly slots: readonly { readonly id: string; readonly cell: HeatmapCell | null }[];
}

function buildCalendarWeeks(cells: readonly HeatmapCell[]): readonly CalendarWeek[] {
  if (cells.length === 0) return [];
  const firstPad = weekdayMondayIndex(cells[0]!.key);
  const flat: (HeatmapCell | null)[] = [
    ...Array.from<null>({ length: firstPad }).fill(null),
    ...cells,
  ];
  while (flat.length % 7 !== 0) flat.push(null);
  const weeks: CalendarWeek[] = [];
  for (let i = 0; i < flat.length; i += 7) {
    const slice = flat.slice(i, i + 7);
    const firstDayKey = slice.find((c) => c !== null)?.key ?? `pad-${i}`;
    weeks.push({
      id: firstDayKey,
      slots: slice.map((cell, dayOffset) => ({
        id: cell ? cell.key : `${firstDayKey}:pad:${dayOffset}`,
        cell,
      })),
    });
  }
  return weeks;
}

const USAGE_ZH = {
  activityHeatmap: "调用活跃热力图",
  less: "少",
  more: "多",
  peakDay: "单日峰值",
  longestStreak: "最长连续天数",
  currentStreak: "当前连续天数",
  mon: "周一",
  wed: "周三",
  fri: "周五",
  sun: "周日",
  modelEfficiency: "模型效率",
  cacheHitAndCost: "缓存命中率 · 百万 Token 成本",
} as const;

export function UsageActivityHeatmap({
  days,
  daily,
  activeDays,
  metric,
  extras,
}: {
  readonly extras: PeriodExtrasMap;
  readonly days: readonly string[];
  readonly daily: readonly DailyTotals[];
  readonly activeDays?: ReadonlySet<string>;
  readonly metric: "tokens" | "cost";
}) {
  const gt = useGT();
  const locale = useLocale();
  const isZh = locale.toLowerCase().startsWith("zh");

  const byPeriod = new Map<string, DailyTotals>(daily.map((entry) => [entry.day, entry]));

  const cells: HeatmapCell[] = days.map((period) => {
    const entry = byPeriod.get(period);
    const costUsd = entry?.costUsd ?? 0;
    const totalTokens = entry?.totalTokens ?? 0;
    const records = extras.get(period)?.records ?? 0;
    return {
      key: period,
      label: formatDayShort(period, locale),
      value: metric === "cost" ? costUsd : totalTokens,
      costUsd,
      totalTokens,
      records,
    };
  });

  const hasActiveFilter =
    activeDays !== undefined && activeDays.size > 0 && activeDays.size < cells.length;
  const activeCells = hasActiveFilter ? cells.filter((cell) => activeDays.has(cell.key)) : cells;
  const maxVal = cells.reduce((max, cell) => Math.max(max, cell.value), 0);
  const weeks = buildCalendarWeeks(cells);
  const stats = computeActivityStats(activeCells.length > 0 ? activeCells : cells);
  const weekdayLabels = [
    { id: "mon", label: isZh ? USAGE_ZH.mon : gt`Mon` },
    { id: "tue", label: "" },
    { id: "wed", label: isZh ? USAGE_ZH.wed : gt`Wed` },
    { id: "thu", label: "" },
    { id: "fri", label: isZh ? USAGE_ZH.fri : gt`Fri` },
    { id: "sat", label: "" },
    { id: "sun", label: isZh ? USAGE_ZH.sun : gt`Sun` },
  ];

  return (
    <div className="flex min-w-0 flex-col justify-between gap-3">
      <div className="flex min-h-4 flex-wrap items-center justify-between gap-2">
        <h2 className="text-xs font-medium text-muted-foreground">
          {isZh ? USAGE_ZH.activityHeatmap : <T>Activity heatmap</T>}
        </h2>
        <span className="flex items-center gap-1 text-3xs text-muted-foreground">
          <span>{isZh ? USAGE_ZH.less : <T>Less</T>}</span>
          {[0, 0.15, 0.35, 0.65, 1].map((level) => (
            <span
              key={level}
              aria-hidden
              className="size-2.5 rounded-xs"
              style={{ backgroundColor: heatmapLevelColor(level, 1) }}
            />
          ))}
          <span>{isZh ? USAGE_ZH.more : <T>More</T>}</span>
        </span>
      </div>

      {/* Peak & streak summary strip */}
      <div className="grid grid-cols-3 divide-x divide-border/50 rounded-lg bg-muted/35 py-2 text-center">
        <div className="flex flex-col gap-0.5 px-2">
          <span className="text-xs font-semibold text-foreground tabular-nums">
            {stats.peakCell
              ? metric === "cost"
                ? formatUsd(stats.peakCell.costUsd, locale)
                : formatTokens(stats.peakCell.totalTokens)
              : "-"}
          </span>
          <span className="text-3xs text-muted-foreground">
            {isZh ? USAGE_ZH.peakDay : gt`Peak day`}
          </span>
        </div>
        <div className="flex flex-col gap-0.5 px-2">
          <span className="text-xs font-semibold text-foreground tabular-nums">
            {formatCount(stats.longestStreak, locale)}
          </span>
          <span className="text-3xs text-muted-foreground">
            {isZh ? USAGE_ZH.longestStreak : gt`Longest streak`}
          </span>
        </div>
        <div className="flex flex-col gap-0.5 px-2">
          <span className="text-xs font-semibold text-foreground tabular-nums">
            {formatCount(stats.trailingStreak, locale)}
          </span>
          <span className="text-3xs text-muted-foreground">
            {isZh ? USAGE_ZH.currentStreak : gt`Current streak`}
          </span>
        </div>
      </div>

      <div className="overflow-x-auto pb-1">
        <div className="inline-flex min-w-full flex-col gap-1.5">
          <div className="flex items-stretch gap-2">
            <div
              aria-hidden
              className="grid shrink-0 grid-rows-7 gap-0.75 text-right text-3xs text-muted-foreground"
            >
              {weekdayLabels.map((entry) => (
                <span key={entry.id} className="flex items-center justify-end leading-none">
                  {entry.label}
                </span>
              ))}
            </div>
            <div
              className="grid flex-1 gap-0.75"
              style={{
                gridTemplateColumns: `repeat(${Math.max(1, weeks.length)}, minmax(0, 1fr))`,
              }}
            >
              {weeks.map((week, weekIdx) => {
                const isLastWeek = weekIdx === weeks.length - 1;
                return (
                  <div key={week.id} className="grid grid-rows-7 gap-0.75">
                    {week.slots.map(({ id, cell }) => {
                      if (!cell) {
                        return (
                          <span
                            key={id}
                            className={
                              isLastWeek
                                ? "aspect-square w-full rounded-xs border border-dashed border-border/50 bg-muted/25"
                                : "aspect-square w-full"
                            }
                          />
                        );
                      }
                      const dimmed = hasActiveFilter && !activeDays.has(cell.key);
                      return (
                        <SharedTooltipTrigger
                          key={id}
                          render={
                            <button
                              type="button"
                              aria-label={`${cell.label}: ${formatUsd(cell.costUsd, locale)}, ${formatTokens(cell.totalTokens)}`}
                              className={`aspect-square w-full rounded-xs transition-transform hover:scale-115 focus-visible:ring-1 focus-visible:ring-ring focus-visible:ring-inset ${dimmed ? "opacity-55" : "opacity-100"}`}
                              style={{
                                backgroundColor: heatmapLevelColor(cell.value, maxVal, dimmed),
                              }}
                            />
                          }
                          label={
                            <span className="flex flex-col gap-0.5 tabular-nums">
                              <span className="font-medium">{cell.label}</span>
                              <span>
                                {formatTokens(cell.totalTokens)} · {formatUsd(cell.costUsd, locale)}
                              </span>
                            </span>
                          }
                        />
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>

          {cells.length > 0 ? (
            <div
              aria-hidden
              className="flex justify-between pl-8 text-3xs text-muted-foreground tabular-nums"
            >
              <span>{cells[0]?.label ?? ""}</span>
              <span>{cells[Math.floor(cells.length / 2)]?.label ?? ""}</span>
              <span>{cells[cells.length - 1]?.label ?? ""}</span>
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function UsageModelEfficiencyCard({
  models,
  compact = false,
}: {
  readonly models: readonly ModelTotals[];
  readonly compact?: boolean;
}) {
  const locale = useLocale();
  const isZh = locale.toLowerCase().startsWith("zh");
  const rows = models
    .map((model) => ({
      key: `${model.provider}:${model.model}`,
      model,
      hitRate: cacheHitRate(model),
      cpm: costPerMillionTokens(model),
    }))
    .filter((entry) => entry.hitRate !== null || entry.cpm !== null)
    .slice(0, compact ? 4 : 6);

  if (rows.length === 0) return null;

  return (
    <section className="flex h-full flex-col gap-3 rounded-xl border border-border/55 bg-card/60 p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-xs font-medium text-muted-foreground">
          {isZh ? USAGE_ZH.modelEfficiency : <T>Model efficiency</T>}
        </h2>
        <span className="text-3xs text-muted-foreground">
          {isZh ? USAGE_ZH.cacheHitAndCost : <T>Cache hit rate · Cost / 1M</T>}
        </span>
      </div>
      <div className={compact ? "flex flex-col gap-2" : "grid gap-3 md:grid-cols-2"}>
        {rows.map(({ key, model, hitRate, cpm }) => {
          const presentation = PROVIDER_PRESENTATION[model.provider];
          const hitPct = hitRate !== null ? Math.round(hitRate * 100) : null;
          return (
            <div
              key={key}
              className="flex flex-col gap-1.5 rounded-lg bg-muted/35 px-3 py-2 text-xs"
            >
              <div className="flex items-center justify-between gap-3">
                <span className="flex min-w-0 items-center gap-2 text-foreground">
                  <ProviderInstanceIcon
                    driverKind={presentation.driverKind}
                    displayName={presentation.label}
                    iconClassName="size-3.5"
                  />
                  <span className="truncate font-medium">{model.model}</span>
                </span>
                <span className="flex shrink-0 items-baseline gap-2.5 whitespace-nowrap tabular-nums">
                  {hitRate !== null ? (
                    <span className="font-medium text-success">
                      {formatPercent(hitRate, undefined, locale)}
                    </span>
                  ) : null}
                  {cpm !== null ? (
                    <span className="text-2xs text-muted-foreground">
                      {formatUsd(cpm, locale)}/1M
                    </span>
                  ) : null}
                </span>
              </div>
              {hitPct !== null ? (
                <div
                  aria-hidden
                  className="h-1.5 w-full overflow-hidden rounded-full bg-foreground/6"
                >
                  <div
                    className="h-full rounded-full"
                    style={{
                      width: `${Math.max(2, hitPct)}%`,
                      backgroundColor: "color-mix(in oklab, #10b981 66%, var(--background))",
                    }}
                  />
                </div>
              ) : null}
            </div>
          );
        })}
      </div>
    </section>
  );
}
