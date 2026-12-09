import type { ContextWindowSnapshot } from "@t3tools/client-runtime/state/context-window";

export type ContextUsageRowKind =
  | "input"
  | "cachedInput"
  | "uncachedInput"
  | "output"
  | "reasoningOutput";

export interface ContextUsageDetailRow {
  readonly kind: ContextUsageRowKind;
  readonly tokens: number;
  readonly sharePercent: number | null;
  readonly indented: boolean;
}

export interface ContextUsageBreakdown {
  readonly rows: readonly ContextUsageDetailRow[];
  readonly cacheHitPercent: number | null;
  readonly cachedInputTokens: number | null;
  readonly uncachedInputTokens: number | null;
}

type ContextUsageBreakdownInput = Pick<
  ContextWindowSnapshot,
  "inputTokens" | "cachedInputTokens" | "outputTokens" | "reasoningOutputTokens"
>;

function nonNegativeTokens(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function roundedPercent(part: number, total: number): number | null {
  if (total <= 0) return null;
  return Math.round(Math.max(0, Math.min(100, (part / total) * 100)));
}

/**
 * Selects only token counts the active provider actually reported on the latest model call.
 * When both input and positive cached input are present on the same call, splits input into
 * cached vs uncached and computes the exact cache hit rate without guessing missing fields.
 */
export function buildContextUsageBreakdown(
  usage: ContextUsageBreakdownInput,
): ContextUsageBreakdown {
  const inputTokens = nonNegativeTokens(usage.inputTokens);
  const cachedInputTokens = nonNegativeTokens(usage.cachedInputTokens);
  const outputTokens = nonNegativeTokens(usage.outputTokens);
  const reasoningOutputTokens = nonNegativeTokens(usage.reasoningOutputTokens);

  const rows: ContextUsageDetailRow[] = [];
  let cacheHitPercent: number | null = null;
  let resolvedCached: number | null = null;
  let resolvedUncached: number | null = null;

  if (inputTokens !== null) {
    if (cachedInputTokens !== null && cachedInputTokens > 0 && inputTokens > 0) {
      const clampedCached = Math.min(cachedInputTokens, inputTokens);
      const uncached = Math.max(0, inputTokens - clampedCached);
      const cachedPct = roundedPercent(clampedCached, inputTokens);
      cacheHitPercent = cachedPct;
      resolvedCached = clampedCached;
      resolvedUncached = uncached;
      rows.push({
        kind: "cachedInput",
        tokens: clampedCached,
        sharePercent: cachedPct,
        indented: false,
      });
      if (uncached > 0) {
        rows.push({
          kind: "uncachedInput",
          tokens: uncached,
          sharePercent: cachedPct !== null ? Math.max(0, 100 - cachedPct) : null,
          indented: false,
        });
      }
    } else {
      rows.push({
        kind: "input",
        tokens: inputTokens,
        sharePercent: null,
        indented: false,
      });
    }
  } else if (cachedInputTokens !== null && cachedInputTokens > 0) {
    resolvedCached = cachedInputTokens;
    rows.push({
      kind: "cachedInput",
      tokens: cachedInputTokens,
      sharePercent: null,
      indented: false,
    });
  }

  if (outputTokens !== null) {
    rows.push({
      kind: "output",
      tokens: outputTokens,
      sharePercent: null,
      indented: false,
    });
    if (reasoningOutputTokens !== null && reasoningOutputTokens > 0 && outputTokens > 0) {
      const clampedReasoning = Math.min(reasoningOutputTokens, outputTokens);
      rows.push({
        kind: "reasoningOutput",
        tokens: clampedReasoning,
        sharePercent: roundedPercent(clampedReasoning, outputTokens),
        indented: true,
      });
    }
  } else if (reasoningOutputTokens !== null && reasoningOutputTokens > 0) {
    rows.push({
      kind: "reasoningOutput",
      tokens: reasoningOutputTokens,
      sharePercent: null,
      indented: false,
    });
  }

  return {
    rows,
    cacheHitPercent,
    cachedInputTokens: resolvedCached,
    uncachedInputTokens: resolvedUncached,
  };
}
