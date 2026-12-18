import { useEffect, useRef } from "react";
import { observeResize } from "~/lib/observeResize";
import {
  applyDynamicOpticalFilter,
  clearDynamicOpticalFilter,
  resolveOpticalGlassEngineMode,
} from "./opticalGlassEngine";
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
      clearDynamicOpticalFilter(el);
      return;
    }

    const apply = () => {
      const rect = el.getBoundingClientRect();
      if (rect.width < 4 || rect.height < 4) {
        clearDynamicOpticalFilter(el);
        return;
      }
      const computedRadius = Number.parseFloat(getComputedStyle(el).borderTopLeftRadius);
      const radius = Number.isFinite(computedRadius) && computedRadius > 0 ? computedRadius : 16;
      applyDynamicOpticalFilter(
        el,
        { width: rect.width, height: rect.height, radius, strength },
        blurPx,
        saturation,
      );
    };

    const rafId = requestAnimationFrame(apply);
    const stopResize = observeResize([el], apply);

    return () => {
      cancelAnimationFrame(rafId);
      stopResize();
      clearDynamicOpticalFilter(el);
    };
  }, [enabled, mode, strength, blurPx, saturation]);

  return ref;
}
