import { ChatGptUsageButton } from "../settings/ChatGptUsageButton";
import { usesChatGptSharing } from "@t3tools/shared/usageLimits";
import { RefreshIcon } from "~/components/ui/refresh-icon";
import { useAtomValue } from "@effect/atom-react";
import { Atom } from "effect/reactivity";
import {
  USAGE_CONTRACT_VERSION,
  type EnvironmentId,
  type UsageProviderKind,
  type UsageSummaryInput,
} from "@t3tools/contracts";
import {
  ArrowDownToLineIcon,
  ArrowUpFromLineIcon,
  BarChart3Icon,
  ChevronDownIcon,
  CircleAlertIcon,
  CpuIcon,
  InfoIcon,
  LayersIcon,
  SlidersHorizontalIcon,
  ZapIcon,
} from "lucide-react";
import { T, useGT, useLocale, useMessages, Var, plural, part } from "gt-react";
import { Fragment, type ReactNode, useEffect, useEffectEvent, useId, useRef, useState } from "react";
import { settlePromise } from "@t3tools/client-runtime/state/runtime";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Cause from "effect/Cause";
import { environmentIdsKey, refreshUsageLimits } from "@t3tools/client-runtime/state/usage";
import {
  updatingProvidersLabel,
  usageEnvironmentProgress,
  usageLoadingState,
} from "@t3tools/client-runtime/state/usage-progress";

import {
  isCompatibleUsageContractVersion,
  isModelCostUnknown,
  type DailyTotals,
  type HourlyTotals,
  type MergedUsage,
} from "@t3tools/shared/usageMerge";

import { cn } from "../../lib/utils";
import {
  handleHighlightedPinKeyDown,
  isPinnedSectionBoundary,
  useSetEnvironmentPinned,
} from "../../hooks/useEnvironmentPin";
import { useOrderWhileOpen } from "../../hooks/useOrderWhileOpen";
import { usePrimarySettings } from "../../hooks/useSettings";
import { resolveHour12 } from "../../timestampFormat";
import { appAtomRegistry } from "~/rpc/atomRegistry";
import { environmentPresentations } from "../../state/presentation";
import { primaryServerKeybindingsAtom, serverEnvironment } from "../../state/server";
import { isCommandPaletteOpen } from "../../commandPaletteBus";
import { isModelPickerOpen } from "../../modelPickerVisibility";
import { shortcutLabelForCommand } from "../../keybindings";
import { useUsage, withoutProviders, type EnvironmentUsageStatus } from "../../state/usage";
import { useAtomCommand } from "../../state/use-atom-command";
import {
  enumerateDays,
  enumerateHourStarts,
  formatCount,
  formatDateTimeShort,
  formatDayShort,
  formatPercent,
  formatTokens,
  formatUsd,
  makeWindow,
} from "@t3tools/shared/usageFormat";
import { formatUsageContractMismatch, usageSourceMessages } from "@t3tools/shared/usageFormatCopy";
import { Button, InlineButton } from "../ui/button";
import { ProjectPinButton } from "../ProjectPinButton";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import {
  Menu,
  MenuCheckboxItem,
  MenuItem,
  MenuPopup,
  MenuSeparator,
  MenuTrigger,
} from "../ui/menu";
import { ScrollArea } from "../ui/scroll-area";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { useNavigateToMainApp } from "../sidebar/mainAppLocation";
import { SidebarInset } from "../ui/sidebar";
import { Skeleton } from "../ui/skeleton";
import { Toggle, ToggleGroup } from "../ui/toggle-group";
import { Popover, PopoverPopup, PopoverTrigger } from "../ui/popover";
import {
  WorkspaceBreadcrumb,
  WorkspaceBreadcrumbItem,
  WorkspaceBreadcrumbSeparator,
  WorkspaceBreadcrumbText,
} from "../WorkspaceBreadcrumb";
import { WorkspacePageContainer } from "../WorkspacePageContainer";
import { UsageAccessQuestion, type UsageAccessPrompt } from "./UsageAccessDialog";
import { UsageLimitsSection } from "./UsageLimits";
import { UsagePriceOverrides } from "./UsagePriceOverrides";
import { PulseProjectStrip } from "../../workspace/PulseProjectStrip";
import {
  T3GlassToolbarLayer,
  useWebGL2GlassActive,
} from "../../workspace/liquid-glass-ui/T3LiquidGlassAdapter";
import { OpticalChartLens, useOpticalGlass } from "../../workspace/useOpticalGlass";
import { useReducedTransparency, useUiStyle } from "../../workspace/uiStyleStore";
import { UsageProviderChart } from "./UsageProviderChart";
import { SpeedPremium, UsageModelDialog } from "./UsageModelDialog";
import {
  collectPeriodExtras,
  type PeriodExtrasMap,
  UsageActivityHeatmap,
  UsageCacheTrendChart,
  UsageInputOutputChart,
  UsageModelEfficiencyCard,
} from "./UsageAnalyticsCharts";
import { UsageDonutChart } from "./UsageDonutChart";
import { UsageShareBar } from "./UsageShareBar";
import {
  breakdownHourLabel,
  costTypeSegments,
  modelShare,
  sortModelsByTokens,
  speedCostSegments,
  tokenTypeSegments,
} from "./usageBreakdown";
import {
  METRIC_OPTIONS,
  WINDOW_OPTIONS,
  resolveUsageShortcut,
  type UsageMetric,
} from "./usageShortcuts";
import {
  PROVIDER_ORDER,
  PROVIDER_PRESENTATION,
  providersWithUsage,
  rankProvidersByMetric,
} from "./usageProviders";
import {
  readUsagePagePreferences,
  saveUsagePagePreferences,
  type UsagePagePreferences,
} from "./usagePagePreferences";
import {
  UsageCustomDateRangePopover,
  formatLocalIsoDate,
  isValidIsoDay,
  makeAllTimeUsageWindow,
  makeCustomUsageWindow,
  makeTodayHourlyUsageWindow,
} from "./UsageCustomDateRangePopover";

const EMPTY_PERIOD_EXTRAS: ReadonlyMap<
  string,
  {
    readonly cacheSavingsUsd: number;
    readonly inputTokens: number;
    readonly outputTokens: number;
    readonly records: number;
  }
> = new Map();

function isUsageMetric(value: string | null | undefined): value is UsageMetric {
  return METRIC_OPTIONS.some((option) => option.value === value);
}

function isUsageWindowDays(value: number): value is UsagePagePreferences["windowDays"] {
  return WINDOW_OPTIONS.some((option) => option.days === value);
}

const providerLabel = (provider: UsageProviderKind) => PROVIDER_PRESENTATION[provider].label;

function usageLoading(
  showingKept: boolean,
  selectedEnvironments: Parameters<typeof usageLoadingState>[0],
  refreshingUsage: boolean,
  hiddenProviders: ReadonlySet<UsageProviderKind>,
) {
  if (showingKept) {
    return { partial: true, everyProvider: true, providers: new Set<UsageProviderKind>() };
  }
  const state = usageLoadingState(selectedEnvironments, refreshingUsage);
  const providers = new Set([...state.providers].filter((p) => !hiddenProviders.has(p)));
  return {
    partial: state.everyProvider || providers.size > 0,
    everyProvider: state.everyProvider,
    providers,
  };
}

/** Keep dialog selection outside UsagePage so opening/closing rerenders only its host. */
const selectedUsageModelKeyAtom = Atom.make<string | null>(null).pipe(
  Atom.keepAlive,
  Atom.withLabel("usage:selected-model-key"),
);

function selectUsageModel(key: string | null): void {
  appAtomRegistry.set(selectedUsageModelKeyAtom, key);
}

function UsageModelDialogHost({
  models,
  onSetPrice,
  ...dialogProps
}: Omit<Parameters<typeof UsageModelDialog>[0], "model" | "onSetPrice" | "onClose"> & {
  readonly models: MergedUsage["models"];
  readonly onSetPrice: (model: string) => void;
}) {
  const selectedKey = useAtomValue(selectedUsageModelKeyAtom);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- clears the shared selected-model atom on unmount
  useEffect(() => () => selectUsageModel(null), []);
  const model =
    selectedKey === null
      ? undefined
      : models.find((candidate) => `${candidate.provider}:${candidate.model}` === selectedKey);
  if (model === undefined) return null;
  return (
    <UsageModelDialog
      {...dialogProps}
      model={model}
      onSetPrice={() => {
        selectUsageModel(null);
        onSetPrice(model.model);
      }}
      onClose={() => selectUsageModel(null)}
    />
  );
}

export function UsagePage() {
  const [preferences, setPreferences] = useState(readUsagePagePreferences);
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const hour12 = usePrimarySettings((settings) => resolveHour12(settings.timestampFormat));
  const gt = useGT();
  const locale = useLocale();
  const m = useMessages();
  const shortcutTitle = (
    option: (typeof METRIC_OPTIONS)[number] | (typeof WINDOW_OPTIONS)[number],
  ) => {
    const shortcut = shortcutLabelForCommand(keybindings, option.command, {
      context: { usagePageOpen: true },
    });
    return shortcut ? gt`${{ label: m(option.label) }} (${{ shortcut }})` : m(option.label);
  };
  const [customPopoverTarget, setCustomPopoverTarget] = useState<"desktop" | "mobile" | null>(null);
  const mobilePeriodTrigger = useRef<HTMLButtonElement>(null);
  const desktopPeriodTrigger = useRef<HTMLButtonElement>(null);
  const openMobileDateOnClose = useRef(false);
  const responsivePeriodFocus = useRef<{
    previous: HTMLButtonElement;
    next: HTMLButtonElement;
  } | null>(null);
  useEffect(() => {
    if (customPopoverTarget === null) {
      const handoff = responsivePeriodFocus.current;
      if (!handoff) return;
      responsivePeriodFocus.current = null;
      const id = requestAnimationFrame(() => {
        const active = document.activeElement;
        if (
          active === document.body ||
          active === handoff.previous ||
          active?.closest("[data-usage-date-picker]")
        ) {
          if (handoff.next.getClientRects().length > 0) handoff.next.focus({ preventScroll: true });
        }
      });
      return () => cancelAnimationFrame(id);
    }
    const previous =
      customPopoverTarget === "mobile" ? mobilePeriodTrigger.current : desktopPeriodTrigger.current;
    const next =
      customPopoverTarget === "mobile" ? desktopPeriodTrigger.current : mobilePeriodTrigger.current;
    if (!previous || !next) return;
    const closeWhenHidden = () => {
      if (previous.getClientRects().length > 0 || next.getClientRects().length === 0) return;
      responsivePeriodFocus.current = { previous, next };
      openMobileDateOnClose.current = false;
      setCustomPopoverTarget(null);
    };
    const observer = new ResizeObserver(closeWhenHidden);
    observer.observe(previous);
    observer.observe(next);
    closeWhenHidden();
    return () => observer.disconnect();
  }, [customPopoverTarget]);
  const [windowSelection, setWindowSelection] = useState(() => {
    const todayIso = formatLocalIsoDate(new Date());
    const defaultCustomSince = makeWindow(30, undefined, "day").sinceDay;
    const customSinceDay = isValidIsoDay(preferences.customSinceDay)
      ? preferences.customSinceDay
      : defaultCustomSince;
    const customUntilDay = isValidIsoDay(preferences.customUntilDay)
      ? preferences.customUntilDay
      : todayIso;
    const mode = preferences.windowMode ?? "preset";
    if (mode === "today") {
      return {
        mode: "today" as const,
        days: preferences.windowDays,
        customSinceDay,
        customUntilDay,
        window: makeTodayHourlyUsageWindow(),
      };
    }
    if (mode === "all") {
      return {
        mode: "all" as const,
        days: preferences.windowDays,
        customSinceDay,
        customUntilDay,
        window: makeAllTimeUsageWindow(),
      };
    }
    if (mode === "custom") {
      return {
        mode: "custom" as const,
        days: preferences.windowDays,
        customSinceDay,
        customUntilDay,
        window: makeCustomUsageWindow(customSinceDay, customUntilDay),
      };
    }
    return {
      mode: "preset" as const,
      days: preferences.windowDays,
      customSinceDay,
      customUntilDay,
      window: makeWindow(
        preferences.windowDays,
        undefined,
        preferences.windowDays === 1 ? "hour" : "day",
      ),
    };
  });
  const metric = preferences.metric;
  const showingLimits = metric === "limits";
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [limitsNow, setLimitsNow] = useState(() => Date.now());
  const refreshingRef = useRef(false);
  const navigateToMainApp = useNavigateToMainApp();
  const [priceDialog, setPriceDialog] = useState<{ readonly model?: string } | null>(null);
  const [selectedEnvironmentIds, setSelectedEnvironmentIds] =
    useState<ReadonlySet<EnvironmentId> | null>(null);
  const hiddenProviders = new Set(preferences.hiddenProviders);
  const {
    mode: windowMode,
    days: windowDays,
    customSinceDay,
    customUntilDay,
    window,
  } = windowSelection;
  const isPast24Hours = windowMode === "preset" && windowDays === 1;
  const {
    merged: answeredUsage,
    environments,
    selectedEnvironments,
    shown,
    isPartial,
    refresh,
  } = useUsage(window, selectedEnvironmentIds, hiddenProviders);
  const [heatmap180dWindow] = useState(() => makeWindow(180, undefined, "day"));
  const useMainWindowForHeatmap =
    windowMode === "all" ||
    (windowMode === "custom" && window.sinceDay < heatmap180dWindow.sinceDay);
  const heatmapQueryWindow = useMainWindowForHeatmap ? window : heatmap180dWindow;
  const {
    merged: heatmapAnsweredUsage,
    shown: heatmapShown,
    selectedEnvironments: heatmapSelectedEnvironments,
  } = useUsage(heatmapQueryWindow, selectedEnvironmentIds, hiddenProviders);
  const heatmapMerged = useMainWindowForHeatmap
    ? (shown?.merged ?? answeredUsage)
    : (heatmapShown?.merged ?? heatmapAnsweredUsage);
  const heatmapWindow = useMainWindowForHeatmap
    ? (shown?.window ?? window)
    : (heatmapShown?.window ?? heatmap180dWindow);
  const heatmapDays = enumerateDays(heatmapWindow.sinceDay, heatmapWindow.untilDay);
  const merged = shown?.merged ?? answeredUsage;
  const shownWindow = shown?.window ?? window;
  const shownHourly = shownWindow.resolution === "hour";
  const periodExtras = showingLimits
    ? EMPTY_PERIOD_EXTRAS
    : collectPeriodExtras(
        withoutProviders(shown?.environments ?? selectedEnvironments, hiddenProviders),
        shownHourly ? "hour" : "day",
      );
  const heatmapExtras = showingLimits
    ? EMPTY_PERIOD_EXTRAS
    : useMainWindowForHeatmap
      ? shownHourly
        ? collectPeriodExtras(
            withoutProviders(shown?.environments ?? selectedEnvironments, hiddenProviders),
            "day",
          )
        : periodExtras
      : collectPeriodExtras(
          withoutProviders(
            heatmapShown?.environments ?? heatmapSelectedEnvironments,
            hiddenProviders,
          ),
          "day",
        );
  const refreshingUsage = isRefreshing && !showingLimits;
  const showingKept = shown !== null && shown.window !== window;
  const presentations = useAtomValue(environmentPresentations.presentationsAtom);
  const presentationsWithProviders = useAtomValue(
    environmentPresentations.presentationsWithProvidersAtom,
  );
  const refreshProviders = useAtomCommand(serverEnvironment.refreshProviders, {
    reportFailure: false,
  });

  const accessPrompts: UsageAccessPrompt[] = selectedEnvironments.flatMap((environment) =>
    environment.accessRequests.map((request) => ({
      environmentId: environment.environmentId,
      environmentLabel: environment.label,
      instanceId: request.instanceId,
      driver: request.driver,
    })),
  );

  const canReadDiagnostics = selectedEnvironments.some(
    (environment) => environment.canReadDiagnostics,
  );
  // An empty merge is not a measured zero when every readable environment
  // failed. Keep available summaries, including the previous window while loading.
  const noReportedUsage =
    canReadDiagnostics &&
    selectedEnvironments.every(
      (environment) =>
        !environment.canReadDiagnostics ||
        (environment.error !== null && !environment.isPending && environment.summary === null),
    ) &&
    !shown?.environments.some((environment) => environment.summary !== null);

  const updatePreferences = (patch: Partial<UsagePagePreferences>) => {
    const nextPreferences = { ...preferences, ...patch };
    setPreferences(nextPreferences);
    saveUsagePagePreferences(nextPreferences);
  };
  const selectWindow = (days: number) => {
    if (!isUsageWindowDays(days)) return;
    updatePreferences({ windowMode: "preset", windowDays: days });
    setWindowSelection((prev) => ({
      ...prev,
      mode: "preset",
      days,
      window: makeWindow(days, undefined, days === 1 ? "hour" : "day"),
    }));
  };
  const selectTodayWindow = () => {
    updatePreferences({ windowMode: "today" });
    setWindowSelection((prev) => ({
      ...prev,
      mode: "today",
      window: makeTodayHourlyUsageWindow(),
    }));
  };
  const selectAllWindow = () => {
    updatePreferences({ windowMode: "all" });
    setWindowSelection((prev) => ({
      ...prev,
      mode: "all",
      window: makeAllTimeUsageWindow(),
    }));
  };
  const selectCustomWindow = (sinceDay: string, untilDay: string) => {
    updatePreferences({
      windowMode: "custom",
      customSinceDay: sinceDay,
      customUntilDay: untilDay,
    });
    setWindowSelection((prev) => ({
      ...prev,
      mode: "custom",
      customSinceDay: sinceDay,
      customUntilDay: untilDay,
      window: makeCustomUsageWindow(sinceDay, untilDay),
    }));
  };
  const selectMetric = (nextMetric: UsageMetric) => {
    if (nextMetric === "limits") setLimitsNow(Date.now());
    updatePreferences({ metric: nextMetric });
  };
  const refreshLimits = (automatic = false) =>
    // Settled so the timestamp still advances when a refresh throws.
    settlePromise(() =>
      Promise.all(
        Array.from(presentations, ([environmentId, presentation]) => {
          if (selectedEnvironmentIds !== null && !selectedEnvironmentIds.has(environmentId)) return;
          if (presentation.connection.phase === "connected" && presentation.serverConfig !== null) {
            return refreshUsageLimits(
              environmentId,
              () =>
                refreshProviders({
                  environmentId,
                  input: { limitsOnly: true, fresh: !automatic },
                }),
              automatic,
            );
          }
        }),
      ),
    ).then((result) => {
      setLimitsNow(Date.now());
      if (!AsyncResult.isSuccess(result)) throw Cause.squash(result.cause);
    });
  const onUsageKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (
      event.defaultPrevented ||
      event.repeat ||
      event.isComposing ||
      isCommandPaletteOpen() ||
      isModelPickerOpen()
    )
      return;

    const command = resolveUsageShortcut(event, keybindings);
    if (command === "usage.open") {
      event.preventDefault();
      event.stopPropagation();
      void navigateToMainApp();
      return;
    }
    const metricOption = METRIC_OPTIONS.find((option) => option.command === command);
    const periodOption = WINDOW_OPTIONS.find((option) => option.command === command);
    if (!metricOption && !periodOption) return;

    event.preventDefault();
    event.stopPropagation();
    if (metricOption) selectMetric(metricOption.value);
    if (periodOption && !showingLimits) selectWindow(periodOption.days);
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window capture keydown listener for usage metric, period, and close shortcuts
  useEffect(() => {
    globalThis.window.addEventListener("keydown", onUsageKeyDown, true);
    return () => globalThis.window.removeEventListener("keydown", onUsageKeyDown, true);
  }, []);

  const refreshWindow = () => {
    if (refreshingRef.current) return;

    if (showingLimits) {
      refreshingRef.current = true;
      setIsRefreshing(true);
      void refreshLimits().finally(() => {
        refreshingRef.current = false;
        setIsRefreshing(false);
      });
      return;
    }
    const nextWindow =
      windowMode === "today"
        ? makeTodayHourlyUsageWindow()
        : windowMode === "all"
          ? makeAllTimeUsageWindow()
          : windowMode === "custom"
            ? makeCustomUsageWindow(customSinceDay, customUntilDay)
            : makeWindow(windowDays, undefined, isPast24Hours ? "hour" : "day");
    if (
      nextWindow.sinceDay !== window.sinceDay ||
      nextWindow.untilDay !== window.untilDay ||
      nextWindow.sinceTime !== window.sinceTime ||
      nextWindow.untilTime !== window.untilTime
    ) {
      setWindowSelection((prev) => ({ ...prev, window: nextWindow }));
    }
    refreshingRef.current = true;
    setIsRefreshing(true);
    void refresh(nextWindow).finally(() => {
      refreshingRef.current = false;
      setIsRefreshing(false);
    });
  };
  const connectedLimitsEnvironments = environmentIdsKey(
    [...presentations]
      .filter(
        ([environmentId, presentation]) =>
          presentation.connection.phase === "connected" &&
          presentation.serverConfig !== null &&
          (selectedEnvironmentIds === null || selectedEnvironmentIds.has(environmentId)),
      )
      .map(([environmentId]) => environmentId),
  );
  const autoRefreshLimits = useEffectEvent(() => {
    void refreshLimits(true);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- refreshes provider limits from the server when the connected environment set changes
  useEffect(() => {
    if (showingLimits && connectedLimitsEnvironments) autoRefreshLimits();
  }, [showingLimits, connectedLimitsEnvironments]);

  const allTimeSinceDay =
    windowMode === "all" && merged.daily.length > 0
      ? merged.daily.reduce(
          (minDay, entry) => (entry.day < minDay ? entry.day : minDay),
          merged.daily[0]!.day,
        )
      : null;
  const days =
    windowMode === "all"
      ? allTimeSinceDay !== null
        ? enumerateDays(allTimeSinceDay, shownWindow.untilDay)
        : enumerateDays(makeWindow(30, undefined, "day").sinceDay, shownWindow.untilDay)
      : enumerateDays(shownWindow.sinceDay, shownWindow.untilDay);
  const hours =
    shownWindow.sinceTime === undefined || shownWindow.untilTime === undefined
      ? []
      : enumerateHourStarts(shownWindow.sinceTime, shownWindow.untilTime);
  const showChatGptSharing =
    !hiddenProviders.has("codex") &&
    [...presentationsWithProviders].some(
      ([id, presentation]) =>
        (selectedEnvironmentIds === null || selectedEnvironmentIds.has(id)) &&
        (presentation.serverConfig?.providers ?? []).some(usesChatGptSharing),
    );

  const windowLabel =
    windowMode === "today"
      ? formatDayShort(shownWindow.sinceDay, locale)
      : shownHourly && shownWindow.sinceTime !== undefined && shownWindow.untilTime !== undefined
        ? gt`${{ start: formatDateTimeShort(shownWindow.sinceTime, shownWindow.timeZone, hour12, locale) }} to ${{ end: formatDateTimeShort(shownWindow.untilTime, shownWindow.timeZone, hour12, locale) }}`
        : shownWindow.sinceDay === shownWindow.untilDay
          ? formatDayShort(shownWindow.sinceDay, locale)
          : gt`${{ start: formatDayShort(shownWindow.sinceDay, locale) }} to ${{ end: formatDayShort(shownWindow.untilDay, locale) }}`;
  const customPeriodRangeId = useId();
  const todayRangeLabel = gt`Today`;
  const allRangeLabel = gt`All`;
  const customRangeLabel = gt`Custom`;
  const activePeriodValue =
    windowMode === "today"
      ? "today"
      : windowMode === "all"
        ? "all"
        : windowMode === "custom"
          ? "custom"
          : String(windowDays);
  const windowOptionLabel =
    windowMode === "today"
      ? todayRangeLabel
      : windowMode === "all"
        ? allRangeLabel
        : windowMode === "custom"
          ? customRangeLabel
          : (() => {
              const found = WINDOW_OPTIONS.find((option) => option.days === windowDays)?.label;
              return found ? m(found) : undefined;
            })();
  const metricOptionLabel = METRIC_OPTIONS.find((option) => option.value === metric)?.label;
  const topbarContent = (
    <div className="grid w-full min-w-0 grid-cols-1 items-center gap-x-3 gap-y-1.5 py-2 @md/usage-header:grid-cols-[minmax(0,1fr)_auto] @4xl/usage-header:flex">
      <WorkspaceBreadcrumb ariaLabel={gt`Usage breadcrumb`} className="min-w-0">
        <WorkspaceBreadcrumbItem>
          <h1>
            <T>Usage</T>
          </h1>
        </WorkspaceBreadcrumbItem>
        <WorkspaceBreadcrumbSeparator />
        <WorkspaceBreadcrumbItem className="min-w-10 shrink">
          <UsageEnvironmentFilter
            environments={environments}
            selectedEnvironments={selectedEnvironments}
            selectedEnvironmentIds={selectedEnvironmentIds}
            onSelectionChange={setSelectedEnvironmentIds}
            showUsageStatus={!showingLimits}
            refreshing={refreshingUsage}
            isPartial={isPartial}
            duplicateSources={merged.duplicateSources}
            contractMismatches={merged.contractMismatches}
            onOpenModelPrices={() => setPriceDialog({})}
          />
        </WorkspaceBreadcrumbItem>
        <WorkspaceBreadcrumbSeparator />
        <WorkspaceBreadcrumbItem current className="min-w-10">
          <UsageProviderFilter
            hiddenProviders={hiddenProviders}
            onChange={(next) => updatePreferences({ hiddenProviders: next })}
          />
        </WorkspaceBreadcrumbItem>
      </WorkspaceBreadcrumb>
      {!showingLimits ? (
        <span
          id={windowMode === "custom" ? customPeriodRangeId : undefined}
          className={cn(
            "min-w-0 text-xs text-muted-foreground",
            windowMode === "custom"
              ? "order-last col-span-full max-w-full justify-self-end text-end [overflow-wrap:anywhere] @4xl/usage-header:hidden @7xl/usage-header:order-none @7xl/usage-header:block @7xl/usage-header:truncate"
              : "hidden truncate @7xl/usage-header:block",
          )}
        >
          {windowLabel}
        </span>
      ) : null}
      <div className="ms-auto hidden shrink-0 items-center justify-end gap-2 @4xl/usage-header:flex">
        {/* Limits are always current, so they have no period. The period sits before the metric
            tabs so dropping it never moves them. */}
        {showingLimits ? null : (
          <ToggleGroup
            aria-label={gt`Usage period`}
            variant="segmented"
            value={[activePeriodValue]}
            onValueChange={(next) => {
              const value = next[0];
              if (!value) return;
              if (value === "today") {
                selectTodayWindow();
                return;
              }
              if (value === "all") {
                selectAllWindow();
                return;
              }
              if (value === "custom") {
                setCustomPopoverTarget("desktop");
                return;
              }
              selectWindow(Number(value));
            }}
          >
            <Toggle value="today" title={todayRangeLabel}>
              {todayRangeLabel}
            </Toggle>
            {WINDOW_OPTIONS.map((option) => (
              <Toggle key={option.days} value={String(option.days)} title={shortcutTitle(option)}>
                {m(option.label)}
              </Toggle>
            ))}
            <Toggle value="all" title={allRangeLabel}>
              {allRangeLabel}
            </Toggle>
            <UsageCustomDateRangePopover
              open={customPopoverTarget === "desktop"}
              onOpenChange={(nextOpen) => setCustomPopoverTarget(nextOpen ? "desktop" : null)}
              sinceDay={customSinceDay}
              untilDay={customUntilDay}
              onApply={selectCustomWindow}
              trigger={
                <Toggle
                  ref={desktopPeriodTrigger}
                  value="custom"
                  title={
                    windowMode === "custom"
                      ? `${customSinceDay} - ${customUntilDay}`
                      : customRangeLabel
                  }
                  onClick={() => setCustomPopoverTarget("desktop")}
                >
                  {customRangeLabel}
                </Toggle>
              }
            />
          </ToggleGroup>
        )}
        <ToggleGroup
          aria-label={gt`Usage metric`}
          variant="segmented"
          value={[metric]}
          onValueChange={(next) => {
            const value = next[0];
            if (isUsageMetric(value)) selectMetric(value);
          }}
        >
          {METRIC_OPTIONS.map((option) => (
            <Toggle key={option.value} value={option.value} title={shortcutTitle(option)}>
              {m(option.label)}
            </Toggle>
          ))}
        </ToggleGroup>
        <Button
          onClick={refreshWindow}
          aria-label={showingLimits ? gt`Refresh limits` : gt`Refresh usage`}
          aria-busy={isRefreshing}
          disabled={isRefreshing || (!showingLimits && !canReadDiagnostics)}
          size="icon-sm"
          variant="ghost"
        >
          <RefreshIcon size="sm" refreshing={isRefreshing} />
        </Button>
      </div>
      <div className="ms-auto flex shrink-0 items-center justify-end gap-1 @4xl/usage-header:hidden">
        {showingLimits ? null : (
          <>
            <Select
              value={activePeriodValue}
              onOpenChangeComplete={(open) => {
                if (!open && openMobileDateOnClose.current) {
                  openMobileDateOnClose.current = false;
                  setCustomPopoverTarget("mobile");
                }
              }}
              onValueChange={(value) => {
                if (!value) return;
                if (value === "today") {
                  selectTodayWindow();
                  return;
                }
                if (value === "all") {
                  selectAllWindow();
                  return;
                }
                if (value === "custom") {
                  openMobileDateOnClose.current = true;
                  return;
                }
                selectWindow(Number(value));
              }}
            >
              <SelectTrigger
                ref={mobilePeriodTrigger}
                aria-label={gt`Usage period`}
                aria-describedby={windowMode === "custom" ? customPeriodRangeId : undefined}
                size="compact"
                variant="ghost"
                className="w-auto min-w-0"
              >
                <SelectValue>{windowOptionLabel}</SelectValue>
              </SelectTrigger>
              <SelectPopup align="end" alignItemWithTrigger={false}>
                <SelectItem value="today" title={todayRangeLabel}>
                  {todayRangeLabel}
                </SelectItem>
                {WINDOW_OPTIONS.map((option) => (
                  <SelectItem
                    key={option.days}
                    value={String(option.days)}
                    title={shortcutTitle(option)}
                  >
                    {m(option.label)}
                  </SelectItem>
                ))}
                <SelectItem value="all" title={allRangeLabel}>
                  {allRangeLabel}
                </SelectItem>
                <SelectItem value="custom" title={customRangeLabel}>
                  {customRangeLabel}
                </SelectItem>
              </SelectPopup>
            </Select>
            <UsageCustomDateRangePopover
              open={customPopoverTarget === "mobile"}
              onOpenChange={(nextOpen) => setCustomPopoverTarget(nextOpen ? "mobile" : null)}
              sinceDay={customSinceDay}
              untilDay={customUntilDay}
              onApply={selectCustomWindow}
              anchor={mobilePeriodTrigger}
            />
          </>
        )}
        <Select
          value={metric}
          onValueChange={(value) => {
            if (isUsageMetric(value)) selectMetric(value);
          }}
        >
          <SelectTrigger
            aria-label={gt`Usage metric`}
            size="compact"
            variant="ghost"
            className="w-auto min-w-0"
          >
            <SelectValue>{metricOptionLabel && m(metricOptionLabel)}</SelectValue>
          </SelectTrigger>
          <SelectPopup align="end" alignItemWithTrigger={false}>
            {METRIC_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value} title={shortcutTitle(option)}>
                {m(option.label)}
              </SelectItem>
            ))}
          </SelectPopup>
        </Select>
        <Button
          onClick={refreshWindow}
          aria-label={showingLimits ? gt`Refresh limits` : gt`Refresh usage`}
          aria-busy={isRefreshing}
          disabled={isRefreshing || (!showingLimits && !canReadDiagnostics)}
          size="icon-sm"
          variant="ghost"
        >
          <RefreshIcon size="sm" refreshing={isRefreshing} />
        </Button>
      </div>
    </div>
  );

  const webglGlassActive = useWebGL2GlassActive();
  const usageToolbarRef = useOpticalGlass<HTMLElement>({
    strength: 20,
    blurPx: 2.5,
    saturation: 1.5,
    enabled: !webglGlassActive,
  });

  return (
    <SidebarInset data-usage-page="true" className="h-dvh min-h-0 overflow-hidden">
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col">
        <header
          ref={usageToolbarRef}
          data-usage-toolbar="true"
          data-glass-host={webglGlassActive ? "" : undefined}
          className="ade-page-header ade-glass-bar ade-optic-dynamic @container/usage-header flex min-h-12 shrink-0 items-center gap-1 border-b ps-5 pe-4"
        >
          <T3GlassToolbarLayer />
          {topbarContent}
        </header>

        <ScrollArea className="min-h-0 flex-1" observeContent>
          <WorkspacePageContainer width="wide">
            {accessPrompts.length > 0 ? (
              <UsageAccessQuestion prompts={accessPrompts} />
            ) : selectedEnvironments.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {environments.length === 0
                  ? showingLimits
                    ? gt`Connect an environment to see limits.`
                    : gt`Connect an environment to see usage.`
                  : showingLimits
                    ? gt`Select an environment to see limits.`
                    : gt`Select an environment to see usage.`}
              </p>
            ) : showingLimits ? (
              <UsageLimitsSection
                selectedEnvironmentIds={selectedEnvironmentIds}
                hiddenProviders={hiddenProviders}
                now={limitsNow}
              />
            ) : shown === null ? (
              <UsageSkeleton />
            ) : !canReadDiagnostics || noReportedUsage ? (
              <div
                role={noReportedUsage ? "status" : undefined}
                className="space-y-2 py-12 text-center text-sm text-muted-foreground"
              >
                {selectedEnvironments.map((environment) =>
                  noReportedUsage && (!environment.canReadDiagnostics || environment.error === null)
                    ? null
                    : (
                        <p key={environment.environmentId}>
                          {selectedEnvironments.length > 1
                            ? gt`${{ environment: environment.label }}: ${{ error: environment.error }}`
                            : environment.error}
                        </p>
                      ),
                )}
              </div>
            ) : (
              <UsageOverview
                merged={merged}
                shownWindow={shownWindow}
                hour12={hour12}
                days={days}
                heatmapDays={heatmapDays}
                heatmapDaily={heatmapMerged.daily}
                periodExtras={periodExtras}
                heatmapExtras={heatmapExtras}
                hours={hours}
                showingKept={showingKept}
                metric={metric === "tokens" ? "tokens" : "cost"}
                selectedEnvironments={selectedEnvironments}
                hiddenProviders={hiddenProviders}
                refreshingUsage={refreshingUsage}
                showChatGptSharing={showChatGptSharing}
                onSelectModel={selectUsageModel}
              />
            )}
            <PulseProjectStrip />
          </WorkspacePageContainer>
        </ScrollArea>
      </div>
      {showingLimits ? null : (
        <UsageModelDialogHost
          models={merged.models}
          environments={shown?.environments ?? selectedEnvironments}
          metric={metric === "tokens" ? "tokens" : "cost"}
          chartWindow={{
            days,
            hours,
            resolution: shownHourly ? "hour" : "day",
            timeZone: shownWindow.timeZone,
            referenceTime: shownWindow.untilTime,
            hour12,
          }}
          onSetPrice={(model) => setPriceDialog({ model })}
        />
      )}
      {priceDialog ? (
        <UsagePriceOverrides
          usage={environments}
          initialSelectedEnvironmentIds={selectedEnvironmentIds}
          initialModel={priceDialog.model}
          onOpenChange={(open) => {
            if (!open) setPriceDialog(null);
          }}
        />
      ) : null}
    </SidebarInset>
  );
}

function UsageOverview({
  merged,
  shownWindow,
  hour12,
  days,
  heatmapDays,
  heatmapDaily,
  periodExtras,
  heatmapExtras,
  hours,
  showingKept,
  metric,
  selectedEnvironments,
  hiddenProviders,
  refreshingUsage,
  showChatGptSharing,
  onSelectModel,
}: {
  readonly merged: MergedUsage;
  readonly shownWindow: UsageSummaryInput;
  readonly hour12: boolean;
  readonly days: readonly string[];
  readonly heatmapDays: readonly string[];
  readonly heatmapDaily: MergedUsage["daily"];
  readonly periodExtras: PeriodExtrasMap;
  readonly heatmapExtras: PeriodExtrasMap;
  readonly hours: readonly string[];
  readonly showingKept: boolean;
  readonly metric: "tokens" | "cost";
  readonly selectedEnvironments: readonly EnvironmentUsageStatus[];
  readonly hiddenProviders: ReadonlySet<UsageProviderKind>;
  readonly refreshingUsage: boolean;
  readonly showChatGptSharing: boolean;
  readonly onSelectModel: (key: string) => void;
}) {
  const gt = useGT();
  const locale = useLocale();
  const m = useMessages();
  const [breakdown, setBreakdown] = useState<"model" | "time">("model");
  const shownHourly = shownWindow.resolution === "hour";
  const loading = usageLoading(showingKept, selectedEnvironments, refreshingUsage, hiddenProviders);
  // Copy the primitive; JSX reads of loading.partial would merge all derivations into one compiler cache
  // scope.
  const loadingPartial = loading.partial === true;
  // Qualify the visible totals only for the current answered window. An old window
  // or an environment still refreshing does not describe missing reported usage.
  const incompleteCoverage =
    !showingKept &&
    !refreshingUsage &&
    !loadingPartial &&
    !selectedEnvironments.some((environment) => environment.canReadDiagnostics && environment.isPending) &&
    selectedEnvironments.some(
      (environment) =>
        environment.canReadDiagnostics &&
        environment.summary !== null &&
        isCompatibleUsageContractVersion(environment.summary.contractVersion, USAGE_CONTRACT_VERSION),
    ) &&
    selectedEnvironments.some(
      (environment) =>
        environment.canReadDiagnostics && !environment.isPending &&
        environment.summary === null && environment.error !== null,
    );
  const unpricedShare = formatPercent(merged.costQuality.unpricedShare, undefined, locale);
  const loadingProviders = new Set(
    PROVIDER_ORDER.filter((provider) => loading.everyProvider || loading.providers.has(provider)),
  );
  const providersWithData = new Set(providersWithUsage(merged.providers));
  // Only loading.providers excludes hidden providers without data. Filter a fresh array so the compiler can
  // cache independently.
  const activeProviders = [...PROVIDER_ORDER].filter(
    (provider) => providersWithData.has(provider) || loading.providers.has(provider),
  );
  const chartLoadingProviders = new Set(
    activeProviders.filter((provider) => loadingProviders.has(provider)),
  );
  const sourceMessages = usageSourceMessages(
    selectedEnvironments.flatMap(
      (environment) =>
        environment.summary?.sources.filter(
          (source) => !hiddenProviders.has(source.fingerprint.provider),
        ) ?? [],
    ),
    m,
  );
  const breakdownPeriods: readonly (DailyTotals | HourlyTotals)[] = (
    shownHourly ? merged.hourly : merged.daily
  ).toReversed();
  const breakdownModels =
    breakdown === "model" && metric === "tokens"
      ? sortModelsByTokens(merged.models)
      : merged.models;
  const breakdownPeak = breakdownModels.reduce(
    (peak, model) => Math.max(peak, metric === "tokens" ? model.totalTokens : model.costUsd),
    0,
  );
  const { uiStyle } = useUiStyle();
  const reducedTransparency = useReducedTransparency();
  const [showOpticalLens, setShowOpticalLens] = useState(false);
  const chartAreaRef = useRef<HTMLDivElement | null>(null);
  const canShowOpticalLens = uiStyle === "liquid-glass" && !reducedTransparency;

  const rankedProviders = rankProvidersByMetric(activeProviders, merged.providers, metric);
  const totalInputTokens =
    merged.cachedInputTokens + merged.uncachedInputTokens + merged.cacheCreationTokens;
  const cacheHitRate = totalInputTokens > 0 ? merged.cachedInputTokens / totalInputTokens : null;
  const outputShare = merged.totalTokens > 0 ? merged.outputTokens / merged.totalTokens : null;
  const costWithoutCache = merged.costUsd + merged.costQuality.cacheSavingsUsd;
  const cacheSavingsRate =
    costWithoutCache > 0 && merged.costQuality.cacheSavingsUsd > 0
      ? merged.costQuality.cacheSavingsUsd / costWithoutCache
      : null;
  const avgCostPerMillion =
    merged.totalTokens > 0 ? (merged.costUsd / merged.totalTokens) * 1_000_000 : null;
  const avgCostPerSession = merged.sessions > 0 ? merged.costUsd / merged.sessions : null;
  const avgTokensPerSession = merged.sessions > 0 ? merged.totalTokens / merged.sessions : null;
  const sessionsLabel = gt`${plural(
    { count: merged.sessions },
    {
      one: part`${{ formatted: formatCount(merged.sessions, locale) }} session`,
      other: part`${{ formatted: formatCount(merged.sessions, locale) }} sessions`,
    },
  )}`;
  const providerPeak = rankedProviders.reduce((peak, provider) => {
    const totals = merged.providers.find((entry) => entry.provider === provider);
    const val = metric === "cost" ? (totals?.costUsd ?? 0) : (totals?.totalTokens ?? 0);
    return Math.max(peak, val);
  }, 0);

  return (
    <div aria-busy={loadingPartial} className="flex flex-col gap-4">
      {incompleteCoverage ? (
        <p role="status" className="flex min-w-0 items-start gap-1.5 text-sm text-muted-foreground">
          <CircleAlertIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-warning-foreground" />
          <span className="min-w-0 wrap-anywhere">{gt`Some environments could not report usage`}</span>
        </p>
      ) : null}
      {sourceMessages.map((message) => (
        <p key={message} className="mb-1 text-sm text-muted-foreground">
          {message}
        </p>
      ))}

      {/* Top 6 KPI cards: 3x2 on standard desktop, 6x1 on 2xl; never truncate values */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 2xl:grid-cols-6">
        <KpiCard
          icon={<LayersIcon className="size-3.5" />}
          label={gt`Total cost`}
          value={formatUsd(merged.costUsd, locale)}
          loading={loadingPartial}
          subtext={
            <span className="inline-flex items-center gap-1">
              <span>{sessionsLabel}</span>
              {merged.costQuality.unpricedShare > 0 ? (
                <Popover>
                  <PopoverTrigger
                    openOnHover
                    render={<InlineButton tone="muted" />}
                    aria-label={gt`Unpriced usage details`}
                  >
                    <InfoIcon className="size-3" aria-hidden />
                  </PopoverTrigger>
                  <PopoverPopup side="top" tooltipStyle>
                    <T>
                      API estimate excludes <Var>{unpricedShare}</Var> unpriced records.
                    </T>
                  </PopoverPopup>
                </Popover>
              ) : null}
            </span>
          }
        />
        <KpiCard
          icon={<CpuIcon className="size-3.5" />}
          label={gt`Processed tokens`}
          value={formatTokens(merged.totalTokens)}
          loading={loadingPartial}
          subtext={
            avgTokensPerSession !== null
              ? gt`${{ tokens: formatTokens(avgTokensPerSession) }} / session`
              : undefined
          }
        />
        <KpiCard
          icon={<ArrowDownToLineIcon className="size-3.5" />}
          label={gt({ context: "input tokens" })`Input`}
          value={formatTokens(totalInputTokens)}
          loading={loadingPartial}
          subtext={
            cacheHitRate !== null
              ? gt`Cache hit ${{ rate: formatPercent(cacheHitRate, undefined, locale) }}`
              : undefined
          }
        />
        <KpiCard
          icon={<ArrowUpFromLineIcon className="size-3.5" />}
          label={gt({ context: "output tokens" })`Output`}
          value={formatTokens(merged.outputTokens)}
          loading={loadingPartial}
          subtext={
            outputShare !== null
              ? gt`${{ share: formatPercent(outputShare, undefined, locale) }} of tokens`
              : undefined
          }
        />
        <KpiCard
          icon={<ZapIcon className="size-3.5" />}
          label={gt`Cache savings`}
          value={formatUsd(merged.costQuality.cacheSavingsUsd, locale)}
          loading={loadingPartial}
          subtextTone={cacheSavingsRate !== null ? "positive" : undefined}
          subtext={
            cacheSavingsRate !== null
              ? gt`Saved ${{ rate: formatPercent(cacheSavingsRate, undefined, locale) }}`
              : undefined
          }
        />
        <KpiCard
          icon={<BarChart3Icon className="size-3.5" />}
          label={gt`Avg cost / 1M`}
          value={avgCostPerMillion !== null ? formatUsd(avgCostPerMillion, locale) : "-"}
          loading={loadingPartial}
          subtext={
            avgCostPerSession !== null
              ? gt`${{ cost: formatUsd(avgCostPerSession, locale) }} / session`
              : undefined
          }
        />
      </section>

      {/* Row 2: Full-width Trend curve & stacked share strip (zero neighbor whitespace) */}
      <section className="flex min-w-0 flex-col gap-3 rounded-xl border border-border/55 bg-card/60 p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-xs font-medium text-muted-foreground">
            {shownHourly
              ? metric === "tokens"
                ? gt`Hourly processed tokens`
                : gt`Hourly cost`
              : metric === "tokens"
                ? gt`Daily processed tokens`
                : gt`Daily cost`}
          </h2>
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-2xs text-muted-foreground">
            {rankedProviders.map((provider) => (
              <span key={provider} className="inline-flex items-center gap-1.5">
                <span
                  aria-hidden
                  className="size-2 rounded-full"
                  style={{ backgroundColor: PROVIDER_PRESENTATION[provider].color }}
                />
                <span>{PROVIDER_PRESENTATION[provider].label}</span>
              </span>
            ))}
            {canShowOpticalLens ? (
              <button
                type="button"
                data-usage-optical-lens-toggle="true"
                aria-pressed={showOpticalLens}
                onClick={() => setShowOpticalLens((prev) => !prev)}
                className={cn(
                  "rounded-md border px-2 py-0.5 text-3xs font-medium transition-colors",
                  showOpticalLens
                    ? "border-primary/40 bg-primary/15 text-foreground"
                    : "border-border/70 bg-background/60 text-muted-foreground hover:text-foreground",
                )}
              >
                {gt`Optical lens`}
              </button>
            ) : null}
          </div>
        </div>
        <div ref={chartAreaRef} className="relative">
          <UsageProviderChart
            providers={activeProviders}
            loadingProviders={chartLoadingProviders}
            days={days}
            daily={merged.daily}
            hours={hours}
            hourly={merged.hourly}
            metric={metric}
            referenceTime={shownWindow.untilTime}
            resolution={shownHourly ? "hour" : "day"}
            timeZone={shownWindow.timeZone}
            hour12={hour12}
          />
          <OpticalChartLens active={showOpticalLens} containerRef={chartAreaRef} />
        </div>
      </section>

      {/* Row 3: Provider ranking (left) + Composition donut (right), naturally matched heights */}
      <div className="grid items-stretch gap-4 lg:grid-cols-2">
        <section className="flex min-w-0 flex-col gap-3 rounded-xl border border-border/55 bg-card/60 p-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-xs font-medium text-muted-foreground">
              {metric === "cost" ? gt`Cost by provider` : gt`Tokens by provider`}
            </h2>
            {showChatGptSharing ? <ChatGptUsageButton size="xs" /> : null}
          </div>
          <div className="flex flex-col gap-3">
            {rankedProviders.map((provider) => {
              const totals = merged.providers.find((entry) => entry.provider === provider);
              const share =
                metric === "cost" ? (totals?.costShare ?? 0) : (totals?.tokenShare ?? 0);
              const rawValue =
                metric === "cost" ? (totals?.costUsd ?? 0) : (totals?.totalTokens ?? 0);
              const barWidth =
                providerPeak > 0 && rawValue > 0 ? Math.max(4, (rawValue / providerPeak) * 100) : 0;
              const providerSessions = totals?.sessions ?? 0;
              const formatted = formatCount(providerSessions, locale);
              const sessionLabel = gt`${plural(
                { count: providerSessions },
                {
                  one: part`${{ formatted }} session`,
                  other: part`${{ formatted }} sessions`,
                },
              )}`;
              const providerLoading = loadingProviders.has(provider);
              const awaitingData = providerLoading && !providersWithData.has(provider);
              return (
                <div key={provider} className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between gap-3 text-xs">
                    <span className="flex min-w-0 items-center gap-2 text-foreground">
                      <ProviderMark provider={provider} className="size-4" />
                      <span className="truncate font-medium">
                        {PROVIDER_PRESENTATION[provider].label}
                      </span>
                      <span
                        className={cn(
                          "shrink-0 text-3xs text-muted-foreground tabular-nums",
                          figureClass(providerLoading),
                          awaitingData && "invisible",
                        )}
                      >
                        {sessionLabel}
                      </span>
                    </span>
                    <span
                      className={cn(
                        "flex shrink-0 items-baseline gap-2 tabular-nums",
                        figureClass(providerLoading),
                      )}
                    >
                      <span className="font-semibold text-foreground">
                        {awaitingData
                          ? "-"
                          : metric === "cost"
                            ? formatUsd(totals?.costUsd ?? 0, locale)
                            : formatTokens(totals?.totalTokens ?? 0)}
                      </span>
                      <span
                        className={cn(
                          "w-10 text-right text-2xs text-muted-foreground",
                          awaitingData && "invisible",
                        )}
                      >
                        {formatPercent(share, undefined, locale)}
                      </span>
                    </span>
                  </div>
                  <div
                    aria-hidden
                    className={cn(
                      "h-1.5 w-full overflow-hidden rounded-full bg-foreground/6",
                      figureClass(providerLoading),
                    )}
                  >
                    {barWidth > 0 ? (
                      <div
                        className="h-full rounded-full transition-all duration-300"
                        style={{
                          width: `${barWidth}%`,
                          backgroundColor: PROVIDER_PRESENTATION[provider].color,
                          opacity: 0.85,
                        }}
                      />
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
          {metric === "cost" && merged.speedCost.fast + merged.speedCost.ultrafast > 0 ? (
            <div className="mt-auto border-t border-border/40 pt-3">
              <UsageShareBar
                label={gt`Cost by speed`}
                segments={speedCostSegments(merged.speedCost)}
                format={(value: number) => formatUsd(value, locale)}
                aside={<SpeedPremium premiumUsd={merged.speedCost.premium} />}
              />
            </div>
          ) : null}
        </section>

        {merged.totalTokens > 0 ? (
          <section
            className={cn(
              "flex min-w-0 flex-col rounded-xl border border-border/55 bg-card/60 p-4",
              figureClass(loadingPartial),
            )}
          >
            {metric === "tokens" ? (
              <UsageDonutChart
                title={gt`Tokens by type`}
                centerLabel={gt`Processed tokens`}
                centerValue={formatTokens(merged.totalTokens)}
                segments={tokenTypeSegments(merged)}
                format={formatTokens}
              />
            ) : (
              <UsageDonutChart
                title={gt`Cost by type`}
                centerLabel={gt`Total cost`}
                centerValue={formatUsd(merged.costUsd, locale)}
                segments={costTypeSegments(merged.categoryCost)}
                format={(value: number) => formatUsd(value, locale)}
              />
            )}
          </section>
        ) : null}
      </div>

      {/* Row 4: Cache efficiency trend + Input vs Output trend (matched dual-area heights) */}
      {merged.totalTokens > 0 ? (
        <div className={cn("grid items-stretch gap-4 lg:grid-cols-2", figureClass(loadingPartial))}>
          <section className="flex min-w-0 flex-col justify-between gap-3 rounded-xl border border-border/55 bg-card/60 p-4">
            <h2 className="text-xs font-medium text-muted-foreground">
              <T>Cache efficiency</T>
            </h2>
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col gap-0.5">
                <span className="text-xl font-semibold text-foreground tabular-nums">
                  {cacheSavingsRate !== null
                    ? formatPercent(cacheSavingsRate, undefined, locale)
                    : cacheHitRate !== null
                      ? formatPercent(cacheHitRate, undefined, locale)
                      : "-"}
                </span>
                <span className="text-2xs text-muted-foreground">
                  {cacheSavingsRate !== null ? gt`Cache savings rate` : gt`Cache hit rate`}
                </span>
              </div>
              <div className="flex flex-col gap-0.5">
                <span className="text-xl font-semibold text-foreground tabular-nums">
                  {formatUsd(merged.costQuality.cacheSavingsUsd, locale)}
                </span>
                <span className="text-2xs text-muted-foreground">
                  <T>Cache savings</T>
                </span>
              </div>
            </div>
            {costWithoutCache > 0 ? (
              <div className="border-t border-border/40 pt-3">
                <UsageCacheTrendChart
                  days={days}
                  daily={merged.daily}
                  hours={hours}
                  hourly={merged.hourly}
                  extras={periodExtras}
                  resolution={shownHourly ? "hour" : "day"}
                  timeZone={shownWindow.timeZone}
                  hour12={hour12}
                />
              </div>
            ) : null}
          </section>

          <section className="flex min-w-0 flex-col justify-between rounded-xl border border-border/55 bg-card/60 p-4">
            <UsageInputOutputChart
              days={days}
              hours={hours}
              extras={periodExtras}
              resolution={shownHourly ? "hour" : "day"}
              timeZone={shownWindow.timeZone}
              hour12={hour12}
            />
          </section>
        </div>
      ) : null}

      {/* Row 5: Activity heatmap + Model efficiency (matched compact heights) */}
      {merged.totalTokens > 0 ? (
        <div
          className={cn(
            "grid items-stretch gap-4",
            breakdownModels.length > 0 && "lg:grid-cols-2",
            figureClass(loadingPartial),
          )}
        >
          <section className="flex min-w-0 flex-col justify-between rounded-xl border border-border/55 bg-card/60 p-4">
            <UsageActivityHeatmap
              days={heatmapDays}
              daily={heatmapDaily}
              extras={heatmapExtras}
              activeDays={new Set(days)}
              metric={metric}
            />
          </section>
          {breakdownModels.length > 0 ? (
            <UsageModelEfficiencyCard models={breakdownModels} compact />
          ) : null}
        </div>
      ) : null}

      {/* Row 4: Full-width Breakdown table (no left-column whitespace) */}
      <section className="flex flex-col overflow-hidden rounded-xl border border-border/55 bg-card/60">
        <div className="flex items-center justify-between gap-3 border-b border-border/50 px-4 py-3">
          <h2 className="text-sm font-medium text-foreground">
            <T>Breakdown</T>
          </h2>
          <ToggleGroup
            aria-label={gt`Usage breakdown`}
            variant="segmented"
            value={[breakdown]}
            onValueChange={(next) => {
              const value = next[0];
              if (value === "model" || value === "time") setBreakdown(value);
            }}
          >
            {(
              [
                { value: "model", label: gt`Model` },
                { value: "time", label: shownHourly ? gt`Hour` : gt`Day` },
              ] as const
            ).map((option) => (
              <Toggle key={option.value} value={option.value}>
                {option.label}
              </Toggle>
            ))}
          </ToggleGroup>
        </div>

        {breakdown === "model" ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border/50 bg-muted/30 text-right text-2xs text-muted-foreground">
                  <th className="py-2 pr-3 pl-4 text-left font-medium">#</th>
                  <th className="w-full py-2 text-left font-medium">
                    <T>Model</T>
                  </th>
                  <th className="hidden py-2 pl-4 font-medium md:table-cell">
                    <T context="input tokens">Input</T>
                  </th>
                  <th className="hidden py-2 pl-4 font-medium md:table-cell">
                    <T context="output tokens">Output</T>
                  </th>
                  <th className="py-2 pl-4 font-medium">
                    <T>Tokens</T>
                  </th>
                  <th className="py-2 pl-4 font-medium">
                    <T>Cost</T>
                  </th>
                  <th className="hidden py-2 pr-4 pl-4 font-medium sm:table-cell">
                    <T context="column heading, percentage share">Share</T>
                  </th>
                </tr>
              </thead>
              <tbody>
                {breakdownModels.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-6 text-center text-muted-foreground">
                      <T>No activity in this window.</T>
                    </td>
                  </tr>
                ) : (
                  breakdownModels.map((model, index) => {
                    const key = `${model.provider}:${model.model}`;
                    const value = metric === "tokens" ? model.totalTokens : model.costUsd;
                    const hasBar = value > 0 && breakdownPeak > 0;
                    const share = modelShare(model, metric === "tokens" ? "tokens" : "cost");
                    const rowFigures = figureClass(loadingProviders.has(model.provider));
                    const modelInputTokens =
                      model.tokens.uncachedInputTokens +
                      model.tokens.cachedInputTokens +
                      model.tokens.cacheCreationTokens;
                    return (
                      <tr
                        key={key}
                        className="relative border-b border-border/40 text-right whitespace-nowrap text-muted-foreground tabular-nums transition-colors last:border-b-0 hover:bg-muted/40 has-focus-visible:bg-muted/40"
                      >
                        <td className="py-2.5 pr-3 pl-4 text-left text-xs">{index + 1}</td>
                        <td className="py-2.5 text-left whitespace-normal">
                          <button
                            type="button"
                            onClick={() => onSelectModel(key)}
                            className={cn(
                              "flex items-center gap-2 text-left font-medium text-foreground outline-none after:absolute after:inset-0",
                              !hasBar && "py-1",
                            )}
                          >
                            <ProviderMark provider={model.provider} className="size-3.5" />
                            {model.model}
                          </button>
                          {hasBar ? (
                            <div
                              aria-hidden
                              className={cn(
                                "mt-1.5 h-1 max-w-44 overflow-hidden rounded-full bg-foreground/6",
                                rowFigures,
                              )}
                            >
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `max(0.5rem, ${(value / breakdownPeak) * 100}%)`,
                                  backgroundColor: PROVIDER_PRESENTATION[model.provider].color,
                                }}
                              />
                            </div>
                          ) : null}
                        </td>
                        <td className={cn("hidden py-2.5 pl-4 md:table-cell", rowFigures)}>
                          {formatTokens(modelInputTokens)}
                        </td>
                        <td className={cn("hidden py-2.5 pl-4 md:table-cell", rowFigures)}>
                          {formatTokens(model.tokens.outputTokens)}
                        </td>
                        <td className={cn("py-2.5 pl-4", rowFigures)}>
                          {formatTokens(model.totalTokens)}
                        </td>
                        <td className={cn("py-2.5 pl-4 font-medium text-foreground", rowFigures)}>
                          {isModelCostUnknown(model) ? (
                            <span className="font-normal text-muted-foreground">
                              <T>Unpriced</T>
                            </span>
                          ) : (
                            formatUsd(model.costUsd, locale)
                          )}
                        </td>
                        <td className={cn("hidden py-2.5 pr-4 pl-4 sm:table-cell", rowFigures)}>
                          {share === null ? "" : formatPercent(share, undefined, locale)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        ) : (
          <div
            className="overflow-x-auto outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
            role="region"
            aria-label={gt`Usage breakdown by time`}
            tabIndex={0}
          >
            <table className="w-full text-sm whitespace-nowrap">
              <colgroup>
                <col className="w-2/5" />
              </colgroup>
              <thead>
                <tr className="border-b border-border/50 bg-muted/30 text-left text-2xs text-muted-foreground">
                  <th className="py-2 pl-4 font-medium">{shownHourly ? gt`Hour` : gt`Day`}</th>
                  {activeProviders.map((provider) => (
                    <th key={provider} className="py-2 pl-4 text-right font-medium">
                      {PROVIDER_PRESENTATION[provider].label}
                    </th>
                  ))}
                  <th className="py-2 pl-4 text-right font-medium">
                    <T>Total</T>
                  </th>
                  <th className="py-2 pr-4 pl-4 text-right font-medium">
                    <T>Tokens</T>
                  </th>
                </tr>
              </thead>
              <tbody>
                {breakdownPeriods.length === 0 ? (
                  <tr>
                    <td
                      colSpan={activeProviders.length + 3}
                      className="py-6 text-center text-muted-foreground"
                    >
                      <T>No activity in this window.</T>
                    </td>
                  </tr>
                ) : (
                  breakdownPeriods.map((period) => (
                    <tr
                      key={"hourStart" in period ? period.hourStart : period.day}
                      className="border-b border-border/40 transition-colors last:border-b-0 hover:bg-muted/40"
                    >
                      <td className="py-2 pl-4 text-foreground">
                        {"hourStart" in period
                          ? breakdownHourLabel(
                              period.hourStart,
                              hours,
                              shownWindow.timeZone,
                              hour12,
                              locale,
                            )
                          : formatDayShort(period.day, locale)}
                      </td>
                      {activeProviders.map((provider) => (
                        <td
                          key={provider}
                          className={cn(
                            "py-2 pl-4 text-right text-muted-foreground tabular-nums",
                            figureClass(loadingProviders.has(provider)),
                          )}
                        >
                          {formatUsd(period.byProvider.get(provider)?.costUsd ?? 0, locale)}
                        </td>
                      ))}
                      <td
                        className={cn(
                          "py-2 pl-4 text-right font-medium text-foreground tabular-nums",
                          figureClass(loadingPartial),
                        )}
                      >
                        {formatUsd(period.costUsd, locale)}
                      </td>
                      <td
                        className={cn(
                          "py-2 pr-4 pl-4 text-right text-muted-foreground tabular-nums",
                          figureClass(loadingPartial),
                        )}
                      >
                        {formatTokens(period.totalTokens)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}

function ProviderMark({
  provider,
  className,
}: {
  readonly provider: UsageProviderKind;
  readonly className: string;
}) {
  const presentation = PROVIDER_PRESENTATION[provider];
  return (
    <ProviderInstanceIcon
      driverKind={presentation.driverKind}
      displayName={presentation.label}
      iconClassName={className}
    />
  );
}

function figureClass(loading: boolean) {
  return cn("transition-opacity", loading && "opacity-40 delay-150");
}

function KpiCard({
  icon,
  label,
  value,
  subtext,
  subtextTone,
  loading,
}: {
  readonly icon: ReactNode;
  readonly label: string;
  readonly value: string;
  readonly subtext?: ReactNode;
  readonly subtextTone?: "positive" | undefined;
  readonly loading: boolean;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-xl border border-border/55 bg-card/60 px-3.5 py-3">
      <div className="flex items-center justify-between gap-2 text-muted-foreground">
        <span className="truncate text-2xs">{label}</span>
        <span aria-hidden className="shrink-0 opacity-75">
          {icon}
        </span>
      </div>
      <span
        className={cn(
          "text-lg leading-tight font-semibold whitespace-nowrap text-foreground tabular-nums",
          figureClass(loading),
        )}
      >
        {value}
      </span>
      {subtext ? (
        <span
          className={cn(
            "truncate text-3xs tabular-nums",
            subtextTone === "positive" ? "font-medium text-success" : "text-muted-foreground",
            figureClass(loading),
          )}
        >
          {subtext}
        </span>
      ) : null}
    </div>
  );
}

function UsageCoverageNotice({
  environments,
  duplicateSources,
  contractMismatches,
}: {
  readonly environments: readonly EnvironmentUsageStatus[];
  readonly duplicateSources: readonly string[];
  readonly contractMismatches: MergedUsage["contractMismatches"];
}) {
  const gt = useGT();
  const m = useMessages();
  const failed = environments.filter((environment) => environment.error !== null);
  const mismatchByEnvironment = new Map(
    contractMismatches.map((mismatch) => [mismatch.environmentId, mismatch]),
  );
  const incompatible = environments.flatMap((environment) => {
    const mismatch = mismatchByEnvironment.get(environment.environmentId);
    return mismatch === undefined ? [] : [{ environment, mismatch }];
  });
  if (failed.length === 0 && incompatible.length === 0 && duplicateSources.length === 0) {
    return null;
  }

  return (
    <div className="flex flex-col gap-1 border-t border-border px-2 py-2 text-xs text-muted-foreground">
      {failed.map((environment) => (
        <span key={environment.label}>
          {gt`${{ environment: environment.label }}: ${{ error: environment.error }}`}
        </span>
      ))}
      {incompatible.map(({ environment, mismatch }) => (
        <span key={environment.environmentId}>
          {formatUsageContractMismatch(environment.label, mismatch, m)}
        </span>
      ))}
      {duplicateSources.length > 0 ? (
        <span>
          {gt`Counted once across environments sharing a transcript directory: ${{ sources: duplicateSources.join(", ") }}`}
        </span>
      ) : null}
    </div>
  );
}

function UsageEnvironmentFilter({
  environments,
  selectedEnvironments,
  selectedEnvironmentIds,
  onSelectionChange,
  showUsageStatus,
  refreshing,
  isPartial,
  duplicateSources,
  contractMismatches,
  onOpenModelPrices,
}: {
  readonly environments: readonly EnvironmentUsageStatus[];
  readonly selectedEnvironments: readonly EnvironmentUsageStatus[];
  readonly selectedEnvironmentIds: ReadonlySet<EnvironmentId> | null;
  readonly onSelectionChange: (ids: ReadonlySet<EnvironmentId> | null) => void;
  readonly showUsageStatus: boolean;
  readonly refreshing: boolean;
  readonly isPartial: boolean;
  readonly duplicateSources: readonly string[];
  readonly contractMismatches: MergedUsage["contractMismatches"];
  readonly onOpenModelPrices: () => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const [menuOpen, setMenuOpen] = useState(false);
  const setEnvironmentPinned = useSetEnvironmentPinned();
  const keybindings = useAtomValue(primaryServerKeybindingsAtom);
  const pinShortcutLabel = shortcutLabelForCommand(keybindings, "thread.pin");
  const orderedEnvironments = useOrderWhileOpen(
    environments,
    (environment) => environment.environmentId,
    menuOpen,
  );
  const allSelected = selectedEnvironmentIds === null;
  const label = allSelected
    ? gt`All environments`
    : selectedEnvironments.length === 1
      ? selectedEnvironments[0]!.label
      : gt`${plural(
          { count: selectedEnvironments.length },
          {
            one: part`${{ count: selectedEnvironments.length }} environments`,
            other: part`${{ count: selectedEnvironments.length }} environments`,
          },
        )}`;
  const hasIssue =
    selectedEnvironments.some((environment) => environment.error !== null) ||
    contractMismatches.length > 0;

  return (
    <Menu open={menuOpen} onOpenChange={setMenuOpen}>
      <MenuTrigger render={<InlineButton />} className="group/usage-environment min-w-0 max-w-full">
        <WorkspaceBreadcrumbText>{label}</WorkspaceBreadcrumbText>
        <span className="flex size-3.5 shrink-0 items-center justify-center text-muted-foreground">
          {showUsageStatus && hasIssue ? (
            <CircleAlertIcon
              className="size-3.5 text-warning-foreground"
              aria-label={gt`Some environments could not report usage`}
            />
          ) : (
            <ChevronDownIcon
              className="size-3.5 opacity-60 transition-opacity group-hover/usage-environment:opacity-100 group-focus-visible/usage-environment:opacity-100 group-data-popup-open/usage-environment:opacity-100"
              aria-hidden
            />
          )}
        </span>
      </MenuTrigger>
      <MenuPopup
        align="start"
        onKeyDown={(event) =>
          handleHighlightedPinKeyDown(
            event,
            keybindings,
            orderedEnvironments,
            (environment) => environment.environmentId,
            (environment) => setEnvironmentPinned(environment.environmentId, !environment.pinned),
          )
        }
      >
        <MenuCheckboxItem
          checked={allSelected}
          closeOnClick={false}
          onCheckedChange={(checked) => onSelectionChange(checked ? null : new Set())}
        >
          <T>All environments</T>
        </MenuCheckboxItem>
        <MenuSeparator />
        {orderedEnvironments.map((environment, index) => {
          const checked =
            selectedEnvironmentIds === null ||
            selectedEnvironmentIds.has(environment.environmentId);
          const progress = usageEnvironmentProgress(environment, refreshing);
          const status =
            environment.error !== null
              ? gt`Unavailable`
              : environment.summary !== null &&
                  !isCompatibleUsageContractVersion(
                    environment.summary.contractVersion,
                    USAGE_CONTRACT_VERSION,
                  )
                ? gt`Update required`
                : !environment.isConnected
                  ? gt`Connecting…`
                  : progress.phase === "loading"
                    ? gt`Scanning…`
                    : progress.phase === "stale"
                      ? gt`Refreshing…`
                      : progress.phase === "partway"
                        ? updatingProvidersLabel(progress.providers, providerLabel, m)
                        : gt({ context: "environment usage status" })`Ready`;
          const showPinnedBreak = isPinnedSectionBoundary(
            orderedEnvironments,
            index,
            (candidate) => candidate.pinned,
          );
          return (
            <Fragment key={environment.environmentId}>
              {showPinnedBreak ? <MenuSeparator /> : null}
              <MenuCheckboxItem
                data-pin-item-id={environment.environmentId}
                checked={checked}
                closeOnClick={false}
                onCheckedChange={(nextChecked) => {
                  const next = new Set(selectedEnvironments.map((entry) => entry.environmentId));
                  if (nextChecked) next.add(environment.environmentId);
                  else next.delete(environment.environmentId);
                  onSelectionChange(next.size === environments.length ? null : next);
                }}
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 flex-1 truncate">{environment.label}</span>
                  {showUsageStatus ? (
                    <span
                      className={cn(
                        "shrink-0 text-xs text-muted-foreground",
                        environment.error !== null && "text-destructive",
                      )}
                    >
                      {status}
                    </span>
                  ) : null}
                  <ProjectPinButton
                    name={environment.label}
                    pinned={environment.pinned}
                    shortcutLabel={pinShortcutLabel}
                    onToggle={() =>
                      setEnvironmentPinned(environment.environmentId, !environment.pinned)
                    }
                  />
                </span>
              </MenuCheckboxItem>
            </Fragment>
          );
        })}
        {environments.length === 0 ? (
          <p className="px-2 py-2 text-xs text-muted-foreground">
            <T>No environments connected.</T>
          </p>
        ) : null}
        {showUsageStatus && isPartial ? (
          <p className="px-2 py-2 text-xs text-muted-foreground">
            <T>Totals are partial while selected environments scan.</T>
          </p>
        ) : null}
        {showUsageStatus ? (
          <UsageCoverageNotice
            environments={selectedEnvironments}
            duplicateSources={duplicateSources}
            contractMismatches={contractMismatches}
          />
        ) : null}
        <MenuSeparator />
        <MenuItem onClick={onOpenModelPrices}>
          <SlidersHorizontalIcon aria-hidden />
          <T>Model prices</T>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}

function UsageProviderFilter({
  hiddenProviders,
  onChange,
}: {
  readonly hiddenProviders: ReadonlySet<UsageProviderKind>;
  readonly onChange: (hiddenProviders: readonly UsageProviderKind[]) => void;
}) {
  const gt = useGT();
  const visible = PROVIDER_ORDER.filter((provider) => !hiddenProviders.has(provider));
  const label =
    visible.length === PROVIDER_ORDER.length
      ? gt`All providers`
      : visible.length === 0
        ? gt`No providers`
        : visible.length === 1
          ? PROVIDER_PRESENTATION[visible[0]!].label
          : gt`${plural(
              { count: visible.length },
              {
                one: part`${{ count: visible.length }} providers`,
                other: part`${{ count: visible.length }} providers`,
              },
            )}`;

  return (
    <Menu>
      <MenuTrigger render={<InlineButton />} className="group/usage-provider min-w-0 max-w-full">
        <span className="min-w-0 truncate">{label}</span>
        <ChevronDownIcon
          className="size-3.5 shrink-0 text-muted-foreground opacity-60 transition-opacity group-hover/usage-provider:opacity-100 group-focus-visible/usage-provider:opacity-100 group-data-popup-open/usage-provider:opacity-100"
          aria-hidden
        />
      </MenuTrigger>
      <MenuPopup align="start">
        <MenuCheckboxItem
          checked={hiddenProviders.size === 0}
          closeOnClick={false}
          onCheckedChange={(checked) => onChange(checked ? [] : PROVIDER_ORDER)}
        >
          <T>All providers</T>
        </MenuCheckboxItem>
        <MenuSeparator />
        {PROVIDER_ORDER.map((provider) => (
          <MenuCheckboxItem
            key={provider}
            checked={!hiddenProviders.has(provider)}
            closeOnClick={false}
            onCheckedChange={(checked) =>
              onChange(
                PROVIDER_ORDER.filter((entry) =>
                  entry === provider ? !checked : hiddenProviders.has(entry),
                ),
              )
            }
          >
            <span className="flex min-w-0 items-center gap-2">
              <ProviderMark provider={provider} className="size-3.5" />
              <span className="truncate">{PROVIDER_PRESENTATION[provider].label}</span>
            </span>
          </MenuCheckboxItem>
        ))}
      </MenuPopup>
    </Menu>
  );
}

function UsageSkeleton() {
  return (
    <div className="flex flex-col gap-5">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        {[0, 1, 2, 3, 4, 5].map((idx) => (
          <div
            key={idx}
            className="flex flex-col gap-2 rounded-xl border border-border/55 bg-card/60 px-4 py-3.5"
          >
            <Skeleton className="h-3.5 w-24" />
            <Skeleton className="h-7 w-28" />
            <Skeleton className="h-3 w-20" />
          </div>
        ))}
      </div>

      <section className="flex flex-col gap-3 rounded-xl border border-border/55 bg-card/60 p-4">
        <div className="flex items-center justify-between">
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-4 w-36" />
        </div>
        <Skeleton className="h-56 w-full" />
      </section>

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="flex flex-col gap-3 rounded-xl border border-border/55 bg-card/60 p-4">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-32 w-full" />
        </section>
        <section className="flex flex-col gap-3 rounded-xl border border-border/55 bg-card/60 p-4">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-32 w-full" />
        </section>
      </div>

      <section className="flex flex-col gap-3 rounded-xl border border-border/55 bg-card/60 p-4">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-medium text-foreground">
            <T>Breakdown</T>
          </h2>
          <Skeleton shape="card" className="h-7 w-28" />
        </div>
        <Skeleton className="h-44 w-full" />
      </section>
    </div>
  );
}
