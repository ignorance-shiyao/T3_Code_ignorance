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

function readPanes(inspector: HTMLElement) {
  const container = inspector.parentElement!;
  const board = inspector.previousElementSibling as HTMLElement;
  return { board, container };
}

const mobileSizes = [
  { height: 844, dark: true },
  { height: 620, dark: false },
];

function isPointerReachable(element: Element) {
  const { left, top, width, height } = element.getBoundingClientRect();
  const hit = element.ownerDocument.elementFromPoint(left + width / 2, top + height / 2);
  return element.contains(hit);
}

it.each(mobileSizes)("keeps both mobile panes usable at 390 × $height", async ({ height, dark }) => {
  using _storage = arrangeStorage();
  const root = document.documentElement;
  const oldStyle = root.getAttribute("data-ui-style");
  const oldReduced = root.getAttribute("data-reduced-transparency");
  const wasDark = root.classList.contains("dark");
  try {
    await page.viewport(390, height);
    root.classList.toggle("dark", dark);
    root.setAttribute("data-ui-style", dark ? "liquid-glass" : "flat");
    root.setAttribute("data-reduced-transparency", "true");
    const router = makeRouter(activeRoute());
    await using screen = await render(<RouterProvider router={router} />, { router: false });
    const inspector = screen.getByRole("complementary", { name: "Task details" });
    await expect.element(inspector.getByRole("heading", { name: "Alpha scope task", exact: true })).toBeVisible();
    await expect.element(inspector).toHaveFocus();
    const detail = inspector.element() as HTMLElement;
    const { board, container } = readPanes(detail);
    expect(board.clientHeight).toBeGreaterThanOrEqual(140);
    expect(detail.clientHeight).toBeGreaterThanOrEqual(140);
    expect(detail.scrollHeight).toBeGreaterThan(detail.clientHeight);
    expect(board.scrollHeight).toBeGreaterThan(board.clientHeight);
    expect(board.getBoundingClientRect().bottom).toBeLessThanOrEqual(detail.getBoundingClientRect().top + 1);
    expect(detail.getBoundingClientRect().bottom).toBeLessThanOrEqual(container.getBoundingClientRect().bottom + 1);

    const detailStart = detail.scrollTop;
    const project = screen.getByRole("button", { name: "Alpha space", exact: true });
    const trigger = project.element() as HTMLButtonElement;
    trigger.scrollIntoView({ block: "center", inline: "nearest" });
    expect(board.scrollTop).toBeGreaterThan(0);
    expect(detail.scrollTop).toBe(detailStart);
    expect(isPointerReachable(trigger)).toBe(true);
    await project.click();
    await expect.poll(() => trigger.getAttribute("aria-expanded")).toBe("true");
    await expect.element(page.getByRole("button", { name: "All projects", exact: true })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => trigger.getAttribute("aria-expanded")).toBe("false");
    await expect.poll(() => document.activeElement === trigger).toBe(true);

    const boardPosition = board.scrollTop;
    detail.scrollTo({ top: detail.scrollHeight, behavior: "auto" });
    await expect.poll(() => detail.scrollTop).toBeGreaterThan(100);
    expect(board.scrollTop).toBe(boardPosition);

    const boardHeightWithDetails = board.clientHeight;
    const close = inspector.getByRole("button", { name: "Close", exact: true });
    (close.element() as HTMLButtonElement).focus();
    await expect.element(close).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(inspector).not.toBeInTheDocument();
    await expect.poll(() => board.clientHeight).toBeGreaterThan(boardHeightWithDetails + 100);
    const table = screen.getByRole("table");
    await expect.element(table.getByText("Alpha scope task", { exact: true })).toBeVisible();
    await expect.element(table.getByText("Remote scope task", { exact: true })).not.toBeInTheDocument();
    expect(localStorage.getItem(boardKey)).toBe(boardFixture);
    expect(startTurn).not.toHaveBeenCalled();
  } finally {
    root.classList.toggle("dark", wasDark);
    if (oldStyle === null) root.removeAttribute("data-ui-style");
    else root.setAttribute("data-ui-style", oldStyle);
    if (oldReduced === null) root.removeAttribute("data-reduced-transparency");
    else root.setAttribute("data-reduced-transparency", oldReduced);
  }
}, 20000);

it("keeps the desktop sidebar beside the task board and restores full width when closed", async () => {
  using _storage = arrangeStorage();
  await page.viewport(1390, 875);
  const router = makeRouter(activeRoute());
  await using screen = await render(<RouterProvider router={router} />, { router: false });
  const inspector = screen.getByRole("complementary", { name: "Task details" });
  await expect.element(inspector).toBeVisible();
  const detail = inspector.element() as HTMLElement;
  const { board, container } = readPanes(detail);
  const detailsRect = detail.getBoundingClientRect();
  const boardRect = board.getBoundingClientRect();
  expect(boardRect.right).toBeLessThanOrEqual(detailsRect.left + 1);
  expect(Math.abs(boardRect.top - detailsRect.top)).toBeLessThanOrEqual(16);
  expect(detailsRect.width).toBeGreaterThanOrEqual(430);
  const close = inspector.getByRole("button", { name: "Close", exact: true });
  await close.click();
  await expect.element(inspector).not.toBeInTheDocument();
  await expect.poll(() => board.clientWidth).toBeGreaterThan(boardRect.width + 300);
  expect(board.getBoundingClientRect().right).toBeCloseTo(container.getBoundingClientRect().right, 0);
  expect(localStorage.getItem(boardKey)).toBe(boardFixture);
  expect(startTurn).not.toHaveBeenCalled();
}, 20000);
