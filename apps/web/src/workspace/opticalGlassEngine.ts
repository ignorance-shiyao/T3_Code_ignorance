export type OpticalGlassPresetId = "composer" | "rail" | "popover" | "pill";

export type OpticalGlassEngineMode = "svg-optical" | "css-fallback" | "disabled";

export interface OpticalGlassPreset {
  readonly id: OpticalGlassPresetId;
  readonly filterId: string;
  readonly width: number;
  readonly height: number;
  readonly radius: number;
  readonly bezelWidth: number;
  readonly ior: number;
  readonly scale: number;
  readonly blurStdDeviation: number;
  readonly saturation: number;
}

export const OPTICAL_GLASS_PRESETS: Record<OpticalGlassPresetId, OpticalGlassPreset> = {
  composer: {
    id: "composer",
    filterId: "lg-optical-composer",
    width: 256,
    height: 96,
    radius: 24,
    bezelWidth: 22,
    ior: 1.5,
    scale: 24,
    blurStdDeviation: 0.8,
    saturation: 1.48,
  },
  rail: {
    id: "rail",
    filterId: "lg-optical-rail",
    width: 96,
    height: 256,
    radius: 22,
    bezelWidth: 16,
    ior: 1.48,
    scale: 18,
    blurStdDeviation: 1.0,
    saturation: 1.42,
  },
  popover: {
    id: "popover",
    filterId: "lg-optical-popover",
    width: 220,
    height: 180,
    radius: 18,
    bezelWidth: 18,
    ior: 1.5,
    scale: 18,
    blurStdDeviation: 1.2,
    saturation: 1.46,
  },
  pill: {
    id: "pill",
    filterId: "lg-optical-pill",
    width: 220,
    height: 92,
    radius: 44,
    bezelWidth: 24,
    ior: 1.52,
    scale: 30,
    blurStdDeviation: 0.45,
    saturation: 1.5,
  },
};

export interface DisplacementVector {
  readonly dx: number;
  readonly dy: number;
  readonly r: number;
  readonly g: number;
  readonly specular: number;
}

/**
 * Signed distance to a centered rounded rectangle.
 * Negative inside, 0 on border, positive outside.
 */
export function sdRoundedBox(
  px: number,
  py: number,
  halfWidth: number,
  halfHeight: number,
  radius: number,
): number {
  const clampedR = Math.max(0, Math.min(radius, halfWidth, halfHeight));
  const qx = Math.abs(px) - (halfWidth - clampedR);
  const qy = Math.abs(py) - (halfHeight - clampedR);
  const outsideDist = Math.hypot(Math.max(qx, 0), Math.max(qy, 0));
  const insideDist = Math.min(Math.max(qx, qy), 0);
  return outsideDist + insideDist - clampedR;
}

/**
 * Computes Snell-law bezel refraction displacement for a single pixel in a rounded glass lens.
 * Flat interior and outside regions stay strictly neutral (R=128, G=128) so central content stays crisp.
 */
export function computeOpticalBezelDisplacement(
  x: number,
  y: number,
  preset: Pick<OpticalGlassPreset, "width" | "height" | "radius" | "bezelWidth" | "ior">,
): DisplacementVector {
  const halfW = preset.width / 2;
  const halfH = preset.height / 2;
  const px = x + 0.5 - halfW;
  const py = y + 0.5 - halfH;

  const d = sdRoundedBox(px, py, halfW, halfH, preset.radius);
  if (d >= 0 || d <= -preset.bezelWidth) {
    return { dx: 0, dy: 0, r: 128, g: 128, specular: 0 };
  }

  // Normalized distance from outer rim (0 at rim, 1 at inner bezel boundary).
  const t = Math.max(0, Math.min(1, -d / preset.bezelWidth));
  // Smooth convex bevel curve inspired by continuous optical meniscus profiles (zero kink at interior).
  const u = 1 - t;
  const bevelCurve = Math.sin(u * Math.PI * 0.48);

  // Compute outward unit normal via SDF central difference.
  const eps = 0.75;
  const gx =
    sdRoundedBox(px + eps, py, halfW, halfH, preset.radius) -
    sdRoundedBox(px - eps, py, halfW, halfH, preset.radius);
  const gy =
    sdRoundedBox(px, py + eps, halfW, halfH, preset.radius) -
    sdRoundedBox(px, py - eps, halfW, halfH, preset.radius);
  const len = Math.hypot(gx, gy);
  if (len < 1e-5) {
    return { dx: 0, dy: 0, r: 128, g: 128, specular: 0 };
  }
  const nx = gx / len;
  const ny = gy / len;

  // Snell refraction scaling weighted by smooth convex bevel profile.
  const iorFactor = Math.max(0.2, Math.min(1, (preset.ior - 1) * 1.15));
  const refractRatio = Math.max(-1, Math.min(1, bevelCurve * iorFactor));

  // Convex lens bends background inward along the rim normal.
  const dx = Math.max(-1, Math.min(1, -nx * refractRatio));
  const dy = Math.max(-1, Math.min(1, -ny * refractRatio));

  // Directional Fresnel rim highlight from top-left key light (-0.6, -0.8) + subtle bottom-right bounce.
  const rimFalloff = Math.pow(1 - t, 2.2);
  const keyDot = Math.max(0, -(nx * 0.6 + ny * 0.8));
  const bounceDot = Math.max(0, nx * 0.55 + ny * 0.83) * 0.32;
  const specular = Math.max(0, Math.min(1, rimFalloff * (0.28 + keyDot * 0.72 + bounceDot)));

  const r = Math.max(0, Math.min(255, Math.round(128 + dx * 127)));
  const g = Math.max(0, Math.min(255, Math.round(128 + dy * 127)));
  return { dx, dy, r, g, specular };
}

/**
 * Generates raw RGBA pixel buffer for a displacement map (R=X, G=Y, B=specular, A=255).
 */
export function buildOpticalDisplacementPixels(preset: OpticalGlassPreset): Uint8ClampedArray {
  const pixels = new Uint8ClampedArray(preset.width * preset.height * 4);
  for (let y = 0; y < preset.height; y += 1) {
    for (let x = 0; x < preset.width; x += 1) {
      const vec = computeOpticalBezelDisplacement(x, y, preset);
      const offset = (y * preset.width + x) * 4;
      pixels[offset] = vec.r;
      pixels[offset + 1] = vec.g;
      pixels[offset + 2] = Math.round(vec.specular * 255);
      pixels[offset + 3] = 255;
    }
  }
  return pixels;
}

const displacementDataUrlCache = new Map<OpticalGlassPresetId, string>();

/**
 * Renders and caches the SDF displacement PNG data URL for SVG <feImage>.
 * Returns null in non-browser/SSR environments or when Canvas 2D is unavailable.
 */
export function getOpticalDisplacementMapDataUrl(presetId: OpticalGlassPresetId): string | null {
  const cached = displacementDataUrlCache.get(presetId);
  if (cached) return cached;

  if (typeof document === "undefined") return null;
  const preset = OPTICAL_GLASS_PRESETS[presetId];
  const canvas = document.createElement("canvas");
  canvas.width = preset.width;
  canvas.height = preset.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const pixels = buildOpticalDisplacementPixels(preset);
  const imageData = ctx.createImageData(preset.width, preset.height);
  imageData.data.set(pixels);
  ctx.putImageData(imageData, 0, 0);

  const dataUrl = canvas.toDataURL("image/png");
  displacementDataUrlCache.set(presetId, dataUrl);
  return dataUrl;
}

export function clearOpticalDisplacementCache(): void {
  displacementDataUrlCache.clear();
}

export interface DynamicOpticalFilterOptions {
  readonly width: number;
  readonly height: number;
  readonly radius: number;
  readonly strength: number;
  readonly dpr?: number;
}

const MAX_DYNAMIC_FILTERS = 48;
const MAX_TEXTURE_DIM = 512;
const SVG_NS = "http://www.w3.org/2000/svg";
const DYNAMIC_DEFS_ID = "lg-dynamic-optical-defs";
interface DynamicFilterEntry {
  readonly key: string;
  readonly node: SVGFilterElement;
  users: number;
}

const dynamicFilterCache = new Map<string, DynamicFilterEntry>();
const dynamicFilterUsers = new Map<HTMLElement, DynamicFilterEntry>();
let dynamicFilterSerial = 0;

/**
 * Quantizes element geometry to 4px buckets and clamped DPR (1x..2x) to avoid
 * stretching distortion across aspect ratios while preventing sub-pixel cache churn.
 */
export function normalizeDynamicOpticalGeometry(options: DynamicOpticalFilterOptions): {
  readonly width: number;
  readonly height: number;
  readonly radius: number;
  readonly strength: number;
  readonly dpr: number;
  readonly key: string;
} {
  const width = Math.max(8, Math.round(options.width / 4) * 4);
  const height = Math.max(8, Math.round(options.height / 4) * 4);
  const radius = Math.max(
    2,
    Math.min(Math.round(options.radius), Math.floor(Math.min(width, height) / 2)),
  );
  const strength = Math.max(1, Math.min(64, Math.round(options.strength)));
  const rawDpr = options.dpr ?? (typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1);
  const dpr = rawDpr >= 1.5 ? 2 : 1;
  return {
    width,
    height,
    radius,
    strength,
    dpr,
    key: `${width}:${height}:${radius}:${strength}:${dpr}`,
  };
}

/**
 * Uses LRU eviction for unreferenced filters only. When all entries are in use,
 * leave the new surface on its stylesheet fallback instead of breaking existing URLs.
 */
function acquireDynamicOpticalFilter(
  geo: ReturnType<typeof normalizeDynamicOpticalGeometry>,
): DynamicFilterEntry | null {
  const defs = document.getElementById(DYNAMIC_DEFS_ID);
  if (!defs) return null;

  const existing = dynamicFilterCache.get(geo.key);
  if (existing?.node.parentNode === defs) {
    dynamicFilterCache.delete(geo.key);
    dynamicFilterCache.set(geo.key, existing);
    return existing;
  }
  const eviction =
    dynamicFilterCache.size >= MAX_DYNAMIC_FILTERS
      ? Array.from(dynamicFilterCache.values()).find((entry) => entry.users === 0)
      : undefined;
  if (!existing && dynamicFilterCache.size >= MAX_DYNAMIC_FILTERS && !eviction) return null;

  const maxPhysical = Math.max(geo.width, geo.height) * geo.dpr;
  const scaleToCanvas =
    Math.min(geo.dpr, MAX_TEXTURE_DIM / Math.max(1, maxPhysical)) *
    (maxPhysical > MAX_TEXTURE_DIM ? 1 : 1);
  const effectiveScale = Math.min(geo.dpr, MAX_TEXTURE_DIM / Math.max(geo.width, geo.height));
  void scaleToCanvas;
  const cw = Math.max(8, Math.round(geo.width * effectiveScale));
  const ch = Math.max(8, Math.round(geo.height * effectiveScale));
  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const imageData = ctx.createImageData(cw, ch);
  const bevel = Math.max(3, Math.min(geo.radius * 0.92, 22));
  const halfW = geo.width / 2;
  const halfH = geo.height / 2;

  for (let y = 0; y < ch; y += 1) {
    const py = ((y + 0.5) / ch) * geo.height - halfH;
    for (let x = 0; x < cw; x += 1) {
      const px = ((x + 0.5) / cw) * geo.width - halfW;
      const qx = Math.abs(px) - (halfW - geo.radius);
      const qy = Math.abs(py) - (halfH - geo.radius);
      const dx = Math.max(qx, 0);
      const dy = Math.max(qy, 0);
      const sdf = Math.hypot(dx, dy) + Math.min(Math.max(qx, qy), 0) - geo.radius;

      let nx = 0;
      let ny = 0;
      if (dx + dy > 0) {
        const len = Math.hypot(dx, dy);
        nx = (Math.sign(px) * dx) / len;
        ny = (Math.sign(py) * dy) / len;
      } else if (qx > qy) {
        nx = Math.sign(px);
      } else {
        ny = Math.sign(py);
      }

      const t = Math.max(0, Math.min(1, 1 + sdf / bevel));
      const disp = sdf <= 0 ? Math.sin(t * Math.PI * 0.5) * 0.48 : 0;
      const offset = (y * cw + x) * 4;
      imageData.data[offset] = Math.max(0, Math.min(255, Math.round(128 - nx * disp * 255)));
      imageData.data[offset + 1] = Math.max(0, Math.min(255, Math.round(128 - ny * disp * 255)));
      imageData.data[offset + 2] = 128;
      imageData.data[offset + 3] = 255;
    }
  }
  ctx.putImageData(imageData, 0, 0);

  const id = `lg-dyn-${++dynamicFilterSerial}`;
  const filterEl = document.createElementNS(SVG_NS, "filter");
  filterEl.setAttribute("id", id);
  filterEl.setAttribute("x", "0%");
  filterEl.setAttribute("y", "0%");
  filterEl.setAttribute("width", "100%");
  filterEl.setAttribute("height", "100%");
  filterEl.setAttribute("color-interpolation-filters", "sRGB");

  const feImage = document.createElementNS(SVG_NS, "feImage");
  feImage.setAttribute("href", canvas.toDataURL("image/png"));
  feImage.setAttribute("preserveAspectRatio", "none");
  feImage.setAttribute("result", "displace");
  feImage.setAttribute("x", "0");
  feImage.setAttribute("y", "0");
  feImage.setAttribute("width", "100%");
  feImage.setAttribute("height", "100%");
  filterEl.appendChild(feImage);

  const feDisp = document.createElementNS(SVG_NS, "feDisplacementMap");
  feDisp.setAttribute("in", "SourceGraphic");
  feDisp.setAttribute("in2", "displace");
  feDisp.setAttribute("scale", String(geo.strength));
  feDisp.setAttribute("xChannelSelector", "R");
  feDisp.setAttribute("yChannelSelector", "G");
  filterEl.appendChild(feDisp);

  const replaced = existing ?? eviction;
  if (replaced) {
    replaced.node.remove();
    dynamicFilterCache.delete(replaced.key);
  }
  defs.appendChild(filterEl);
  const entry = { key: geo.key, node: filterEl, users: 0 };
  dynamicFilterCache.set(entry.key, entry);
  return entry;
}

export function clearDynamicOpticalFilter(element: HTMLElement): void {
  const entry = dynamicFilterUsers.get(element);
  if (entry) {
    entry.users -= 1;
    dynamicFilterUsers.delete(element);
  }
  element.style.removeProperty("--lg-optics");
}

export function applyDynamicOpticalFilter(
  element: HTMLElement,
  options: DynamicOpticalFilterOptions,
  blurPx: number,
  saturation: number,
): void {
  const geometry = normalizeDynamicOpticalGeometry(options);
  let entry = dynamicFilterUsers.get(element);
  if (entry?.key !== geometry.key || !entry.node.isConnected) {
    // Release the old bucket before looking for room so a surface can resize
    // even when the bank is otherwise full. Both changes happen before paint.
    clearDynamicOpticalFilter(element);
    entry = acquireDynamicOpticalFilter(geometry) ?? undefined;
    if (!entry) return;
    entry.users += 1;
    dynamicFilterUsers.set(element, entry);
  }
  // Refract before applying light softening and saturation.
  const blurPart = blurPx > 0 ? ` blur(${blurPx}px)` : "";
  const value = `url(#${entry.node.id})${blurPart} saturate(${saturation})`;
  if (element.style.getPropertyValue("--lg-optics") !== value) {
    element.style.setProperty("--lg-optics", value);
  }
}

export function releaseAllDynamicOpticalFilters(): void {
  for (const element of dynamicFilterUsers.keys()) clearDynamicOpticalFilter(element);
  for (const entry of dynamicFilterCache.values()) entry.node.remove();
  dynamicFilterCache.clear();
}

export function getDynamicOpticalFilterCount(): number {
  return dynamicFilterCache.size;
}

let cachedSvgBackdropSupport: boolean | null = null;

/**
 * Verifies SVG <feDisplacementMap> + Canvas PNG + Chromium/Electron backdrop-filter url() support.
 */
export function detectSvgBackdropFilterSupport(): boolean {
  if (cachedSvgBackdropSupport !== null) return cachedSvgBackdropSupport;
  if (
    typeof window === "undefined" ||
    typeof document === "undefined" ||
    typeof CSS === "undefined"
  ) {
    return false;
  }
  if (typeof CSS.supports !== "function") return false;
  const hasSvgConstructors =
    typeof SVGFEImageElement !== "undefined" && typeof SVGFEDisplacementMapElement !== "undefined";
  const supportsUrl = CSS.supports("backdrop-filter", "url(#lg-optical-probe)");
  if (!hasSvgConstructors || !supportsUrl) {
    cachedSvgBackdropSupport = false;
    return false;
  }
  const ua = typeof navigator !== "undefined" ? navigator.userAgent : "";
  if (!/Chrome\/|Chromium\/|Electron\/|Edg\//.test(ua)) {
    cachedSvgBackdropSupport = false;
    return false;
  }
  try {
    const probeCanvas = document.createElement("canvas");
    probeCanvas.width = 2;
    probeCanvas.height = 2;
    const ctx = probeCanvas.getContext("2d");
    const ok = Boolean(ctx && probeCanvas.toDataURL("image/png").startsWith("data:image/png"));
    cachedSvgBackdropSupport = ok;
    return ok;
  } catch {
    cachedSvgBackdropSupport = false;
    return false;
  }
}

export function resolveOpticalGlassEngineMode(
  uiStyle: "flat" | "liquid-glass",
  reducedTransparency: boolean,
): OpticalGlassEngineMode {
  if (uiStyle !== "liquid-glass" || reducedTransparency) {
    return "disabled";
  }
  return detectSvgBackdropFilterSupport() ? "svg-optical" : "css-fallback";
}
