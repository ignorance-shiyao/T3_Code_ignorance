export type RailQuotaWindowMode = "5h" | "weekly";

export interface RailQuotaWindowLike {
  readonly key: string;
  readonly label: string;
  readonly remainingPercent: number;
  readonly resetsAt: number | null;
}

const FIVE_HOUR_PATTERN = /\b5\s*h\b|hour|session/i;
const WEEKLY_PATTERN = /\b7\s*d\b|week|weekly/i;

/** Picks the 5h (short-term) or weekly (7d) quota window for a provider row. */
export function pickQuotaWindow<T extends RailQuotaWindowLike>(
  windows: readonly T[],
  mode: RailQuotaWindowMode,
): T | null {
  if (windows.length === 0) return null;
  if (mode === "weekly") {
    const weekly = windows.find((w) => WEEKLY_PATTERN.test(w.label) || WEEKLY_PATTERN.test(w.key));
    if (weekly) return weekly;
    return windows[1] ?? windows[0] ?? null;
  }
  const shortTerm = windows.find(
    (w) => FIVE_HOUR_PATTERN.test(w.label) || FIVE_HOUR_PATTERN.test(w.key),
  );
  if (shortTerm) return shortTerm;
  return windows[0] ?? null;
}

export function clampQuotaPercent(percent: number): number {
  if (!Number.isFinite(percent)) return 0;
  return Math.max(0, Math.min(100, Math.round(percent)));
}

export function nextQuotaWindowModeOnClick(current: RailQuotaWindowMode): RailQuotaWindowMode {
  return current === "5h" ? "weekly" : "5h";
}

export function activeRingSegments(percent: number, totalSegments = 10): number {
  const clamped = clampQuotaPercent(percent);
  if (clamped <= 0) return 0;
  if (clamped >= 100) return totalSegments;
  return Math.max(1, Math.min(totalSegments - 1, Math.round((clamped / 100) * totalSegments)));
}
