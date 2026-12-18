import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import "~/index.css";
import { Select, SelectItem, SelectPopup, SelectTrigger } from "~/components/ui/select";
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

it("gives the Select popup one glass surface and disables blur when transparency is reduced", async () => {
  const prefs = readUiStylePreferences();
  using _restore = {
    [Symbol.dispose]() {
      updateUiStylePreferences(prefs);
    },
  };
  updateUiStylePreferences({ uiStyle: "flat", reducedTransparency: false });
  await using screen = await render(
    <Select defaultValue="alpha">
      <SelectTrigger aria-label="Projects">Projects</SelectTrigger>
      <SelectPopup alignItemWithTrigger={false} data-glass-quiet="">
        <SelectItem value="alpha">Alpha</SelectItem>
        <SelectItem value="beta">Beta</SelectItem>
      </SelectPopup>
    </Select>,
  );
  await screen.getByRole("combobox", { name: "Projects" }).click();
  const popup = page
    .getByRole("option", { name: "Beta" })
    .element()
    .closest('[data-slot="select-popup"]')!;
  const frame = popup.querySelector(":scope > .dropdown-glass")!;
  const blur = (node: Element) => getComputedStyle(node).backdropFilter;
  expect(blur(frame)).toContain("blur(");

  await act(() => updateUiStylePreferences({ uiStyle: "liquid-glass" }));
  expect(blur(popup)).toContain("blur(");
  expect(blur(frame)).toBe("none");

  await act(() => updateUiStylePreferences({ reducedTransparency: true }));
  expect(blur(popup)).toBe("none");
  expect(blur(frame)).toBe("none");
});

it("keeps content cards opaque when transparency is reduced", async () => {
  const prefs = readUiStylePreferences();
  using _restore = {
    [Symbol.dispose]() {
      updateUiStylePreferences(prefs);
    },
  };
  updateUiStylePreferences({ uiStyle: "liquid-glass", reducedTransparency: true });
  await using screen = await render(<div data-settings-group-variant="default">Preferences</div>);
  const style = getComputedStyle(screen.getByText("Preferences").element());
  expect(style.backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
  expect(style.backgroundImage).toBe("none");
});

it("centers the activity filter and keeps the lens distinct from its label", async () => {
  const prefs = readUiStylePreferences();
  using _restore = {
    [Symbol.dispose]() {
      updateUiStylePreferences(prefs);
    },
  };
  updateUiStylePreferences({ uiStyle: "liquid-glass" });
  await using screen = await render(
    <div role="radiogroup" data-activity-filter="" className="flex flex-wrap gap-1 border-b pb-2">
      <button type="button" role="radio" aria-checked="true" className="text-primary">
        <span data-glass-highlight="" className="absolute bg-primary/12" />
        全部 1
      </button>
      <button type="button" role="radio" aria-checked="false">待处理</button>
    </div>,
  );
  const item = screen.getByText("全部 1").element();
  const track = item.parentElement!.getBoundingClientRect();
  const pill = item.getBoundingClientRect();
  expect(pill.top - track.top).toBeCloseTo(track.bottom - pill.bottom, 0);
  expect(pill.left - track.left).toBeGreaterThan(0);
  const sample = getComputedStyle(item.querySelector("[data-glass-highlight]")!).backgroundColor;
  const context = document.createElement("canvas").getContext("2d")!;
  const pixel = (color: string) => {
    context.fillStyle = color;
    context.fillRect(0, 0, 1, 1);
    return context.getImageData(0, 0, 1, 1).data;
  };
  const background = pixel(sample);
  expect(background[3]).toBe(255);
  const luminance = (rgba: Uint8ClampedArray) => {
    const linear = (value: number) =>
      value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    const [r = 0, g = 0, b = 0] = rgba;
    return 0.2126 * linear(r / 255) + 0.7152 * linear(g / 255) + 0.0722 * linear(b / 255);
  };
  const ink = luminance(pixel(getComputedStyle(item).color));
  const fill = luminance(background);
  expect((Math.max(ink, fill) + 0.05) / (Math.min(ink, fill) + 0.05)).toBeGreaterThanOrEqual(4.5);
});
