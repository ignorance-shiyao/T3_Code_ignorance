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
const title = "Alpha scope task";
const unscheduled = "No schedule fixture";
const owner = "合肥园区核心数据中心项目生产运维任务示例超长名称";
const scheduled = "2027-01-12T09:30";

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
      title: owner,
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
  { id: alphaTask, environmentId: alphaEnvironment, projectId, title, scheduledAt: scheduled, decision: "open" },
  { id: "task-no-schedule", environmentId: alphaEnvironment, projectId, title: unscheduled, decision: "done" },
  { id: "task-remote", environmentId: otherEnvironment, projectId, title: "Remote scope task" },
  { id: "task-sibling", environmentId: alphaEnvironment, projectId: siblingProjectId, title: "Sibling scope task" },
].map((task) => ({
  goal: "Verify project context", acceptance: "Do not run or save", decision: "open", attempts: [], ...task,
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
  return `/agent-board?${new URLSearchParams({ project: alphaKey })}`;
}


function shownCells(element: Element, selector: string) {
  return [...element.querySelectorAll<HTMLElement>(selector)].filter(
    (cell) => cell.getClientRects().length > 0,
  );
}

function columnLabels(table: Element) {
  return shownCells(table, "th").map((cell) => cell.textContent?.trim());
}

it.each([320, 390])("fits the project and task context under a readable title at %i px", async (width) => {
  using _storage = arrangeStorage();
  await page.viewport(width, 870);
  const router = makeRouter(activeRoute());
  await using screen = await render(<RouterProvider router={router} />, { router: false });
  const tableLocator = screen.getByRole("table");
  await expect.element(tableLocator).toBeVisible();
  const table = tableLocator.element();
  const task = tableLocator.getByRole("button", { name: title, exact: true });
  await expect.element(task).toBeVisible();
  await document.fonts.ready;
  const taskButton = task.element() as HTMLButtonElement;
  expect(taskButton.getBoundingClientRect().width).toBeGreaterThanOrEqual(width === 320 ? 82 : 140);
  expect(columnLabels(table)).toEqual(["Priority", "Title", "Status"]);
  const tableFrame = table.parentElement!;
  expect(tableFrame.scrollWidth).toBeLessThanOrEqual(tableFrame.clientWidth + 1);

  const planned = shownCells(taskButton.closest("tr")!, "td");
  expect(planned).toHaveLength(3);
  const project = planned[1]!.querySelector("dd")!;
  expect(project.textContent).toBe(owner);
  expect(project.scrollWidth).toBeLessThanOrEqual(project.clientWidth + 1);
  expect(getComputedStyle(project).overflowWrap).toBe("anywhere");
  const planStatus = planned[2]!;
  expect([...planStatus.querySelectorAll("dt")].map((node) => node.textContent)).toEqual([
    "Progress", "Scheduled",
  ]);
  expect([...planStatus.querySelectorAll("dd")].map((node) => node.textContent?.trim())).toEqual([
    "0%", "2027-01-12 09:30",
  ]);
  const noSchedule = tableLocator.getByRole("button", { name: unscheduled, exact: true }).element();
  const noScheduleStatus = shownCells(noSchedule.closest("tr")!, "td")[2]!;
  expect([...noScheduleStatus.querySelectorAll("dd")].map((node) => node.textContent)).toEqual([
    "100%", "-",
  ]);
  expect(tableLocator.getByRole("button", { name: title, exact: true }).elements()).toHaveLength(1);

  taskButton.focus();
  await userEvent.keyboard("{Enter}");
  const inspector = screen.getByRole("complementary", { name: "Task details" });
  await expect.element(inspector.getByRole("heading", { name: title, exact: true })).toBeVisible();
  const close = inspector.getByRole("button", { name: "Close", exact: true });
  (close.element() as HTMLButtonElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(inspector).not.toBeInTheDocument();
  await expect.element(task).toHaveFocus();

  const search = screen.getByRole("searchbox", { name: "Search tasks" });
  await search.fill("nothing matching fixture");
  await expect.element(tableLocator.getByRole("cell", { name: "No tasks", exact: true })).toBeVisible();
  const empty = shownCells(table, "tbody td");
  expect(empty).toHaveLength(1);
  expect(empty[0]?.getAttribute("colspan")).toBe("3");
  expect(tableFrame.scrollWidth).toBeLessThanOrEqual(tableFrame.clientWidth + 1);
  expect(localStorage.getItem(boardKey)).toBe(boardFixture);
  expect(startTurn).not.toHaveBeenCalled();
}, 20000);

it("preserves the desktop six-column list, date values and empty row", async () => {
  using _storage = arrangeStorage();
  await page.viewport(1390, 875);
  const router = makeRouter(activeRoute());
  await using screen = await render(<RouterProvider router={router} />, { router: false });
  const tableLocator = screen.getByRole("table");
  await expect.element(tableLocator).toBeVisible();
  const table = tableLocator.element();
  expect(columnLabels(table)).toEqual(["Priority", "Title", "Project", "Status", "Progress", "Scheduled"]);
  const task = tableLocator.getByRole("button", { name: title, exact: true }).element();
  const planned = shownCells(task.closest("tr")!, "td");
  expect(planned).toHaveLength(6);
  expect(planned[2]?.textContent?.trim()).toBe(owner);
  expect(planned[4]?.textContent?.trim()).toBe("0%");
  expect(planned[5]?.textContent?.trim()).toBe(scheduled);
  await screen.getByRole("searchbox", { name: "Search tasks" }).fill("nothing matching fixture");
  const empty = shownCells(table, "tbody td");
  expect(empty).toHaveLength(1);
  expect(empty[0]?.getAttribute("colspan")).toBe("6");
  expect(localStorage.getItem(boardKey)).toBe(boardFixture);
  expect(startTurn).not.toHaveBeenCalled();
}, 20000);
