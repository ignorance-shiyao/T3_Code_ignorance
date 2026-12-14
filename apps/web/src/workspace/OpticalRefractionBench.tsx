import { useState } from "react";
import { useGT } from "gt-react";
import { T3GlassLayer, useWebGL2GlassActive } from "./liquid-glass-ui/T3LiquidGlassAdapter";
import { resolveOpticalGlassEngineMode } from "./opticalGlassEngine";
import { useReducedMotion, useReducedTransparency, useUiStyle } from "./uiStyleStore";

const RULER_TOP = ["00 · 10 · 20", "30 · 40 · 50", "60 · 70 · 80", "90 · 100"];
const RULER_BOTTOM = ["1.50", "2.00", "2.50", "3.00", "3.50"];

/**
 * Interactive optical verification bench comparing live WebGL2 / SDF refraction
 * against standard CSS blur(12px) over high-contrast grid lines and optical rulers.
 */
export function OpticalRefractionBench() {
  const gt = useGT();
  const { uiStyle } = useUiStyle();
  const reducedTransparency = useReducedTransparency();
  const reducedMotion = useReducedMotion();
  const webglGlassActive = useWebGL2GlassActive();
  const [offsetX, setOffsetX] = useState(0);

  if (uiStyle !== "liquid-glass") {
    return null;
  }

  const fallbackMode = resolveOpticalGlassEngineMode(uiStyle, reducedTransparency || reducedMotion);
  const activeEngine = reducedTransparency
    ? "disabled"
    : webglGlassActive
      ? "webgl2"
      : reducedMotion
        ? "css-fallback"
        : fallbackMode;

  const engineLabel =
    activeEngine === "webgl2"
      ? gt`WebGL2 Optical Engine Active`
      : activeEngine === "svg-optical"
        ? gt`SVG Optical Refraction Active`
        : activeEngine === "css-fallback"
          ? gt`CSS Material Fallback`
          : gt`Paused (Reduced Transparency)`;

  return (
    <div
      data-optical-bench="true"
      className="mt-2 rounded-xl border border-border/70 bg-card/60 p-3.5"
    >
      <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="text-xs font-medium text-foreground">
            {gt`Optical refraction preview`}
          </div>
          {webglGlassActive ? (
            <p className="text-2xs text-muted-foreground">
              {gt`Hover or drag the left WebGL2 glass lens to test spring swell & refraction against standard CSS blur (right).`}
            </p>
          ) : null}
        </div>
        <span
          data-optical-engine-badge={activeEngine}
          className="inline-flex items-center rounded-full border border-border/70 bg-muted/60 px-2 py-0.5 text-3xs font-medium text-foreground"
        >
          {engineLabel}
        </span>
      </div>

      {/* High-contrast grid + stripes + optical calibration bars */}
      <div className="relative h-36 w-full overflow-hidden rounded-xl border border-border/70">
        <div
          aria-hidden="true"
          className="absolute inset-y-0 -left-24 -right-24 flex flex-col justify-between p-3 select-none"
          style={{
            transform: `translateX(${offsetX}px)`,
            backgroundColor: "var(--background)",
            backgroundImage: [
              "repeating-linear-gradient(0deg, transparent, transparent 15px, rgba(59, 130, 246, 0.36) 15px, rgba(59, 130, 246, 0.36) 17px)",
              "repeating-linear-gradient(90deg, transparent, transparent 15px, rgba(16, 185, 129, 0.34) 15px, rgba(16, 185, 129, 0.34) 17px)",
              "linear-gradient(125deg, rgba(59, 130, 246, 0.24) 0%, rgba(168, 85, 247, 0.22) 48%, rgba(249, 115, 22, 0.24) 100%)",
            ].join(", "),
          }}
        >
          <div className="flex items-center justify-around font-mono text-xs font-bold tracking-widest text-foreground/85">
            {RULER_TOP.map((tick) => (
              <span key={tick}>{tick}</span>
            ))}
          </div>
          <div className="flex items-center justify-around gap-3">
            <div className="h-6 w-24 rounded-full bg-primary/90" />
            <div className="h-6 w-24 rounded-full bg-success/90" />
            <div className="h-6 w-24 rounded-full bg-warning/90" />
            <div className="h-6 w-24 rounded-full bg-destructive/90" />
            <div className="h-6 w-24 rounded-full bg-info/90" />
          </div>
          <div className="flex items-center justify-around gap-2">
            <div className="h-2 w-28 rounded-full bg-primary/65" />
            <div className="h-2 w-28 rounded-full bg-destructive/65" />
            <div className="h-2 w-28 rounded-full bg-success/65" />
            <div className="h-2 w-28 rounded-full bg-warning/65" />
          </div>
          <div className="flex items-center justify-around font-mono text-xs font-semibold tracking-wider text-foreground/80">
            {RULER_BOTTOM.map((tick) => (
              <span key={tick}>{tick}</span>
            ))}
          </div>
        </div>

        {/* Two side-by-side floating lenses over the exact same grid */}
        <div className="relative z-10 grid h-full grid-cols-2 items-center gap-4 px-5">
          <div
            data-optical-bench-lens="webgl2"
            data-glass-host={webglGlassActive ? "" : undefined}
            className="ade-optical-pill relative flex h-20 cursor-pointer flex-col items-center justify-center rounded-4xl px-3 text-center select-none"
          >
            <T3GlassLayer material="clear" swell pull />
            <span className="relative z-10 text-xs font-semibold text-foreground">
              {webglGlassActive ? gt`Liquid Glass (WebGL2)` : engineLabel}
            </span>
            {activeEngine === "webgl2" || activeEngine === "css-fallback" ? (
              <span className="relative z-10 mt-0.5 text-3xs text-foreground/75">
                {webglGlassActive
                  ? gt`Refraction + spring swell + pull`
                  : gt`Uniform blur, no edge bending`}
              </span>
            ) : null}
          </div>

          <div
            data-optical-bench-lens="blur"
            className="flex h-20 flex-col items-center justify-center rounded-4xl border border-border/60 bg-background/55 px-3 text-center shadow-sm"
            style={{
              backdropFilter: "blur(12px)",
              WebkitBackdropFilter: "blur(12px)",
            }}
          >
            <span className="text-xs font-semibold text-foreground">{gt`Standard CSS Blur`}</span>
            <span className="mt-0.5 text-3xs text-muted-foreground">
              {gt`Uniform blur, no edge bending`}
            </span>
          </div>
        </div>
      </div>

      <div className="mt-2.5 flex items-center gap-3">
        <label
          htmlFor="optical-bench-shift"
          className="shrink-0 text-2xs font-medium text-muted-foreground"
        >
          {gt`Shift backdrop`}
        </label>
        <input
          id="optical-bench-shift"
          type="range"
          min={-64}
          max={64}
          step={1}
          value={offsetX}
          onChange={(event) => setOffsetX(Number(event.target.value))}
          className="h-1.5 w-full cursor-pointer accent-primary"
        />
        <span className="w-10 text-right font-mono text-3xs text-muted-foreground">
          {offsetX}px
        </span>
      </div>
    </div>
  );
}
