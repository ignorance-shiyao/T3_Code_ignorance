import type { ButtonHTMLAttributes, ComponentProps, ReactNode } from "react";
import { GlassLayer, type GlassMaterial, type GlassOptics } from "./vendor/glass-layer";
import { GlassLens } from "./vendor/glass-lens";
import { useUiStyle } from "../uiStyleStore";

let cachedWebGL2Support: boolean | null = null;

/**
 * Checks whether WebGL2 is available in the current Web/Electron runtime.
 * Never invoked while in T3 Flat mode.
 */
export function detectWebGL2Support(): boolean {
  if (cachedWebGL2Support !== null) return cachedWebGL2Support;
  if (typeof document === "undefined") return false;
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
    });
    if (!gl) {
      cachedWebGL2Support = false;
      return false;
    }
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    cachedWebGL2Support = true;
    return true;
  } catch {
    cachedWebGL2Support = false;
    return false;
  }
}

export function useWebGL2GlassActive(): boolean {
  const { uiStyle, reducedTransparency } = useUiStyle();
  if (uiStyle !== "liquid-glass" || reducedTransparency) {
    return false;
  }
  return detectWebGL2Support();
}

export interface T3GlassLayerProps extends Omit<ComponentProps<typeof GlassLayer>, "material"> {
  readonly material?: GlassMaterial;
  readonly optics?: GlassOptics;
}

const PANEL_CARD_OPTICS: GlassOptics = {
  bendMode: "radial",
  borderColor: "#000000",
  borderAlpha: 0,
  borderWidth: 0.95,
  outlineColor: "#000000",
  outlineAlpha: 0,
  outlineWidth: 0.1,
  frostMix: 1,
  frostEdge: 1,
  saturation: 1.5,
  refraction: 1,
  bendDepth: 0.7,
  bendCurve: 12,
  dispersion: 0,
  magnify: 0,
  light: 0,
  cursorLight: false,
  shadow: 0,
  dark: {
    tintColor: "#242933",
    tint: 0.64,
    borderColor: "#ffffff",
    borderAlpha: 0.24,
    outlineColor: "#000000",
    outlineAlpha: 0.16,
  },
};

const PANEL_SHADOW = "0 12px 32px rgba(15, 23, 42, 0.07), 0 2px 6px rgba(15, 23, 42, 0.04)";

/**
 * Refined WebGL2 frosted glass layer for large surfaces (Composer, floating toolbars, panels).
 * Uses OneMoreThink's exact GlassCard radial-bend optics (`light: 0, shadow: 0`) so large
 * surfaces stay crisp, airy, and refined without heavy pill-button inner bevel shadows.
 */
export function T3GlassPanelLayer({
  tint = 0.78,
  blur = 4,
  live = false,
  optics,
}: {
  readonly tint?: number;
  readonly blur?: number;
  readonly live?: boolean;
  readonly optics?: GlassOptics;
}) {
  const { uiStyle, reducedTransparency } = useUiStyle();
  if (uiStyle !== "liquid-glass" || reducedTransparency || !detectWebGL2Support()) {
    return null;
  }
  const mergedOptics: GlassOptics = {
    ...PANEL_CARD_OPTICS,
    ...optics,
    dark: {
      ...PANEL_CARD_OPTICS.dark,
      ...optics?.dark,
    },
  };
  return (
    <>
      <GlassLayer
        material="clear"
        tint={tint}
        blur={blur}
        live={live}
        swell={false}
        pull={false}
        optics={mergedOptics}
      />
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[inherit]"
        style={{ zIndex: -2, boxShadow: PANEL_SHADOW }}
      />
    </>
  );
}

/**
 * T3 Code adapter over OneMoreThink's WebGL2 <GlassLayer> for interactive pill controls.
 * Renders nothing in T3 Flat or Reduced Transparency mode (zero WebGL2 context init).
 */
export function T3GlassLayer({
  material = "clear",
  swell = true,
  pull = false,
  ...rest
}: T3GlassLayerProps) {
  const { uiStyle, reducedTransparency, reducedMotion } = useUiStyle();
  if (uiStyle !== "liquid-glass" || reducedTransparency || !detectWebGL2Support()) {
    return null;
  }
  return (
    <GlassLayer
      material={material}
      swell={reducedMotion ? false : swell}
      pull={reducedMotion ? false : pull}
      {...rest}
    />
  );
}

/**
 * T3 Code adapter over OneMoreThink's WebGL2 <GlassLens> for segmented controls & tabs.
 * Renders nothing in T3 Flat, Reduced Transparency, or Reduced Motion mode.
 */
export function T3GlassLens({ value }: { readonly value: string }) {
  const { uiStyle, reducedTransparency, reducedMotion } = useUiStyle();
  if (
    uiStyle !== "liquid-glass" ||
    reducedTransparency ||
    reducedMotion ||
    !detectWebGL2Support()
  ) {
    return null;
  }
  return <GlassLens value={value} />;
}

/**
 * Convenience wrapper that attaches `data-glass-host` and <T3GlassLayer> only when Liquid Glass is active.
 */
export function T3GlassPill({
  children,
  className,
  material = "clear",
  blur,
  swell = true,
  pull = false,
  optics,
}: {
  readonly children: ReactNode;
  readonly className?: string;
  readonly material?: GlassMaterial;
  readonly blur?: number;
  readonly swell?: boolean;
  readonly pull?: boolean;
  readonly optics?: GlassOptics;
}) {
  const active = useWebGL2GlassActive();
  return (
    <div data-glass-host={active ? "" : undefined} className={className}>
      {active ? (
        <T3GlassLayer
          material={material}
          swell={swell}
          pull={pull}
          {...(blur !== undefined ? { blur } : {})}
          {...(optics !== undefined ? { optics } : {})}
        />
      ) : null}
      {children}
    </div>
  );
}

/**
 * GlassButton adapter: turns a standard button into a swelling, pullable WebGL2 glass control
 * in Liquid Glass mode while staying a plain native <button> in T3 Flat mode.
 */
export function T3GlassButton({
  children,
  className,
  material = "clear",
  blur,
  swell = true,
  pull = true,
  optics,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  readonly material?: GlassMaterial;
  readonly blur?: number;
  readonly swell?: boolean;
  readonly pull?: boolean;
  readonly optics?: GlassOptics;
}) {
  const active = useWebGL2GlassActive();
  return (
    <button type={type} data-glass-host={active ? "" : undefined} className={className} {...props}>
      {active ? (
        <T3GlassLayer
          material={material}
          swell={swell}
          pull={pull}
          {...(blur !== undefined ? { blur } : {})}
          {...(optics !== undefined ? { optics } : {})}
        />
      ) : null}
      <span className="relative z-10 inline-flex items-center gap-1.5">{children}</span>
    </button>
  );
}

const TOOLBAR_OPTICS: GlassOptics = {
  light: 0.28,
  borderAlpha: 0.34,
  cursorLight: true,
  dark: { tint: 0.48 },
};

export function T3GlassToolbarLayer() {
  return <T3GlassPanelLayer tint={0.46} blur={3} optics={TOOLBAR_OPTICS} />;
}
