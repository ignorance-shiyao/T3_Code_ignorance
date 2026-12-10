import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import {
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
} from "@t3tools/shared/usageLimits";
import {
  enumerateDays,
  formatPercent,
  formatTokens,
  formatUsd,
  makeWindow,
} from "@t3tools/shared/usageFormat";
import { refreshUsageLimits } from "@t3tools/client-runtime/state/usage";
import { useLocale } from "gt-react";
import { ExternalLinkIcon } from "lucide-react";
import { useState } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import { environmentPresentations } from "../../state/presentation";
import { serverEnvironment } from "../../state/server";
import { useUsage } from "../../state/usage";
import { useAtomCommand } from "../../state/use-atom-command";
import { limitHealthColor } from "./UsageLimits";
import { AntigravityIcon, ClaudeAI, OpenAI } from "../Icons";
import { QuotaResetCelebration, type QuotaResetEvent } from "./QuotaResetCelebration";
import {
  formatCompactLimitLabel,
  groupCompactLimitWindows,
} from "../chat/ThreadDetailsUsage.logic";
import { providerClients } from "../settings/providerDriverMeta";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { RefreshIcon } from "../ui/refresh-icon";
import { SidebarMenuItem } from "../ui/sidebar";
import {
  PROVIDER_ORDER,
  PROVIDER_PRESENTATION,
  providersWithUsage,
  rankProvidersByMetric,
} from "./usageProviders";

const QUOTA_ZH = {
  panelCaption: "用量与额度",
  updatedPrefix: "更新于",
  refreshBtn: "刷新",
  openUsageBtn: "详细面板",
  usage24h: "24h 用量",
  cacheSavings: "缓存节省",
  agentQuota: "Agent 余量",
  daily7d: "近 7 天费用趋势",
  totalPrefix: "合计",
  heatmap: "调用活跃热力图（近半年）",
  peakPrefix: "峰值",
  streakPrefix: "连续",
  daysUnit: "天",
  cacheRead: "缓存读",
  cacheWrite: "缓存写",
  input: "输入",
  output: "输出",
  today: "今",
  weekdays: ["日", "一", "二", "三", "四", "五", "六"] as const,
  triggerAria: "查看 Agent 额度与用量摘要",
  noData: "暂无数据",
} as const;

const USAGE_PROVIDER_COLOR: Record<string, string> = {
  claude: "#D97757",
  antigravity: "#4285F4",
  codex: "#10A37F",
  cursor: "#6366F1",
  grok: "#0EA5E9",
  opencode: "#F59E0B",
  pi: "#EC4899",
  muse: "#8B5CF6",
};

const DRIVER_BRAND_COLOR: Record<string, string> = {
  claudeAgent: "#D97757",
  antigravity: "#4285F4",
  codex: "#10A37F",
  cursor: "#6366F1",
  opencode: "#F59E0B",
};

function DriverLogo({
  driverId,
  size = 13,
}: {
  readonly driverId: string;
  readonly size?: number;
}) {
  if (driverId === "antigravity") {
    return <AntigravityIcon width={size} height={size} className="shrink-0" />;
  }
  if (driverId === "claudeAgent" || driverId === "claude") {
    return <ClaudeAI width={size} height={size} className="shrink-0" />;
  }
  if (driverId === "codex") {
    return <OpenAI width={size} height={size} className="shrink-0 text-foreground" />;
  }
  const color = DRIVER_BRAND_COLOR[driverId] ?? USAGE_PROVIDER_COLOR[driverId] ?? "#64748B";
  return (
    <span
      className="inline-block shrink-0 rounded-full"
      style={{ width: size * 0.6, height: size * 0.6, backgroundColor: color }}
    />
  );
}

function pctTextClass(percent: number): string {
  if (percent <= 15) return "text-destructive";
  if (percent <= 30) return "text-warning";
  return "text-sidebar-foreground";
}

interface QuotaRowItem {
  readonly id: string;
  readonly label: string;
  readonly color: string;
  readonly remainingPercent: number;
  readonly windows: readonly {
    readonly label: string;
    readonly remainingPercent: number;
    readonly resetsAt: number | null;
  }[];
}

function formatResetAt(resetsAt: number, now: number, locale: string) {
  const options: Intl.DateTimeFormatOptions =
    resetsAt - now < 24 * 60 * 60 * 1000
      ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }
      : { month: "numeric", day: "numeric" };
  return new Intl.DateTimeFormat(locale, options).format(new Date(resetsAt));
}

function useAgentQuotas(now: number): readonly QuotaRowItem[] {
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const pools = collectLimitPools(collectLimitAccounts(presentations), now);
  const items: QuotaRowItem[] = [];

  for (const pool of pools) {
    const driverId = String(pool.driver);
    const providerName = providerClients.get(pool.driver)?.label ?? driverId;
    const color = DRIVER_BRAND_COLOR[driverId] ?? "#6366F1";
    const windows = displayLimitWindows(pool);
    if (windows.length === 0) continue;

    const groups = groupCompactLimitWindows(windows, (w) => w.label);
    const geminiGroup =
      driverId === "antigravity"
        ? groups.find((g) => (g.groupName ?? "").toLowerCase().includes("gemini"))
        : undefined;
    const flatWindows = geminiGroup
      ? geminiGroup.items.map(({ item, badge, name }) => ({
          label: badge ?? name,
          remainingPercent: item.remainingPercent,
          resetsAt: item.resets[0]?.at ?? null,
        }))
      : windows.slice(0, 2).map((w) => {
          const parsed = formatCompactLimitLabel(w.label);
          return {
            label: parsed.badge ?? parsed.name,
            remainingPercent: w.remainingPercent,
            resetsAt: w.resets[0]?.at ?? null,
          };
        });
    if (flatWindows.length === 0) continue;

    const minPct = flatWindows.reduce(
      (min, w) => Math.min(min, w.remainingPercent),
      flatWindows[0]!.remainingPercent,
    );
    items.push({
      id: driverId,
      label: providerName,
      color,
      remainingPercent: minPct,
      windows: flatWindows,
    });
  }
  return items;
}

function SidebarQuotaPopoverBody({
  quotas,
  now,
  onOpenUsage,
}: {
  readonly quotas: readonly QuotaRowItem[];
  readonly now: number;
  readonly onOpenUsage: () => void;
}) {
  const locale = useLocale();
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders);
  const [window24h, setWindow24h] = useState(() => makeWindow(1));
  const [window182d] = useState(() => makeWindow(182, undefined, "day"));
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [hoveredTip, setHoveredTip] = useState<string | null>(null);

  const { merged, refresh } = useUsage(window24h);
  const { merged: heatmapMerged } = useUsage(window182d);

  const updatedAt = new Intl.DateTimeFormat(locale, {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(now));

  const todayTokens = formatTokens(merged.totalTokens);
  const todayCost = formatUsd(merged.costUsd, locale);
  const cacheSavings = formatUsd(merged.costQuality.cacheSavingsUsd, locale);
  const totalInput =
    merged.cachedInputTokens + merged.uncachedInputTokens + merged.cacheCreationTokens;
  const cacheHitRate =
    totalInput > 0 ? formatPercent(merged.cachedInputTokens / totalInput, undefined, locale) : null;

  const providersWithData = new Set(providersWithUsage(merged.providers));
  const activeProviders = [...PROVIDER_ORDER].filter((p) => providersWithData.has(p));
  const ranked = rankProvidersByMetric(activeProviders, merged.providers, "cost");
  const providerRows = ranked.map((provider) => {
    const totals = merged.providers.find((entry) => entry.provider === provider);
    return {
      key: provider,
      driverKind: PROVIDER_PRESENTATION[provider].driverKind,
      label: PROVIDER_PRESENTATION[provider].label,
      summary: `${formatUsd(totals?.costUsd ?? 0, locale)} · ${formatPercent(totals?.costShare ?? 0, undefined, locale)}`,
      color: USAGE_PROVIDER_COLOR[provider] ?? "#64748B",
      costShare: Math.round((totals?.costShare ?? 0) * 1000) / 10,
    };
  });

  const totalTokens24h =
    merged.uncachedInputTokens +
    merged.cachedInputTokens +
    merged.cacheCreationTokens +
    merged.outputTokens;
  const tokenSegments =
    totalTokens24h > 0
      ? [
          { kind: QUOTA_ZH.cacheRead, color: "#34d399", tokens: merged.cachedInputTokens },
          { kind: QUOTA_ZH.cacheWrite, color: "#a78bfa", tokens: merged.cacheCreationTokens },
          { kind: QUOTA_ZH.input, color: "#60a5fa", tokens: merged.uncachedInputTokens },
          { kind: QUOTA_ZH.output, color: "#fbbf24", tokens: merged.outputTokens },
        ]
          .filter((seg) => seg.tokens > 0)
          .map((seg) => ({
            ...seg,
            share: Math.round((seg.tokens / totalTokens24h) * 1000) / 10,
            value: formatTokens(seg.tokens),
          }))
      : [];

  const heatmapDays = enumerateDays(window182d.sinceDay, window182d.untilDay);
  const dailyByKey = new Map(heatmapMerged.daily.map((d) => [d.day, d]));
  const maxDayTokens = heatmapDays.reduce(
    (max, day) => Math.max(max, dailyByKey.get(day)?.totalTokens ?? 0),
    0,
  );
  let heatmapStreak = 0;
  for (let i = heatmapDays.length - 1; i >= 0; i -= 1) {
    const day = heatmapDays[i]!;
    if ((dailyByKey.get(day)?.totalTokens ?? 0) > 0) {
      heatmapStreak += 1;
    } else if (i < heatmapDays.length - 1) {
      break;
    }
  }
  const heatmapPeak = maxDayTokens > 0 ? formatTokens(maxDayTokens) : null;
  const heatmapCells = heatmapDays.map((day) => {
    const entry = dailyByKey.get(day);
    const tokens = entry?.totalTokens ?? 0;
    const ratio = maxDayTokens > 0 ? tokens / maxDayTokens : 0;
    const level = tokens <= 0 ? 0 : ratio <= 0.2 ? 1 : ratio <= 0.45 ? 2 : ratio <= 0.75 ? 3 : 4;
    return {
      day,
      level,
      tooltip: `${day} · ${formatTokens(tokens)} · ${formatUsd(entry?.costUsd ?? 0, locale)}`,
    };
  });

  const last7Days = heatmapDays.slice(-7);
  const daily7d = last7Days.map((day, idx) => {
    const entry = dailyByKey.get(day);
    const costUsd = entry?.costUsd ?? 0;
    const isToday = idx === last7Days.length - 1;
    const dt = new Date(`${day}T00:00:00Z`);
    const wdLabel = isToday ? QUOTA_ZH.today : (QUOTA_ZH.weekdays[dt.getUTCDay()] ?? day.slice(8));
    return {
      day,
      wdLabel,
      costUsd,
      costLabel: formatUsd(costUsd, locale),
      isToday,
    };
  });
  const daily7dMax = daily7d.reduce((max, item) => Math.max(max, item.costUsd), 0);
  const daily7dSum = daily7d.reduce((sum, item) => sum + item.costUsd, 0);
  const daily7dTotal = daily7dSum > 0 ? formatUsd(daily7dSum, locale) : null;

  const handleRefresh = () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    const nextWindow = makeWindow(1);
    setWindow24h(nextWindow);
    const limitJobs: Promise<unknown>[] = [];
    for (const [environmentId, presentation] of presentations) {
      if (presentation.connection.phase === "connected" && presentation.serverConfig !== null) {
        limitJobs.push(
          refreshUsageLimits(
            environmentId,
            () => refreshProviders({ environmentId, input: { limitsOnly: true, fresh: true } }),
            false,
          ),
        );
      }
    }
    void Promise.allSettled([refresh(nextWindow), ...limitJobs]).finally(() => {
      setIsRefreshing(false);
    });
  };

  const heatmapColor = (level: number): string | undefined => {
    if (level === 0) return undefined;
    if (level === 1) return "rgba(59, 130, 246, 0.25)";
    if (level === 2) return "rgba(59, 130, 246, 0.5)";
    if (level === 3) return "rgba(37, 99, 235, 0.8)";
    return "#1d4ed8";
  };

  return (
    <div className="w-80 space-y-2.5 p-1 text-foreground">
      <div className="flex items-center justify-between border-b border-border/60 pb-2">
        <span className="text-xs font-semibold">{QUOTA_ZH.panelCaption}</span>
        <div className="flex items-center gap-1.5">
          <span className="text-3xs tabular-nums text-muted-foreground">
            {QUOTA_ZH.updatedPrefix} {updatedAt}
          </span>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={handleRefresh}
            aria-label={QUOTA_ZH.refreshBtn}
          >
            <RefreshIcon size="xs" refreshing={isRefreshing} />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            onClick={onOpenUsage}
            aria-label={QUOTA_ZH.openUsageBtn}
          >
            <ExternalLinkIcon className="size-3" />
          </Button>
        </div>
      </div>

      <div className="space-y-2 border-b border-border/60 pb-2.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="text-3xs text-muted-foreground">{QUOTA_ZH.usage24h}</div>
            <div className="text-xs font-semibold tabular-nums">
              {todayTokens} · {todayCost}
            </div>
          </div>
          <div className="text-right">
            <div className="text-3xs text-muted-foreground">{QUOTA_ZH.cacheSavings}</div>
            <div className="flex items-center justify-end gap-1 text-xs font-semibold tabular-nums">
              <span>{cacheSavings}</span>
              {cacheHitRate ? (
                <span className="rounded-full bg-success/15 px-1.5 py-0.5 text-3xs font-semibold text-success">
                  {cacheHitRate}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        {providerRows.length > 0 ? (
          <div className="space-y-1.5">
            <div className="flex h-1.5 w-full gap-0.5 overflow-hidden rounded-full bg-muted">
              {providerRows.map((p) => (
                <span
                  key={p.key}
                  style={{ width: `${Math.max(2, p.costShare)}%`, backgroundColor: p.color }}
                />
              ))}
            </div>
            <div className="space-y-1">
              {providerRows.map((p) => (
                <div key={p.key} className="flex items-center justify-between text-2xs">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <DriverLogo driverId={p.driverKind} size={12} />
                    {p.label}
                  </span>
                  <span className="tabular-nums text-muted-foreground">{p.summary}</span>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        {tokenSegments.length > 0 ? (
          <div className="space-y-1 border-t border-dashed border-border/60 pt-1.5">
            <div className="flex h-1 w-full gap-0.5 overflow-hidden rounded-full bg-muted">
              {tokenSegments.map((seg) => (
                <span
                  key={seg.kind}
                  aria-label={`${seg.kind} ${seg.value} (${seg.share}%)`}
                  style={{ width: `${Math.max(2, seg.share)}%`, backgroundColor: seg.color }}
                />
              ))}
            </div>
            <div className="flex flex-wrap gap-x-2.5 gap-y-0.5 text-3xs text-muted-foreground">
              {tokenSegments.map((seg) => (
                <span key={seg.kind} className="inline-flex items-center gap-1">
                  <span
                    className="inline-block size-1.5 rounded-full"
                    style={{ backgroundColor: seg.color }}
                  />
                  {seg.kind} <span className="tabular-nums">{seg.share}%</span>
                </span>
              ))}
            </div>
          </div>
        ) : null}
      </div>

      <div className="space-y-1.5 border-b border-border/60 pb-2.5">
        <div className="text-2xs font-semibold text-muted-foreground">{QUOTA_ZH.agentQuota}</div>
        <div className="space-y-1.5">
          {/* Tightest first here; the footer pill keeps its order so it never jumps. */}
          {quotas
            .toSorted((left, right) => left.remainingPercent - right.remainingPercent)
            .map((q) => (
              <div
                key={q.id}
                className="rounded-lg border border-border/60 bg-muted/25 px-2 py-1.5"
              >
                <div className="mb-1 flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-2xs font-medium">
                    <DriverLogo driverId={q.id} size={13} />
                    {q.label}
                  </span>
                  <span
                    className={cn(
                      "text-2xs font-bold tabular-nums",
                      pctTextClass(q.remainingPercent),
                    )}
                  >
                    {q.remainingPercent}%
                  </span>
                </div>
                <div className="space-y-1">
                  {q.windows.map((w) => {
                    const filled = Math.round(Math.max(0, Math.min(100, w.remainingPercent)) / 10);
                    const fillColor = limitHealthColor(w.remainingPercent);
                    const resetLabel =
                      w.resetsAt !== null && w.resetsAt > now
                        ? formatResetAt(w.resetsAt, now, locale)
                        : null;
                    return (
                      <div
                        key={w.label}
                        className={cn(
                          "grid items-center gap-1.5 text-3xs",
                          resetLabel
                            ? "grid-cols-[28px_1fr_30px_32px]"
                            : "grid-cols-[28px_1fr_30px]",
                        )}
                      >
                        <span className="rounded bg-muted px-1 py-0.5 text-center font-semibold text-muted-foreground">
                          {w.label}
                        </span>
                        <div className="flex h-1.5 gap-0.5">
                          {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((segIdx) => (
                            <span
                              key={segIdx}
                              className="flex-1 rounded-xs bg-muted"
                              style={segIdx < filled ? { backgroundColor: fillColor } : undefined}
                            />
                          ))}
                        </div>
                        <span
                          className={cn(
                            "text-right font-semibold tabular-nums",
                            pctTextClass(w.remainingPercent),
                          )}
                        >
                          {w.remainingPercent}%
                        </span>
                        {resetLabel ? (
                          <span className="text-right text-muted-foreground tabular-nums">
                            {resetLabel}
                          </span>
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
        </div>
      </div>

      <div className="space-y-1.5 border-b border-border/60 pb-2.5">
        <div className="flex items-center justify-between">
          <span className="text-2xs font-semibold text-muted-foreground">{QUOTA_ZH.daily7d}</span>
          {daily7dTotal ? (
            <span className="text-3xs tabular-nums text-muted-foreground">
              {QUOTA_ZH.totalPrefix} {daily7dTotal}
            </span>
          ) : null}
        </div>
        {daily7dMax === 0 ? (
          <p className="py-2 text-center text-3xs text-muted-foreground">{QUOTA_ZH.noData}</p>
        ) : (
          <div className="grid grid-cols-7 items-end gap-1.5">
            {daily7d.map((item) => {
              const pct =
                daily7dMax > 0 && item.costUsd > 0
                  ? Math.max(10, Math.round((item.costUsd / daily7dMax) * 100))
                  : 4;
              return (
                <div
                  key={item.day}
                  onMouseEnter={() => setHoveredTip(`${item.day} · ${item.costLabel}`)}
                  onMouseLeave={() => setHoveredTip(null)}
                  className="flex flex-col items-center gap-1"
                >
                  <div className="flex h-8 w-full items-end justify-center rounded bg-muted/40 p-0.5">
                    <span
                      className={cn(
                        "w-full max-w-3.5 rounded-xs",
                        item.isToday
                          ? "bg-primary"
                          : item.costUsd > 0
                            ? "bg-primary/50"
                            : "bg-muted",
                      )}
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                  <span
                    className={cn(
                      "text-3xs",
                      item.isToday ? "font-semibold text-primary" : "text-muted-foreground",
                    )}
                  >
                    {item.wdLabel}
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-2xs font-semibold text-muted-foreground">{QUOTA_ZH.heatmap}</span>
          <span className="truncate text-3xs tabular-nums text-muted-foreground">
            {hoveredTip ??
              `${heatmapPeak ? `${QUOTA_ZH.peakPrefix} ${heatmapPeak}` : ""}${
                heatmapStreak > 0
                  ? ` · ${QUOTA_ZH.streakPrefix} ${heatmapStreak} ${QUOTA_ZH.daysUnit}`
                  : ""
              }`}
          </span>
        </div>
        {maxDayTokens === 0 ? (
          <p className="py-2 text-center text-3xs text-muted-foreground">{QUOTA_ZH.noData}</p>
        ) : (
          <div className="grid grid-flow-col grid-rows-7 gap-0.5">
            {heatmapCells.map((cell) => (
              <span
                key={cell.day}
                onMouseEnter={() => setHoveredTip(cell.tooltip)}
                onMouseLeave={() => setHoveredTip(null)}
                className="block aspect-square w-full rounded-xs bg-muted/60"
                style={cell.level > 0 ? { backgroundColor: heatmapColor(cell.level) } : undefined}
              />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

/**
 * Compact Agent quota indicator occupying the spare right side of the sidebar footer.
 * Automatically yields (returns null) whenever the undo notice or another footer item needs that space.
 */
function quotaPercents(quotas: readonly QuotaRowItem[]): ReadonlyMap<string, number> {
  return new Map(
    quotas.flatMap((q) =>
      q.windows.map((w) => [`${q.id}:${w.label}`, w.remainingPercent] as const),
    ),
  );
}

/** A window that gained 30+ points since the last poll has reset. */
function findQuotaReset(
  previous: ReadonlyMap<string, number>,
  quotas: readonly QuotaRowItem[],
): QuotaResetEvent | null {
  for (const q of quotas) {
    for (const w of q.windows) {
      const key = `${q.id}:${w.label}`;
      const before = previous.get(key);
      if (before !== undefined && w.remainingPercent - before >= 30) {
        return {
          id: `${key}:${w.remainingPercent}`,
          agentLabel: q.label,
          windowLabel: w.label,
          prevPercent: before,
          nextPercent: w.remainingPercent,
          color: q.color,
        };
      }
    }
  }
  return null;
}

export function SidebarFooterQuotaPill() {
  const navigate = useNavigate();
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);
  const quotas = useAgentQuotas(now);
  const [open, setOpen] = useState(false);
  const [celebration, setCelebration] = useState<QuotaResetEvent | null>(null);
  const quotaSignature = quotas
    .flatMap((q) => q.windows.map((w) => `${q.id}:${w.label}:${w.remainingPercent}`))
    .join("|");
  const [seenSignature, setSeenSignature] = useState(quotaSignature);
  const [seenPercents, setSeenPercents] = useState(() => quotaPercents(quotas));
  if (seenSignature !== quotaSignature) {
    const next = quotaPercents(quotas);
    const reset = findQuotaReset(seenPercents, quotas);
    setSeenSignature(quotaSignature);
    setSeenPercents(next);
    if (reset !== null) setCelebration(reset);
  }

  if (quotas.length === 0) {
    return <QuotaResetCelebration event={celebration} onDone={() => setCelebration(null)} />;
  }

  return (
    <SidebarMenuItem className="flex shrink-0 items-center">
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <button
              type="button"
              aria-label={QUOTA_ZH.triggerAria}
              className={cn(
                "flex max-w-full items-center gap-2 overflow-hidden rounded-md px-1.5 py-0.5 transition-colors",
                "hover:bg-accent/70 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
                open && "bg-accent/80",
              )}
            >
              {quotas.map((q) => {
                const top = q.windows[0];
                const bottom = q.windows[1];
                if (!top) return null;
                return (
                  <span key={q.id} className="inline-flex shrink-0 items-center gap-1">
                    <DriverLogo driverId={q.id} size={13} />
                    {bottom ? (
                      <span className="flex flex-col text-left leading-none tabular-nums">
                        <span
                          className={cn(
                            "text-3xs font-semibold leading-tight",
                            pctTextClass(top.remainingPercent),
                          )}
                        >
                          {top.remainingPercent}%
                        </span>
                        <span
                          className={cn(
                            "text-3xs font-semibold leading-tight",
                            pctTextClass(bottom.remainingPercent),
                          )}
                        >
                          {bottom.remainingPercent}%
                        </span>
                      </span>
                    ) : (
                      <span
                        className={cn(
                          "text-2xs font-semibold tabular-nums",
                          pctTextClass(top.remainingPercent),
                        )}
                      >
                        {top.remainingPercent}%
                      </span>
                    )}
                  </span>
                );
              })}
            </button>
          }
        />
        <PopoverPopup side="top" align="start" sideOffset={8}>
          {open ? (
            <SidebarQuotaPopoverBody
              quotas={quotas}
              now={now}
              onOpenUsage={() => {
                setOpen(false);
                void navigate({ to: "/usage" });
              }}
            />
          ) : null}
        </PopoverPopup>
      </Popover>
      <QuotaResetCelebration event={celebration} onDone={() => setCelebration(null)} />
    </SidebarMenuItem>
  );
}
