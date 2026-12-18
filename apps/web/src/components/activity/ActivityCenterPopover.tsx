import { useAtomValue } from "@effect/atom-react";
import { useNavigate } from "@tanstack/react-router";
import {
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
} from "@t3tools/shared/usageLimits";
import { useGT } from "gt-react";
import {
  AlertCircleIcon,
  AlertTriangleIcon,
  BellDotIcon,
  BellIcon,
  CheckCircle2Icon,
  FilterIcon,
  HandIcon,
  HomeIcon,
  LoaderCircleIcon,
  PanelsTopLeftIcon,
  RotateCcwIcon,
  XIcon,
} from "lucide-react";
import { useState } from "react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { cn } from "../../lib/utils";
import { useProjects } from "../../state/entities";
import { environmentPresentations } from "../../state/presentation";
import { environmentThreadShells } from "../../state/threads";
import { providerClients } from "../settings/providerDriverMeta";
import { Button } from "../ui/button";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import { SidebarMenuButton } from "../ui/sidebar";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  dismissDecisionKey,
  restoreAllDismissedDecisions,
  useDismissedDecisionKeys,
} from "../../workspace/decisionQueue";
import {
  T3GlassLens,
  useWebGL2GlassActive,
} from "../../workspace/liquid-glass-ui/T3LiquidGlassAdapter";
import {
  type ActivityCategory,
  type ActivityItem,
  collectActivityItems,
  deriveActivityBadge,
} from "./activityCenter.logic";

export function ActivityCenterButton({
  needsYouCount = 0,
  needsYouOnly = false,
  onNeedsYouOnlyChange,
}: {
  readonly needsYouCount?: number;
  readonly needsYouOnly?: boolean;
  readonly onNeedsYouOnlyChange?: (value: boolean) => void;
}) {
  const gt = useGT();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<ActivityCategory | "all">("all");
  const webglGlassActive = useWebGL2GlassActive();
  const dismissedKeys = useDismissedDecisionKeys();
  const live = useAtomValue(environmentThreadShells.threadShellsAtom);
  const quiet = useAtomValue(environmentThreadShells.quietThreadShellsAtom);
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const projects = useProjects();
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);

  const projectMap = new Map(projects.map((p) => [`${p.environmentId}:${p.id}`, p.title] as const));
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

  const { items, counts, dismissedCount } = collectActivityItems({
    threads: [...quiet, ...live],
    projectTitleOf: (envId, projId) => projectMap.get(`${envId}:${projId}`) ?? "",
    quotaAlerts,
    dismissedKeys,
  });

  const { count: badgeCount, urgent: hasUrgentActivity } = deriveActivityBadge(counts);
  const visibleItems = filter === "all" ? items : items.filter((item) => item.category === filter);

  const dismissItem = (dismissKey: string) => {
    dismissDecisionKey(dismissKey);
  };

  const restoreAllDismissed = () => {
    restoreAllDismissedDecisions();
  };

  const handleSelectItem = (item: ActivityItem) => {
    setOpen(false);
    if (item.category === "low_quota") {
      void navigate({ to: "/usage" });
      return;
    }
    if (item.environmentId && item.threadId) {
      void navigate({
        to: "/$environmentId/$threadId",
        params: { environmentId: item.environmentId, threadId: item.threadId },
      });
    }
  };

  const label = gt`Activity center`;
  const hasNeedsYou = needsYouCount > 0 || counts.needs_you > 0;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <div className="relative inline-flex shrink-0">
        <SharedTooltipTrigger
          label={label}
          side="bottom"
          render={
            <PopoverTrigger
              render={
                <SidebarMenuButton
                  aria-label={label}
                  size="icon"
                  isActive={needsYouOnly}
                  className="size-7 shrink-0"
                >
                  {hasNeedsYou ? (
                    <BellDotIcon className={cn(needsYouOnly && "text-warning")} />
                  ) : (
                    <BellIcon />
                  )}
                </SidebarMenuButton>
              }
            />
          }
        />
        {badgeCount > 0 ? (
          <span
            aria-hidden="true"
            className={cn(
              "pointer-events-none absolute -top-0.5 -right-0.5 z-20 flex h-3.5 min-w-3.5 items-center justify-center rounded-full px-1 text-3xs font-semibold leading-none ring-2 ring-sidebar tabular-nums",
              hasUrgentActivity
                ? "bg-destructive text-white"
                : "bg-primary text-primary-foreground",
            )}
          >
            {badgeCount > 9 ? "9+" : badgeCount}
          </span>
        ) : null}
      </div>
      <PopoverPopup side="bottom" align="end" sideOffset={8}>
        <div className="w-80 space-y-2 text-foreground">
          <div className="flex items-center justify-between border-b border-border/60 pb-2">
            <span className="text-xs font-semibold text-foreground">{label}</span>
            <div className="flex items-center gap-1">
              {onNeedsYouOnlyChange && (needsYouCount > 0 || needsYouOnly) ? (
                <Button
                  type="button"
                  size="xs"
                  variant={needsYouOnly ? "secondary" : "ghost"}
                  aria-pressed={needsYouOnly}
                  onClick={() => onNeedsYouOnlyChange(!needsYouOnly)}
                >
                  <FilterIcon aria-hidden="true" className="size-3" />
                  {gt`Sidebar filter`}
                </Button>
              ) : null}
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => {
                  setOpen(false);
                  void navigate({ to: "/home" });
                }}
              >
                <HomeIcon aria-hidden="true" className="size-3" />
                {gt`Overview`}
              </Button>
              <Button
                type="button"
                size="xs"
                variant="ghost"
                onClick={() => {
                  setOpen(false);
                  void navigate({ to: "/agent-board" });
                }}
              >
                <PanelsTopLeftIcon aria-hidden="true" className="size-3" />
                {gt`Task orchestration`}
              </Button>
            </div>
          </div>
          <div
            role="radiogroup"
            data-activity-filter=""
            aria-label={gt`Activity filter`}
            data-glass-host={webglGlassActive ? "" : undefined}
            className="relative isolate flex flex-wrap gap-1 border-b border-border/50 pb-2 text-3xs"
          >
            <T3GlassLens value={filter} />
            {(
              [
                { id: "all", label: gt`All`, count: items.length },
                { id: "needs_you", label: gt`Needs you`, count: counts.needs_you },
                { id: "running", label: gt`Running`, count: counts.running },
                { id: "failed", label: gt`Failed`, count: counts.failed },
                { id: "low_quota", label: gt`Quotas`, count: counts.low_quota },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                role="radio"
                aria-checked={filter === tab.id}
                onClick={() => setFilter(tab.id)}
                className={cn(
                  "relative inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium transition-colors",
                  filter === tab.id
                    ? "text-primary"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {filter === tab.id ? (
                  <span
                    data-glass-highlight=""
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-md bg-primary/12 [[data-glass-moving]_&]:opacity-0"
                  />
                ) : null}
                <span className="relative z-20 inline-flex items-center gap-1">
                  <span>{tab.label}</span>
                  {tab.count > 0 ? <span className="tabular-nums">{tab.count}</span> : null}
                </span>
              </button>
            ))}
          </div>
          <div className="max-h-80 overflow-y-auto">
            {visibleItems.length === 0 ? (
              <div className="flex flex-col items-center gap-1.5 py-6 text-center text-xs text-muted-foreground">
                <CheckCircle2Icon aria-hidden="true" className="size-5 text-success/70" />
                <span>{gt`All quiet across your projects`}</span>
              </div>
            ) : (
              <ul className="space-y-1">
                {visibleItems.map((item) => (
                  <li
                    key={`${item.category}:${item.id}`}
                    className="group/item flex items-center gap-1"
                  >
                    <button
                      type="button"
                      onClick={() => handleSelectItem(item)}
                      className="flex min-w-0 flex-1 items-start gap-2 rounded-lg px-2 py-2 text-left transition-colors hover:bg-accent/70"
                    >
                      <span className="mt-0.5 shrink-0">
                        {item.category === "needs_you" ? (
                          <HandIcon aria-hidden="true" className="size-3.5 text-warning" />
                        ) : item.category === "running" ? (
                          <LoaderCircleIcon
                            aria-hidden="true"
                            className="size-3.5 text-primary motion-safe:animate-status-spin"
                          />
                        ) : item.category === "failed" ? (
                          <AlertCircleIcon
                            aria-hidden="true"
                            className="size-3.5 text-destructive"
                          />
                        ) : (
                          <AlertTriangleIcon
                            aria-hidden="true"
                            className="size-3.5 text-destructive"
                          />
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs font-medium text-foreground">
                          {item.title}
                        </span>
                        {item.subtitle ? (
                          <span className="block truncate text-2xs text-muted-foreground">
                            {item.subtitle}
                          </span>
                        ) : null}
                      </span>
                    </button>
                    <button
                      type="button"
                      aria-label={gt`Ignore notification`}
                      onClick={() => dismissItem(item.dismissKey)}
                      className="inline-flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-60 transition-opacity hover:bg-muted hover:text-foreground hover:opacity-100 group-hover/item:opacity-100"
                    >
                      <XIcon aria-hidden="true" className="size-3" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
          {dismissedCount > 0 ? (
            <div className="flex items-center justify-between border-t border-border/50 pt-2 text-2xs text-muted-foreground">
              <span className="tabular-nums">{gt`Ignored ${{ count: dismissedCount }}`}</span>
              <button
                type="button"
                onClick={restoreAllDismissed}
                className="inline-flex items-center gap-1 font-medium text-primary hover:underline"
              >
                <RotateCcwIcon aria-hidden="true" className="size-3" />
                <span>{gt`Restore all`}</span>
              </button>
            </div>
          ) : null}
        </div>
      </PopoverPopup>
    </Popover>
  );
}
