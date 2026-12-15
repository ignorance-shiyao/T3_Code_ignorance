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
const alphaKey = `${alphaEnvironment}:${projectId}`;
const alphaTask = "task-alpha";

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
      title: "Sibling space",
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
  return `/agent-board?${new URLSearchParams({ task: alphaTask, project: alphaKey })}`;
}

const cases = [
  { width: 390, height: 844, layout: "list" },
  { width: 390, height: 620, layout: "board" },
  { width: 1390, height: 875, layout: "list" },
] as const;

it.each(cases)("returns keyboard focus to the same task after closing details ($layout, $width × $height)", async ({
  width, height, layout,
}) => {
  using _storage = arrangeStorage();
  localStorage.setItem("t3.agent-board.task-layout.v1", layout);
  await page.viewport(width, height);
  const router = makeRouter(activeRoute());
  await using screen = await render(<RouterProvider router={router} />, { router: false });
  const inspector = screen.getByRole("complementary", { name: "Task details" });
  await expect.element(inspector.getByRole("heading", { name: "Alpha scope task", exact: true })).toBeVisible();
  await expect.element(inspector).toHaveFocus();

  const task = screen.getByRole("button", { name: /Alpha scope task/ });
  const titleButton = task.element();
  const board = inspector.element().previousElementSibling!;
  expect(board.contains(titleButton)).toBe(true);
  const close = inspector.getByRole("button", { name: "Close", exact: true });
  (close.element() as HTMLButtonElement).focus();
  await expect.element(close).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(inspector).not.toBeInTheDocument();
  expect(document.activeElement, `actual focus: ${document.activeElement?.tagName}`).toBe(titleButton);
  expect(titleButton.matches(":focus-visible")).toBe(true);
  // Following focus, nested scroll containers and the pane's new height settle
  // over a frame. Require the complete target, not just activeElement.
  const taskIsInView = () => {
    const visibleBounds = board.getBoundingClientRect();
    const taskBounds = titleButton.getBoundingClientRect();
    return taskBounds.top >= visibleBounds.top - 1 && taskBounds.bottom <= visibleBounds.bottom + 1;
  };
  await expect.poll(taskIsInView, { timeout: 1600 }).toBe(true);
  const { left, right } = titleButton.getBoundingClientRect();
  const boardBounds = board.getBoundingClientRect();
  expect(left).toBeGreaterThanOrEqual(boardBounds.left - 1);
  expect(right).toBeLessThanOrEqual(boardBounds.right + 1);
  if (layout === "board") {
    const beforeWheel = board.scrollTop;
    expect(beforeWheel).toBeGreaterThan(0);
    await task.wheel({ delta: { y: -120 } });
    await expect.poll(() => board.scrollTop).toBeLessThan(beforeWheel);
    expect(board.scrollLeft).toBe(0);
  }
  expect(localStorage.getItem(boardKey)).toBe(boardFixture);
  expect(startTurn).not.toHaveBeenCalled();
}, 20000);

it("falls back to the search field and keeps the query if the selected task was filtered out", async () => {
  using _storage = arrangeStorage();
  await page.viewport(390, 844);
  const router = makeRouter(activeRoute());
  await using screen = await render(<RouterProvider router={router} />, { router: false });
  const inspector = screen.getByRole("complementary", { name: "Task details" });
  await expect.element(inspector.getByRole("heading", { name: "Alpha scope task", exact: true })).toBeVisible();
  const search = screen.getByRole("searchbox", { name: "Search tasks" });
  const searchField = search.element();
  await search.fill("no synthesis matches this row");
  await expect.element(screen.getByRole("button", { name: /Alpha scope task/ })).not.toBeInTheDocument();
  await expect.element(inspector).toBeVisible();

  const close = inspector.getByRole("button", { name: "Close", exact: true });
  (close.element() as HTMLButtonElement).focus();
  await expect.element(close).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(inspector).not.toBeInTheDocument();
  expect(document.activeElement, `actual focus: ${document.activeElement?.tagName}`).toBe(searchField);
  await expect.element(search).toHaveValue("no synthesis matches this row");
  await userEvent.keyboard("!");
  await expect.element(search).toHaveValue("no synthesis matches this row!");
  expect(localStorage.getItem(boardKey)).toBe(boardFixture);
  expect(startTurn).not.toHaveBeenCalled();
}, 20000);
