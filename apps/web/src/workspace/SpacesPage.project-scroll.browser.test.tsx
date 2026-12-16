import "~/index.css";

import * as Atom from "effect/reactivity/Atom";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render } from "../../test/render";
import { SpacesPage } from "./SpacesPage";
import { readUiStylePreferences, updateUiStylePreferences } from "./uiStyleStore";

const alphaKey = "desk-fixture:shared-project";
const betaKey = "lab-fixture:shared-project";
const alphaTitle = "Fixture Alpha workspace";
const betaTitle = "Fixture Beta workspace";
const storageKey = "t3code:spaces:v1";
const harnessKey = "t3code:agent-harness:v1";
const notesTime = "2026-12-15T09:00:00Z";

vi.mock(import("../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() => [
    ...Array.from({ length: 10 }, (_, i) => ({
      environmentId: "spare-fixture",
      id: `initial-${i}`,
      title: `Fixture before ${i}`,
    })),
    { environmentId: "desk-fixture", id: "shared-project", title: "Fixture Alpha workspace" },
    { environmentId: "lab-fixture", id: "shared-project", title: "Fixture Beta workspace" },
    ...Array.from({ length: 12 }, (_, i) => ({
      environmentId: "spare-fixture",
      id: `following-${i}`,
      title: `Fixture after ${i}`,
    })),
  ]) as never,
}));
vi.mock("../state/threads", () => ({
  environmentThreadShells: {
    threadShellsAtom: Atom.make([]),
    quietThreadShellsAtom: Atom.make([]),
  },
}));

function spaceFixtureStorage() {
  const previous = localStorage.getItem(storageKey);
  const harness = localStorage.getItem(harnessKey);
  const records = Object.fromEntries(
    [alphaKey, betaKey].map((key, index) => [
      key,
      {
        updatedAt: notesTime,
        decisions: Array.from({ length: 30 }, (_, i) => ({
          id: `note-${i}`,
          source: "manual",
          createdAt: notesTime,
          text: `Synthetic ${index === 0 ? "Alpha" : "Beta"} decision ${String(i).padStart(2, "0")}`,
        })),
      },
    ]),
  );
  localStorage.setItem(storageKey, JSON.stringify(records));
  return {
    records,
    harness,
    [Symbol.dispose]() {
      if (previous === null) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, previous);
    },
  };
}

const cases = [
  { width: 390, height: 844, uiStyle: "liquid-glass", keyboard: false },
  { width: 1390, height: 850, uiStyle: "flat", keyboard: true },
] as const;

function spacesFixture() {
  return (
    <div className="bg-background text-foreground" style={{ width: "100%", height: "100dvh" }}>
      <SpacesPage />
    </div>
  );
}

function isFullyInsideViewport(element: Element, pane: Element) {
  const child = element.getBoundingClientRect();
  const parent = pane.getBoundingClientRect();
  return child.top >= parent.top - 1 && child.bottom <= parent.bottom + 1;
}

it.each(cases)(
  "shows the new compound space's overview without moving navigation at $width px",
  async ({ width, height, uiStyle, keyboard }) => {
    using fixture = spaceFixtureStorage();
    const previous = readUiStylePreferences();
    const oldViewport = { width: window.innerWidth, height: window.innerHeight };
    try {
      await page.viewport(width, height);
      await act(() =>
        updateUiStylePreferences({ uiStyle, reducedTransparency: false, reducedMotion: true }),
      );
      await using screen = await render(spacesFixture());
      const main = screen.getByRole("main");
      const pane = main.element();
      const filter = screen.getByRole("searchbox", { name: "Filter spaces..." });
      const alpha = screen.getByRole("button", { name: /Fixture Alpha workspace/ });
      const beta = screen.getByRole("button", { name: /Fixture Beta workspace/ });
      const note = main.getByPlaceholder(/Record an architectural decision/);
      await alpha.click();
      await expect
        .element(main.getByRole("heading", { name: alphaTitle, exact: true }))
        .toBeVisible();
      await note.fill("Alpha draft is not a saved decision");
      await main.wheel({ delta: { x: 0, y: 690 } });
      await expect.poll(() => pane.scrollTop).toBeGreaterThan(150);
      const alphaHeading = main.getByRole("heading", { name: alphaTitle, exact: true });
      expect(isFullyInsideViewport(alphaHeading.element(), pane)).toBe(false);

      const originalScroll = pane.scrollTop;
      const beforeUpdate = localStorage.getItem(storageKey);
      fixture.records[alphaKey]!.decisions[12]!.text = "Synthetic Alpha decision XX";
      const syncSnapshot = JSON.stringify(fixture.records);
      await act(() => {
        localStorage.setItem(storageKey, syncSnapshot);
        window.dispatchEvent(
          new StorageEvent("storage", {
            key: storageKey,
            oldValue: beforeUpdate,
            newValue: syncSnapshot,
            storageArea: localStorage,
          }),
        );
      });
      await expect
        .element(main.getByText("Synthetic Alpha decision XX", { exact: true }))
        .toBeInTheDocument();
      expect(pane.scrollTop).toBeCloseTo(originalScroll, 0);
      await filter.fill("Alpha");
      expect(pane.scrollTop).toBeCloseTo(originalScroll, 0);
      await filter.clear();
      expect(pane.scrollTop).toBeCloseTo(originalScroll, 0);

      const betaNode = beta.element() as HTMLElement;
      betaNode.scrollIntoView({ block: "center" });
      const nav = betaNode.parentElement?.parentElement;
      if (!nav) throw new Error("Missing actual Spaces project list");
      expect(nav.scrollTop).toBeGreaterThan(0);
      const listScroll = nav.scrollTop;
      if (keyboard) {
        betaNode.focus({ preventScroll: true });
        await userEvent.keyboard("{Enter}");
      } else {
        await beta.click();
      }
      await expect.element(beta).toHaveAttribute("aria-current", "true");
      const betaHeading = main.getByRole("heading", { name: betaTitle, exact: true });
      expect(pane, "right pane remains the same DOM scroller").toBe(main.element());
      expect(
        isFullyInsideViewport(betaHeading.element(), pane),
        "new project's heading must be in the visible detail viewport",
      ).toBe(true);
      expect(pane.scrollTop).toBe(0);
      expect(nav.scrollTop).toBeCloseTo(listScroll, 0);
      if (keyboard) await expect.element(beta).toHaveFocus();
      await expect.element(note).toHaveValue("");

      await main.wheel({ delta: { x: 0, y: 420 } });
      await expect.poll(() => pane.scrollTop).toBeGreaterThan(150);
      const betaScroll = pane.scrollTop;
      await beta.click();
      expect(pane.scrollTop).toBeCloseTo(betaScroll, 0);
      await alpha.click();
      expect(pane.scrollTop).toBe(0);
      await expect.element(note).toHaveValue("Alpha draft is not a saved decision");
      expect(localStorage.getItem(storageKey)).toBe(syncSnapshot);
      expect(localStorage.getItem(harnessKey)).toBe(fixture.harness);
      expect(screen.router?.state.location.pathname).toBe("/");
    } finally {
      await act(() => updateUiStylePreferences(previous));
      await page.viewport(oldViewport.width, oldViewport.height);
    }
  },
);
