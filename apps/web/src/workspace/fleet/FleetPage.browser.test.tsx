import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import { readUiStylePreferences, updateUiStylePreferences } from "../uiStyleStore";
import { FleetPage } from "./FleetPage";
import { FLEET_STORAGE_KEY } from "./fleetGraph";

const { envId, projects } = vi.hoisted(() => {
  const envId = "synthetic-fleet";
  return {
    envId,
    projects: Array.from({ length: 8 }, (_, index) => ({
      id: `fixture-${index}`,
      environmentId: envId,
      title: `Project ${String(index + 1).padStart(2, "0")}`,
    })),
  };
});

vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() => projects) as never,
}));

vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironments: (() => ({
    environments: [
      {
        environmentId: envId,
        label: "Demo workstation",
        connection: { phase: "offline" },
        relayManaged: false,
      },
    ],
  })) as never,
}));

vi.mock(import("../../state/threads"), async (original) => {
  const { Atom } = await import("effect/reactivity");
  const now = new Date().toISOString();
  const shell = (id: string, projectId: string, title: string, parentThreadId: string | null) => ({
    environmentId: envId,
    id,
    projectId,
    title,
    updatedAt: now,
    archivedAt: null,
    deletedAt: null,
    settledAt: null,
    settledOverride: null,
    snoozedUntil: null,
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    hasActionableProposedPlan: false,
    lineage: { parentThreadId, relationshipToParent: parentThreadId ? "subagent" : null },
    runtime: { status: "running" },
  });
  return {
    ...(await original()),
    environmentThreadShells: {
      threadShellsAtom: Atom.make([
        ...projects.map((project, index) =>
          shell(`task-${index}`, project.id, `Synthetic task ${index + 1}`, null),
        ),
        shell("cross-project", "fixture-1", "Check retry telemetry", "task-0"),
        shell("local-child", "fixture-0", "Validate queue handoff", "task-0"),
      ]),
      quietThreadShellsAtom: Atom.make([]),
    } as never,
  };
});

function prepareFleet(uiStyle: "flat" | "liquid-glass") {
  const previousStyle = readUiStylePreferences();
  const previousPrefs = localStorage.getItem(FLEET_STORAGE_KEY);
  localStorage.removeItem(FLEET_STORAGE_KEY);
  updateUiStylePreferences({ uiStyle, reducedTransparency: false, reducedMotion: true });
  return {
    [Symbol.dispose]() {
      updateUiStylePreferences(previousStyle);
      if (previousPrefs === null) localStorage.removeItem(FLEET_STORAGE_KEY);
      else localStorage.setItem(FLEET_STORAGE_KEY, previousPrefs);
    },
  };
}

const projectFrames = () =>
  Array.from(document.querySelectorAll<HTMLElement>("[data-fleet-project]"));
const columns = () => new Set(projectFrames().map((frame) => frame.style.left)).size;

it("uses extra wide columns and keeps tasks from other projects visible when a parent collapses", async () => {
  using _restore = prepareFleet("liquid-glass");
  await page.viewport(1700, 900);
  await using screen = await render(
    <div className="flex h-dvh flex-col">
      <FleetPage />
    </div>,
  );
  await expect.poll(columns).toBeGreaterThan(3);
  const one = screen.getByRole("button", { name: "Collapse Project 01" });
  await expect.element(one).toHaveAttribute("aria-expanded", "true");
  await one.click();
  await expect
    .element(screen.getByRole("button", { name: "Expand Project 01" }))
    .toHaveAttribute("aria-expanded", "false");
  expect(document.querySelector('[data-fleet-thread$="::task-0"]')).toBeNull();
  expect(document.querySelector('[data-fleet-thread$="::cross-project"]')).not.toBeNull();
});

it("folds all project cards, resizes to one mobile column and keeps zoom centered", async () => {
  using _restore = prepareFleet("flat");
  await page.viewport(390, 844);
  await using screen = await render(
    <div className="flex h-dvh flex-col">
      <FleetPage />
    </div>,
  );
  await expect.poll(columns).toBe(1);
  await screen.getByRole("button", { name: "Collapse all" }).click();
  expect(document.querySelectorAll("[data-fleet-thread]")).toHaveLength(0);
  expect(projectFrames()).toHaveLength(8);
  expect(
    screen.getByRole("heading", { name: "No live agents running right now" }).query(),
  ).toBeNull();
  await screen.getByRole("button", { name: "Fit to canvas (F)" }).click();
  const canvas = document.querySelector<HTMLElement>("[data-fleet-canvas]")!;
  const layer = document.querySelector<HTMLElement>("[data-fleet-viewport]")!;
  const bounds = canvas.getBoundingClientRect();
  expect(
    projectFrames().every((frame) => {
      const rect = frame.getBoundingClientRect();
      return rect.left >= bounds.left && rect.right <= bounds.right;
    }),
  ).toBe(true);
  const getCenter = () => {
    const matrix = new DOMMatrix(getComputedStyle(layer).transform);
    return { scale: matrix.a, x: (canvas.clientWidth / 2 - matrix.e) / matrix.a };
  };
  const before = getCenter();
  await screen.getByRole("button", { name: "Zoom in" }).click();
  await expect.poll(() => getCenter().scale).toBeGreaterThan(before.scale);
  const after = getCenter();
  expect(after.x).toBeCloseTo(before.x, 2);
  await screen.getByRole("button", { name: "Expand all" }).click();
  await expect.poll(() => document.querySelectorAll("[data-fleet-thread]").length).toBe(10);
});
