import { expect, it, vi } from "vite-plus/test";
import "~/index.css";
import { act, render } from "../../test/render";
import { OpticalGlassDefs } from "./OpticalGlassDefs";
import { readUiStylePreferences, updateUiStylePreferences } from "./uiStyleStore";

it("protects popup text as the backdrop scrolls and restores glass over empty space", async () => {
  const prefs = readUiStylePreferences();
  const root = document.documentElement;
  const dark = root.classList.contains("dark");
  using _restore = {
    [Symbol.dispose]() {
      root.classList.toggle("dark", dark);
      updateUiStylePreferences(prefs);
    },
  };
  updateUiStylePreferences({
    uiStyle: "liquid-glass",
    // The quiet-backdrop observer is intentionally disabled in static motion mode.
    reducedMotion: false,
    reducedTransparency: false,
  });
  await using screen = await render(
    <>
      <OpticalGlassDefs />
      <div data-slot="sidebar-wrapper" className="fixed inset-0 overflow-auto">
        <div className="h-full" />
        <p className="h-full">Background text</p>
      </div>
      <div data-slot="popover-positioner" className="fixed top-4 left-4">
        <div data-slot="popover-popup" className="h-24 w-48">
          Foreground text
        </div>
      </div>
    </>,
  );
  const popup = screen.getByText("Foreground text").element();
  const scroller = screen.getByText("Background text").element().parentElement!;
  const check = (clear: boolean) =>
    vi.waitFor(() => {
      expect(popup.hasAttribute("data-glass-quiet")).toBe(clear);
      expect(getComputedStyle(popup).backdropFilter === "none").toBe(!clear);
    });
  await check(true);
  scroller.scrollTop = scroller.clientHeight;
  await check(false);
  root.classList.add("dark");
  scroller.scrollTop = 0;
  await check(true);
  await act(() => updateUiStylePreferences({ reducedTransparency: true }));
  await check(false);
});
