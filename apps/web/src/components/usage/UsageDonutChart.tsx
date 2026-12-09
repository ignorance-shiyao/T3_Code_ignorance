import { formatPercent } from "@t3tools/shared/usageFormat";
import { useLocale, useMessages } from "gt-react";
import { useState } from "react";

import type { ShareSegment } from "./UsageShareBar";

const SIZE = 144;
const STROKE = 16;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const GAP_PX = 2;

interface DonutSegment extends ShareSegment {
  readonly key: string;
}

interface DonutArc extends DonutSegment {
  readonly fraction: number;
  readonly dashLength: number;
  readonly dashOffset: number;
}

function buildDonutArcs(visible: readonly DonutSegment[], total: number): readonly DonutArc[] {
  let offset = 0;
  const arcs: DonutArc[] = [];
  for (const segment of visible) {
    const fraction = segment.value / total;
    const rawLength = fraction * CIRCUMFERENCE;
    const dashLength = visible.length > 1 ? Math.max(2, rawLength - GAP_PX) : rawLength;
    arcs.push({
      ...segment,
      fraction,
      dashLength,
      dashOffset: -offset,
    });
    offset += rawLength;
  }
  return arcs;
}

export function UsageDonutChart({
  title,
  centerLabel,
  centerValue,
  segments,
  format,
}: {
  readonly title: string;
  readonly centerLabel: string;
  readonly centerValue: string;
  readonly segments: readonly ShareSegment[];
  readonly format: (value: number) => string;
}) {
  const m = useMessages();
  const locale = useLocale();
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);

  const visible = segments
    .map((segment) => ({
      ...segment,
      key: m(segment.label),
    }))
    .filter((segment) => segment.value > 0);
  const total = visible.reduce((sum, segment) => sum + segment.value, 0);
  if (total <= 0) return null;

  const arcs = buildDonutArcs(visible, total);

  const activeArc = hoveredKey !== null ? arcs.find((arc) => arc.key === hoveredKey) : undefined;

  return (
    <div className="flex h-full min-w-0 flex-col gap-3">
      <h3 className="text-xs font-medium text-muted-foreground">{title}</h3>
      <div className="flex flex-1 flex-wrap items-center gap-5">
        <div className="relative size-36 shrink-0" onMouseLeave={() => setHoveredKey(null)}>
          <svg
            viewBox={`0 0 ${SIZE} ${SIZE}`}
            className="size-full -rotate-90"
            role="img"
            aria-label={title}
          >
            <circle
              cx={SIZE / 2}
              cy={SIZE / 2}
              r={RADIUS}
              fill="none"
              stroke="var(--border)"
              strokeOpacity={0.35}
              strokeWidth={STROKE}
            />
            {arcs.map((arc) => {
              const dimmed = hoveredKey !== null && hoveredKey !== arc.key;
              return (
                <circle
                  key={arc.key}
                  cx={SIZE / 2}
                  cy={SIZE / 2}
                  r={RADIUS}
                  fill="none"
                  stroke={arc.color}
                  strokeWidth={hoveredKey === arc.key ? STROKE + 2 : STROKE}
                  strokeDasharray={`${arc.dashLength} ${CIRCUMFERENCE - arc.dashLength}`}
                  strokeDashoffset={arc.dashOffset}
                  strokeOpacity={dimmed ? 0.28 : 0.92}
                  className="cursor-pointer transition-all duration-150"
                  onMouseEnter={() => setHoveredKey(arc.key)}
                />
              );
            })}
          </svg>
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center px-5 text-center">
            <span className="text-sm font-semibold whitespace-nowrap text-foreground tabular-nums">
              {activeArc ? format(activeArc.value) : centerValue}
            </span>
            <span className="max-w-full truncate text-3xs text-muted-foreground">
              {activeArc ? activeArc.key : centerLabel}
            </span>
          </div>
        </div>

        <ul aria-label={title} className="flex min-w-52 flex-1 flex-col gap-1.5 text-xs">
          {arcs.map((arc) => {
            const dimmed = hoveredKey !== null && hoveredKey !== arc.key;
            return (
              <li
                key={arc.key}
                className="flex cursor-default items-center justify-between gap-3 rounded-md px-2 py-0.5 transition-colors hover:bg-muted/50"
                style={{ opacity: dimmed ? 0.45 : 1 }}
                onMouseEnter={() => setHoveredKey(arc.key)}
                onMouseLeave={() => setHoveredKey(null)}
              >
                <span className="flex shrink-0 items-center gap-2 whitespace-nowrap">
                  <span
                    aria-hidden
                    className="size-2 shrink-0 rounded-full"
                    style={{ backgroundColor: arc.color }}
                  />
                  <span className="text-muted-foreground">{arc.key}</span>
                </span>
                <span className="flex shrink-0 items-baseline gap-2.5 whitespace-nowrap tabular-nums">
                  <span className="font-medium text-foreground">{format(arc.value)}</span>
                  <span className="w-11 text-right text-2xs text-muted-foreground">
                    {formatPercent(arc.fraction, undefined, locale)}
                  </span>
                </span>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
