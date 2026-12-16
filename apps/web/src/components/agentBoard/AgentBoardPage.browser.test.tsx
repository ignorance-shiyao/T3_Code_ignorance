import { EnvironmentId, ProjectId, ProviderInstanceId } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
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
import { act, render } from "../../../test/render";
import { AgentBoardPage } from "./AgentBoardPage";
import { boardSnapshot, parseBoard, updateBoard } from "./boardState";
import { Route as agentBoardFileRoute } from "../../routes/_chat.agent-board";
import { SpacesPage } from "../../workspace/SpacesPage";

const { startTurn } = vi.hoisted(() => ({ startTurn: vi.fn() }));
const environmentId = EnvironmentId.make("board-environment");
const projectId = ProjectId.make("board-project");
const instanceId = ProviderInstanceId.make("board-provider");

vi.mock("../../state/entities", () => ({
  useThreadProjection: () => undefined,
  useProjects: () => [
    {
      id: projectId,
      environmentId,
      title: "Board fixture",
      workspaceRoot: "/board-fixture",
      defaultModelSelection: { instanceId, model: "fixture" },
    },
  ],
}));
vi.mock("../../state/environments", () => ({
  useEnvironments: () => ({ environments: [] }),
  useEnvironmentProviders: () =>
    new Map([
      [
        environmentId,
        [
          {
            instanceId,
            driver: "fixture",
            enabled: true,
            installed: true,
            status: "ready",
            auth: { status: "authenticated" },
            models: [{ slug: "fixture", name: "Fixture model" }],
          },
        ],
      ],
    ]),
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

it("restores a task after remount and retries an unconfirmed launch with the same identities", async () => {
  const key = "t3.agent-board.v1";
  localStorage.removeItem(key);
  startTurn
    .mockReset()
    .mockResolvedValueOnce(AsyncResult.failure(Cause.fail(new Error("Connection lost"))))
    .mockResolvedValueOnce(AsyncResult.failure(Cause.fail(new Error("Still disconnected"))));
  try {
    await page.viewport(1280, 800);
    {
      await using screen = await render(<AgentBoardPage />);
      await screen.getByText("New task", { exact: true }).click();
      const form = page.getByRole("dialog", { name: "New task" });
      await expect.element(form.getByRole("button", { name: "Board fixture" })).toBeVisible();
      await form.getByRole("textbox", { name: /^Title/ }).fill("Verify the board");
      await form.getByRole("textbox", { name: /^Goal/ }).fill("Run a fixture");
      await form.getByRole("textbox", { name: "Acceptance criteria" }).fill("Evidence is attached");
      const autoStart = form.getByRole("checkbox", { name: "Start orchestration immediately" });
      await autoStart.click();
      await expect.element(autoStart).not.toBeChecked();
      await form.getByRole("button", { name: "Save task" }).click();
      await screen.getByRole("button", { name: "Dispatch task" }).click();
      await expect.element(screen.getByRole("alert")).toHaveTextContent("Connection lost");
      expect(parseBoard(boardSnapshot())[0]?.attempts).toHaveLength(1);
    }
    {
      await using screen = await render(<AgentBoardPage />);
      await page.viewport(390, 844);
      await screen.getByRole("combobox", { name: "Task status" }).selectOptions("blocked");
      await screen.getByRole("button", { name: /Verify the board/ }).click();
      await screen.getByRole("button", { name: "Retry dispatch" }).click();
      await expect.element(screen.getByRole("alert")).toHaveTextContent("Still disconnected");
      expect(startTurn).toHaveBeenCalledTimes(2);
      expect(startTurn.mock.calls[1]).toEqual(startTurn.mock.calls[0]);
      expect(parseBoard(boardSnapshot())[0]?.attempts).toHaveLength(1);
    }
  } finally {
    localStorage.removeItem(key);
  }
});

it("navigates the Board and Topology tabs with the keyboard", async () => {
  const key = "t3.agent-board.surface-tab.v1";
  const previous = localStorage.getItem(key);
  using _savedTab = {
    [Symbol.dispose]() {
      if (previous === null) localStorage.removeItem(key);
      else localStorage.setItem(key, previous);
    },
  };
  localStorage.setItem(key, "board");
  await using screen = await render(<AgentBoardPage />);
  const tabs = screen.getByRole("tablist", { name: "Orchestration view" });
  const board = tabs.getByRole("tab", { name: "Board", exact: true });
  const topology = tabs.getByRole("tab", { name: "Topology", exact: true });
  await board.click();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(topology).toHaveFocus();
  await expect.element(topology).toHaveAttribute("aria-selected", "true");
  await expect.element(board).toHaveAttribute("tabindex", "-1");
  await expect.element(screen.getByRole("tabpanel", { name: "Topology" })).toBeVisible();
  await userEvent.keyboard("{ArrowLeft}");
  await expect.element(board).toHaveFocus();
  await expect.element(board).toHaveAttribute("aria-selected", "true");
  await expect.element(screen.getByRole("tabpanel", { name: "Board" })).toBeVisible();
});

it("keeps the task draft open during an IME Escape without starting a task", async () => {
  const key = "t3.agent-board.surface-tab.v1";
  const previous = localStorage.getItem(key);
  using _savedTab = {
    [Symbol.dispose]() {
      if (previous === null) localStorage.removeItem(key);
      else localStorage.setItem(key, previous);
    },
  };
  localStorage.setItem(key, "board");
  startTurn.mockClear();
  await page.viewport(390, 844);
  await using screen = await render(<AgentBoardPage />);
  await screen.getByText("New task", { exact: true }).click();
  const form = page.getByRole("dialog", { name: "New task" });
  const title = form.getByRole("textbox", { name: /^Title/ });
  await title.fill("合成任务");
  await expect.element(title).toHaveFocus();
  await act(() => {
    title
      .element()
      .dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", isComposing: true, bubbles: true }),
      );
  });
  expect(document.querySelector("[data-board-dialog]")).not.toBeNull();
  await expect.element(title).toHaveValue("合成任务");
  await expect.element(title).toHaveFocus();
  await act(() => {
    const legacy = new KeyboardEvent("keydown", { key: "Escape", bubbles: true });
    Object.defineProperty(legacy, "keyCode", { value: 229 });
    title.element().dispatchEvent(legacy);
  });
  expect(document.querySelector("[data-board-dialog]")).not.toBeNull();
  await expect.element(title).toHaveValue("合成任务");
  await userEvent.keyboard("{Escape}");
  await expect.element(form).not.toBeInTheDocument();
  expect(startTurn).not.toHaveBeenCalled();
});

it("returns focus to the exact New task opener on Escape or Cancel", async () => {
  const key = "t3.agent-board.surface-tab.v1";
  const previous = localStorage.getItem(key);
  using _savedTab = {
    [Symbol.dispose]() {
      if (previous === null) localStorage.removeItem(key);
      else localStorage.setItem(key, previous);
    },
  };
  localStorage.setItem(key, "board");
  startTurn.mockClear();
  await page.viewport(390, 844);
  await using screen = await render(<AgentBoardPage />);
  const dialog = page.getByRole("dialog", { name: "New task" });
  const triggers = screen.getByRole("button", { name: "New task", exact: true });
  const primary = triggers.filter({ hasText: "New task" });
  await primary.click();
  const title = dialog.getByRole("textbox", { name: /^Title/ });
  await title.fill("Synthetic keyboard draft");
  await expect.element(title).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(primary).toHaveFocus();

  const column = triggers.filter({ hasNotText: "New task" });
  await column.click();
  await title.fill("Synthetic column draft");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect.element(dialog).not.toBeInTheDocument();
  await expect.element(column).toHaveFocus();
  expect(startTurn).not.toHaveBeenCalled();
});

it("opens a task through a keyboard-operable title in list view without dispatching it", async () => {
  const key = "t3.agent-board.v1";
  localStorage.removeItem(key);
  startTurn.mockClear();
  try {
    await page.viewport(1280, 800);
    await using screen = await render(<AgentBoardPage />);
    const board = screen.getByRole("tab", { name: "Board", exact: true });
    await board.click();
    for (const title of ["Alpha sample task", "Beta sample task"]) {
      await screen.getByText("New task", { exact: true }).click();
      const form = page.getByRole("dialog", { name: "New task" });
      await form.getByRole("textbox", { name: /^Title/ }).fill(title);
      await form.getByRole("textbox", { name: /^Goal/ }).fill("Check the local fixture");
      const auto = form.getByRole("checkbox", { name: "Start orchestration immediately" });
      if (
        (auto.element() as HTMLInputElement).checked ||
        auto.element().getAttribute("aria-checked") === "true"
      )
        await auto.click();
      await expect.element(auto).not.toBeChecked();
      await form.getByRole("button", { name: "Save task" }).click();
    }
    await screen.getByRole("button", { name: "List view", exact: true }).click();
    const table = screen.getByRole("table");
    const alpha = table.getByRole("button", { name: "Alpha sample task", exact: true });
    await expect.element(alpha, { timeout: 2_000 }).toBeVisible();
    const previousCell = alpha
      .element()
      .closest("tr")
      ?.previousElementSibling?.querySelector("button");
    const beforeAlpha =
      previousCell ?? screen.getByRole("button", { name: "Board view", exact: true }).element();
    (beforeAlpha as HTMLElement).focus();
    await userEvent.tab();
    await expect.element(alpha).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    const details = screen.getByLabelText("Task details");
    await expect
      .element(details.getByRole("heading", { name: "Alpha sample task", exact: true }))
      .toBeVisible();
    await expect.element(alpha).toHaveAttribute("aria-current", "true");
    await expect.element(alpha).toHaveFocus();
    const beta = table.getByRole("button", { name: "Beta sample task", exact: true });
    (beta.element() as HTMLElement).focus();
    await userEvent.keyboard("{Space}");
    await expect
      .element(details.getByRole("heading", { name: "Beta sample task", exact: true }))
      .toBeVisible();
    await expect.element(beta).toHaveAttribute("aria-current", "true");
    await table
      .getByRole("row", { name: /Alpha sample task/ })
      .getByRole("cell", { name: "Board fixture", exact: true })
      .click();
    await expect
      .element(details.getByRole("heading", { name: "Alpha sample task", exact: true }))
      .toBeVisible();
    expect(startTurn).not.toHaveBeenCalled();
  } finally {
    localStorage.removeItem(key);
  }
});

it("clears only the task search by keyboard and returns focus without resetting filters", async () => {
  const key = "t3.agent-board.surface-tab.v1";
  const previous = localStorage.getItem(key);
  using _savedTab = {
    [Symbol.dispose]() {
      if (previous === null) localStorage.removeItem(key);
      else localStorage.setItem(key, previous);
    },
  };
  localStorage.setItem(key, "board");
  await page.viewport(390, 844);
  await using screen = await render(<AgentBoardPage />);
  await screen.getByRole("button", { name: "All projects", exact: true }).click();
  await page.getByRole("button", { name: "Board fixture", exact: true }).click();
  await screen.getByRole("button", { name: "All priorities", exact: true }).click();
  await page.getByRole("button", { name: /^P0/ }).click();
  await screen.getByRole("button", { name: "Manual order", exact: true }).click();
  await page.getByRole("button", { name: "Sort by schedule", exact: true }).click();

  const input = screen.getByRole("searchbox", { name: "Search tasks" });
  await input.fill("synthetic query");
  await userEvent.tab();
  const clear = screen.getByRole("button", { name: "Clear search", exact: true });
  await expect.element(clear).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(input).toHaveValue("");
  await expect.element(input).toHaveFocus();
  await expect
    .element(screen.getByRole("button", { name: "Board fixture", exact: true }))
    .toBeVisible();
  await expect.element(screen.getByRole("button", { name: /^P0/ })).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: "Sort by schedule", exact: true }))
    .toBeVisible();
});

it("opens only the requested local task in board details without dispatching anything", async () => {
  const boardStorage = "t3.agent-board.v1";
  const surfaceStorage = "t3.agent-board.surface-tab.v1";
  const fixture = JSON.stringify(
    ["one", "two"].map((id) => ({
      id,
      environmentId,
      projectId,
      title: `Deep link fixture ${id}`,
      goal: "Inspect the linked task",
      acceptance: "Do not start work",
      decision: "open",
      attempts: [],
    })),
  );
  const previousBoard = localStorage.getItem(boardStorage),
    previousSurface = localStorage.getItem(surfaceStorage);
  try {
    localStorage.setItem(boardStorage, fixture);
    localStorage.setItem(surfaceStorage, "topology");
    startTurn.mockClear();
    await page.viewport(390, 844);
    await using screen = await render(<AgentBoardPage initialTaskId="two" />);
    const detail = screen.getByRole("complementary", { name: "Task details" });
    await expect
      .element(detail.getByRole("heading", { name: "Deep link fixture two", exact: true }))
      .toBeVisible();
    await expect
      .element(detail.getByRole("heading", { name: "Deep link fixture one", exact: true }))
      .not.toBeInTheDocument();
    expect(startTurn).not.toHaveBeenCalled();
    expect(localStorage.getItem(surfaceStorage)).toBe("topology");
    expect(localStorage.getItem(boardStorage)).toBe(fixture);
  } finally {
    for (const [key, prior] of [
      [boardStorage, previousBoard],
      [surfaceStorage, previousSurface],
    ] as const) {
      if (prior === null) localStorage.removeItem(key);
      else localStorage.setItem(key, prior);
    }
  }
});

it("navigates from the project task card to the validated board route and exact details", async () => {
  const storageKey = "t3.agent-board.v1";
  const prior = localStorage.getItem(storageKey);
  const data = JSON.stringify([
    {
      id: "linked-fixture",
      environmentId,
      projectId,
      title: "Linked route fixture",
      goal: "Validate the actual link",
      acceptance: "No command dispatch",
      decision: "open",
      attempts: [],
    },
  ]);
  try {
    localStorage.setItem(storageKey, data);
    startTurn.mockClear();
    const root = createRootRoute({ component: Outlet });
    const shell = createRoute({ getParentRoute: () => root, id: "_chat", component: Outlet });
    const spaces = createRoute({
      getParentRoute: () => shell,
      path: "/spaces",
      component: SpacesPage,
    });
    const { validateSearch, component } = agentBoardFileRoute.options;
    if (!validateSearch || !component)
      throw new Error("The task board route must expose a search validator and page");
    const board = createRoute({
      getParentRoute: () => shell,
      path: "/agent-board",
      validateSearch,
      component,
    });
    const router = createRouter({
      routeTree: root.addChildren([shell.addChildren([spaces, board])]),
      history: createMemoryHistory({ initialEntries: ["/spaces"] }),
      disableGlobalCatchBoundary: true,
    });
    await page.viewport(840, 760);
    await using screen = await render(<RouterProvider router={router} />, { router: false });
    const card = screen.getByRole("link", { name: /Linked route fixture/ });
    (card.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(() => router.state.location.pathname).toBe("/agent-board");
    await expect.element(screen.getByPlaceholder("Search tasks...")).toBeVisible();
    const inspector = screen.getByRole("complementary", { name: "Task details" });
    await expect
      .element(inspector.getByRole("heading", { name: "Linked route fixture", exact: true }))
      .toBeVisible();
    await expect.element(inspector).toHaveFocus();
    await userEvent.keyboard("{Tab}");
    expect(inspector.element().contains(document.activeElement)).toBe(true);
    expect(startTurn).not.toHaveBeenCalled();
    expect(localStorage.getItem(storageKey)).toBe(data);
  } finally {
    if (prior === null) localStorage.removeItem(storageKey);
    else localStorage.setItem(storageKey, prior);
  }
});

it("opens the actual Board route scoped to the current Space project", async () => {
  const boardKey = "t3.agent-board.v1",
    surfaceKey = "t3.agent-board.surface-tab.v1";
  const previous = localStorage.getItem(boardKey),
    beforeSurface = localStorage.getItem(surfaceKey);
  const fixture = JSON.stringify([
    {
      id: "project-link",
      environmentId,
      projectId,
      title: "Scoped project task",
      goal: "Review",
      acceptance: "No dispatch",
      decision: "open",
      attempts: [],
    },
    {
      id: "unrelated-link",
      environmentId,
      projectId: ProjectId.make("other-project"),
      title: "Unrelated project task",
      goal: "Review",
      acceptance: "No dispatch",
      decision: "open",
      attempts: [],
    },
  ]);
  try {
    localStorage.setItem(boardKey, fixture);
    localStorage.setItem(surfaceKey, "topology");
    startTurn.mockClear();
    const root = createRootRoute({ component: Outlet });
    const shell = createRoute({ getParentRoute: () => root, id: "_chat", component: Outlet });
    const spaces = createRoute({
      getParentRoute: () => shell,
      path: "/spaces",
      component: SpacesPage,
    });
    const { validateSearch, component } = agentBoardFileRoute.options;
    if (!validateSearch || !component) throw new Error("Missing Board route");
    const board = createRoute({
      getParentRoute: () => shell,
      path: "/agent-board",
      validateSearch,
      component,
    });
    const router = createRouter({
      routeTree: root.addChildren([shell.addChildren([spaces, board])]),
      history: createMemoryHistory({ initialEntries: ["/spaces"] }),
      disableGlobalCatchBoundary: true,
    });
    await page.viewport(960, 820);
    await using screen = await render(<RouterProvider router={router} />, { router: false });
    await screen.getByRole("link", { name: "Open board", exact: true }).click();
    await expect.poll(() => router.state.location.pathname).toBe("/agent-board");
    await expect.element(screen.getByPlaceholder("Search tasks...")).toBeVisible();
    await expect.element(screen.getByText("Scoped project task", { exact: true })).toBeVisible();
    await expect
      .element(screen.getByText("Unrelated project task", { exact: true }))
      .not.toBeInTheDocument();
    expect(localStorage.getItem(surfaceKey)).toBe("topology");
    expect(localStorage.getItem(boardKey)).toBe(fixture);
    expect(startTurn).not.toHaveBeenCalled();
  } finally {
    for (const [key, value] of [
      [boardKey, previous],
      [surfaceKey, beforeSurface],
    ] as const) {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    }
  }
});

it("keeps keyboard focus on task search when Clear filters disappears", async () => {
  const key = "t3.agent-board.surface-tab.v1";
  const before = localStorage.getItem(key);
  try {
    localStorage.setItem(key, "board");
    await page.viewport(1160, 800);
    await using screen = await render(<AgentBoardPage />);
    const search = screen.getByRole("searchbox", { name: "Search tasks" });
    await search.fill("example query no task");
    const clear = screen.getByRole("button", { name: "Clear filters" });
    await expect.element(clear).toBeVisible();
    (clear.element() as HTMLElement).focus();
    await expect.element(clear).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(search).toHaveValue("");
    await expect.element(clear).not.toBeInTheDocument();
    await expect.element(search).toHaveFocus();
    await userEvent.keyboard("retained");
    await expect.element(search).toHaveValue("retained");
  } finally {
    if (before === null) localStorage.removeItem(key);
    else localStorage.setItem(key, before);
  }
});

it("keeps the task layout across project changes and announces which layout is active", async () => {
  const layoutKey = "t3.agent-board.task-layout.v1",
    surfaceKey = "t3.agent-board.surface-tab.v1";
  const oldLayout = localStorage.getItem(layoutKey),
    oldSurface = localStorage.getItem(surfaceKey);
  try {
    localStorage.removeItem(layoutKey);
    localStorage.setItem(surfaceKey, "board");
    await page.viewport(1210, 800);
    {
      await using screen = await render(<AgentBoardPage />);
      const list = screen.getByRole("button", { name: "List view" });
      await expect.element(screen.getByRole("button", { name: "Board view" })).toBeVisible();
      await list.click();
      await expect.element(screen.getByRole("table")).toBeVisible();
    }
    {
      await using screen = await render(
        <AgentBoardPage initialProjectKey={`${environmentId}:${projectId}`} />,
      );
      await expect.element(screen.getByRole("table")).toBeVisible();
      await expect
        .element(screen.getByRole("button", { name: "List view" }))
        .toHaveAttribute("aria-pressed", "true");
      await expect
        .element(screen.getByRole("button", { name: "Board view" }))
        .toHaveAttribute("aria-pressed", "false");
      await screen.getByRole("button", { name: "Board view" }).click();
      await expect
        .element(screen.getByRole("button", { name: "Board view" }))
        .toHaveAttribute("aria-pressed", "true");
      await expect.element(screen.getByRole("table")).not.toBeInTheDocument();
      expect(localStorage.getItem(layoutKey)).toBe("board");
    }
  } finally {
    for (const [key, value] of [
      [layoutKey, oldLayout],
      [surfaceKey, oldSurface],
    ] as const) {
      if (value === null) localStorage.removeItem(key);
      else localStorage.setItem(key, value);
    }
  }
});

it.each([
  { style: "flat", dark: false, width: 390 },
  { style: "liquid-glass", dark: true, width: 880 },
])(
  "shows a complete keyboard focus outline on the workflow role ($style)",
  async ({ style, dark, width }) => {
    const root = document.documentElement;
    const oldStyle = root.getAttribute("data-ui-style");
    const wasDark = root.classList.contains("dark");
    const tabKey = "t3.agent-board.surface-tab.v1";
    const oldTab = localStorage.getItem(tabKey);
    startTurn.mockClear();
    try {
      await page.viewport(width, 860);
      root.setAttribute("data-ui-style", style);
      root.classList.toggle("dark", dark);
      localStorage.setItem(tabKey, "board");
      await using screen = await render(<AgentBoardPage />);
      const open = screen.getByRole("button", { name: "New task", exact: true }).filter({
        hasText: "New task",
      });
      await open.click();
      const dialog = page.getByRole("dialog", { name: "New task" });
      const addStage = dialog.getByRole("button", { name: "Add stage", exact: true });
      const role = dialog.getByRole("combobox", { name: "Stage role" }).first();
      const title = dialog.getByRole("textbox", { name: /^Title/ });
      await title.fill("Synthetic workflow draft");
      const select = role.element() as HTMLSelectElement;
      expect(select.value).toBe("implementation");
      expect(getComputedStyle(select).outlineStyle).not.toBe("solid");

      (addStage.element() as HTMLButtonElement).focus();
      await userEvent.keyboard("{Tab}");
      await expect.element(role).toHaveFocus();
      expect(select.matches(":focus-visible")).toBe(true);
      const focused = getComputedStyle(select);
      expect(focused.outlineStyle).toBe("solid");
      expect(focused.outlineWidth).toBe("2px");
      expect(focused.outlineOffset).toBe("-2px");
      expect(focused.borderTopWidth).toBe("0px");
      expect(focused.borderRightWidth).toBe("0px");
      expect(focused.borderBottomWidth).toBe("0px");
      expect(focused.borderLeftWidth).toBe("0px");

      await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
      await expect.element(addStage).toHaveFocus();
      expect(getComputedStyle(select).outlineStyle).not.toBe("solid");
      expect(select.value).toBe("implementation");
      await expect.element(title).toHaveValue("Synthetic workflow draft");
      await userEvent.keyboard("{Escape}");
      await expect.element(dialog).not.toBeInTheDocument();
      await expect.element(open).toHaveFocus();
      expect(startTurn).not.toHaveBeenCalled();
    } finally {
      root.classList.toggle("dark", wasDark);
      if (oldStyle === null) root.removeAttribute("data-ui-style");
      else root.setAttribute("data-ui-style", oldStyle);
      if (oldTab === null) localStorage.removeItem(tabKey);
      else localStorage.setItem(tabKey, oldTab);
    }
  },
);

it.each([
  { width: 320, locale: "en", uiStyle: "liquid-glass" },
  { width: 320, locale: "en", uiStyle: "flat" },
  { width: 320, locale: "zh", uiStyle: "liquid-glass" },
  { width: 390, locale: "en", uiStyle: "liquid-glass" },
  { width: 414, locale: "zh", uiStyle: "liquid-glass" },
  { width: 1390, locale: "en", uiStyle: "liquid-glass" },
])(
  "keeps the board header fully reachable at $width px ($locale, $uiStyle)",
  async ({ width, locale, uiStyle }) => {
    const labels =
      locale === "zh"
        ? {
            heading: "任务编排",
            views: "编排视图",
            board: "看板",
            topology: "拓扑画布",
            create: "新建任务",
          }
        : {
            heading: "Task orchestration",
            views: "Orchestration view",
            board: "Board",
            topology: "Topology",
            create: "New task",
          };
    const boardKey = "t3.agent-board.v1";
    const tabKey = "t3.agent-board.surface-tab.v1";
    const previousBoard = localStorage.getItem(boardKey);
    const previousTab = localStorage.getItem(tabKey);
    const root = document.documentElement;
    const previousStyle = root.getAttribute("data-ui-style");
    const previousReduced = root.getAttribute("data-reduced-transparency");
    try {
      root.setAttribute("data-ui-style", uiStyle);
      root.setAttribute("data-reduced-transparency", "true");
      await page.viewport(width, 870);
      localStorage.setItem(boardKey, "[]");
      localStorage.setItem(tabKey, "board");
      startTurn.mockClear();
      await using screen = await render(<AgentBoardPage />, { locale });
      const heading = screen.getByRole("heading", { level: 1, name: labels.heading });
      await expect.element(heading).toBeVisible();
      const header = page.elementLocator(heading.element().closest("header")!);
      const tablist = header.getByRole("tablist", { name: labels.views });
      const board = tablist.getByRole("tab", { name: labels.board, exact: true });
      const topology = tablist.getByRole("tab", { name: labels.topology, exact: true });
      const create = header.getByRole("button", { name: labels.create, exact: true });
      await expect.element(create).toBeEnabled();
      await document.fonts.ready;
      const headerBox = header.element().getBoundingClientRect();
      for (const control of [board, topology, create]) {
        const node = control.element();
        const bounds = node.getBoundingClientRect();
        expect(bounds.left, `${node.textContent} left edge`).toBeGreaterThanOrEqual(headerBox.left);
        expect(bounds.right, `${node.textContent} right edge`).toBeLessThanOrEqual(
          Math.min(width, headerBox.right) + 1,
        );
        expect(bounds.bottom).toBeLessThanOrEqual(headerBox.bottom + 1);
        for (const x of [bounds.left + 3, bounds.right - 3]) {
          const hit = document.elementFromPoint(x, bounds.top + bounds.height / 2);
          expect(
            hit instanceof Node && node.contains(hit),
            `${node.textContent} hit target at ${x.toFixed(1)}`,
          ).toBe(true);
        }
      }
      await topology.click();
      await expect.element(screen.getByRole("tabpanel", { name: labels.topology })).toBeVisible();
      await board.click();
      await expect.element(screen.getByRole("tabpanel", { name: labels.board })).toBeVisible();
      await userEvent.keyboard("{ArrowRight}");
      await expect.element(topology).toHaveFocus();
      await userEvent.keyboard("{ArrowLeft}");
      await expect.element(board).toHaveFocus();
      await userEvent.keyboard("{Tab}");
      await expect.element(create).toHaveFocus();
      await create.click();
      await expect.element(page.getByRole("dialog", { name: labels.create })).toBeVisible();
      await userEvent.keyboard("{Escape}");
      await expect
        .element(page.getByRole("dialog", { name: labels.create }))
        .not.toBeInTheDocument();
      await expect.element(create).toHaveFocus();
      expect(localStorage.getItem(boardKey)).toBe("[]");
      expect(startTurn).not.toHaveBeenCalled();
    } finally {
      if (previousStyle === null) root.removeAttribute("data-ui-style");
      else root.setAttribute("data-ui-style", previousStyle);
      if (previousReduced === null) root.removeAttribute("data-reduced-transparency");
      else root.setAttribute("data-reduced-transparency", previousReduced);
      if (previousBoard === null) localStorage.removeItem(boardKey);
      else localStorage.setItem(boardKey, previousBoard);
      if (previousTab === null) localStorage.removeItem(tabKey);
      else localStorage.setItem(tabKey, previousTab);
    }
  },
  20000,
);

const newTaskModalCases = [
  { width: 390, height: 620 },
  { width: 1390, height: 850 },
] as const;

function newTaskRouteFixture() {
  const routeRoot = createRootRoute({ component: Outlet });
  const shell = createRoute({ getParentRoute: () => routeRoot, id: "_chat", component: Outlet });
  const { validateSearch, component } = agentBoardFileRoute.options;
  if (!validateSearch || !component) throw new Error("Missing Agent Board route");
  const board = createRoute({
    getParentRoute: () => shell,
    path: "/agent-board",
    validateSearch,
    component,
  });
  return createRouter({
    routeTree: routeRoot.addChildren([shell.addChildren([board])]),
    history: createMemoryHistory({
      initialEntries: [
        `/agent-board?${new URLSearchParams({ project: `${environmentId}:${projectId}` })}`,
      ],
    }),
    disableGlobalCatchBoundary: true,
  });
}

function keepNewTaskFixture() {
  const tabKey = "t3.agent-board.surface-tab.v1";
  const boardKey = "t3.agent-board.v1";
  const layoutKey = "t3.agent-board.task-layout.v1";
  const keys = [tabKey, boardKey, layoutKey];
  const values = keys.map((key) => localStorage.getItem(key));
  localStorage.setItem(tabKey, "board");
  localStorage.setItem(boardKey, "[]");
  localStorage.setItem(layoutKey, "board");
  startTurn.mockClear();
  return {
    boardKey,
    [Symbol.dispose]() {
      keys.forEach((key, index) => {
        const before = values[index];
        if (before === null || before === undefined) localStorage.removeItem(key);
        else localStorage.setItem(key, before);
      });
    },
  };
}

function awaitNewTaskPaint() {
  return new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );
}

it.each(newTaskModalCases)(
  "contains keyboard focus in the New task dialog at $width px",
  async ({ width, height }) => {
    using storage = keepNewTaskFixture();
    const previous = { width: window.innerWidth, height: window.innerHeight };
    try {
      await page.viewport(width, height);
      const router = newTaskRouteFixture();
      await using screen = await render(<RouterProvider router={router} />, { router: false });
      const opener = screen
        .getByRole("button", { name: "New task", exact: true })
        .filter({ hasText: "New task" });
      await expect.element(opener).toBeVisible();
      (opener.element() as HTMLElement).focus();
      await userEvent.keyboard("{Enter}");
      const dialog = page.getByRole("dialog", { name: "New task", exact: true });
      await expect.element(dialog).toBeVisible();
      const popup = dialog.element();
      await awaitNewTaskPaint();
      expect(
        popup.contains(document.activeElement),
        "opening the task dialog must move focus out of the background",
      ).toBe(true);
      const title = dialog.getByRole("textbox", { name: /^Title/ });
      await expect.element(title).toHaveFocus();
      await title.fill("Synthetic draft, not saved");
      const close = dialog.getByRole("button", { name: "Close", exact: true });
      const save = dialog.getByRole("button", { name: "Save task", exact: true });
      (close.element() as HTMLElement).focus();
      await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
      await expect.element(save).toHaveFocus();
      await userEvent.keyboard("{Tab}");
      await expect.element(close).toHaveFocus();
      for (let step = 0; step < 5; step++) {
        await userEvent.keyboard("{Tab}");
        expect(popup.contains(document.activeElement)).toBe(true);
      }
      const popupBounds = popup.getBoundingClientRect();
      expect(popupBounds.width).toBeLessThanOrEqual(width - 20);
      expect(popupBounds.height).toBeLessThanOrEqual(height * 0.9 + 1);

      for (const picker of [
        dialog.getByRole("button", { name: "Select date", exact: true }).element(),
        popup.querySelector<HTMLElement>('[data-chat-provider-model-picker="true"]'),
      ]) {
        if (!(picker instanceof HTMLElement)) throw new Error("Missing actual nested task picker");
        picker.focus();
        await userEvent.keyboard("{Enter}");
        await expect.element(page.elementLocator(picker)).toHaveAttribute("aria-expanded", "true");
        await userEvent.keyboard("{Escape}");
        await expect.element(page.elementLocator(picker)).toHaveAttribute("aria-expanded", "false");
        await expect.element(dialog).toBeVisible();
        await expect.element(title).toHaveValue("Synthetic draft, not saved");
      }

      (title.element() as HTMLElement).focus();
      await act(() => {
        title.element().dispatchEvent(
          new KeyboardEvent("keydown", {
            key: "Escape",
            isComposing: true,
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      await expect.element(dialog).toBeVisible();
      await userEvent.keyboard("{Escape}");
      await expect.element(dialog).not.toBeInTheDocument();
      await expect.element(opener).toHaveFocus();

      const column = screen
        .getByRole("button", { name: "New task", exact: true })
        .filter({ hasNotText: "New task" })
        .first();
      await column.click();
      await expect.element(dialog.getByRole("textbox", { name: /^Title/ })).toHaveValue("");
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect.element(dialog).not.toBeInTheDocument();
      await expect.element(column).toHaveFocus();
      expect(localStorage.getItem(storage.boardKey)).toBe("[]");
      expect(router.state.location.pathname).toBe("/agent-board");
      expect(startTurn).not.toHaveBeenCalled();
    } finally {
      await page.viewport(previous.width, previous.height);
    }
  },
);

function seedDropTargetFixture() {
  const saved = keepNewTaskFixture();
  const shell = {
    environmentId,
    projectId,
    goal: "Synthetic ordering fixture",
    acceptance: "No actions are dispatched",
    createdAt: "2026-04-01T00:00:00Z",
  };
  const snapshot = JSON.stringify([
    { ...shell, id: "done-source", title: "Finished source", decision: "done", attempts: [] },
    { ...shell, id: "done-peer", title: "Finished peer", decision: "done", attempts: [] },
    { ...shell, id: "todo-target", title: "Queued target", decision: "open", attempts: [] },
    {
      ...shell,
      id: "running-target",
      title: "Running target",
      decision: "open",
      attempts: [
        {
          role: "implementation",
          threadId: "fixture-running-thread",
          commandId: "fixture-running-command",
          messageId: "fixture-running-message",
          text: "Synthetic task",
          createdAt: shell.createdAt,
          launch: "accepted",
          worktree: false,
          model: { instanceId, model: "fixture" },
        },
      ],
    },
  ]);
  localStorage.setItem(saved.boardKey, snapshot);
  return { saved, snapshot };
}

async function boardDrag(
  element: Element,
  kind: "dragstart" | "dragover" | "drop" | "dragend",
  transfer: DataTransfer,
) {
  const event = new DragEvent(kind, { bubbles: true, cancelable: true, dataTransfer: transfer });
  await act(() => {
    element.dispatchEvent(event);
  });
  return event;
}

function boardCard(root: HTMLElement, title: string) {
  const button = Array.from(
    root.querySelectorAll<HTMLButtonElement>("li[draggable] > button"),
  ).find((candidate) => candidate.textContent?.includes(title));
  if (!button?.parentElement) throw new Error(`Missing visible task card: ${title}`);
  return { button, item: button.parentElement };
}

it("does not advertise an invalid drop on another task card", async () => {
  const fixture = seedDropTargetFixture();
  using _storage = fixture.saved;
  const previous = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(1390, 850);
    await using screen = await render(<RouterProvider router={newTaskRouteFixture()} />, {
      router: false,
      locale: "en",
    });
    await expect.element(screen.getByRole("button", { name: /Finished source/ })).toBeVisible();
    const source = boardCard(screen.container, "Finished source");
    const validSameColumn = boardCard(screen.container, "Finished peer");
    const validOtherColumn = boardCard(screen.container, "Queued target");
    const invalidOtherColumn = boardCard(screen.container, "Running target");
    const transfer = new DataTransfer();

    await boardDrag(source.button, "dragstart", transfer);
    expect(transfer.getData("text/plain")).toBe("done-source");
    const same = await boardDrag(validSameColumn.button, "dragover", transfer);
    expect(same.defaultPrevented).toBe(true);
    expect(validSameColumn.item.classList.contains("ring-primary/60")).toBe(true);
    const legitimate = await boardDrag(validOtherColumn.button, "dragover", transfer);
    expect(legitimate.defaultPrevented).toBe(true);
    expect(validOtherColumn.item.classList.contains("ring-primary/60")).toBe(true);
    expect(validSameColumn.item.classList.contains("ring-primary/60")).toBe(false);

    const invalid = await boardDrag(invalidOtherColumn.button, "dragover", transfer);
    expect(
      invalid.defaultPrevented,
      "invalid target card must not claim browser drop acceptance",
    ).toBe(false);
    expect(invalidOtherColumn.item.classList.contains("ring-primary/60")).toBe(false);
    expect(validOtherColumn.item.classList.contains("ring-primary/60")).toBe(false);
    const rejected = await boardDrag(invalidOtherColumn.button, "drop", transfer);
    expect(rejected.defaultPrevented).toBe(false);
    expect(boardSnapshot()).toBe(fixture.snapshot);
    expect(startTurn).not.toHaveBeenCalled();

    await boardDrag(source.button, "dragend", transfer);
    expect(source.button.classList.contains("opacity-50")).toBe(false);
  } finally {
    await page.viewport(previous.width, previous.height);
  }
});

it.each([
  { width: 390, height: 720 },
  { width: 1390, height: 850 },
] as const)(
  "reopens a scheduled task date at its selected month ($width px)",
  async ({ width, height }) => {
    using storage = keepNewTaskFixture();
    const previous = { width: window.innerWidth, height: window.innerHeight };
    try {
      await page.viewport(width, height);
      const router = newTaskRouteFixture();
      await using screen = await render(<RouterProvider router={router} />, { router: false });
      await screen
        .getByRole("button", { name: "New task", exact: true })
        .filter({ hasText: "New task" })
        .click();
      const dialog = page.getByRole("dialog", { name: "New task", exact: true });
      const title = dialog.getByRole("textbox", { name: /^Title/ });
      await title.fill("Synthetic date draft");
      const choose = (name: string) => dialog.getByRole("button", { name, exact: true });
      const openDate = async (name: string) => {
        const trigger = choose(name);
        (trigger.element() as HTMLElement).focus();
        await userEvent.keyboard("{Enter}");
        await expect.element(trigger).toHaveAttribute("aria-expanded", "true");
        await expect
          .element(page.getByRole("button", { name: "Next month", exact: true }))
          .toBeVisible();
      };
      const date = new Date();
      const dateName = (value: Date) =>
        new Intl.DateTimeFormat("en", { year: "numeric", month: "short" }).format(value);
      const isoDate = (value: Date) =>
        [
          value.getFullYear(),
          String(value.getMonth() + 1).padStart(2, "0"),
          String(value.getDate()).padStart(2, "0"),
        ].join("-");
      const today = isoDate(date);
      const future = new Date(date.getFullYear(), date.getMonth() + 2, 14);
      const month = (value: Date) => page.getByText(dateName(value), { exact: true });
      const next = page.getByRole("button", { name: "Next month", exact: true });
      const goFuture = async () => {
        await next.click();
        await next.click();
        await expect.element(month(future)).toBeVisible();
      };
      const selectedCalendarDay = (day: number) =>
        page.getByRole("button", { name: String(day), exact: true });
      await openDate("Select date");
      await expect.element(month(date)).toBeVisible();
      await goFuture();
      await selectedCalendarDay(future.getDate()).click();
      await expect.element(choose(isoDate(future))).toHaveAttribute("aria-expanded", "false");
      await openDate(isoDate(future));
      await expect.element(month(future)).toBeVisible();
      expect(selectedCalendarDay(future.getDate()).element().classList.contains("bg-primary")).toBe(
        true,
      );

      const todayPreset = page.getByRole("button", { name: "Today", exact: true });
      (todayPreset.element() as HTMLElement).focus();
      await userEvent.keyboard("{Enter}");
      await expect.element(choose(today)).toHaveAttribute("aria-expanded", "false");
      await openDate(today);
      expect(
        page.getByRole("button", { name: "Next month", exact: true }).element().parentElement
          ?.textContent,
        "reopening after the Today preset must show the selected date's month",
      ).toContain(dateName(date));
      await expect.element(month(date)).toBeVisible();
      expect(selectedCalendarDay(date.getDate()).element().classList.contains("bg-primary")).toBe(
        true,
      );

      await goFuture();
      await userEvent.keyboard("{Escape}");
      await expect.element(choose(today)).toHaveAttribute("aria-expanded", "false");
      await openDate(today);
      await expect.element(month(date)).toBeVisible();
      await userEvent.keyboard("{Escape}");
      await expect.element(dialog).toBeVisible();
      await expect.element(title).toHaveValue("Synthetic date draft");
      await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect.element(dialog).not.toBeInTheDocument();
      expect(localStorage.getItem(storage.boardKey)).toBe("[]");
      expect(startTurn).not.toHaveBeenCalled();
    } finally {
      await page.viewport(previous.width, previous.height);
    }
  },
  25000,
);

it.each(newTaskModalCases)(
  "focuses the saved task details at $width px",
  async ({ width, height }) => {
    using storage = keepNewTaskFixture();
    const previous = { width: window.innerWidth, height: window.innerHeight };
    try {
      await page.viewport(width, height);
      const router = newTaskRouteFixture();
      await using screen = await render(<RouterProvider router={router} />, { router: false });
      const opener = screen
        .getByRole("button", { name: "New task", exact: true })
        .filter({ hasText: "New task" });
      await expect.element(opener).toBeVisible();
      (opener.element() as HTMLElement).focus();
      await userEvent.keyboard("{Enter}");
      const dialog = page.getByRole("dialog", { name: "New task", exact: true });
      const title = dialog.getByRole("textbox", { name: /^Title/ });
      await expect.element(title).toHaveFocus();
      await title.fill("Synthetic saved draft");
      await dialog.getByRole("textbox", { name: /^Goal/ }).fill("Verify local handoff");
      const autoStart = dialog.getByRole("checkbox", { name: "Start orchestration immediately" });
      await expect.element(autoStart).toBeChecked();
      await autoStart.click();
      await expect.element(autoStart).not.toBeChecked();
      const save = dialog.getByRole("button", { name: "Save task", exact: true });
      (save.element() as HTMLElement).focus();
      await userEvent.keyboard("{Enter}");
      const inspector = screen.getByLabelText("Task details");
      await expect.element(dialog).not.toBeInTheDocument();
      await expect
        .element(inspector.getByRole("heading", { name: "Synthetic saved draft", exact: true }))
        .toBeVisible();
      await awaitNewTaskPaint();
      const tasks = parseBoard(boardSnapshot());
      expect(tasks.map(({ title, attempts }) => [title, attempts.length])).toEqual([
        ["Synthetic saved draft", 0],
      ]);
      expect(
        document.activeElement === inspector.element(),
        `after keyboard save the new details must own focus (actual: ${document.activeElement?.tagName})`,
      ).toBe(true);
      await userEvent.keyboard("{Tab}");
      await expect
        .element(inspector.getByRole("button", { name: "Edit", exact: true }))
        .toHaveFocus();
      await userEvent.keyboard("{Tab}");
      const close = inspector.getByRole("button", { name: "Close", exact: true });
      await expect.element(close).toHaveFocus();
      await userEvent.keyboard("{Enter}");
      await expect.element(inspector).not.toBeInTheDocument();
      await expect
        .element(screen.getByRole("button", { name: /Synthetic saved draft/ }))
        .toHaveFocus();
      expect(router.state.location.pathname).toBe("/agent-board");
      expect(startTurn).not.toHaveBeenCalled();
    } finally {
      await page.viewport(previous.width, previous.height);
    }
  },
  25000,
);

it.each(newTaskModalCases)(
  "edits the latest task fields after a board sync at $width px",
  async ({ width, height }) => {
    using storage = keepNewTaskFixture();
    const previous = { width: window.innerWidth, height: window.innerHeight };
    const seeded = {
      id: "edit-fixture",
      environmentId,
      projectId,
      title: "Synthetic editable task",
      goal: "Original goal",
      acceptance: "Original check",
      priority: "medium",
      scheduledAt: "2030-05-15",
      decision: "open",
      attempts: [],
    };
    try {
      localStorage.setItem(storage.boardKey, JSON.stringify([seeded]));
      await page.viewport(width, height);
      const router = newTaskRouteFixture();
      await using screen = await render(<RouterProvider router={router} />, { router: false });
      await screen.getByRole("button", { name: /Synthetic editable task/ }).click();
      const inspector = screen.getByLabelText("Task details");
      await expect.element(inspector.getByText("Original goal", { exact: true })).toBeVisible();
      const synced = {
        goal: "Synced goal",
        acceptance: "Synced check",
        priority: "low",
        scheduledAt: "2030-11-25",
      } as const;
      await act(async () => {
        await updateBoard((current) => ({
          tasks: current.map((task) => (task.id === seeded.id ? { ...task, ...synced } : task)),
          result: undefined,
        }));
      });
      await expect.element(inspector.getByText("Synced goal", { exact: true })).toBeVisible();
      const edit = inspector.getByRole("button", { name: "Edit", exact: true });
      (edit.element() as HTMLElement).focus();
      await userEvent.keyboard("{Enter}");
      const title = inspector.getByRole("textbox", { name: "Title", exact: true });
      const readDraft = () => ({
        goal: (
          inspector
            .getByRole("textbox", { name: "Goal", exact: true })
            .element() as HTMLTextAreaElement
        ).value,
        acceptance: (
          inspector
            .getByRole("textbox", { name: "Acceptance criteria", exact: true })
            .element() as HTMLTextAreaElement
        ).value,
        priority: (
          inspector
            .getByRole("combobox", { name: "Priority", exact: true })
            .element() as HTMLSelectElement
        ).value,
        scheduledAt: (
          inspector.getByLabelText("Scheduled", { exact: true }).element() as HTMLInputElement
        ).value,
      });
      const displayed = readDraft();
      await title.fill("Locally renamed task");
      await act(async () => {
        await updateBoard((current) => ({
          tasks: current.map((task) =>
            task.id === seeded.id ? { ...task, tags: ["synthetic sync"] } : task,
          ),
          result: undefined,
        }));
      });
      await expect.element(title).toHaveValue("Locally renamed task");
      const save = inspector.getByRole("button", { name: "Save", exact: true });
      (save.element() as HTMLElement).focus();
      await userEvent.keyboard("{Enter}");
      await expect
        .element(inspector.getByRole("heading", { name: "Locally renamed task", exact: true }))
        .toBeVisible();
      await expect.element(edit).toBeVisible();
      const tasks = parseBoard(boardSnapshot());
      expect(tasks).toHaveLength(1);
      expect(startTurn).not.toHaveBeenCalled();
      expect(
        { displayed, saved: tasks[0] },
        "renaming a task must not overwrite fields that were synced before opening Edit",
      ).toMatchObject({
        displayed: synced,
        saved: {
          ...synced,
          id: seeded.id,
          title: "Locally renamed task",
          tags: ["synthetic sync"],
          attempts: [],
        },
      });
      await edit.click();
      expect(readDraft()).toEqual(synced);
      await title.fill("Discard this change");
      await inspector.getByRole("button", { name: "Cancel", exact: true }).click();
      await expect
        .element(inspector.getByRole("heading", { name: "Locally renamed task", exact: true }))
        .toBeVisible();
      expect(parseBoard(boardSnapshot())).toEqual(tasks);
    } finally {
      await page.viewport(previous.width, previous.height);
    }
  },
  25000,
);
