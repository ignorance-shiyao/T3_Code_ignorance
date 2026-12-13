import { describe, expect, it } from "vite-plus/test";
import {
  OPTICAL_GLASS_PRESETS,
  buildOpticalDisplacementPixels,
  computeOpticalBezelDisplacement,
  normalizeDynamicOpticalGeometry,
  sdRoundedBox,
} from "./opticalGlassEngine";

describe("opticalGlassEngine", () => {
  it("computes signed distance accurately for rounded boxes", () => {
    expect(sdRoundedBox(0, 0, 50, 20, 10)).toBe(-20);
    expect(sdRoundedBox(50, 0, 50, 20, 10)).toBe(0);
    expect(sdRoundedBox(60, 0, 50, 20, 10)).toBe(10);
  });

  it("keeps the flat interior strictly neutral so central text never distorts", () => {
    const preset = OPTICAL_GLASS_PRESETS.composer;
    const center = computeOpticalBezelDisplacement(
      Math.floor(preset.width / 2),
      Math.floor(preset.height / 2),
      preset,
    );
    expect(center.dx).toBe(0);
    expect(center.dy).toBe(0);
    expect(center.r).toBe(128);
    expect(center.g).toBe(128);
    expect(center.specular).toBe(0);
  });

  it("produces opposite horizontal refraction vectors on left vs right bezels", () => {
    const preset = OPTICAL_GLASS_PRESETS.pill;
    const midY = Math.floor(preset.height / 2);
    const leftEdge = computeOpticalBezelDisplacement(3, midY, preset);
    const rightEdge = computeOpticalBezelDisplacement(preset.width - 4, midY, preset);

    expect(leftEdge.dx).toBeGreaterThan(0.1);
    expect(rightEdge.dx).toBeLessThan(-0.1);
    expect(leftEdge.r).toBeGreaterThan(140);
    expect(rightEdge.r).toBeLessThan(116);
    expect(Math.abs(leftEdge.dx + rightEdge.dx)).toBeLessThan(0.05);
  });

  it("produces opposite vertical refraction vectors on top vs bottom bezels", () => {
    const preset = OPTICAL_GLASS_PRESETS.pill;
    const midX = Math.floor(preset.width / 2);
    const topEdge = computeOpticalBezelDisplacement(midX, 3, preset);
    const bottomEdge = computeOpticalBezelDisplacement(midX, preset.height - 4, preset);

    expect(topEdge.dy).toBeGreaterThan(0.1);
    expect(bottomEdge.dy).toBeLessThan(-0.1);
    expect(topEdge.g).toBeGreaterThan(140);
    expect(bottomEdge.g).toBeLessThan(116);
  });

  it("builds a full RGBA pixel buffer matching preset dimensions", () => {
    const preset = OPTICAL_GLASS_PRESETS.rail;
    const pixels = buildOpticalDisplacementPixels(preset);
    expect(pixels.length).toBe(preset.width * preset.height * 4);
    // Alpha channel is always opaque 255.
    expect(pixels[3]).toBe(255);
    expect(pixels[pixels.length - 1]).toBe(255);
  });

  it("quantizes dynamic optical geometry into stable 4px cache buckets with DPR awareness", () => {
    const a = normalizeDynamicOpticalGeometry({
      width: 181.2,
      height: 85.4,
      radius: 30,
      strength: 37,
      dpr: 2,
    });
    const b = normalizeDynamicOpticalGeometry({
      width: 179.6,
      height: 84.9,
      radius: 30,
      strength: 37,
      dpr: 2,
    });
    const c = normalizeDynamicOpticalGeometry({
      width: 180,
      height: 84,
      radius: 30,
      strength: 37,
      dpr: 1,
    });
    expect(a.key).toBe(b.key);
    expect(a.key).not.toBe(c.key);
    expect(a.width).toBe(180);
    expect(a.height).toBe(84);
    expect(a.radius).toBe(30);
    expect(a.dpr).toBe(2);
    expect(c.dpr).toBe(1);
  });
});
