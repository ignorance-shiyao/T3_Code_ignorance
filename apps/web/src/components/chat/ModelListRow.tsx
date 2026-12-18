import { type ProviderDriverKind, type ProviderInstanceId } from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { memo } from "react";
import { GripVerticalIcon, StarIcon } from "lucide-react";
import { getDisplayModelName } from "./providerIconUtils";
import { ComboboxItem } from "../ui/combobox";
import { Button } from "../ui/button";
import { Badge } from "../ui/badge";
import { Kbd } from "../ui/kbd";
import { cn } from "~/lib/utils";
import { modelTileAccent, modelTileParts, modelTileTone } from "./modelPickerTiles";
import { modelPickerModelKey } from "./modelPickerKeys";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export const ModelListRow = memo(function ModelListRow(props: {
  index: number;
  tile?: boolean;
  slug: string;
  name: string;
  subProvider?: string | undefined;
  instanceId: ProviderInstanceId;
  driverKind: ProviderDriverKind;
  providerDisplayName: string;
  providerAccentColor?: string | undefined;
  acpRegistryAgentId?: string | undefined;
  acpRegistryIconUrl?: string | undefined;
  isFavorite: boolean;
  /** In Favorites every row is starred, so the star shows only on hover. */
  favoriteStarOnHover?: boolean;
  isSelected: boolean;
  /** Marks this instance apart from another of the same provider. */
  showInstanceBadge: boolean;
  showNewBadge?: boolean;
  unavailable?: boolean;
  jumpLabel?: string | null;
  disabledReason?: string | null;
  draggable?: boolean;
  isDragOver?: boolean;
  isDragging?: boolean;
  onPointerDragStart?: (event: React.PointerEvent) => void;
  onDragStart?: () => void;
  onDragOver?: () => void;
  onDrop?: () => void;
  onDragEnd?: () => void;
  onToggleFavorite: (instanceId: ProviderInstanceId, slug: string) => void;
}) {
  const gt = useGT();
  const model = {
    slug: props.slug,
    name: props.name,
    subProvider: props.subProvider,
  };

  const actions = (
    <div className={cn("flex shrink-0 items-center gap-1.5", props.tile && "gap-0.5")}>
      <SharedTooltipTrigger
        render={
          <Button
            size="icon-xs"
            variant="ghost-muted"
            onClick={(event) => {
              event.stopPropagation();
              props.onToggleFavorite(props.instanceId, props.slug);
            }}
            onKeyDown={(event) => {
              event.stopPropagation();
            }}
            disabled={Boolean(props.disabledReason)}
            aria-label={props.isFavorite ? gt`Remove from favorites` : gt`Add to favorites`}
          >
            <StarIcon
              className={cn(
                "size-3.5 sm:size-3",
                props.isFavorite && "fill-current text-warning",
                (!props.isFavorite || props.favoriteStarOnHover) &&
                  "opacity-0 group-hover:opacity-100 group-data-highlighted:opacity-100 in-focus-visible:opacity-100 pointer-coarse:opacity-100",
              )}
            />
          </Button>
        }
        label={props.isFavorite ? gt`Remove from favorites` : gt`Add to favorites`}
        align="center"
      />
      {props.jumpLabel && !props.tile ? <Kbd>{props.jumpLabel}</Kbd> : null}
    </div>
  );
  const modelName = getDisplayModelName(model);
  const tone = modelTileTone(props.driverKind);
  const parts = modelTileParts(modelName);
  const repeatsModelName = parts.family === modelName;
  const modelKey = modelPickerModelKey(props.instanceId, props.slug);
  const dragProps = props.draggable
    ? {
        draggable: true,
        onDragStart: (event: React.DragEvent) => {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData("text/plain", modelKey);
          props.onDragStart?.();
        },
        onDragOver: (event: React.DragEvent) => {
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          props.onDragOver?.();
        },
        onDrop: (event: React.DragEvent) => {
          event.preventDefault();
          props.onDrop?.();
        },
        onDragEnd: () => {
          props.onDragEnd?.();
        },
      }
    : undefined;
  const row = props.tile ? (
    <ComboboxItem
      variant="tile"
      hideIndicator
      selectedFill={false}
      index={props.index}
      value={modelKey}
      data-model-row-key={modelKey}
      disabled={Boolean(props.disabledReason)}
      className={cn(
        "group !min-w-0 max-w-full",
        props.draggable && "cursor-grab active:cursor-grabbing",
        props.disabledReason &&
          "data-disabled:pointer-events-auto data-disabled:cursor-not-allowed",
      )}
      {...dragProps}
    >
      <div
        data-slot="model-picker-grid-card"
        className={cn(
          "relative flex h-26 min-w-0 flex-1 flex-col justify-between gap-1 overflow-hidden rounded-xl border bg-popover py-2 ps-3 pe-1.5 text-left",
          modelTileAccent(props.driverKind),
          "motion-safe:transition-[transform,border-color,box-shadow] motion-safe:duration-200 motion-safe:ease-out",
          "motion-safe:starting:translate-y-2 motion-safe:starting:opacity-0",
          "group-hover:border-(--tile)/60 group-hover:shadow-md/10 motion-safe:group-hover:-translate-y-0.5",
          "group-data-highlighted:border-(--tile)/60 motion-safe:group-active:translate-y-0 motion-safe:group-active:scale-[.97]",
          props.isSelected ? "border-(--tile)" : "border-border/80",
          props.isDragging && "opacity-60",
          props.isDragOver && "ring-2 ring-primary ring-inset",
        )}
      >
        {parts.version ? (
          <span
            aria-hidden
            className={cn(
              "pointer-events-none absolute -top-2.5 -right-0.5 text-5xl leading-none font-extrabold tracking-tighter tabular-nums motion-safe:transition-opacity motion-safe:duration-200",
              tone,
              props.isSelected ? "opacity-20" : "opacity-10 group-hover:opacity-15",
            )}
          >
            {parts.version}
          </span>
        ) : null}
        <div className="relative flex min-w-0 items-center justify-between gap-1.5">
          <ProviderInstanceIcon
            driverKind={props.driverKind}
            displayName={props.providerDisplayName}
            accentColor={props.providerAccentColor}
            acpRegistryAgentId={props.acpRegistryAgentId}
            acpRegistryIconUrl={props.acpRegistryIconUrl}
            className="size-5 shrink-0"
            iconClassName="size-5"
            indicatorBackground="var(--popover)"
          />
          {actions}
        </div>
        <span
          className={cn(
            "relative min-w-0 pe-1.5 font-semibold text-foreground",
            repeatsModelName
              ? "line-clamp-2 shrink-0 wrap-anywhere text-sm leading-tight"
              : "truncate text-lg leading-tight",
          )}
        >
          {parts.family}
        </span>
        <div className="relative flex min-w-0 items-center gap-1 pe-1.5">
          <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
            {repeatsModelName ? (
              props.providerDisplayName
            ) : (
              <>
                {modelName}
                <span className="sr-only">, {props.providerDisplayName}</span>
              </>
            )}
          </span>
          {props.unavailable ? (
            <span className="text-3xs text-muted-foreground">{gt({
              context: "badge on a model that cannot be selected",
            })`Unavailable`}</span>
          ) : null}
          {props.showNewBadge ? (
            <span className="text-3xs text-update-foreground">{gt({
              context: "badge on a newly added model",
            })`New`}</span>
          ) : null}
          {props.isSelected ? (
            <span
              aria-hidden
              className="grid size-5 shrink-0 place-items-center rounded-full bg-(--tile) text-white motion-safe:transition-[scale,opacity] motion-safe:duration-200 motion-safe:ease-out motion-safe:starting:scale-0 motion-safe:starting:opacity-0"
            >
              <CenteredCheck className="size-3 text-white" />
            </span>
          ) : null}
        </div>
      </div>
    </ComboboxItem>
  ) : (
    <ComboboxItem
      hideIndicator
      selectedFill={false}
      index={props.index}
      value={modelKey}
      data-model-row-key={modelKey}
      disabled={Boolean(props.disabledReason)}
      className={cn(
        "group relative w-full !min-w-0 max-w-full cursor-pointer",
        props.disabledReason &&
          "data-disabled:pointer-events-auto data-disabled:cursor-not-allowed",
      )}
      {...dragProps}
    >
      {props.isDragOver ? (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-x-1 top-0 h-0.5 rounded-full bg-primary"
        />
      ) : null}
      {props.isSelected ? (
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-0 rounded-md bg-(--tile)/10 ring-1 ring-(--tile)/40 ring-inset",
            modelTileAccent(props.driverKind),
          )}
        />
      ) : null}
      {props.draggable ? (
        <span
          aria-hidden
          data-model-drag-handle=""
          onPointerDown={(event) => {
            if (event.button !== 0) return;
            event.preventDefault();
            event.stopPropagation();
            props.onPointerDragStart?.(event);
          }}
          onMouseDown={(event) => {
            event.stopPropagation();
          }}
          onClick={(event) => {
            event.stopPropagation();
          }}
          className="relative -ms-1 flex size-5 shrink-0 cursor-grab items-center justify-center rounded text-muted-foreground/45 transition-colors hover:text-foreground group-hover:text-muted-foreground/80 active:cursor-grabbing"
        >
          <GripVerticalIcon className="size-3.5 text-current" />
        </span>
      ) : null}
      {/* One row shape in every tab: the logo names the provider, so Favorites needs no second line. */}
      <ProviderInstanceIcon
        driverKind={props.driverKind}
        displayName={props.providerDisplayName}
        accentColor={props.providerAccentColor}
        acpRegistryAgentId={props.acpRegistryAgentId}
        acpRegistryIconUrl={props.acpRegistryIconUrl}
        showBadge={props.showInstanceBadge}
        className="size-4"
        iconClassName="size-4"
        indicatorBackground="var(--popover)"
        badgeClassName="right-[-0.125rem] bottom-[-0.125rem] h-3 min-w-3 px-0.5 text-5xs"
      />
      <div
        className={cn(
          "flex min-w-0 flex-1 items-center gap-2 text-left",
          props.isDragging && "opacity-60",
        )}
      >
        <div
          className={cn(
            "relative min-w-0 truncate text-sm leading-snug",
            props.isSelected ? "font-semibold" : "font-normal",
          )}
          // Names the row in full on hover only when it is cut off.
          onPointerEnter={(event) => {
            const name = event.currentTarget;
            name.title = name.scrollWidth > name.clientWidth ? getDisplayModelName(model) : "";
          }}
        >
          {getDisplayModelName(model)}
          {/* The logo is decorative, so name the provider for screen readers. */}
          <span className="sr-only">, {props.providerDisplayName}</span>
        </div>
        {props.isSelected ? (
          <span
            aria-hidden
            className={cn(
              "grid size-4 shrink-0 place-items-center rounded-full bg-(--tile) text-white motion-safe:transition-[scale,opacity] motion-safe:duration-200 motion-safe:starting:scale-0 motion-safe:starting:opacity-0",
              modelTileAccent(props.driverKind),
            )}
          >
            <CenteredCheck className="size-2.5 text-white" />
          </span>
        ) : null}
        {props.subProvider ? (
          <span className="min-w-0 shrink truncate text-xs text-muted-foreground/70">
            {props.subProvider}
          </span>
        ) : null}
        {props.showNewBadge ? (
          <span
            className="shrink-0 rounded border border-update/35 bg-update/15 px-0.5 py-px text-3xs font-bold uppercase leading-none tracking-wide text-update-foreground"
            aria-label={gt`New model`}
          >
            {gt({ context: "badge on a newly added model" })`New`}
          </span>
        ) : null}
        {props.unavailable ? (
          <Badge variant="outline" size="sm">
            <T context="badge on a model that cannot be selected">Unavailable</T>
          </Badge>
        ) : null}
      </div>

      {actions}
    </ComboboxItem>
  );

  if (!props.disabledReason) {
    return row;
  }

  return (
    <SharedTooltipTrigger render={row} label={props.disabledReason} side="left" align="center" />
  );
});

// Lucide's check sits off-centre in its box; this path's bounds are centred so it lines up in a round badge.
function CenteredCheck(props: { className: string }) {
  return (
    <svg
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth={2.2}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={props.className}
      aria-hidden
    >
      <path d="M2.75 6.25 5 8.5l4.25-5" />
    </svg>
  );
}
