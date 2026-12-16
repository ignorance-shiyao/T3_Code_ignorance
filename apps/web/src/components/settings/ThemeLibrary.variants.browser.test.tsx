import "~/index.css";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render } from "../../../test/render";
import { T3_CHAT_THEME, type ThemeDefinition } from "../../themePalette";
import { readUiStylePreferences, updateUiStylePreferences } from "../../workspace/uiStyleStore";
import { ThemeLibrary } from "./ThemeSettings";

const { variants: _variants, ...sample } = T3_CHAT_THEME;
const collection = { id: "fixture-variant-collection", label: "Fixture collection" };
const themes = [
  { ...sample, id: "fixture-dawn", label: "Fixture Dawn", appearance: "light", collection },
  { ...sample, id: "fixture-day", label: "Fixture Day", appearance: "light", collection },
  { ...sample, id: "fixture-night", label: "Fixture Night", appearance: "dark", collection },
] as const satisfies ReadonlyArray<ThemeDefinition>;

async function usingThemeLibrary(
  scenario: (fixture: {
    screen: Awaited<ReturnType<typeof render>>;
    setTheme: ReturnType<typeof vi.fn>;
    setThemeHalf: ReturnType<typeof vi.fn>;
  }) => Promise<void>,
) {
  const previousStyle = readUiStylePreferences();
  const setTheme = vi.fn(() => true);
  const setThemeHalf = vi.fn(() => true);
  const container = document.createElement("div");
  container.style.cssText =
    "width:100%;height:100vh;overflow:auto;color:var(--foreground);background:var(--background)";
  try {
    await page.viewport(820, 650);
    await act(() => updateUiStylePreferences({ uiStyle: "liquid-glass", reducedMotion: true }));
    await using screen = await render(
      <>
        <button type="button" data-radial-fixture-outside="">
          Outside the theme collection
        </button>
        <ThemeLibrary
          theme="system"
          setTheme={setTheme}
          appearanceMode="system"
          setAppearanceMode={() => true}
          customThemes={themes}
          initialAppearance="light"
          refreshTheme={() => {}}
          isImportOpen={false}
          onImportOpenChange={() => {}}
          themeHalves={null}
          setThemeHalf={setThemeHalf}
        />
      </>,
      { container },
    );
    await scenario({ screen, setTheme, setThemeHalf });
  } finally {
    await act(() => updateUiStylePreferences(previousStyle));
  }
}

it("keeps closed theme variant circles out of the tab order after Escape", async () => {
  await usingThemeLibrary(async ({ screen, setThemeHalf, setTheme }) => {
    const group = screen.getByRole("group", { name: "Light and dark theme variants" });
    const light = group.getByRole("button", { name: /^Choose light variant/ });
    const dark = group.getByRole("button", { name: /^Use dark variant/ });
    const dawn = group.getByRole("button", { name: /Use Dawn for light mode/ });
    const day = group.getByRole("button", { name: /Use Day for light mode/ });
    (light.element() as HTMLElement).focus();
    await expect.element(light).toHaveFocus();
    await userEvent.keyboard("{Tab}");
    await expect.element(dawn).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    // A visible tooltip gets the first Escape; the next closes the radial chooser.
    if (document.activeElement !== light.element()) await userEvent.keyboard("{Escape}");
    await expect.element(light).toHaveFocus();
    const closedNodes = Array.from(
      group.element().querySelectorAll<HTMLButtonElement>("button"),
    ).filter((button) =>
      /Use (Dawn|Day) for light mode/.test(button.getAttribute("aria-label") ?? ""),
    );
    expect(closedNodes).toHaveLength(2);
    await expect
      .poll(() => closedNodes.map((button) => getComputedStyle(button).opacity))
      .toEqual(["0", "0"]);

    await userEvent.keyboard("{Tab}");

    expect(document.activeElement, "Tab must not re-enter the variants dismissed by Escape").toBe(
      dark.element(),
    );
    await expect.element(dawn).not.toBeInTheDocument();
    await expect.element(day).not.toBeInTheDocument();
    expect(setThemeHalf).not.toHaveBeenCalled();
    expect(setTheme).not.toHaveBeenCalled();

    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    await expect.element(light).toHaveFocus();
    await userEvent.keyboard("{Tab}{Tab}{Enter}");
    expect(setThemeHalf).toHaveBeenCalledExactlyOnceWith("light", themes[1].id);
    expect(setTheme).not.toHaveBeenCalled();
  });
});

it("keeps the focused theme variant usable when the pointer leaves the picker", async () => {
  await usingThemeLibrary(async ({ screen, setThemeHalf }) => {
    const group = screen.getByRole("group", { name: "Light and dark theme variants" });
    const light = group.getByRole("button", { name: /^Choose light variant/ });
    const day = group.getByRole("button", { name: /Use Day for light mode/ });
    await light.hover();
    (day.element() as HTMLElement).focus();
    await expect.element(day).toHaveFocus();
    await screen.getByRole("button", { name: "Outside the theme collection" }).hover();
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
    await expect.element(day).toHaveFocus();
    expect(
      getComputedStyle(day.element()).opacity,
      "pointer exit must not hide the currently focused variant",
    ).toBe("1");
    expect(setThemeHalf).not.toHaveBeenCalled();
    await userEvent.keyboard("{Enter}");
    expect(setThemeHalf).toHaveBeenCalledExactlyOnceWith("light", themes[1].id);
  });
});
