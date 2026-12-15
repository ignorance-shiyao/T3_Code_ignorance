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
          runtime: { status: "idle" },
        })),
      ),
      quietThreadShellsAtom: Atom.make([]),
    } as never,
  };
});

it("focuses the open shelf from the empty-canvas keyboard shortcut", async () => {
  const saved = localStorage.getItem(FLEET_STORAGE_KEY);
  localStorage.removeItem(FLEET_STORAGE_KEY);
  try {
    await page.viewport(620, 620);
    const root = document.createElement("div");
    root.style.cssText = "height:620px;width:100%;display:flex;flex-direction:column";
    await using screen = await render(<FleetPage />, { container: root });
    const shortcut = screen.getByRole("button", { name: /Open shelf/ });
    const toggle = screen.getByRole("button", { name: /Off-canvas threads/ });
    await expect.element(shortcut).toBeVisible();
    (shortcut.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
    await expect.element(toggle).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
    await expect.element(toggle).toHaveFocus();
  } finally {
    if (saved === null) localStorage.removeItem(FLEET_STORAGE_KEY);
    else localStorage.setItem(FLEET_STORAGE_KEY, saved);
  }
});

it("retains a keyboard focus target after pinning the last off-canvas thread", async () => {
  const saved = localStorage.getItem(FLEET_STORAGE_KEY);
  localStorage.removeItem(FLEET_STORAGE_KEY);
  try {
    await page.viewport(620, 620);
    const root = document.createElement("div");
    root.style.cssText = "height:620px;width:100%;display:flex;flex-direction:column";
    await using screen = await render(<FleetPage />, { container: root });
    const toggle = screen.getByRole("button", { name: /Off-canvas threads/ });
    await toggle.click();
    const shelf = root.querySelector("footer")!;
    for (let remaining = 3; remaining >= 1; remaining--) {
      const pins = shelf.querySelectorAll<HTMLButtonElement>("button[aria-label='Pin to canvas']");
      expect(pins.length).toBe(remaining);
      pins[0]!.focus();
      await userEvent.keyboard("{Enter}");
    }
    await expect
      .element(screen.getByText("All active threads are already on the canvas."))
      .toBeVisible();
    await expect.element(toggle).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
  } finally {
    if (saved === null) localStorage.removeItem(FLEET_STORAGE_KEY);
    else localStorage.setItem(FLEET_STORAGE_KEY, saved);
  }
});
