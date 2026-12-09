import type { UsageTokenTotals } from "@t3tools/contracts";
import {
  isModelCostUnknown,
  type CategoryCost,
  type ModelTotals,
  type SpeedCost,
} from "@t3tools/shared/usageMerge";
import { formatDateTimeShort, formatHourShort } from "@t3tools/shared/usageFormat";

import { msg } from "gt-react";

import type { ShareSegment } from "./UsageShareBar";

// A 24-hour window across spring-forward opens and closes on the same wall hour; date those two rows.
export function breakdownHourLabel(
  hourStart: string,
  hours: readonly string[],
  timeZone: string,
  hour12: boolean,
  locale?: string,
) {
  const label = (hour: string) => formatHourShort(hour, timeZone, hour12, locale);
  const first = hours[0];
  const last = hours.at(-1);
  const endsCollide =
    first !== undefined && last !== undefined && first !== last && label(first) === label(last);
  return endsCollide && (hourStart === first || hourStart === last)
    ? formatDateTimeShort(hourStart, timeZone, hour12, locale)
    : label(hourStart);
}

export function sortModelsByTokens(models: readonly ModelTotals[]) {
  return models.toSorted(
    (left, right) => right.totalTokens - left.totalTokens || right.costUsd - left.costUsd,
  );
}

/** Unknown cost yields null cost share; unpriced models still have token shares. */
export function modelShare(model: ModelTotals, metric: "cost" | "tokens"): number | null {
  if (metric === "tokens") return model.tokenShare;
  return isModelCostUnknown(model) ? null : model.costShare;
}

/** Returns null without input; cache writes count as misses because input was fully processed. */
export function cacheHitRate({ tokens }: ModelTotals): number | null {
  const input = tokens.uncachedInputTokens + tokens.cachedInputTokens + tokens.cacheCreationTokens;
  return input === 0 ? null : tokens.cachedInputTokens / input;
}

/** Effective USD per million priced tokens, or `null` when none were priced. */
export function costPerMillionTokens(model: ModelTotals): number | null {
  const pricedTokens = model.totalTokens - model.unpricedTokens;
  return pricedTokens <= 0 || isModelCostUnknown(model)
    ? null
    : (model.costUsd / pricedTokens) * 1_000_000;
}

const softColor = (hex: string, percent: number) =>
  `color-mix(in oklab, ${hex} ${percent}%, var(--background))`;

const TYPE_COLORS = {
  input: softColor("#3b82f6", 62),
  cacheRead: softColor("#10b981", 56),
  cacheWrite: softColor("#8b5cf6", 60),
  output: softColor("#f59e0b", 66),
  other: "color-mix(in oklab, var(--muted-foreground) 55%, var(--background))",
};

export function costTypeSegments(cost: CategoryCost): readonly ShareSegment[] {
  return [
    {
      label: msg({ context: "input tokens" })`Input`,
      value: cost.input,
      color: TYPE_COLORS.input,
    },
    { label: msg("Cache read"), value: cost.cacheRead, color: TYPE_COLORS.cacheRead },
    { label: msg("Cache write"), value: cost.cacheWrite, color: TYPE_COLORS.cacheWrite },
    { label: msg("Output"), value: cost.output, color: TYPE_COLORS.output },
    {
      label: msg("Other"),
      value: cost.unsplit >= 0.005 ? cost.unsplit : 0,
      color: TYPE_COLORS.other,
    },
  ];
}

export function tokenTypeSegments(
  tokens: Omit<UsageTokenTotals, "reasoningTokens">,
): readonly ShareSegment[] {
  return [
    {
      label: msg({ context: "input tokens" })`Input`,
      value: tokens.uncachedInputTokens,
      color: TYPE_COLORS.input,
    },
    { label: msg("Cache read"), value: tokens.cachedInputTokens, color: TYPE_COLORS.cacheRead },
    { label: msg("Cache write"), value: tokens.cacheCreationTokens, color: TYPE_COLORS.cacheWrite },
    { label: msg("Output"), value: tokens.outputTokens, color: TYPE_COLORS.output },
  ];
}

export function speedCostSegments(cost: SpeedCost): readonly ShareSegment[] {
  return [
    { label: msg("Standard"), value: cost.standard, color: softColor("#64748b", 52) },
    { label: msg("Fast"), value: cost.fast, color: softColor("#3b82f6", 64) },
    { label: msg("Ultrafast"), value: cost.ultrafast, color: softColor("#8b5cf6", 68) },
  ];
}
