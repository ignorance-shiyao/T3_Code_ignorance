import {
  AuthProvidersManageScope,
  type EnvironmentId,
  type ProviderInstanceId,
  type ScopedThreadRef,
  type ServerProvider,
  type ServerProviderUsageLimits,
  type ServerProviderUsageWindow,
  type UsageLimitSourceSnapshots,
} from "@t3tools/contracts";
import {
  type LimitPace,
  type LimitPoolWindow,
  paceOf,
  paceRemainingPercent,
  remainingPercent,
} from "@t3tools/shared/usageLimits";
import { formatDuration, limitsNotice } from "@t3tools/shared/usageLimitsCopy";
import { Link } from "@tanstack/react-router";
import { msg, useGT, useLocale, useMessages } from "gt-react";
import { ChevronDownIcon } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { usePrimarySettings } from "../../hooks/useSettings";
import { useNowMinute } from "../../hooks/useNowMinute";
import { useEnvironmentScope } from "../../state/session";
import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";
import { useFormattingLocale } from "../../i18n/I18nProvider";
import { formatContextWindowTokens } from "../../lib/contextWindow";
import { cn } from "../../lib/utils";
import { formatUpcomingTimestamp } from "../../timestampFormat";
import { Button } from "../ui/button";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import { UsageAccessDialog } from "../usage/UsageAccessDialog";
import { SegmentedBatteryBar, limitHealthTextClass } from "../usage/UsageLimits";
import { formatContextWindowCompactionMessage } from "./compaction.logic";
import { buildContextUsageBreakdown } from "./ThreadDetailsContext.logic";
import { ThreadDetailsContextBody } from "./ThreadDetailsContextInsights";
import { ThreadDetailsSection } from "./ThreadDetailsSection";
import {
  groupCompactLimitWindows,
  nextPoolReset,
  poolSources,
  resolveThreadDetailsLimits,
  resolveThreadHttpQuotas,
} from "./ThreadDetailsUsage.logic";

const PACE_LABEL: Record<LimitPace, string> = {
  ahead: msg("Ahead of pace"),
  on: msg("On pace"),
  under: msg("Under pace"),
};

export interface ThreadDetailsUsageInput {
  readonly providerInstanceId: ProviderInstanceId | null;
  readonly model: string | null;
  readonly providers: readonly ServerProvider[];
  readonly sources: UsageLimitSourceSnapshots;
  readonly contextWindow: ContextWindowSnapshot | null;
}

export type UsageTone = "error" | "warning" | null;

type SidebarLimitEntry =
  | {
      readonly kind: "pool";
      readonly key: string;
      readonly label: string;
      readonly window: LimitPoolWindow;
    }
  | {
      readonly kind: "window";
      readonly key: string;
      readonly label: string;
      readonly window: ServerProviderUsageWindow;
      readonly accountLabel?: string;
    };

/** The selected provider's limit windows. Each row reads as room left and opens the usage page. */
export function ThreadDetailsUsage({
  environmentId,
  providerInstanceId,
  model,
  providers,
  sources,
}: Omit<ThreadDetailsUsageInput, "contextWindow"> & { readonly environmentId: EnvironmentId }) {
  const gt = useGT();
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);
  const resolved = resolveThreadDetailsLimits(providerInstanceId, model, providers, sources, now);
  const quotas = resolveThreadHttpQuotas(providerInstanceId, sources);
  if (!resolved && quotas.length === 0) return null;

  const activeProvider = providers.find((entry) => entry.instanceId === providerInstanceId);
  const driver = activeProvider?.driver;
  const needsAccess =
    resolved?.kind === "instance" &&
    resolved.limits.needsUsageAccess &&
    providerInstanceId !== null;
  const instanceNotice =
    resolved?.kind === "instance" && !needsAccess && quotas.length === 0
      ? limitsNotice(resolved.limits)
      : null;

  const entries: SidebarLimitEntry[] = [];
  if (resolved?.kind === "pool") {
    for (const window of resolved.windows) {
      entries.push({ kind: "pool", key: `pool:${window.id}`, label: window.label, window });
    }
  } else if (
    resolved?.kind === "instance" &&
    !needsAccess &&
    (quotas.length === 0 || limitsNotice(resolved.limits) === null)
  ) {
    for (const window of resolved.limits.windows) {
      entries.push({ kind: "window", key: `win:${window.id}`, label: window.label, window });
    }
  }
  for (const { key, accountLabel, window } of quotas) {
    entries.push({ kind: "window", key, label: window.label, window, accountLabel });
  }
  const groups = groupCompactLimitWindows(entries, (entry) => entry.label);

  return (
    <ThreadDetailsSection
      headingId="thread-details-usage-heading"
      title={gt`Usage limits`}
      showHeading={false}
      data-thread-details-compact-rows
    >
      {needsAccess ? (
        <div className="grid grid-cols-[auto_minmax(3rem,1fr)_auto] gap-x-3 text-xs">
          <UsageAccessRow
            environmentId={environmentId}
            instanceId={providerInstanceId}
            providers={providers}
          />
        </div>
      ) : instanceNotice !== null && resolved?.kind === "instance" ? (
        <div className="grid grid-cols-[auto_minmax(3rem,1fr)_auto] gap-x-3 text-xs">
          <InstanceNoticeRow limits={resolved.limits} />
        </div>
      ) : (
        <div className="mx-1 flex flex-col gap-1.5 rounded-lg bg-muted/40 px-2 py-1.5">
          {groups.map((group, groupIndex) => (
            <div
              key={group.groupName ?? `flat:${groupIndex}`}
              className={cn(
                "flex flex-col gap-0.5",
                groupIndex > 0 && "border-t border-border/40 pt-1",
              )}
            >
              {group.groupName !== null ? (
                <span className="px-1 text-3xs leading-tight font-medium text-foreground/85">
                  {group.groupName}
                </span>
              ) : null}
              <div className="flex flex-col">
                {group.items.map(({ item, name, badge }) =>
                  item.kind === "pool" ? (
                    <PoolRow
                      key={item.key}
                      window={item.window}
                      now={now}
                      shortLabel={group.groupName !== null ? (badge ?? name) : name}
                      isBadge={badge !== null}
                      driver={driver}
                    />
                  ) : (
                    <LimitRow
                      key={item.key}
                      window={item.window}
                      now={now}
                      accountLabel={item.accountLabel}
                      shortLabel={group.groupName !== null ? (badge ?? name) : name}
                      isBadge={badge !== null}
                      driver={driver}
                    />
                  ),
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </ThreadDetailsSection>
  );
}

/** Within a day the clock time reads best; further out, the date. */
function formatResetAt(resetsAt: number, now: number, locale: string) {
  const options: Intl.DateTimeFormatOptions =
    resetsAt - now < 24 * 60 * 60 * 1000
      ? { hour: "2-digit", minute: "2-digit", hourCycle: "h23" }
      : { month: "numeric", day: "numeric" };
  return new Intl.DateTimeFormat(locale, options).format(new Date(resetsAt));
}

function InstanceNoticeRow({ limits }: { readonly limits: ServerProviderUsageLimits }) {
  const gt = useGT();
  const m = useMessages();
  const notice = limitsNotice(limits, m);
  if (!notice) return null;
  return (
    <UsageRow
      label={gt({ context: "usage limits row label" })`Limits`}
      fill={null}
      tone={null}
      value={gt`Unavailable`}
      description={[notice]}
      tooltip={<span className="text-foreground">{notice}</span>}
      opensUsage
    />
  );
}

/** Limits that need T3 to read the agent's sign-in, which the user has not allowed yet. */
function UsageAccessRow({
  environmentId,
  instanceId,
  providers,
}: {
  readonly environmentId: EnvironmentId;
  readonly instanceId: ProviderInstanceId;
  readonly providers: readonly ServerProvider[];
}) {
  const gt = useGT();
  const [open, setOpen] = useState(false);
  const canAnswer = useEnvironmentScope(environmentId, AuthProvidersManageScope);
  const provider = providers.find((entry) => entry.instanceId === instanceId);
  if (provider === undefined) return null;
  return (
    <>
      <div className="col-span-3 grid h-6 grid-cols-subgrid items-center px-2.5">
        <span className="text-muted-foreground">
          {gt({ context: "usage limits row label" })`Limits`}
        </span>
        <span className="col-span-2 text-end">
          {canAnswer ? (
            <Button size="micro" variant="outline" onClick={() => setOpen(true)}>
              {gt({ context: "allow reading an agent's usage limits" })`Set up`}
            </Button>
          ) : (
            <span className="text-muted-foreground">{gt`Unavailable`}</span>
          )}
        </span>
      </div>
      {open ? (
        <UsageAccessDialog
          prompts={[
            {
              environmentId,
              environmentLabel: "",
              instanceId,
              driver: provider.driver,
            },
          ]}
          onOpenChange={setOpen}
        />
      ) : null}
    </>
  );
}

/** The thread's context window. The bar fills as context is used; the tick marks auto-compaction. */
export function ThreadDetailsContext({
  usage,
  threadRef,
}: {
  readonly usage: ContextWindowSnapshot;
  readonly threadRef?: ScopedThreadRef | undefined;
}) {
  const [expanded, setExpanded] = useState(true);
  const detailsId = useId();
  const rawMaxTokens = usage.maxTokens != null && usage.maxTokens > 0 ? usage.maxTokens : null;
  const threshold = usage.autoCompactThreshold ?? null;
  const usesCompactWindow =
    threshold !== null && threshold > 0 && (rawMaxTokens === null || threshold < rawMaxTokens);
  const maxTokens = usesCompactWindow ? threshold : rawMaxTokens;
  const used =
    maxTokens !== null
      ? Math.round(Math.max(0, Math.min(100, (usage.usedTokens / maxTokens) * 100)))
      : null;
  const remainingTokens =
    maxTokens !== null
      ? Math.max(0, maxTokens - usage.usedTokens)
      : usage.remainingTokens !== null && usage.remainingTokens >= 0
        ? usage.remainingTokens
        : null;
  const thresholdPercent =
    !usesCompactWindow &&
    maxTokens !== null &&
    threshold !== null &&
    threshold > 0 &&
    threshold < maxTokens
      ? Math.round((threshold / maxTokens) * 100)
      : null;
  const tick =
    !usesCompactWindow &&
    maxTokens !== null &&
    threshold !== null &&
    threshold > 0 &&
    threshold < maxTokens
      ? (threshold / maxTokens) * 100
      : null;
  const effectiveUsage: ContextWindowSnapshot = usesCompactWindow
    ? {
        ...usage,
        maxTokens,
        remainingTokens,
        usedPercentage: used,
      }
    : usage;
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const formattingLocale = useFormattingLocale();
  const usedTokens = formatContextWindowTokens(usage.usedTokens, formattingLocale);
  const tone: UsageTone =
    used === null ? null : used >= 90 ? "error" : used >= 80 ? "warning" : null;
  const breakdown = buildContextUsageBreakdown(usage);
  const hasDetails = breakdown.rows.length > 0 || threadRef !== undefined;
  return (
    <ThreadDetailsSection
      headingId="thread-details-context-heading"
      title={gt`Context window`}
      showHeading={false}
      data-thread-details-compact-rows
    >
      <div className="grid grid-cols-[auto_minmax(3rem,1fr)_auto] gap-x-3 text-xs">
        <UsageRow
          label={gt({ context: "context window row label" })`Context`}
          fill={hasDetails && expanded ? null : used}
          tone={tone}
          tick={hasDetails && expanded ? null : tick}
          muted
          expanded={hasDetails ? expanded : undefined}
          controlsId={hasDetails ? detailsId : undefined}
          onToggle={hasDetails ? () => setExpanded((open) => !open) : undefined}
          value={
            maxTokens !== null
              ? hasDetails && expanded
                ? ""
                : `${usedTokens} / ${formatContextWindowTokens(maxTokens, formattingLocale)}`
              : usedTokens
          }
          ariaValue={used !== null ? gt`${{ used }}% used` : gt`${{ usedTokens }} tokens used`}
          tooltip={
            <>
              <span className="text-foreground">
                {used !== null
                  ? gt`Context: ${{ used }}% used`
                  : gt`Context: ${{ usedTokens }} tokens used`}
              </span>
              {maxTokens !== null ? (
                <span className="text-muted-foreground">
                  {gt`${{ used: usage.usedTokens.toLocaleString(locale) }} of ${{ max: maxTokens.toLocaleString(locale) }} tokens`}
                </span>
              ) : null}
              {threshold !== null && threshold > 0 ? (
                <span className="text-muted-foreground">
                  {formatContextWindowCompactionMessage(threshold, m)}
                </span>
              ) : null}
            </>
          }
        />
        {hasDetails && expanded ? (
          <div
            id={detailsId}
            data-thread-details-context-panel
            className="col-span-3 mx-1 mt-1 flex flex-col gap-2 rounded-lg bg-muted/35 px-2.5 py-2"
          >
            <ThreadDetailsContextBody
              usage={effectiveUsage}
              breakdown={breakdown}
              remainingTokens={remainingTokens}
              threshold={usesCompactWindow ? null : threshold}
              thresholdPercent={thresholdPercent}
              tick={tick}
              threadRef={threadRef}
            />
          </div>
        ) : null}
      </div>
    </ThreadDetailsSection>
  );
}

function CompactLimitMeterRow({
  label,
  shortLabel,
  isBadge = false,
  fill,
  tick = null,
  value,
  ariaValue = value,
  description = [],
  tooltip,
  brandColor,
  driver,
  resetLabel = null,
}: {
  readonly resetLabel?: string | null;
  readonly label: string;
  readonly shortLabel: string;
  readonly isBadge?: boolean;
  readonly fill: number;
  readonly tick?: number | null;
  readonly value: string;
  readonly ariaValue?: string;
  readonly description?: readonly string[];
  readonly tooltip: ReactNode;
  readonly brandColor?: string | undefined;
  readonly driver?: ServerProvider["driver"] | undefined;
}) {
  const gt = useGT();
  const descriptionId = useId();
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Link
            to="/usage"
            aria-label={gt`${{ label }}: ${{ value: ariaValue }}`}
            aria-describedby={description.length > 0 ? descriptionId : undefined}
            className="group flex h-5 items-center gap-2 rounded-md px-1 text-start outline-none transition-colors hover:bg-black/[0.04] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring active:bg-black/[0.06] data-popup-open:bg-black/[0.04] dark:hover:bg-white/[0.08] dark:active:bg-white/[0.12] dark:data-popup-open:bg-white/[0.08]"
          />
        }
      >
        {isBadge ? (
          <span className="inline-flex w-7 shrink-0 justify-center rounded-xs bg-foreground/8 px-1 py-px text-3xs leading-tight font-medium text-muted-foreground">
            {shortLabel}
          </span>
        ) : (
          <span className="w-14 shrink-0 truncate text-2xs text-muted-foreground group-hover:text-foreground">
            {shortLabel}
          </span>
        )}
        <span className="min-w-0 flex-1">
          <SegmentedBatteryBar
            percent={fill}
            size="sm"
            tick={tick}
            brandColor={brandColor}
            driver={driver}
          />
        </span>
        <span
          className={cn(
            "w-8 shrink-0 text-end text-2xs font-semibold tabular-nums",
            limitHealthTextClass(fill),
          )}
        >
          {value}
        </span>
        {resetLabel ? (
          <span className="w-9 shrink-0 text-end text-3xs text-muted-foreground tabular-nums">
            {resetLabel}
          </span>
        ) : null}
        {description.length > 0 ? (
          <span id={descriptionId} hidden>
            {description.join(". ")}
          </span>
        ) : null}
      </TooltipTrigger>
      <TooltipPopup side="left" sideOffset={16}>
        <div className="flex flex-col gap-0.5">
          {tooltip}
          <span className="text-muted-foreground">{gt`Open usage`}</span>
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}

function LimitRow({
  window,
  now,
  accountLabel,
  shortLabel,
  isBadge = false,
  brandColor,
  driver,
}: {
  readonly window: ServerProviderUsageWindow;
  readonly now: number;
  readonly accountLabel?: string | undefined;
  readonly shortLabel: string;
  readonly isBadge?: boolean;
  readonly brandColor?: string | undefined;
  readonly driver?: ServerProvider["driver"] | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const left = remainingPercent(window);
  const pace = paceOf(window, now);
  const timeLeft = paceRemainingPercent(window, now);
  const resetsAt = window.resetsAt ? Date.parse(window.resetsAt) : Number.NaN;
  const details = [
    accountLabel || null,
    pace && timeLeft !== null
      ? `${m(PACE_LABEL[pace])} · ${gt`${{ timeLeft }}% of the window left`}`
      : null,
    window.resetsAt && resetsAt > now
      ? gt`Resets in ${{ duration: formatDuration(resetsAt - now, m) }} · ${{ time: formatUpcomingTimestamp(window.resetsAt, timestampFormat, now, undefined, m) }}`
      : null,
  ].filter((detail) => detail !== null);
  return (
    <CompactLimitMeterRow
      label={window.label}
      shortLabel={shortLabel}
      isBadge={isBadge}
      fill={left}
      tick={timeLeft}
      value={`${left}%`}
      ariaValue={gt`${{ left }}% left`}
      description={details}
      brandColor={brandColor}
      driver={driver}
      resetLabel={resetsAt > now ? formatResetAt(resetsAt, now, locale) : null}
      tooltip={
        <>
          <span className="text-foreground">
            {gt`${{ label: window.label }}: ${{ left }}% left`}
          </span>
          {details.map((detail) => (
            <span key={detail} className="text-muted-foreground">
              {detail}
            </span>
          ))}
        </>
      }
    />
  );
}

function PoolRow({
  window,
  now,
  shortLabel,
  isBadge = false,
  brandColor,
  driver,
}: {
  readonly window: LimitPoolWindow;
  readonly now: number;
  readonly shortLabel: string;
  readonly isBadge?: boolean;
  readonly brandColor?: string | undefined;
  readonly driver?: ServerProvider["driver"] | undefined;
}) {
  const gt = useGT();
  const m = useMessages();
  const locale = useLocale();
  const timestampFormat = usePrimarySettings((settings) => settings.timestampFormat);
  const left = window.remainingPercent;
  const accounts = window.members.length;
  const from = poolSources(window);
  const sourceLabels = [...from.hubs, ...(from.signedIn ? [gt`Signed-in accounts`] : [])];
  const next = nextPoolReset(window, now);
  const resetsAt = next?.member.window.resetsAt;
  const reset =
    next && resetsAt
      ? {
          duration: formatDuration(next.at - now, m),
          time: formatUpcomingTimestamp(resetsAt, timestampFormat, now, undefined, m),
        }
      : null;
  const details = [
    window.pace ? m(PACE_LABEL[window.pace]) : null,
    next && reset
      ? accounts > 1
        ? gt`+${{ percent: next.restoresPercent }}% in ${{ duration: reset.duration }} · ${{ time: reset.time }}`
        : gt`Resets in ${{ duration: reset.duration }} · ${{ time: reset.time }}`
      : null,
    sourceLabels.length > 0 ? gt`From ${{ sources: sourceLabels.join(", ") }}` : null,
  ].filter((detail) => detail !== null);
  return (
    <CompactLimitMeterRow
      label={window.label}
      shortLabel={shortLabel}
      isBadge={isBadge}
      fill={left}
      tick={window.paceRemainingPercent}
      value={`${left}%`}
      ariaValue={gt`${{ left }}% left`}
      description={details}
      brandColor={brandColor}
      driver={driver}
      resetLabel={next ? formatResetAt(next.at, now, locale) : null}
      tooltip={
        <>
          <span className="text-foreground">
            {accounts > 1
              ? gt`${{ label: window.label }}: ${{ left }}% left across ${{ accounts }} accounts`
              : gt`${{ label: window.label }}: ${{ left }}% left`}
          </span>
          {details.map((detail) => (
            <span key={detail} className="text-muted-foreground">
              {detail}
            </span>
          ))}
        </>
      }
    />
  );
}

/** One label, hairline, and value row; the whole row opens the details tooltip. With `opensUsage` it links to the usage page. */
export function UsageRow({
  label,
  fill,
  tone,
  tick = null,
  value,
  ariaValue = value,
  description = [],
  tooltip,
  muted = false,
  opensUsage = false,
  expanded,
  controlsId,
  onToggle,
}: {
  readonly label: string;
  /** Bar fill from 0 to 100. Null hides the bar. */
  readonly fill: number | null;
  readonly tone: UsageTone;
  /** A marker on the bar, from 0 to 100. */
  readonly tick?: number | null;
  readonly value: string;
  readonly ariaValue?: string;
  /** Tooltip details a screen reader announces after the row's name. */
  readonly description?: readonly string[];
  readonly tooltip: ReactNode;
  readonly muted?: boolean;
  readonly opensUsage?: boolean;
  readonly expanded?: boolean | undefined;
  readonly controlsId?: string | undefined;
  readonly onToggle?: (() => void) | undefined;
}) {
  const gt = useGT();
  const descriptionId = useId();
  const interactive = opensUsage || onToggle !== undefined;
  const rowProps = {
    "aria-label": gt`${{ label }}: ${{ value: ariaValue }}`,
    "aria-describedby": description.length > 0 ? descriptionId : undefined,
    className: cn(
      "col-span-3 grid h-6 grid-cols-subgrid items-center rounded-lg px-2.5 text-start outline-none hover:bg-black/[0.035] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-popup-open:bg-black/[0.035] dark:hover:bg-white/[0.08] dark:data-popup-open:bg-white/[0.08]",
      interactive
        ? "group cursor-pointer active:bg-black/[0.06] dark:active:bg-white/[0.12]"
        : "cursor-default",
    ),
  };
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          opensUsage ? (
            <Link to="/usage" {...rowProps} />
          ) : onToggle !== undefined ? (
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={controlsId}
              onClick={onToggle}
              {...rowProps}
            />
          ) : (
            <div tabIndex={0} {...rowProps} />
          )
        }
      >
        <span className="flex max-w-28 items-center gap-1 truncate text-muted-foreground group-hover:text-foreground">
          {onToggle !== undefined ? (
            <ChevronDownIcon
              aria-hidden
              className={cn(
                "size-3 shrink-0 text-muted-foreground/70 transition-transform",
                !expanded && "-rotate-90",
              )}
            />
          ) : null}
          <span className="truncate">{label}</span>
        </span>
        {fill !== null ? (
          <span className="relative h-[3px] rounded-full bg-muted-foreground/30 dark:bg-muted-foreground/20">
            {fill > 0 ? (
              <span
                className={cn(
                  "absolute inset-y-0 left-0 rounded-full",
                  tone === "error"
                    ? "bg-error"
                    : tone === "warning"
                      ? "bg-warning"
                      : muted
                        ? "bg-muted-foreground"
                        : "bg-foreground/80",
                )}
                style={{ width: `max(${fill}%, 6px)` }}
              />
            ) : null}
            {tick !== null ? (
              <span
                aria-hidden
                className="absolute -top-[3px] h-[9px] w-px -translate-x-1/2 bg-foreground/75"
                style={{ left: `clamp(0.5px, ${tick}%, calc(100% - 0.5px))` }}
              />
            ) : null}
          </span>
        ) : null}
        <span
          className={cn(
            // Text-only rows span the bar column so they never widen the shared value column.
            "text-end font-medium whitespace-nowrap tabular-nums",
            fill === null && "col-span-2",
            tone === "error"
              ? "text-error-foreground"
              : tone === "warning"
                ? "text-warning-foreground"
                : fill === null
                  ? "text-muted-foreground"
                  : "text-foreground/80",
          )}
        >
          {value}
        </span>
        {description.length > 0 ? (
          <span id={descriptionId} hidden>
            {description.join(". ")}
          </span>
        ) : null}
      </TooltipTrigger>
      {/* Rows sit 8px inside the card; clear its edge instead of overlapping it. */}
      <TooltipPopup side="left" sideOffset={16}>
        <div className="flex flex-col gap-0.5">
          {tooltip}
          {opensUsage ? <span className="text-muted-foreground">{gt`Open usage`}</span> : null}
        </div>
      </TooltipPopup>
    </Tooltip>
  );
}
