import { useEffect } from "react";
import { GLASS_OVERLAYS, hasQuietBackdrop } from "./glassReadability";
import { observeResize } from "~/lib/observeResize";
import {
  OPTICAL_GLASS_PRESETS,
  applyDynamicOpticalFilter,
  clearDynamicOpticalFilter,
  getOpticalDisplacementMapDataUrl,
  releaseAllDynamicOpticalFilters,
  resolveOpticalGlassEngineMode,
  type OpticalGlassPresetId,
} from "./opticalGlassEngine";
import { useReducedMotion, useReducedTransparency, useUiStyle } from "./uiStyleStore";

const PRESET_ORDER: ReadonlyArray<OpticalGlassPresetId> = ["composer", "rail", "popover", "pill"];

const AUTO_OPTICAL_SELECTOR = [
  "[data-workspace-toolbar]",
  "[data-workspace-filters]",
  "[data-spaces-navigation]",
  ".ade-glass-bar:not([data-usage-toolbar])",
  "[data-chat-header]",
  "[data-surface-subheader]",
  "[data-right-panel-tabbar]",
  "[data-terminal-actions]",
  "[data-thread-details-card]",
  "[data-settings-navigation]",
  '[data-slot="sidebar-inner"][data-sidebar="sidebar"]',
  '[data-chat-composer-main-surface="true"]',
  GLASS_OVERLAYS,
  "[data-preview-mini-player]",
].join(",");

function resolveOpticalParams(el: HTMLElement): {
  readonly strength: number;
  readonly blurPx: number;
  readonly saturation: number;
} {
  if (el.matches('[data-chat-composer-main-surface="true"]')) {
    return { strength: 24, blurPx: 2, saturation: 1.52 };
  }
  if (el.matches(GLASS_OVERLAYS)) {
    return { strength: 16, blurPx: 9, saturation: 1.15 };
  }
  return { strength: 20, blurPx: 2.5, saturation: 1.5 };
}

function applyDynamicOpticalToElement(el: HTMLElement): void {
  // Never stack SVG feDisplacementMap on top of a WebGL2-managed GlassLayer host.
  if (el.hasAttribute("data-glass-host")) {
    clearDynamicOpticalFilter(el);
    return;
  }
  const rect = el.getBoundingClientRect();
  if (rect.width < 12 || rect.height < 12) {
    clearDynamicOpticalFilter(el);
    return;
  }
  const computedRadius = Number.parseFloat(getComputedStyle(el).borderTopLeftRadius);
  const radius = Number.isFinite(computedRadius) && computedRadius >= 0 ? computedRadius : 16;
  const { strength, blurPx, saturation } = resolveOpticalParams(el);
  applyDynamicOpticalFilter(
    el,
    { width: rect.width, height: rect.height, radius, strength },
    blurPx,
    saturation,
  );
}

/**
 * Mounts hidden SVG <filter> definitions and a live ResizeObserver/MutationObserver bank
 * for visible material surfaces. Text-heavy overlays only acquire a displacement map
 * when their backdrop permits transparency.
 * Renders nothing and releases all dynamic filters & listeners in T3 Flat or Reduced Transparency mode.
 */
export function OpticalGlassDefs() {
  const { uiStyle } = useUiStyle();
  const reducedTransparency = useReducedTransparency();
  const reducedMotion = useReducedMotion();
  const mode = resolveOpticalGlassEngineMode(uiStyle, reducedTransparency || reducedMotion);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks real DOM sizes of floating optical overlays & releases dynamic SVG <filter> nodes on mode exit
  useEffect(() => {
    if (mode !== "svg-optical") {
      releaseAllDynamicOpticalFilters();
      if (typeof document !== "undefined") {
        for (const el of document.querySelectorAll<HTMLElement>(AUTO_OPTICAL_SELECTOR)) {
          clearDynamicOpticalFilter(el);
        }
      }
      return;
    }

    const tracked = new Map<HTMLElement, () => void>();
    let scanRaf = 0;
    let backdropRaf = 0;
    const overlays = new Set<HTMLElement>();
    const scheduleBackdrop = () => {
      if (!overlays.size || backdropRaf) return;
      backdropRaf = requestAnimationFrame(() => {
        backdropRaf = 0;
        const results = Array.from(overlays, (el) => [el, hasQuietBackdrop(el)] as const);
        for (const [el, quiet] of results) {
          if (quiet === el.hasAttribute("data-glass-quiet")) continue;
          el.toggleAttribute("data-glass-quiet", quiet);
          if (quiet) applyDynamicOpticalToElement(el);
          else clearDynamicOpticalFilter(el);
        }
      });
    };
    const positions = new MutationObserver(scheduleBackdrop);
    const observePositions = () => {
      positions.disconnect();
      for (const el of overlays) {
        const positioner = el.closest('[data-slot$="-positioner"]') ?? el.parentElement;
        const options = {
          attributes: true,
          attributeFilter: ["style", "class", "hidden", "data-open"],
        };
        if (positioner) positions.observe(positioner, options);
        positions.observe(el, options);
      }
    };

    const syncTargets = () => {
      let overlaysChanged = false;
      const current = new Set(document.querySelectorAll<HTMLElement>(AUTO_OPTICAL_SELECTOR));
      for (const [el, stop] of tracked.entries()) {
        if (!current.has(el)) {
          stop();
          clearDynamicOpticalFilter(el);
          tracked.delete(el);
          if (overlays.delete(el)) {
            el.removeAttribute("data-glass-quiet");
            overlaysChanged = true;
          }
        }
      }
      for (const el of current) {
        if (!tracked.has(el)) {
          if (el.matches(GLASS_OVERLAYS)) {
            overlays.add(el);
            overlaysChanged = true;
          } else {
            applyDynamicOpticalToElement(el);
          }
          const stop = observeResize([el], () => {
            if (!overlays.has(el) || el.hasAttribute("data-glass-quiet")) {
              applyDynamicOpticalToElement(el);
            }
            scheduleBackdrop();
          });
          tracked.set(el, stop);
        }
      }
      if (overlaysChanged) observePositions();
      scheduleBackdrop();
    };

    const scheduleSync = () => {
      if (scanRaf !== 0) return;
      scanRaf = requestAnimationFrame(() => {
        scanRaf = 0;
        syncTargets();
      });
    };

    document.addEventListener("scroll", scheduleBackdrop, true);
    document.addEventListener("transitionend", scheduleBackdrop, true);
    window.addEventListener("resize", scheduleBackdrop);
    scheduleSync();
    const mutationObserver = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "childList") {
          scheduleSync();
        } else if (record.target instanceof HTMLElement && tracked.has(record.target)) {
          const el = record.target;
          if (!overlays.has(el) || el.hasAttribute("data-glass-quiet")) {
            applyDynamicOpticalToElement(el);
          }
        }
      }
    });
    mutationObserver.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["data-glass-host"],
    });

    return () => {
      cancelAnimationFrame(scanRaf);
      mutationObserver.disconnect();
      positions.disconnect();
      document.removeEventListener("scroll", scheduleBackdrop, true);
      document.removeEventListener("transitionend", scheduleBackdrop, true);
      window.removeEventListener("resize", scheduleBackdrop);
      cancelAnimationFrame(backdropRaf);
      for (const el of overlays) el.removeAttribute("data-glass-quiet");
      for (const [el, stop] of tracked.entries()) {
        stop();
        clearDynamicOpticalFilter(el);
      }
      tracked.clear();
      releaseAllDynamicOpticalFilters();
    };
  }, [mode]);

  if (mode !== "svg-optical") {
    return null;
  }

  return (
    <svg
      aria-hidden="true"
      data-optical-glass-defs="true"
      width="0"
      height="0"
      style={{
        position: "fixed",
        width: 0,
        height: 0,
        pointerEvents: "none",
        overflow: "hidden",
      }}
    >
      <defs>
        {PRESET_ORDER.map((presetId) => {
          const preset = OPTICAL_GLASS_PRESETS[presetId];
          const dataUrl = getOpticalDisplacementMapDataUrl(presetId);
          if (!dataUrl) return null;
          return (
            <filter
              key={preset.filterId}
              id={preset.filterId}
              x="0%"
              y="0%"
              width="100%"
              height="100%"
              colorInterpolationFilters="sRGB"
            >
              <feImage
                href={dataUrl}
                x="0%"
                y="0%"
                width="100%"
                height="100%"
                preserveAspectRatio="none"
                result="dispMap"
              />
              <feDisplacementMap
                in="SourceGraphic"
                in2="dispMap"
                scale={preset.scale}
                xChannelSelector="R"
                yChannelSelector="G"
                result="refracted"
              />
              <feGaussianBlur
                in="refracted"
                stdDeviation={preset.blurStdDeviation}
                result="softened"
              />
              <feColorMatrix in="softened" type="saturate" values={String(preset.saturation)} />
            </filter>
          );
        })}
      </defs>
      <defs id="lg-dynamic-optical-defs" />
    </svg>
  );
}
