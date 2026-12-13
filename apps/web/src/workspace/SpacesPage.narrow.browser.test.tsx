import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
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
