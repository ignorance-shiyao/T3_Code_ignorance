import { useAtomValue } from "@effect/atom-react";
import {
  type EnvironmentId,
  type ModelSelection,
  type ProjectId,
  type ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import {
  collectLimitAccounts,
  collectLimitPools,
  displayLimitWindows,
} from "@t3tools/shared/usageLimits";
import { useGT, useMessages } from "gt-react";
import { AlertTriangleIcon, ChevronDownIcon } from "lucide-react";

import { useNowMinute } from "../../hooks/useNowMinute";
import { useEnvironmentSettings } from "../../hooks/useSettings";
import { getCustomModelOptionsByInstance, selectsPlanAgent } from "../../modelSelection";
import {
  providerInstanceEntriesFor,
  shouldShowInstanceBadge,
  type ProviderInstanceEntry,
} from "../../providerInstances";
import { cn } from "../../lib/utils";
import { environmentPresentations } from "../../state/presentation";
import { ComposerEffortColumn, describeComposerEffort } from "../chat/ComposerModelEffort";
import { resolveModelPickerSelectedModel } from "../chat/ModelPickerContent";
import { ProviderInstanceIcon } from "../chat/ProviderInstanceIcon";
import { ProviderModelPicker } from "../chat/ProviderModelPicker";
import { getDisplayModelName } from "../chat/providerIconUtils";
import type { TraitsSelectionInput } from "../chat/TraitsPicker";

function BoardModelPickerInner({
  environmentId,
  projectId,
  providers,
  value,
  fallbackSelection,
  onChange,
  disabled = false,
  compact = false,
  popupAlign = "start",
  className,
  onOpenChange,
}: {
  readonly environmentId: EnvironmentId;
  readonly projectId?: ProjectId | null;
  readonly providers: readonly ServerProvider[] | undefined;
  readonly value: ModelSelection | null;
  readonly fallbackSelection?: ModelSelection | null;
  readonly onChange: (selection: ModelSelection) => void;
  readonly disabled?: boolean;
  readonly compact?: boolean;
  readonly popupAlign?: "start" | "end";
  readonly className?: string;
  readonly onOpenChange?: (open: boolean) => void;
}) {
  const gt = useGT();
  const resolve = useMessages();
  const settings = useEnvironmentSettings(environmentId);
  const presentations = useAtomValue(environmentPresentations.presentationsWithProvidersAtom);
  const nowMinute = useNowMinute();
  const now = Date.parse(`${nowMinute}:00Z`);
  const providerList = providers ?? [];
  const instanceEntries = providerInstanceEntriesFor(providerList, settings, projectId ?? null);

  const firstEnabledEntry =
    instanceEntries.find(
      (entry) => entry.enabled && entry.isAvailable && entry.models.length > 0,
    ) ??
    instanceEntries.find((entry) => entry.enabled) ??
    instanceEntries[0];

  const effectiveSelection =
    value ??
    fallbackSelection ??
    (firstEnabledEntry && firstEnabledEntry.models[0]
      ? createModelSelection(firstEnabledEntry.instanceId, firstEnabledEntry.models[0].slug)
      : null);

  const activeInstanceId =
    effectiveSelection?.instanceId ?? firstEnabledEntry?.instanceId ?? ("" as ProviderInstanceId);
  const activeModel = effectiveSelection?.model ?? firstEnabledEntry?.models[0]?.slug ?? "";
  const activeEntry =
    instanceEntries.find((entry) => entry.instanceId === activeInstanceId) ?? null;

  const modelOptionsByInstance = getCustomModelOptionsByInstance(
    settings,
    providerList,
    activeInstanceId,
    activeModel,
  );

  const activeInstanceOptions = modelOptionsByInstance.get(activeInstanceId) ?? [];
  const resolvedSelectedModel = activeEntry
    ? resolveModelPickerSelectedModel({
        driverKind: activeEntry.driverKind,
        model: activeModel,
        options: activeInstanceOptions,
      })
    : undefined;

  const traitsInput: TraitsSelectionInput | null =
    activeEntry && activeModel
      ? {
          provider: activeEntry.driverKind,
          instanceId: activeInstanceId,
          models: activeEntry.models,
          model: activeModel,
          modelOptions: effectiveSelection?.options ?? [],
          allowPromptInjectedEffort: false,
          includePlanAgent: selectsPlanAgent(effectiveSelection?.options),
          onModelOptionsChange: (options) => {
            onChange(createModelSelection(activeInstanceId, activeModel, options));
          },
        }
      : null;

  const effort = describeComposerEffort(
    traitsInput,
    settings.effortDisplay ?? "text",
    "sm",
    resolve,
  );

  const sourceLabel =
    resolvedSelectedModel?.subProvider?.trim() ||
    (activeEntry && shouldShowInstanceBadge(activeEntry, instanceEntries)
      ? activeEntry.displayName
      : activeEntry?.displayName &&
          activeEntry.displayName.toLowerCase() !== activeEntry.driverKind.toLowerCase()
        ? activeEntry.displayName
        : null);

  const fullModelLabel = resolvedSelectedModel
    ? getDisplayModelName(resolvedSelectedModel)
    : activeModel || gt`Choose model`;

  const lowQuotaPercent = (() => {
    if (!activeEntry) return null;
    const pools = collectLimitPools(collectLimitAccounts(presentations), now);
    const pool = pools.find((item) => String(item.driver) === String(activeEntry.driverKind));
    if (!pool) return null;
    const windows = displayLimitWindows(pool);
    if (windows.length === 0) return null;
    const minPct = windows.reduce(
      (min, w) => Math.min(min, w.remainingPercent),
      windows[0]!.remainingPercent,
    );
    return minPct <= 15 ? minPct : null;
  })();

  const triggerSuffix = (
    <span className="ml-auto flex shrink-0 items-center gap-1.5 pl-1.5">
      {lowQuotaPercent !== null ? (
        <span
          aria-label={gt`Provider quota is running low (${{ percent: lowQuotaPercent }}% remaining)`}
          className="inline-flex shrink-0 items-center gap-0.5 rounded-md bg-destructive/12 px-1.5 py-0.5 text-3xs font-semibold text-destructive tabular-nums"
        >
          <AlertTriangleIcon aria-hidden="true" className="size-2.5" />
          {lowQuotaPercent}%
        </span>
      ) : null}
      {sourceLabel ? (
        <span className="hidden max-w-28 truncate rounded-md bg-muted/70 px-1.5 py-0.5 text-2xs font-normal text-muted-foreground sm:inline-block">
          {sourceLabel}
        </span>
      ) : null}
      {effort.suffix ? (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-md bg-primary/8 px-1.5 py-0.5 text-2xs font-medium text-primary">
          {effort.suffix}
        </span>
      ) : null}
      <ChevronDownIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
    </span>
  );

  return (
    <ProviderModelPicker
      environmentId={environmentId}
      activeInstanceId={activeInstanceId}
      model={activeModel}
      lockedProvider={null}
      instanceEntries={instanceEntries}
      modelOptionsByInstance={modelOptionsByInstance}
      isComposerOwned={false}
      compact={compact}
      disabled={disabled || instanceEntries.length === 0}
      popupAlign={popupAlign}
      size="sm"
      triggerAriaLabel={[fullModelLabel, sourceLabel, effort.detail].filter(Boolean).join(" · ")}
      triggerClassName={cn(
        "w-full max-w-none justify-between rounded-lg border border-input bg-background px-2.5 text-left font-normal text-foreground shadow-xs transition-colors hover:border-ring/60 hover:bg-background data-popup-open:border-ring data-popup-open:bg-accent/35",
        compact ? "h-8 text-xs" : "h-9 text-xs",
        className,
      )}
      triggerSuffix={triggerSuffix}
      triggerDetail={effort.detail}
      effortColumn={traitsInput ? <ComposerEffortColumn traits={traitsInput} /> : undefined}
      {...(onOpenChange ? { onOpenChange } : {})}
      onInstanceModelChange={(instanceId, model) => {
        if (instanceId === activeInstanceId && model === activeModel) return;
        onChange(createModelSelection(instanceId, model));
      }}
    />
  );
}

export function BoardModelPicker(props: {
  readonly environmentId: EnvironmentId | null;
  readonly projectId?: ProjectId | null;
  readonly providers: readonly ServerProvider[] | undefined;
  readonly value: ModelSelection | null;
  readonly fallbackSelection?: ModelSelection | null;
  readonly onChange: (selection: ModelSelection) => void;
  readonly disabled?: boolean;
  readonly compact?: boolean;
  readonly popupAlign?: "start" | "end";
  readonly className?: string;
  readonly onOpenChange?: (open: boolean) => void;
}) {
  const gt = useGT();
  if (!props.environmentId) {
    return (
      <div
        className={cn(
          "flex w-full items-center rounded-lg border border-input bg-muted/40 px-3 text-xs text-muted-foreground",
          props.compact ? "h-8" : "h-9",
          props.className,
        )}
      >
        {gt`Choose a project`}
      </div>
    );
  }
  return <BoardModelPickerInner {...props} environmentId={props.environmentId} />;
}

export function BoardModelChip({
  selection,
  providers,
  environmentId,
  preResolvedEntries,
  className,
}: {
  readonly selection: ModelSelection;
  readonly providers: readonly ServerProvider[] | undefined;
  readonly environmentId: EnvironmentId;
  readonly preResolvedEntries?: readonly ProviderInstanceEntry[] | undefined;
  readonly className?: string;
}) {
  const resolve = useMessages();
  const settings = useEnvironmentSettings(environmentId);
  const providerList = providers ?? [];
  const entries = preResolvedEntries ?? providerInstanceEntriesFor(providerList, settings, null);
  const entry = entries.find((item) => item.instanceId === selection.instanceId) ?? null;
  const showBadge = entry !== null ? shouldShowInstanceBadge(entry, entries) : false;
  const modelOptionsByInstance = getCustomModelOptionsByInstance(
    settings,
    providerList,
    selection.instanceId,
    selection.model,
  );
  const resolvedModel = entry
    ? resolveModelPickerSelectedModel({
        driverKind: entry.driverKind,
        model: selection.model,
        options: modelOptionsByInstance.get(selection.instanceId) ?? [],
      })
    : undefined;
  const name = resolvedModel ? getDisplayModelName(resolvedModel) : selection.model;
  const source =
    resolvedModel?.subProvider?.trim() ||
    (entry?.displayName && entry.displayName.toLowerCase() !== entry.driverKind.toLowerCase()
      ? entry.displayName
      : null);
  const traitsInput: TraitsSelectionInput | null =
    entry && selection.model
      ? {
          provider: entry.driverKind,
          instanceId: selection.instanceId,
          models: entry.models,
          model: selection.model,
          modelOptions: selection.options ?? [],
          allowPromptInjectedEffort: false,
          includePlanAgent: selectsPlanAgent(selection.options),
          onModelOptionsChange: () => {},
        }
      : null;
  const effort = describeComposerEffort(
    traitsInput,
    settings.effortDisplay ?? "text",
    "sm",
    resolve,
  );

  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5", className)}>
      {entry ? (
        <ProviderInstanceIcon
          driverKind={entry.driverKind}
          displayName={entry.displayName}
          accentColor={entry.accentColor}
          acpRegistryAgentId={entry.acpRegistryAgentId}
          acpRegistryIconUrl={entry.acpRegistryIconUrl}
          showBadge={showBadge}
          className="size-4 shrink-0"
          iconClassName="size-4"
        />
      ) : null}
      <span className="truncate font-medium text-foreground">{name}</span>
      {source ? (
        <span className="shrink-0 truncate text-2xs text-muted-foreground">· {source}</span>
      ) : null}
      {effort.suffix ? (
        <span className="inline-flex shrink-0 items-center gap-1 rounded bg-primary/10 px-1 py-0.5 text-2xs font-medium text-primary">
          {effort.suffix}
        </span>
      ) : null}
    </span>
  );
}
