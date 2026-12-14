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
