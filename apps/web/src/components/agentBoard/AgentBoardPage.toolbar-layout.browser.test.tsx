import { EnvironmentId, ProjectId, ProviderInstanceId } from "@t3tools/contracts";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { AsyncResult, Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import { Route as agentBoardFileRoute } from "../../routes/_chat.agent-board";
import { SpacesPage } from "../../workspace/SpacesPage";

const { startTurn } = vi.hoisted(() => ({ startTurn: vi.fn() }));
const alphaEnvironment = EnvironmentId.make("alpha-env");
const otherEnvironment = EnvironmentId.make("other-env");
const projectId = ProjectId.make("shared-project-id");
const siblingProjectId = ProjectId.make("sibling-id");
const instanceId = ProviderInstanceId.make("fixture-provider");
const alphaTask = "task-alpha";
const longProject = "Sibling project with the complete synthetic infrastructure service name ValidationWorkspaceIdentifier0123456789";

vi.mock("../../state/entities", () => ({
  useThreadProjection: () => undefined,
  // Deliberately put a project with the same ID but a different environment first.
  useProjects: () => [
    {
      id: projectId,
      environmentId: otherEnvironment,
      title: "Remote space",
      workspaceRoot: "/fixture-remote",
      defaultModelSelection: { instanceId, model: "fixture" },
    },
    {
      id: projectId,
      environmentId: alphaEnvironment,
      title: "Alpha space",
      workspaceRoot: "/fixture-alpha",
      defaultModelSelection: { instanceId, model: "fixture" },
    },
    {
      id: siblingProjectId,
      environmentId: alphaEnvironment,
      title: longProject,
      workspaceRoot: "/fixture-sibling",
      defaultModelSelection: { instanceId, model: "fixture" },
    },
  ],
}));
vi.mock("../../state/environments", () => ({
  useEnvironments: () => ({ environments: [] }),
  useEnvironmentProviders: () => new Map(),
}));
vi.mock("../../state/threads", () => ({
  environmentThreadShells: {
    threadShellsAtom: Atom.make([]),
    quietThreadShellsAtom: Atom.make([]),
  },
  environmentThreadStateAtom: () => Atom.make(AsyncResult.initial()),
  threadEnvironment: { startTurn: undefined },
}));
vi.mock("../../state/use-orchestration-command", () => ({
  useOrchestrationCommand: () => startTurn,
}));

const boardKey = "t3.agent-board.v1";
const storageKeys = [boardKey, "t3.agent-board.surface-tab.v1", "t3.agent-board.task-layout.v1"];
const boardFixture = JSON.stringify([
  { id: alphaTask, environmentId: alphaEnvironment, projectId, title: "Alpha scope task" },
  { id: "task-remote", environmentId: otherEnvironment, projectId, title: "Remote scope task" },
  { id: "task-sibling", environmentId: alphaEnvironment, projectId: siblingProjectId, title: "Sibling scope task" },
].map((task) => ({
  ...task, goal: "Verify project context", acceptance: "Do not run or save", decision: "open", attempts: [],
})));

function arrangeStorage() {
  const previous = storageKeys.map((key) => localStorage.getItem(key));
  localStorage.setItem(boardKey, boardFixture);
  localStorage.setItem(storageKeys[1]!, "topology");
  localStorage.setItem(storageKeys[2]!, "list");
  startTurn.mockClear();
  return {
    [Symbol.dispose]() {
      storageKeys.forEach((key, index) => {
        const value = previous[index];
        if (value == null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      });
    },
  };
}

function makeRouter(entry: string) {
  const root = createRootRoute({ component: Outlet });
  const shell = createRoute({ getParentRoute: () => root, id: "_chat", component: Outlet });
  const spaces = createRoute({ getParentRoute: () => shell, path: "/spaces", component: SpacesPage });
  const { validateSearch, component } = agentBoardFileRoute.options;
  if (!validateSearch || !component) throw new Error("Agent Board route must expose its validator and component");
  const board = createRoute({ getParentRoute: () => shell, path: "/agent-board", validateSearch, component });
  return createRouter({
    routeTree: root.addChildren([shell.addChildren([spaces, board])]),
    history: createMemoryHistory({ initialEntries: [entry] }),
    disableGlobalCatchBoundary: true,
  });
}


function activeRoute() {
  const query = new URLSearchParams({
    task: alphaTask,
    project: `${alphaEnvironment}:${projectId}`,
  });
  return `/agent-board?${query}`;
}

function bounds(controls: ReadonlyArray<{ element(): Element }>) {
  return controls.map((control) => control.element().getBoundingClientRect());
}

function assertNoOverlap(rects: ReadonlyArray<DOMRect>) {
  for (let i = 0; i < rects.length; i++) {
    for (const other of rects.slice(i + 1)) {
      const a = rects[i]!;
      const overlapX = Math.min(a.right, other.right) - Math.max(a.left, other.left);
      const overlapY = Math.min(a.bottom, other.bottom) - Math.max(a.top, other.top);
      expect(overlapX <= 1 || overlapY <= 1).toBe(true);
    }
  }
}

it.each([1390, 390])("uses the available board toolbar space at %i px with task details open", async (width) => {
  using _storage = arrangeStorage();
  const router = makeRouter(activeRoute());
  await page.viewport(width, 875);
  await using screen = await render(<RouterProvider router={router} />, { router: false });
  const inspector = screen.getByRole("complementary", { name: "Task details" });
  await expect.element(inspector.getByRole("heading", { name: "Alpha scope task" })).toBeVisible();
  const search = screen.getByRole("searchbox", { name: "Search tasks" });
  const project = screen.getByRole("button", { name: "Alpha space", exact: true });
  const priority = screen.getByRole("button", { name: "All priorities", exact: true });
  const order = screen.getByRole("button", { name: "Manual order", exact: true });
  const clear = screen.getByRole("button", { name: "Clear filters", exact: true });
  const list = screen.getByRole("button", { name: "List view", exact: true });
  const board = screen.getByRole("button", { name: "Board view", exact: true });
  const controls = [search, project, priority, order, clear, list, board];
  for (const control of controls) await expect.element(control).toBeVisible();
  await document.fonts.ready;
  const toolbar = search.element().closest("[data-workspace-filters]")!.getBoundingClientRect();
  const rects = bounds(controls);
  if (width === 1390) {
    const centers = rects.map((rect) => rect.top + rect.height / 2);
    expect(Math.max(...centers) - Math.min(...centers)).toBeLessThanOrEqual(8);
  } else {
    expect(rects[6]!.top).toBeGreaterThan(rects[0]!.top + rects[0]!.height);
  }
  expect(rects[0]!.width).toBeGreaterThanOrEqual(175);
  expect(rects[1]!.width).toBeGreaterThanOrEqual(143);
  for (const rect of rects) {
    expect(rect.left).toBeGreaterThanOrEqual(toolbar.left - 1);
    expect(rect.right).toBeLessThanOrEqual(toolbar.right + 1);
  }
  assertNoOverlap(rects);

  (search.element() as HTMLInputElement).focus();
  for (const control of controls.slice(1)) {
    await userEvent.tab();
    await expect.element(control).toHaveFocus();
  }
  await expect.element(list).toHaveAttribute("aria-pressed", "true");
  await userEvent.keyboard("{Enter}");
  await expect.element(board).toHaveAttribute("aria-pressed", "true");
  await expect.element(board).toHaveFocus();
  await expect.element(screen.getByRole("table")).not.toBeInTheDocument();
  await userEvent.tab({ shift: true });
  await expect.element(list).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(screen.getByRole("table")).toBeVisible();

  const projectTrigger = project.element() as HTMLButtonElement;
  projectTrigger.focus();
  await expect.element(project).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => projectTrigger.getAttribute("aria-expanded")).toBe("true");
  const longOption = page.getByRole("button", { name: longProject, exact: true });
  await expect.element(longOption).toBeVisible();
  const label = longOption.element().querySelector("span > span")!;
  expect(label.textContent).toBe(longProject);
  expect(getComputedStyle(label).whiteSpace).toBe("normal");
  expect(getComputedStyle(label).overflowWrap).toBe("anywhere");
  expect(label.scrollWidth).toBeLessThanOrEqual(label.clientWidth + 1);
  (longOption.element() as HTMLButtonElement).focus();
  await expect.element(longOption).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(screen.getByRole("button", { name: longProject, exact: true })).toBeVisible();
  await expect.element(screen.getByRole("table").getByText("Sibling scope task", { exact: true })).toBeVisible();
  assertNoOverlap(bounds([search, priority, order, clear, list, board]));
  expect(localStorage.getItem(boardKey)).toBe(boardFixture);
  expect(startTurn).not.toHaveBeenCalled();
}, 25000);
