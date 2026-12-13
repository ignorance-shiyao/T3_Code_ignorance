import { describe, expect, it, vi } from "vite-plus/test";
import { render } from "../../../test/render";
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
