import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { act, render } from "../../../test/render";
import { getThemeSnapshot, setAppearanceMode } from "../../hooks/useTheme";
import { readUiStylePreferences, updateUiStylePreferences } from "../uiStyleStore";
import { FleetPage } from "./FleetPage";
import { FLEET_STORAGE_KEY } from "./fleetGraph";

const fixture = vi.hoisted(() => {
  const environments = ["host-demo-a", "host-demo-b"].map((environmentId) => ({
    environmentId,
    label: environmentId,
    connection: { phase: "offline" },
    relayManaged: false,
  }));
  const projects = environments.map(({ environmentId }, index) => ({
    environmentId,
    id: ["synthetic-alpha", "synthetic-beta"][index]!,
    title: index === 0 ? "Alpha fixture" : "Beta fixture",
  }));
  return { environments, projects };
});

vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() => fixture.projects) as never,
}));
vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironments: (() => ({ environments: fixture.environments })) as never,
}));
vi.mock(import("../../state/threads"), async (original) => {
  const { Atom } = await import("effect/reactivity");
  return {
    ...(await original()),
    environmentThreadShells: {
      threadShellsAtom: Atom.make(
        fixture.projects.map((project, i) => ({
          id: "task-" + i,
          environmentId: project.environmentId,
          projectId: project.id,
          title: project.title + " task",
          updatedAt: new Date().toISOString(),
          archivedAt: null,
          deletedAt: null,
          settledAt: null,
          settledOverride: null,
          snoozedUntil: null,
          hasPendingApprovals: false,
          hasPendingUserInput: false,
          hasActionableProposedPlan: false,
          lineage: { parentThreadId: null, relationshipToParent: null },
          runtime: { status: "running" },
        })),
      ),
      quietThreadShellsAtom: Atom.make([]),
    } as never,
  };
});

it("keeps project selections outside the current host unless All is chosen", async () => {
  const previousPrefs = localStorage.getItem(FLEET_STORAGE_KEY);
  localStorage.removeItem(FLEET_STORAGE_KEY);
  try {
    await using screen = await render(<FleetPage />);
    const hosts = screen.getByRole("combobox", { name: "Filter by host" });
    const picker = screen.getByRole("combobox", { name: "Projects", exact: true });
    const alpha = page.getByRole("option", { name: /Alpha fixture/ });
    const beta = page.getByRole("option", { name: /Beta fixture/ });
    const all = page.getByRole("option", { name: /^All(?:\s+\d+)?$/ });
    await picker.click();
    await alpha.click();
    await userEvent.keyboard("{Escape}");
    await hosts.selectOptions("host-demo-b");
    await picker.click();
    await expect.element(alpha).not.toBeInTheDocument();
    await beta.click();
    await userEvent.keyboard("{Escape}");
    await hosts.selectOptions("all");
    await picker.click();
    await expect.element(alpha).toHaveAttribute("aria-selected", "true");
    await expect.element(beta).toHaveAttribute("aria-selected", "true");
    await userEvent.keyboard("{Escape}");

    await hosts.selectOptions("host-demo-b");
    await picker.click();
    await all.click();
    await userEvent.keyboard("{Escape}");
    await hosts.selectOptions("all");
    await picker.click();
    await expect.element(all).toHaveAttribute("aria-selected", "true");
    await expect.element(alpha).toHaveAttribute("aria-selected", "false");
    await expect.element(beta).toHaveAttribute("aria-selected", "false");
  } finally {
    if (previousPrefs === null) localStorage.removeItem(FLEET_STORAGE_KEY);
    else localStorage.setItem(FLEET_STORAGE_KEY, previousPrefs);
  }
});

it("uses a Glass surface and visible keyboard outline on the native host filter", async () => {
  const appearance = getThemeSnapshot().appearanceMode;
  const preferences = readUiStylePreferences();
  const previousPrefs = localStorage.getItem(FLEET_STORAGE_KEY);
  localStorage.removeItem(FLEET_STORAGE_KEY);
  const swatch = document.createElement("span");
  document.body.append(swatch);
  try {
    await using screen = await render(<FleetPage />);
    const host = screen.getByRole("combobox", { name: "Filter by host" });
    for (const [mode, uiStyle, reducedTransparency] of [
      ["light", "flat", false],
      ["light", "liquid-glass", false],
      ["dark", "liquid-glass", false],
      ["dark", "liquid-glass", true],
    ] as const) {
      await act(() => {
        setAppearanceMode(mode);
        updateUiStylePreferences({ uiStyle, reducedTransparency });
      });
      swatch.style.backgroundColor =
        uiStyle === "flat" ? "var(--background)" : "var(--lg-surface-standard)";
      const element = host.element() as HTMLSelectElement;
      await expect
        .poll(() => getComputedStyle(element).backgroundColor)
        .toBe(getComputedStyle(swatch).backgroundColor);
      expect(element.tagName).toBe("SELECT");
      expect(getComputedStyle(element).backdropFilter).toBe("none");
      await userEvent.keyboard("{Tab}");
      element.focus();
      await expect.element(host).toHaveFocus();
      if (uiStyle === "liquid-glass") {
        expect(getComputedStyle(element).outlineStyle).toBe("solid");
        expect(getComputedStyle(element).outlineWidth).toBe("2px");
      }
    }
    await host.selectOptions("host-demo-b");
    await expect.element(host).toHaveValue("host-demo-b");
  } finally {
    swatch.remove();
    if (previousPrefs === null) localStorage.removeItem(FLEET_STORAGE_KEY);
    else localStorage.setItem(FLEET_STORAGE_KEY, previousPrefs);
    await act(() => {
      setAppearanceMode(appearance);
      updateUiStylePreferences(preferences);
    });
  }
});

it("provides the current topology scale to the reset button while retaining zoom focus", async () => {
  const previousPrefs = localStorage.getItem(FLEET_STORAGE_KEY);
  localStorage.removeItem(FLEET_STORAGE_KEY);
  try {
    await using screen = await render(<FleetPage />);
    const plus = screen.getByRole("button", { name: "Zoom in", exact: true });
    const reset = screen.getByRole("button", { name: "Reset zoom", exact: true });
    await expect.element(reset).toHaveAccessibleDescription("100%");
    await userEvent.click(plus);
    await expect.element(reset).toHaveAccessibleDescription("112%");
    await expect.element(plus).toHaveFocus();
    await userEvent.keyboard("-");
    await expect.element(reset).toHaveAccessibleDescription("100%");
  } finally {
    if (previousPrefs === null) localStorage.removeItem(FLEET_STORAGE_KEY);
    else localStorage.setItem(FLEET_STORAGE_KEY, previousPrefs);
  }
});

it("keeps the topology canvas readable when a thread inspector is open in a narrow viewport", async () => {
  const previousPrefs = localStorage.getItem(FLEET_STORAGE_KEY);
  localStorage.removeItem(FLEET_STORAGE_KEY);
  try {
    await page.viewport(390, 800);
    const container = document.createElement("div");
    container.style.cssText = "height:800px;display:flex;flex-direction:column;width:100%";
    await using screen = await render(<FleetPage />, { container });
    await screen.getByRole("button", { name: "Fit to canvas (F)" }).click();
    const thread = container.querySelector<HTMLElement>("[data-fleet-thread]");
    expect(thread).not.toBeNull();
    await userEvent.click(thread!);
    await expect.element(screen.getByRole("button", { name: "Close inspector" })).toBeVisible();
    await screen.getByRole("button", { name: "Fit to canvas (F)" }).click();
    const canvas = container.querySelector("[data-fleet-canvas]")!.getBoundingClientRect();
    expect(canvas.width).toBeGreaterThan(300);
    expect(canvas.height).toBeGreaterThan(190);
    await expect.element(screen.getByRole("button", { name: "Close inspector" })).toBeVisible();
    await page.viewport(850, 800);
    container.style.width = "390px";
    await expect
      .poll(() => container.querySelector("[data-fleet-canvas]")!.getBoundingClientRect().width)
      .toBe(390);
    container.style.width = "100%";
    await expect
      .poll(() => container.querySelector("aside")!.getBoundingClientRect().width)
      .toBe(320);
    await expect
      .poll(() => container.querySelector("[data-fleet-canvas]")!.getBoundingClientRect().width)
      .toBeGreaterThan(450);
  } finally {
    if (previousPrefs === null) localStorage.removeItem(FLEET_STORAGE_KEY);
    else localStorage.setItem(FLEET_STORAGE_KEY, previousPrefs);
  }
});

it("opens a thread card from the keyboard and restores its focus when closing details", async () => {
  const previousPrefs = localStorage.getItem(FLEET_STORAGE_KEY);
  localStorage.removeItem(FLEET_STORAGE_KEY);
  try {
    await page.viewport(800, 720);
    const container = document.createElement("div");
    container.style.cssText = "height:720px;display:flex;flex-direction:column;width:100%";
    await using screen = await render(<FleetPage />, { container });
    await screen.getByRole("button", { name: "Fit to canvas (F)" }).click();
    const thread = container.querySelector<HTMLElement>("[data-fleet-thread]");
    expect(thread).not.toBeNull();
    thread!.focus();
    expect(document.activeElement).toBe(thread);
    await userEvent.keyboard("{Enter}");
    const close = screen.getByRole("button", { name: "Close inspector" });
    await expect.element(close).toBeVisible();
    await expect.poll(() => document.activeElement === close.element()).toBe(true);
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => document.activeElement === thread).toBe(true);
    await expect.element(close).not.toBeInTheDocument();
    await userEvent.keyboard(" ");
    await expect.poll(() => document.activeElement === close.element()).toBe(true);
    await userEvent.click(close);
    await expect.poll(() => document.activeElement === thread).toBe(true);
    await expect.element(close).not.toBeInTheDocument();
  } finally {
    if (previousPrefs === null) localStorage.removeItem(FLEET_STORAGE_KEY);
    else localStorage.setItem(FLEET_STORAGE_KEY, previousPrefs);
  }
});

it("uses the toolbar's optical glass in the off-canvas shelf and skips it in solid modes", async () => {
  const preferences = readUiStylePreferences();
  const previousPrefs = localStorage.getItem(FLEET_STORAGE_KEY);
  localStorage.removeItem(FLEET_STORAGE_KEY);
  try {
    await page.viewport(620, 620);
    await act(() =>
      updateUiStylePreferences({
        uiStyle: "liquid-glass",
        reducedTransparency: false,
        reducedMotion: false,
      }),
    );
    await using screen = await render(<FleetPage />);
    const toggle = screen.getByRole("button", { name: /Off-canvas threads/ });
    const footer = () => toggle.element().closest("footer")!;
    expect(footer()).toHaveAttribute("data-fleet-thread-shelf", "");
    await expect.poll(() => footer().hasAttribute("data-glass-ready")).toBe(true);
    await toggle.click();
    await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
    await act(() => updateUiStylePreferences({ reducedTransparency: true }));
    await expect.poll(() => footer().hasAttribute("data-glass-host")).toBe(false);
    expect(getComputedStyle(footer()).backdropFilter).toBe("none");
    await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
    await act(() => updateUiStylePreferences({ reducedTransparency: false, reducedMotion: true }));
    await expect.poll(() => footer().hasAttribute("data-glass-host")).toBe(false);
    await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
    await act(() => updateUiStylePreferences({ uiStyle: "flat", reducedMotion: false }));
    expect(footer()).not.toHaveAttribute("data-glass-host");
    await userEvent.keyboard("{Escape}");
    await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
  } finally {
    if (previousPrefs === null) localStorage.removeItem(FLEET_STORAGE_KEY);
    else localStorage.setItem(FLEET_STORAGE_KEY, previousPrefs);
    await act(() => updateUiStylePreferences(preferences));
  }
});
