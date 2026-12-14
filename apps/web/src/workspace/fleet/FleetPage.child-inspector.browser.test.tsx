import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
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
        [fixture.projects[0]!, fixture.projects[0]!, fixture.projects[1]!].map((project, i) => ({
          id: "task-" + i,
          environmentId: project.environmentId,
          projectId: project.id,
          title: i === 1 ? "Child fixture task" : project.title + " task",
          updatedAt: new Date().toISOString(),
          archivedAt: null,
          deletedAt: null,
          settledAt: null,
          settledOverride: null,
          snoozedUntil: null,
          hasPendingApprovals: false,
          hasPendingUserInput: false,
          hasActionableProposedPlan: false,
          lineage:
            i === 1
              ? { parentThreadId: "task-0", relationshipToParent: "subagent" }
              : { parentThreadId: null, relationshipToParent: null },
          runtime: { status: "running" },
        })),
      ),
      quietThreadShellsAtom: Atom.make([]),
    } as never,
  };
});

it("moves focus into child thread details and restores the child card when closing", async () => {
  const previousPrefs = localStorage.getItem(FLEET_STORAGE_KEY);
  localStorage.removeItem(FLEET_STORAGE_KEY);
  try {
    await page.viewport(900, 720);
    const container = document.createElement("div");
    container.style.cssText = "height:720px;display:flex;flex-direction:column;width:100%";
    await using screen = await render(<FleetPage />, { container });
    await screen.getByRole("button", { name: "Fit to canvas (F)" }).click();
    const parent = screen.getByRole("group", { name: "Alpha fixture task" });
    (parent.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    const close = screen.getByRole("button", { name: "Close inspector" });
    await expect.element(close).toHaveFocus();
    await userEvent.keyboard("{Tab}");
    const child = screen.getByRole("button", { name: /Child fixture task/ });
    await expect.element(child).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(screen.getByRole("heading", { name: "Child fixture task" })).toBeVisible();
    await expect.element(close).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect.element(screen.getByRole("group", { name: "Child fixture task" })).toHaveFocus();
  } finally {
    if (previousPrefs === null) localStorage.removeItem(FLEET_STORAGE_KEY);
    else localStorage.setItem(FLEET_STORAGE_KEY, previousPrefs);
  }
});

it("offers the actual parent task while inspecting a visible child", async () => {
  const previousPrefs = localStorage.getItem(FLEET_STORAGE_KEY);
  localStorage.removeItem(FLEET_STORAGE_KEY);
  try {
    await page.viewport(900, 720);
    const container = document.createElement("div");
    container.style.cssText = "height:720px;display:flex;flex-direction:column;width:100%";
    await using screen = await render(<FleetPage />, { container });
    await screen.getByRole("button", { name: "Fit to canvas (F)" }).click();
    const child = screen.getByRole("group", { name: "Child fixture task" });
    (child.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    const close = screen.getByRole("button", { name: "Close inspector" });
    await expect.element(close).toHaveFocus();
    const parent = screen.getByRole("button", { name: "Alpha fixture task", exact: true });
    await expect.element(parent).toBeVisible();
    await userEvent.keyboard("{Tab}");
    await expect.element(parent).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(screen.getByRole("heading", { name: "Alpha fixture task" })).toBeVisible();
    await expect.element(close).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect.element(screen.getByRole("group", { name: "Alpha fixture task" })).toHaveFocus();
  } finally {
    if (previousPrefs === null) localStorage.removeItem(FLEET_STORAGE_KEY);
    else localStorage.setItem(FLEET_STORAGE_KEY, previousPrefs);
  }
});

it("keeps the parent navigation visible in a short and narrow inspector", async () => {
  const saved = localStorage.getItem(FLEET_STORAGE_KEY);
  localStorage.removeItem(FLEET_STORAGE_KEY);
  try {
    await page.viewport(390, 620);
    const container = document.createElement("div");
    container.style.cssText = "height:620px;display:flex;flex-direction:column;width:100%";
    await using screen = await render(<FleetPage />, { container });
    await screen.getByRole("button", { name: "Fit to canvas (F)" }).click();
    (screen.getByRole("group", { name: "Child fixture task" }).element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    const close = screen.getByRole("button", { name: "Close inspector" });
    await expect.element(close).toHaveFocus();
    const link = screen.getByRole("button", { name: "Alpha fixture task", exact: true }).element();
    const body = link.closest("[data-fleet-parent-nav]") ?? link.closest(".overflow-y-auto")!;
    const panel = link.closest("[data-fleet-thread-inspector]")!;
    const canvas = container.querySelector("[data-fleet-canvas]")!;
    const inside = link.getBoundingClientRect(),
      clip = body.getBoundingClientRect();
    expect(inside.top).toBeGreaterThanOrEqual(clip.top - 1);
    expect(inside.bottom).toBeLessThanOrEqual(clip.bottom + 1);
    const actions = screen
      .getByRole("complementary")
      .getByRole("button", { name: "Open thread", exact: true })
      .element()
      .getBoundingClientRect();
    expect(actions.bottom).toBeLessThanOrEqual(panel.getBoundingClientRect().bottom + 1);
    expect(canvas.getBoundingClientRect().height).toBeGreaterThan(80);
    expect(
      panel.getBoundingClientRect().height + canvas.getBoundingClientRect().height,
    ).toBeLessThan(430);
  } finally {
    if (saved === null) localStorage.removeItem(FLEET_STORAGE_KEY);
    else localStorage.setItem(FLEET_STORAGE_KEY, saved);
  }
});

it("keeps the selected thread card inside the narrow canvas after opening its inspector", async () => {
  const saved = localStorage.getItem(FLEET_STORAGE_KEY);
  localStorage.removeItem(FLEET_STORAGE_KEY);
  try {
    await page.viewport(390, 620);
    const container = document.createElement("div");
    container.style.cssText = "height:620px;display:flex;flex-direction:column;width:100%";
    await using screen = await render(<FleetPage />, { container });
    await screen.getByRole("button", { name: "Fit to canvas (F)" }).click();
    const card = screen.getByRole("group", { name: "Child fixture task" });
    const element = card.element() as HTMLElement;
    const canvas = container.querySelector("[data-fleet-canvas]")!;
    const isInside = () => {
      const a = element.getBoundingClientRect(),
        b = canvas.getBoundingClientRect();
      return (
        a.top >= b.top - 1 &&
        a.left >= b.left - 1 &&
        a.bottom <= b.bottom + 1 &&
        a.right <= b.right + 1
      );
    };
    await expect.poll(isInside).toBe(true);
    element.focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(screen.getByRole("button", { name: "Close inspector" })).toHaveFocus();
    await expect.poll(isInside).toBe(true);
  } finally {
    if (saved === null) localStorage.removeItem(FLEET_STORAGE_KEY);
    else localStorage.setItem(FLEET_STORAGE_KEY, saved);
  }
});

it("announces the off-canvas shelf state and returns focus when Escape closes it", async () => {
  const previous = localStorage.getItem(FLEET_STORAGE_KEY);
  localStorage.removeItem(FLEET_STORAGE_KEY);
  try {
    await using screen = await render(<FleetPage />);
    const toggle = screen.getByRole("button", { name: /Off-canvas threads/ });
    (toggle.element() as HTMLElement).focus();
    await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
    const controls = toggle.element().getAttribute("aria-controls");
    const shelf = controls ? document.getElementById(controls) : null;
    expect(shelf?.hidden).toBe(true);
    await userEvent.keyboard("{Enter}");
    await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
    expect(shelf?.hidden).toBe(false);
    await expect.element(toggle).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
    await expect.element(toggle).toHaveFocus();
    expect(shelf?.hidden).toBe(true);
  } finally {
    if (previous === null) localStorage.removeItem(FLEET_STORAGE_KEY);
    else localStorage.setItem(FLEET_STORAGE_KEY, previous);
  }
});
