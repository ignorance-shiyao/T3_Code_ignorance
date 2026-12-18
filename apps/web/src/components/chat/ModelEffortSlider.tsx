import type { ProviderOptionChoice } from "@t3tools/contracts";
import { useEffect, useRef, useState } from "react";

import { cn } from "~/lib/utils";
import {
  T3GlassLayer,
  useWebGL2GlassActive,
} from "../../workspace/liquid-glass-ui/T3LiquidGlassAdapter";

// Spots inside the top-level fill, as [left %, top %, delay ms].
const SPARKLES = [
  [12, 30, 0],
  [22, 68, 260],
  [34, 40, 120],
  [46, 72, 380],
  [55, 26, 60],
  [64, 58, 300],
  [73, 34, 180],
  [82, 66, 440],
  [90, 42, 220],
] as const;
const BURST_ANGLES = [0, 45, 90, 135, 180, 225, 270, 315] as const;

export function ModelEffortSlider({
  label,
  choices,
  value,
  locked,
  onChange,
  valueLabel,
}: {
  readonly label: string;
  readonly choices: ReadonlyArray<ProviderOptionChoice>;
  readonly value: string | null;
  readonly locked: boolean;
  readonly onChange: (id: string) => void;
  readonly valueLabel: string | null;
}) {
  const sliderRef = useRef<HTMLInputElement>(null);
  const [dragPointer, setDragPointer] = useState<number | null>(null);
  const webglGlassActive = useWebGL2GlassActive();
  const selected = choices.findIndex((choice) => choice.id === value);
  const defaultIndex = choices.findIndex((choice) => choice.isDefault);
  const index = selected >= 0 ? selected : Math.max(0, defaultIndex);
  const choice = choices[index];
  const max = choices.length - 1;
  const canAnimateDrag = webglGlassActive && !locked && max > 0;
  const dragging = canAnimateDrag && dragPointer !== null;
  const endDrag = (pointerId?: number) => {
    setDragPointer((current) =>
      pointerId === undefined || pointerId === current ? null : current,
    );
  };
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- settle the visual thumb if native range input loses its pointer or owning window
  useEffect(() => {
    if (dragPointer === null) return;
    const document = sliderRef.current?.ownerDocument;
    const window = document?.defaultView;
    if (!canAnimateDrag || !document || !window || document.hidden) {
      setDragPointer(null);
      return;
    }

    const onWindowBlur = () => setDragPointer(null);
    const onVisibilityChange = () => {
      if (document.hidden) onWindowBlur();
    };
    const onPointerEnd = (event: PointerEvent) => {
      if (event.pointerId === dragPointer)
        setDragPointer((current) => (current === dragPointer ? null : current));
    };

    window.addEventListener("blur", onWindowBlur);
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("pointerup", onPointerEnd, true);
    window.addEventListener("pointercancel", onPointerEnd, true);
    return () => {
      window.removeEventListener("blur", onWindowBlur);
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pointerup", onPointerEnd, true);
      window.removeEventListener("pointercancel", onPointerEnd, true);
    };
  }, [canAnimateDrag, dragPointer]);

  if (!choice) return null;
  const readout = locked ? (valueLabel ?? choice.label) : choice.label;
  const atMax = max > 0 && index === max && !locked;
  const fraction = max > 0 ? index / max : 1;
  // Positions run between the thumb's centre at either end, matching the native range input.
  const at = (step: number) => `calc((100% - var(--thumb)) * ${step} + var(--thumb) / 2)`;

  return (
    <div className="flex min-w-0 items-center gap-3">
      <span
        key={readout}
        className={cn(
          "w-20 shrink-0 truncate text-sm font-semibold motion-safe:transition-[opacity,translate,color] motion-safe:duration-200 motion-safe:ease-out motion-safe:starting:translate-y-1 motion-safe:starting:opacity-0",
          locked ? "text-muted-foreground" : atMax ? "text-effort-peak" : "text-primary",
        )}
      >
        {readout}
      </span>
      <div
        className={cn(
          "group/bar relative h-5 w-48 min-w-0 shrink rounded-full bg-foreground/10 [--thumb:1.25rem]",
          locked && "opacity-50",
        )}
      >
        <div
          aria-hidden
          className={cn(
            "absolute inset-y-0 left-0 overflow-hidden rounded-full motion-safe:transition-[width] motion-safe:duration-300 motion-safe:ease-out",
            atMax ? "bg-linear-to-r from-primary via-effort-mid to-effort-peak" : "bg-primary",
          )}
          style={{ width: `calc((100% - var(--thumb)) * ${fraction} + var(--thumb))` }}
        >
          {atMax
            ? SPARKLES.map(([left, top, delay]) => (
                <span
                  key={`${left}-${top}`}
                  className="absolute size-0.5 rounded-full bg-white motion-safe:animate-effort-twinkle"
                  style={{ left: `${left}%`, top: `${top}%`, animationDelay: `${delay}ms` }}
                />
              ))
            : null}
        </div>
        {choices.map((option, offset) => (
          <span
            key={option.id}
            aria-hidden
            className={cn(
              "pointer-events-none absolute top-1/2 size-1 -translate-x-1/2 -translate-y-1/2 rounded-full motion-safe:transition-colors",
              offset <= index && !locked ? "bg-white/70" : "bg-foreground/30",
            )}
            style={{ left: at(max > 0 ? offset / max : 0) }}
          />
        ))}
        <span
          aria-hidden
          data-glass-host={webglGlassActive ? "" : undefined}
          className={cn(
            "pointer-events-none absolute top-1/2 z-20 -translate-x-1/2 -translate-y-1/2 rounded-full motion-safe:transition-[left,width,height] motion-safe:duration-200 motion-safe:ease-out",
            webglGlassActive && dragging ? "h-6 w-9" : "size-(--thumb)",
          )}
          style={{ left: at(fraction) }}
        >
          {webglGlassActive ? <T3GlassLayer material="clear" swell={false} pull={false} /> : null}
          {atMax ? (
            <span className="absolute -inset-1.5 motion-reduce:hidden">
              {BURST_ANGLES.map((angle) => (
                <span
                  key={angle}
                  className="absolute inset-0"
                  style={{ transform: `rotate(${angle}deg)` }}
                >
                  <span className="absolute top-0 left-1/2 size-1 -translate-x-1/2 rounded-full bg-effort-peak motion-safe:animate-effort-burst" />
                </span>
              ))}
            </span>
          ) : null}
          <span className="absolute inset-0 rounded-full bg-white shadow-md ring-1 ring-black/5 motion-safe:transition-[scale] motion-safe:duration-200 group-has-[input:active]/bar:scale-110 group-has-[input:focus-visible]/bar:ring-2 group-has-[input:focus-visible]/bar:ring-primary group-has-[input:focus-visible]/bar:ring-inset" />
        </span>
        <input
          ref={sliderRef}
          type="range"
          min={0}
          max={Math.max(max, 1)}
          step={1}
          value={index}
          disabled={locked || max === 0}
          aria-label={label}
          aria-valuetext={readout}
          aria-description={choice.description}
          data-effort-slider
          data-effort-row
          className="absolute inset-0 size-full cursor-pointer appearance-none rounded-full bg-transparent opacity-0 disabled:cursor-default [&::-moz-range-thumb]:size-5 [&::-webkit-slider-thumb]:size-5 [&::-webkit-slider-thumb]:appearance-none"
          onPointerDown={(event) => {
            if (canAnimateDrag && event.isPrimary && event.button === 0)
              setDragPointer((current) => current ?? event.pointerId);
          }}
          onPointerUp={(event) => endDrag(event.pointerId)}
          onPointerCancel={(event) => endDrag(event.pointerId)}
          onLostPointerCapture={(event) => endDrag(event.pointerId)}
          onBlur={() => endDrag()}
          onChange={(event) => {
            const option = choices[event.currentTarget.valueAsNumber];
            if (option) onChange(option.id);
          }}
        />
      </div>
    </div>
  );
}
