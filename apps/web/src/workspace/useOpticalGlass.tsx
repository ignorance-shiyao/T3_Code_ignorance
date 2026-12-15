import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from "react";
import { useGT } from "gt-react";
import { observeResize } from "~/lib/observeResize";
import { acquireDynamicOpticalFilter, resolveOpticalGlassEngineMode } from "./opticalGlassEngine";
import { useReducedMotion, useReducedTransparency, useUiStyle } from "./uiStyleStore";

export interface UseOpticalGlassOptions {
  /** Displacement intensity scale passed to SVG <feDisplacementMap>. Default 18. */
  readonly strength?: number;
  /** Soft backdrop blur in px combined before SVG displacement. Default 4. */
  readonly blurPx?: number;
  /** Backdrop saturation multiplier. Default 1.48. */
  readonly saturation?: number;
  /** Explicitly toggle optical tracking on/off. Default true. */
  readonly enabled?: boolean;
}

/**
 * Size-aware optical glass hook. Measures the attached element via ResizeObserver,
 * builds a cached SDF displacement filter matching its real aspect ratio & border-radius,
 * and writes `--lg-optics` only when Liquid Glass + Chromium SVG optical mode is active.
 * Automatically cleans up and incurs zero work in T3 Flat or Reduced Transparency mode.
 */
export function useOpticalGlass<T extends HTMLElement = HTMLElement>(
  options: UseOpticalGlassOptions = {},
): React.RefObject<T | null> {
  const ref = useRef<T | null>(null);
  const { uiStyle } = useUiStyle();
  const reducedTransparency = useReducedTransparency();
  const reducedMotion = useReducedMotion();
  const mode = resolveOpticalGlassEngineMode(uiStyle, reducedTransparency || reducedMotion);
  const strength = options.strength ?? 18;
  const blurPx = options.blurPx ?? 2.5;
  const saturation = options.saturation ?? 1.5;
  const enabled = options.enabled ?? true;

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- synchronizes element ResizeObserver measurements with SVG backdrop-filter CSS variable
  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    if (!enabled || mode !== "svg-optical") {
      el.style.removeProperty("--lg-optics");
      return;
    }

    const apply = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4) return;
      const computedRadius = Number.parseFloat(getComputedStyle(el).borderTopLeftRadius);
      const radius = Number.isFinite(computedRadius) && computedRadius > 0 ? computedRadius : 16;
      const filterId = acquireDynamicOpticalFilter({
        width: rect.width,
        height: rect.height,
        radius,
        strength,
      });
      if (!filterId) {
        el.style.removeProperty("--lg-optics");
        return;
      }
      // Refract crisp backdrop pixels first, then apply light softening & saturation.
      const blurPart = blurPx > 0 ? ` blur(${blurPx}px)` : "";
      el.style.setProperty("--lg-optics", `url(#${filterId})${blurPart} saturate(${saturation})`);
    };

    const rafId = requestAnimationFrame(apply);
    const stopResize = observeResize([el], apply);

    return () => {
      cancelAnimationFrame(rafId);
      stopResize();
      el.style.removeProperty("--lg-optics");
    };
  }, [enabled, mode, strength, blurPx, saturation]);

  return ref;
}

/**
 * Draggable optical inspection lens that floats directly over real charts/grids
 * in Liquid Glass mode to prove live SVG feDisplacementMap pixel bending.
 */
export function OpticalChartLens({
  active,
  containerRef,
}: {
  readonly active: boolean;
  readonly containerRef: React.RefObject<HTMLElement | null>;
}) {
  const gt = useGT();
  const { uiStyle } = useUiStyle();
  const reducedTransparency = useReducedTransparency();
  const [pos, setPos] = useState<{ x: number; y: number }>({ x: 180, y: 64 });
  const dragOffsetRef = useRef<{
    pointerId: number;
    target: HTMLDivElement;
    dx: number;
    dy: number;
  } | null>(null);
  const visible = active && uiStyle === "liquid-glass" && !reducedTransparency;
  const lensRef = useOpticalGlass<HTMLDivElement>({
    strength: 37,
    blurPx: 0,
    saturation: 1.5,
    enabled: active,
  });

  const stopDrag = useCallback((pointerId?: number) => {
    const drag = dragOffsetRef.current;
    if (!drag || (pointerId !== undefined && drag.pointerId !== pointerId)) return;
    // Clear first: releasing capture can send a second lostpointercapture event.
    dragOffsetRef.current = null;
    if (drag.target.hasPointerCapture(drag.pointerId)) {
      drag.target.releasePointerCapture(drag.pointerId);
    }
  }, []);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- stop transient pointer capture when the window or lens is hidden
  useEffect(() => {
    if (!visible) return;
    const onBlur = () => stopDrag();
    const onVisibility = () => {
      if (document.visibilityState === "hidden") stopDrag();
    };
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onVisibility);
      stopDrag();
    };
  }, [visible, stopDrag]);

  if (!visible) {
    return null;
  }

  const handlePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    const lens = lensRef.current;
    if (!lens || event.button !== 0 || dragOffsetRef.current) return;
    try {
      lens.setPointerCapture(event.pointerId);
    } catch {
      return;
    }
    const rect = lens.getBoundingClientRect();
    dragOffsetRef.current = {
      pointerId: event.pointerId,
      target: lens,
      dx: event.clientX - rect.left,
      dy: event.clientY - rect.top,
    };
  };

  const handlePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragOffsetRef.current;
    const container = containerRef.current;
    const lens = lensRef.current;
    if (!drag || drag.pointerId !== event.pointerId || !container || !lens) return;
    if (event.buttons === 0) {
      stopDrag(event.pointerId);
      return;
    }
    const bounds = container.getBoundingClientRect();
    const maxX = Math.max(0, bounds.width - lens.offsetWidth);
    const maxY = Math.max(0, bounds.height - lens.offsetHeight);
    setPos({
      x: Math.max(0, Math.min(maxX, event.clientX - bounds.left - drag.dx)),
      y: Math.max(0, Math.min(maxY, event.clientY - bounds.top - drag.dy)),
    });
  };

  const handlePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => stopDrag(event.pointerId);

  return (
    <div
      ref={lensRef}
      data-usage-optical-lens="true"
      role="presentation"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      onLostPointerCapture={handlePointerUp}
      className="ade-optical-lens ade-optic-dynamic absolute z-20 flex h-22 w-46 cursor-grab touch-none items-center justify-center rounded-4xl select-none active:cursor-grabbing"
      style={{ left: `${pos.x}px`, top: `${pos.y}px` }}
    >
      <span className="rounded-md bg-background/70 px-2 py-0.5 text-3xs font-semibold tracking-wider text-foreground shadow-xs">
        {gt`Optical lens`}
      </span>
    </div>
  );
}
