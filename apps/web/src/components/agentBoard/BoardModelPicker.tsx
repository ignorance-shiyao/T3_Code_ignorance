import {
  type EnvironmentId,
  type ModelSelection,
  type ProjectId,
  type ProviderInstanceId,
  type ServerProvider,
} from "@t3tools/contracts";
import { createModelSelection } from "@t3tools/shared/model";
import { useGT, useMessages } from "gt-react";
import { ChevronDownIcon } from "lucide-react";

import { useEnvironmentSettings } from "../../hooks/useSettings";
import { getCustomModelOptionsByInstance, selectsPlanAgent } from "../../modelSelection";
import {
  providerInstanceEntriesFor,
  shouldShowInstanceBadge,
  type ProviderInstanceEntry,
} from "../../providerInstances";
import { cn } from "../../lib/utils";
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
  const providerList = providers ?? [];
  const instanceEntries = providerInstanceEntriesFor(providerList, settings, projectId ?? null);

  const firstEnabledEntry =
    instanceEntries.find((entry) => entry.enabled && entry.isAvailable && entry.models.length > 0) ??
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
  const activeEntry = instanceEntries.find((entry) => entry.instanceId === activeInstanceId) ?? null;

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

  const triggerSuffix = (
    <span className="ml-auto flex shrink-0 items-center gap-1.5 pl-1.5">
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
      compact={false}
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
          "flex h-9 w-full items-center rounded-lg border border-input bg-muted/40 px-3 text-xs text-muted-foreground",
          props.className,
        )}
      >
        {gt`Choose a project`}
      </div>
    );
  }
  return <BoardModelPickerInner {...props} environmentId={props.environmentId} />;
}

export function resolveBoardModelDisplay(
  selection: ModelSelection | undefined,
  providers: readonly ServerProvider[] | undefined,
  instanceEntries?: readonly ProviderInstanceEntry[],
): {
  readonly name: string;
  readonly source: string | null;
  readonly effort: string | null;
  readonly entry: ProviderInstanceEntry | null;
  readonly showBadge: boolean;
} {
  if (!selection) {
    return { name: "", source: null, effort: null, entry: null, showBadge: false };
  }
  const provider = providers?.find((item) => item.instanceId === selection.instanceId);
  const model = provider?.models.find((item) => item.slug === selection.model);
  const entry = instanceEntries?.find((item) => item.instanceId === selection.instanceId) ?? null;
  const showBadge =
    entry !== null && instanceEntries !== undefined
      ? shouldShowInstanceBadge(entry, instanceEntries)
      : false;
  const name = model ? getDisplayModelName(model) : selection.model;
  const source =
    model?.subProvider?.trim() ||
    (provider?.displayName && provider.displayName.toLowerCase() !== provider.driver.toLowerCase()
      ? provider.displayName
      : null);
  const effortOption = selection.options?.find(
    (opt) =>
      opt.id === "effort" ||
      opt.id === "reasoningEffort" ||
      opt.id === "thinkingLevel" ||
      opt.id === "variant",
  );
  const effort =
    effortOption && typeof effortOption.value === "string" && effortOption.value.length > 0
      ? effortOption.value
      : null;
  return { name, source, effort, entry, showBadge };
}

export function BoardModelChip({
  selection,
  providers,
  environmentId,
  className,
}: {
  readonly selection: ModelSelection;
  readonly providers: readonly ServerProvider[] | undefined;
  readonly environmentId: EnvironmentId;
  readonly className?: string;
}) {
  const settings = useEnvironmentSettings(environmentId);
  const entries = providerInstanceEntriesFor(providers ?? [], settings, null);
  const info = resolveBoardModelDisplay(selection, providers, entries);
  return (
    <span className={cn("inline-flex min-w-0 items-center gap-1.5", className)}>
      {info.entry ? (
        <ProviderInstanceIcon
          driverKind={info.entry.driverKind}
          displayName={info.entry.displayName}
          accentColor={info.entry.accentColor}
          acpRegistryAgentId={info.entry.acpRegistryAgentId}
          acpRegistryIconUrl={info.entry.acpRegistryIconUrl}
          showBadge={info.showBadge}
          className="size-4 shrink-0"
          iconClassName="size-4"
        />
      ) : null}
      <span className="truncate font-medium text-foreground">
        {info.name}
      </span>
      {info.source ? (
        <span className="shrink-0 truncate text-2xs text-muted-foreground">· {info.source}</span>
      ) : null}
      {info.effort ? (
        <span className="shrink-0 rounded bg-primary/10 px-1 py-0.5 text-2xs font-medium capitalize text-primary">
          {info.effort}
        </span>
      ) : null}
    </span>
  );
}
