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
