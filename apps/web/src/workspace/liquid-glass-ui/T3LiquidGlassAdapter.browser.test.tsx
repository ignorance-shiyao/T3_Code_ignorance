import { describe, expect, it, vi } from "vite-plus/test";
import { act, render } from "../../../test/render";
import { WorkspacePageHeader } from "../../components/WorkspacePageHeader";
import { getThemeSnapshot, setAppearanceMode } from "../../hooks/useTheme";
import { readUiStylePreferences, updateUiStylePreferences } from "../uiStyleStore";
import { T3GlassButton } from "./T3LiquidGlassAdapter";

const query = "(prefers-reduced-transparency: reduce)";

describe("Liquid Glass reduced transparency", () => {
  it("uses the system fallback without overwriting the application setting", async () => {
    const initial = readUiStylePreferences();
    using _globals = {
      [Symbol.dispose]() {
        vi.unstubAllGlobals();
        updateUiStylePreferences(initial);
      },
    };
    const nativeMatchMedia = window.matchMedia.bind(window);
    const preference = Object.assign(new EventTarget(), { matches: true, media: query });
    vi.stubGlobal("matchMedia", (value: string) =>
      value === query ? preference : nativeMatchMedia(value),
    );
    updateUiStylePreferences({ uiStyle: "liquid-glass", reducedTransparency: false });
    await using screen = await render(<T3GlassButton>Preview action</T3GlassButton>);
    const button = screen.getByRole("button", { name: "Preview action" });
    await expect.element(button).not.toHaveAttribute("data-glass-host");
    expect(document.documentElement.dataset.reducedTransparency).toBe("true");
    expect(document.documentElement.dataset.opticalGlass).toBeUndefined();
    expect(readUiStylePreferences().reducedTransparency).toBe(false);

    preference.matches = false;
    preference.dispatchEvent(new Event("change"));
    await expect.element(button).toHaveAttribute("data-glass-host", "");
    expect(document.documentElement.dataset.opticalGlass).toBe("webgl2");

    preference.matches = true;
    preference.dispatchEvent(new Event("change"));
    await expect.element(button).not.toHaveAttribute("data-glass-host");
    expect(button.element().querySelector("canvas")).toBeNull();

    updateUiStylePreferences({ reducedTransparency: true });
    preference.matches = false;
    preference.dispatchEvent(new Event("change"));
    await expect.element(button).not.toHaveAttribute("data-glass-host");
    expect(readUiStylePreferences().reducedTransparency).toBe(true);

    updateUiStylePreferences({ uiStyle: "flat", reducedTransparency: false });
    await expect.element(button).not.toHaveAttribute("data-glass-host");
    expect(document.documentElement.dataset.opticalGlass).toBeUndefined();
  });
});

it("keeps glass actions available without WebGL motion when either motion preference is enabled", async () => {
  const initial = readUiStylePreferences();
  using _restore = {
    [Symbol.dispose]() {
      vi.unstubAllGlobals();
      updateUiStylePreferences(initial);
    },
  };
  const motionQuery = "(prefers-reduced-motion: reduce)";
  const nativeMatchMedia = window.matchMedia.bind(window);
  const systemMotion = Object.assign(new EventTarget(), { matches: true, media: motionQuery });
  vi.stubGlobal("matchMedia", (value: string) =>
    value === motionQuery ? systemMotion : nativeMatchMedia(value),
  );
  updateUiStylePreferences({
    uiStyle: "liquid-glass",
    reducedMotion: false,
    reducedTransparency: false,
  });
  const action = vi.fn();
  await using screen = await render(<T3GlassButton onClick={action}>Preview action</T3GlassButton>);
  const button = screen.getByRole("button", { name: "Preview action" });
  await expect.element(button).not.toHaveAttribute("data-glass-host");
  expect(button.element().querySelector("canvas")).toBeNull();
  expect(document.documentElement.dataset.opticalGlass).toBeUndefined();
  expect(document.documentElement.dataset.reducedMotion).toBe("true");
  expect(readUiStylePreferences().reducedMotion).toBe(false);
  await button.click();
  expect(action).toHaveBeenCalledTimes(1);

  systemMotion.matches = false;
  systemMotion.dispatchEvent(new Event("change"));
  await expect.element(button).toHaveAttribute("data-glass-host", "");
  expect(document.documentElement.dataset.opticalGlass).toBe("webgl2");
  updateUiStylePreferences({ reducedMotion: true });
  await expect.element(button).not.toHaveAttribute("data-glass-host");
  expect(button.element().querySelector("canvas")).toBeNull();
  await button.click();
  expect(action).toHaveBeenCalledTimes(2);
});

it("switches the rendered toolbar tone without replacing its interactive controls", async () => {
  const initial = readUiStylePreferences();
  const appearance = getThemeSnapshot().appearanceMode;
  using _restore = {
    [Symbol.dispose]() {
      setAppearanceMode(appearance);
      updateUiStylePreferences(initial);
    },
  };
  setAppearanceMode("light");
  updateUiStylePreferences({
    uiStyle: "liquid-glass",
    reducedTransparency: false,
    reducedMotion: false,
  });
  await using screen = await render(
    <WorkspacePageHeader className="h-12 w-80 rounded-xl">
      <button type="button">Refresh list</button>
    </WorkspacePageHeader>,
  );
  const header = screen.getByRole("banner");
  const button = screen.getByRole("button", { name: "Refresh list" });
  await expect.element(header).toHaveAttribute("data-glass-ready", "");
  await expect.element(header).toHaveAttribute("data-glass-tone", "light");
  await button.click();
  await act(() => setAppearanceMode("dark"));
  await expect.element(header).toHaveAttribute("data-glass-ready", "");
  await expect.element(header).toHaveAttribute("data-glass-tone", "dark");
  await expect.element(button).toHaveFocus();
});

it.each(["blur", "hidden"] as const)(
  "releases an interrupted glass press on %s without recreating the canvas",
  async (signal) => {
    const initial = readUiStylePreferences();
    try {
      updateUiStylePreferences({
        uiStyle: "liquid-glass",
        reducedTransparency: false,
        reducedMotion: false,
      });
      const action = vi.fn();
      await using screen = await render(
        <T3GlassButton className="w-40 h-10 rounded-lg" onClick={action}>
          Preview action
        </T3GlassButton>,
      );
      const button = screen.getByRole("button", { name: "Preview action" });
      await expect.element(button).toHaveAttribute("data-glass-ready", "");
      const host = button.element() as HTMLButtonElement;
      const canvas = host.querySelector("canvas");
      const scale = () => Number.parseFloat(host.style.scale) || 1;
      host.dispatchEvent(new PointerEvent("pointerleave", { pointerType: "mouse" }));
      await expect.poll(() => Math.abs(scale() - 1), { timeout: 1800 }).toBeLessThan(0.007);
      const rect = host.getBoundingClientRect();
      host.dispatchEvent(
        new PointerEvent("pointerdown", {
          pointerId: 1,
          pointerType: "mouse",
          bubbles: true,
          clientX: rect.left + rect.width / 2,
          clientY: rect.top + rect.height / 2,
        }),
      );
      await expect.poll(() => Math.abs(scale() - 1), { timeout: 1800 }).toBeGreaterThan(0.04);
      // Switching windows can prevent the actual pointerup from reaching the original button.
      if (signal === "blur") {
        window.dispatchEvent(new FocusEvent("blur"));
      } else {
        Object.defineProperty(document, "hidden", { configurable: true, value: true });
        try {
          document.dispatchEvent(new Event("visibilitychange"));
        } finally {
          Reflect.deleteProperty(document, "hidden");
        }
      }
      await expect.poll(() => Math.abs(scale() - 1), { timeout: 1800 }).toBeLessThan(0.007);
      expect(host.querySelector("canvas")).toBe(canvas);
      await expect.element(button).toHaveAttribute("data-glass-ready", "");
      expect(action).not.toHaveBeenCalled();
      await button.click();
      expect(action).toHaveBeenCalledTimes(1);
    } finally {
      updateUiStylePreferences(initial);
    }
  },
  15000,
);
