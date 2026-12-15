import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../test/render";
import { SpacesPage } from "./SpacesPage";
import { readUiStylePreferences, updateUiStylePreferences } from "./uiStyleStore";

vi.mock(import("../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() =>
    Array.from({ length: 24 }, (_, index) => ({
      environmentId: "mobile-fixture",
      id: String(index + 1),
      title: `Project fixture ${String(index + 1).padStart(2, "0")}`,
    }))) as never,
}));

it.each(["flat", "liquid-glass"] as const)(
  "keeps the %s editor usable with many projects on a narrow screen",
  async (uiStyle) => {
    const previous = readUiStylePreferences();
    using _restorePreference = {
      [Symbol.dispose]() {
        updateUiStylePreferences(previous);
      },
    };
    updateUiStylePreferences({ uiStyle, reducedTransparency: false });
    await page.viewport(390, 844);
    await using screen = await render(
      <div style={{ width: "100%", height: "100dvh" }}>
        <SpacesPage />
      </div>,
    );
    const editor = screen.getByRole("main").element();
    expect(editor.getBoundingClientRect().height).toBeGreaterThan(340);
    const project = screen.getByRole("button", { name: /Project fixture 24/ });
    await project.click();
    await expect.element(project).toHaveAttribute("aria-current", "true");
    await expect.element(screen.getByRole("heading", { name: "Project fixture 24" })).toBeVisible();
    await screen.getByPlaceholder("Filter spaces...").fill("fixture 01");
    await expect.element(screen.getByRole("heading", { name: "Project fixture 01" })).toBeVisible();
  },
);

it("gives narrow Spaces navigation an optical glass layer without losing the current project", async () => {
  const previous = readUiStylePreferences();
  try {
    updateUiStylePreferences({
      uiStyle: "liquid-glass",
      reducedTransparency: false,
      reducedMotion: false,
    });
    await page.viewport(390, 844);
    await using screen = await render(
      <div style={{ width: "100%", height: "100dvh" }}>
        <SpacesPage />
      </div>,
    );
    const search = screen.getByRole("searchbox", { name: "Filter spaces..." });
    const navigation = () => search.element().closest("aside")!;
    await expect.poll(() => navigation().hasAttribute("data-glass-ready")).toBe(true);
    await search.fill("fixture 24");
    const project = screen.getByRole("button", { name: /Project fixture 24/ });
    await project.click();
    await expect.element(project).toHaveAttribute("aria-current", "true");
    updateUiStylePreferences({ reducedTransparency: true });
    await expect.poll(() => navigation().hasAttribute("data-glass-host")).toBe(false);
    expect(getComputedStyle(navigation()).backdropFilter).toBe("none");
    await expect.element(project).toHaveAttribute("aria-current", "true");
    await expect.element(search).toHaveValue("fixture 24");
  } finally {
    updateUiStylePreferences(previous);
  }
});

it("shows a full keyboard outline on unselected and selected project rows", async () => {
  const previous = readUiStylePreferences();
  try {
    updateUiStylePreferences({
      uiStyle: "liquid-glass",
      reducedTransparency: true,
      reducedMotion: true,
    });
    await page.viewport(390, 844);
    await using screen = await render(
      <div style={{ width: "100%", height: "100dvh" }}>
        <SpacesPage />
      </div>,
    );
    const search = screen.getByRole("searchbox", { name: "Filter spaces..." });
    await search.click();
    await userEvent.keyboard("{Tab}{Tab}");
    const second = screen.getByRole("button", { name: /Project fixture 02/ });
    await expect.element(second).toHaveFocus();
    expect(getComputedStyle(second.element()).outlineWidth).toBe("2px");
    expect(getComputedStyle(second.element()).outlineStyle).toBe("solid");
    await userEvent.keyboard("{Enter}");
    await expect.element(second).toHaveAttribute("aria-current", "true");
    await expect.element(second).toHaveFocus();
    expect(getComputedStyle(second.element()).outlineWidth).toBe("2px");
  } finally {
    updateUiStylePreferences(previous);
  }
});
