import * as Atom from "effect/reactivity/Atom";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../test/render";
import { getThemeSnapshot, setAppearanceMode } from "../hooks/useTheme";
import { SpacesPage } from "./SpacesPage";
import { readUiStylePreferences, updateUiStylePreferences } from "./uiStyleStore";

vi.mock(import("../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() => [
    { environmentId: "spaces-visual-fixture", id: "project-a", title: "Sample operations" },
  ]) as never,
}));
vi.mock("../state/threads", () => ({
  environmentThreadShells: {
    threadShellsAtom: Atom.make([
      {
        environmentId: "spaces-visual-fixture",
        projectId: "project-a",
        id: "lead-a",
        title: "Operations handoff",
        updatedAt: "2026-01-02",
      },
      {
        environmentId: "spaces-visual-fixture",
        projectId: "project-a",
        id: "lead-b",
        title: "Service checks",
        updatedAt: "2026-01-01",
      },
    ]),
    quietThreadShellsAtom: Atom.make([]),
  },
}));

it("uses a distinct native lead-selector surface in Glass and preserves selection in opaque mode", async () => {
  const previous = readUiStylePreferences(),
    appearance = getThemeSnapshot().appearanceMode;
  try {
    setAppearanceMode("dark");
    updateUiStylePreferences({ uiStyle: "flat", reducedTransparency: false, reducedMotion: true });
    await page.viewport(390, 844);
    await using screen = await render(
      <div style={{ width: "100%", height: "100dvh" }}>
        <SpacesPage />
      </div>,
    );
    const lead = screen.getByRole("combobox", { name: "Lead agent thread" });
    await expect.element(lead).toHaveValue("lead-a");
    const color = () => getComputedStyle(lead.element()).backgroundColor;
    const flat = color();
    updateUiStylePreferences({ uiStyle: "liquid-glass" });
    await expect.poll(color).toMatch(/^rgba\(.+, 0\.48\)$/);
    const glass = color();
    expect(glass).not.toBe(flat);
    await lead.selectOptions("lead-b");
    await expect.element(lead).toHaveValue("lead-b");
    updateUiStylePreferences({ reducedTransparency: true });
    await expect.poll(color).not.toBe(glass);
    expect(color()).not.toMatch(/^rgba\(|\//);
    await expect.element(lead).toHaveValue("lead-b");
  } finally {
    setAppearanceMode(appearance);
    updateUiStylePreferences(previous);
  }
});
