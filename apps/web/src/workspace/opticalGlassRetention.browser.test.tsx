import "~/index.css";

import { expect, it, vi } from "vite-plus/test";
import { act, render } from "../../test/render";
import { OpticalGlassDefs } from "./OpticalGlassDefs";
import { getDynamicOpticalFilterCount } from "./opticalGlassEngine";
import { OpticalChartLens } from "./useOpticalGlass";
import { readUiStylePreferences, updateUiStylePreferences } from "./uiStyleStore";
import { useRef } from "react";

// Force the application's SVG fallback path; browser SVG capability is still live.
vi.mock(import("./liquid-glass-ui/webGL2Support"), () => ({
  detectWebGL2Support: () => false,
}));

const CAPACITY = 48;

function Scope({
  width = 320,
  occupied = 0,
}: {
  readonly width?: number;
  readonly occupied?: number;
}) {
  const chart = useRef<HTMLDivElement>(null);
  return (
    <>
      <OpticalGlassDefs />
      <div
        ref={chart}
        style={{
          width,
          maxWidth: "100%",
          height: 230,
          overflow: "hidden",
          position: "relative",
          background:
            "repeating-linear-gradient(115deg, #163251 0 8px, #356471 8px 16px, #718a83 16px 24px)",
        }}
      >
        <div
          data-workspace-toolbar=""
          data-fixture="fixed"
          className="ade-optic-dynamic absolute left-2 top-3 rounded-xl border border-white/30 bg-black/15 p-2 text-white"
          style={{ width: 176, height: 48 }}
        >
          Running projects
        </div>
        <div
          data-workspace-toolbar=""
          data-fixture="resize"
          className="ade-optic-dynamic absolute left-2 bottom-3 rounded-xl border border-white/30 bg-black/15 p-2 text-white"
          style={{ width: 40, height: 42 }}
        >
          Working
        </div>
        <OpticalChartLens active containerRef={chart} />
      </div>
      {Array.from({ length: occupied }, (_, index) => (
        <div
          key={index}
          data-workspace-toolbar=""
          data-fixture={`occupied-${index}`}
          style={{
            width: index < 2 ? 60 : 60 + (index - 1) * 4,
            height: 24,
          }}
        />
      ))}
    </>
  );
}

function filterId(element: HTMLElement) {
  return element.style.getPropertyValue("--lg-optics").match(/url\(#([^)]*)\)/)?.[1];
}

function filterNode(element: HTMLElement) {
  const id = filterId(element);
  return id ? document.querySelector(`#lg-dynamic-optical-defs > #${id}`) : null;
}

function surface(container: HTMLElement, name: string) {
  const el = container.querySelector<HTMLElement>(`[data-fixture="${name}"]`);
  if (!el) throw new Error(`Surface not rendered: ${name}`);
  return el;
}

const glass = {
  uiStyle: "liquid-glass",
  reducedTransparency: false,
  reducedMotion: false,
} as const;

it.each([320, 980])(
  "keeps stationary SVG surfaces valid while geometry churn exceeds the cache (%ipx)",
  async (width) => {
    const previous = readUiStylePreferences();
    try {
      await act(() => updateUiStylePreferences(glass));
      expect(document.documentElement.dataset.opticalGlass).toBe("svg");
      await using screen = await render(<Scope width={width} />, { router: false });
      const fixed = surface(screen.container, "fixed");
      const resize = surface(screen.container, "resize");
      const lens = screen
        .getByText("Optical lens")
        .element()
        .closest<HTMLElement>("[data-usage-optical-lens]")!;
      await expect
        .poll(() => Boolean(filterNode(fixed) && filterNode(resize) && filterNode(lens)))
        .toBe(true);
      const fixedId = filterId(fixed);
      const lensId = filterId(lens);
      const resizeIds = new Set([filterId(resize)]);
      for (let i = 1; i <= 49; i += 1) {
        resize.style.width = `${40 + i * 4}px`;
        await expect
          .poll(() => Boolean(filterNode(resize)) && !resizeIds.has(filterId(resize)))
          .toBe(true);
        resizeIds.add(filterId(resize));
      }
      expect(resizeIds.size).toBe(50);
      expect(getDynamicOpticalFilterCount()).toBe(CAPACITY);
      expect(filterId(fixed)).toBe(fixedId);
      expect(filterId(lens)).toBe(lensId);
      expect(filterNode(fixed)).not.toBeNull();
      expect(filterNode(lens)).not.toBeNull();

      await act(() => updateUiStylePreferences({ uiStyle: "flat" }));
      await expect.poll(() => getDynamicOpticalFilterCount()).toBe(0);
      expect(filterId(fixed)).toBeUndefined();
      expect(filterId(resize)).toBeUndefined();
      expect(filterId(lens)).toBeUndefined();
      expect(document.getElementById("lg-dynamic-optical-defs")).toBeNull();
      expect(getComputedStyle(fixed).backdropFilter).toBe("none");
    } finally {
      await act(() => updateUiStylePreferences(previous));
    }
  },
);

it("falls back at a fully pinned cap and releases hidden or WebGL-owned shared users", async () => {
  const previous = readUiStylePreferences();
  try {
    await act(() => updateUiStylePreferences(glass));
    expect(document.documentElement.dataset.opticalGlass).toBe("svg");
    await using screen = await render(<Scope occupied={45} />, { router: false });
    const fixed = surface(screen.container, "fixed");
    const first = surface(screen.container, "occupied-0");
    const second = surface(screen.container, "occupied-1");
    const resize = surface(screen.container, "resize");
    await expect.poll(() => getDynamicOpticalFilterCount()).toBe(47);
    await expect.poll(() => Boolean(filterNode(first) && filterNode(second))).toBe(true);
    expect(filterId(first)).toBe(filterId(second));
    await screen.rerender(<Scope occupied={46} />);
    const finalSlot = surface(screen.container, "occupied-45");
    await expect.poll(() => Boolean(filterNode(finalSlot))).toBe(true);
    expect(getDynamicOpticalFilterCount()).toBe(CAPACITY);
    await screen.rerender(<Scope occupied={47} />);
    const overflow = surface(screen.container, "occupied-46");
    // Force an observed resize with all definitions still pinned; or show a stale URL on old code.
    overflow.style.width = "252px";
    await expect.poll(() => Math.round(overflow.getBoundingClientRect().width)).toBe(252);
    expect(filterId(overflow)).toBeUndefined();
    expect(filterNode(fixed)).not.toBeNull();
    expect(filterNode(resize)).not.toBeNull();

    first.style.display = "none";
    await expect.poll(() => filterId(first)).toBeUndefined();
    expect(filterNode(second)).not.toBeNull();
    overflow.style.width = "256px";
    await expect.poll(() => Math.round(overflow.getBoundingClientRect().width)).toBe(256);
    expect(filterId(overflow)).toBeUndefined();
    // GlassLayer can take ownership asynchronously without resizing the surface.
    second.setAttribute("data-glass-host", "true");
    await expect.poll(() => filterId(second)).toBeUndefined();
    overflow.style.width = "260px";
    await expect.poll(() => Boolean(filterNode(overflow))).toBe(true);
    expect(getDynamicOpticalFilterCount()).toBe(CAPACITY);
    expect(filterNode(fixed)).not.toBeNull();
    expect(filterNode(finalSlot)).not.toBeNull();

    await screen.rerender(<Scope occupied={45} />);
    await expect.poll(() => filterId(overflow)).toBeUndefined();
    expect(overflow.isConnected).toBe(false);
    expect(filterId(finalSlot)).toBeUndefined();
    expect(filterNode(fixed)).not.toBeNull();

    await screen.unmount();
    expect(filterId(fixed)).toBeUndefined();
    expect(getDynamicOpticalFilterCount()).toBe(0);
    expect(document.getElementById("lg-dynamic-optical-defs")).toBeNull();
  } finally {
    await act(() => updateUiStylePreferences(previous));
  }
});
