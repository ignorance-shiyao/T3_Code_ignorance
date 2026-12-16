import "~/index.css";

import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId, ProjectId, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { AsyncResult, Atom, AtomRegistry } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render } from "../../../test/render";
import { Route as agentBoardFileRoute } from "../../routes/_chat.agent-board";
import { readUiStylePreferences, updateUiStylePreferences } from "../../workspace/uiStyleStore";

const { startTurn, duplicatesEnabled, extraOlderCount, inactiveFixture } = vi.hoisted(() => ({
  startTurn: vi.fn(),
  duplicatesEnabled: { current: false },
  extraOlderCount: { current: 0 },
  inactiveFixture: { current: null as "archived" | "deleted" | null },
}));
const alpha = EnvironmentId.make("alpha-fixture");
const beta = EnvironmentId.make("beta-fixture");
const sharedProject = ProjectId.make("shared-fixture-project");
const sharedThread = ThreadId.make("same-fixture-thread");
const alphaThread = ThreadId.make("alpha-only");
const provider = ProviderInstanceId.make("fixture-provider");
const duplicateTitle = "Identical deployment review";
const duplicateProject = ProjectId.make("duplicate-project");
const duplicateThread = ThreadId.make("duplicate-thread");
const activeTime = "2026-12-14T09:15:00Z";
const linkedTitle = "Linked task conversation";
const independentTitle = "Independent alpha conversation";
const remoteTitle = "Independent beta conversation";
const staleTitle = "Previous quiet title";
const archivedTitle = "Archived conversation";
const deletedTitle = "Deleted conversation";
const orphanTitle = "Unknown project conversation";
const taskTitle = "Fixture implementation task";
const remoteTaskTitle = "Fixture beta task";

function conversation(
  environmentId: EnvironmentId,
  id: ThreadId,
  title: string,
  updatedAt: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    environmentId,
    id,
    projectId: sharedProject,
    title,
    updatedAt,
    latestRun: null,
    runtime: null,
    archivedAt: null,
    deletedAt: null,
    hasPendingUserInput: false,
    hasPendingApprovals: false,
    hasActionableProposedPlan: false,
    worktreePath: "/synthetic-not-for-display",
    pendingBackgroundTasks: [],
    ...overrides,
  };
}

vi.mock("../../state/entities", () => ({
  useThreadProjection: () => undefined,
  useProjects: () => [
    ...(duplicatesEnabled.current
      ? [alpha, beta].map((environmentId) => ({
          id: duplicateProject,
          environmentId,
          title: "Deployment project",
          workspaceRoot: "/synthetic-private-worktree",
          defaultModelSelection: { instanceId: provider, model: "fixture" },
        }))
      : []),
    {
      id: ProjectId.make("no-threads"),
      environmentId: alpha,
      title: "Empty project",
      workspaceRoot: "/synthetic-empty",
      defaultModelSelection: { instanceId: provider, model: "fixture" },
    },
    {
      id: sharedProject,
      environmentId: alpha,
      title: "Alpha project",
      workspaceRoot: "/synthetic-alpha",
      defaultModelSelection: { instanceId: provider, model: "fixture" },
    },
    {
      id: sharedProject,
      environmentId: beta,
      title: "Beta project",
      workspaceRoot: "/synthetic-beta",
      defaultModelSelection: { instanceId: provider, model: "fixture" },
    },
  ],
}));
vi.mock("../../state/environments", () => ({
  useEnvironments: () => ({ environments: [] }),
  useEnvironmentProviders: () => new Map(),
  useEnvironmentIdentities: () => [
    { environmentId: alpha, label: "Desk station", displayUrl: "https://desk.example.invalid" },
    { environmentId: beta, label: "Build lab", displayUrl: "https://lab.example.invalid" },
  ],
}));
vi.mock("../../state/threads", () => ({
  environmentThreadShells: {
    threadShellsAtom: Atom.make(() => [
      ...(duplicatesEnabled.current
        ? [alpha, beta].map((environmentId) =>
            conversation(environmentId, duplicateThread, duplicateTitle, "2026-12-15T09:15:00Z", {
              projectId: duplicateProject,
            }),
          )
        : []),
      conversation(alpha, sharedThread, linkedTitle, activeTime, {
        hasPendingUserInput: inactiveFixture.current !== "deleted",
        ...(inactiveFixture.current === "archived" ? { archivedAt: activeTime } : {}),
        ...(inactiveFixture.current === "deleted" ? { deletedAt: activeTime } : {}),
      }),
      conversation(beta, sharedThread, remoteTitle, "2026-12-12T09:15:00Z", {
        hasPendingUserInput: inactiveFixture.current === "archived",
      }),
      conversation(alpha, ThreadId.make("archived"), archivedTitle, activeTime, {
        archivedAt: activeTime,
      }),
      conversation(alpha, ThreadId.make("deleted"), deletedTitle, activeTime, {
        deletedAt: activeTime,
      }),
      conversation(alpha, ThreadId.make("orphan"), orphanTitle, activeTime, {
        projectId: ProjectId.make("unlisted"),
      }),
    ]),
    quietThreadShellsAtom: Atom.make(() => [
      conversation(alpha, sharedThread, staleTitle, "2026-12-13T09:15:00Z"),
      conversation(alpha, alphaThread, independentTitle, "2026-12-13T09:14:00Z"),
      ...Array.from({ length: 12 + extraOlderCount.current }, (_, index) =>
        conversation(
          alpha,
          ThreadId.make(`older-${index}`),
          `Older synthetic thread ${index + 1}`,
          `2026-11-${String(index + 1).padStart(2, "0")}T09:15:00Z`,
        ),
      ),
    ]),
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
  {
    id: "linked-task",
    environmentId: alpha,
    projectId: sharedProject,
    title: taskTitle,
    decision: "returned",
    goal: "A synthetic goal",
    acceptance: "A synthetic check",
    attempts: [
      {
        threadId: sharedThread,
        commandId: "fixture-command",
        messageId: "fixture-message",
        model: { instanceId: provider, model: "fixture" },
        role: "implementation",
        text: "A synthetic attempt",
        worktree: false,
        createdAt: activeTime,
        launch: "accepted",
      },
    ],
  },
  {
    id: "remote-task",
    environmentId: beta,
    projectId: sharedProject,
    title: remoteTaskTitle,
    decision: "open",
    goal: "A synthetic goal",
    acceptance: "A synthetic check",
    attempts: [],
  },
]);

function arrangeStorage(serialized = boardFixture) {
  const previous = storageKeys.map((key) => localStorage.getItem(key));
  localStorage.setItem(boardKey, serialized);
  localStorage.setItem(storageKeys[1]!, "board");
  localStorage.setItem(storageKeys[2]!, "board");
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

function makeRouter(entry = "/agent-board") {
  const root = createRootRoute({ component: Outlet });
  const shell = createRoute({ getParentRoute: () => root, id: "_chat", component: Outlet });
  const { validateSearch, component } = agentBoardFileRoute.options;
  if (!validateSearch || !component) throw new Error("Missing Agent Board route");
  const board = createRoute({
    getParentRoute: () => shell,
    path: "/agent-board",
    validateSearch,
    component,
  });
  const thread = createRoute({
    getParentRoute: () => shell,
    path: "/$environmentId/$threadId",
    component: () => <p>Synthetic conversation destination</p>,
  });
  return createRouter({
    routeTree: root.addChildren([shell.addChildren([board, thread])]),
    history: createMemoryHistory({ initialEntries: [entry] }),
    disableGlobalCatchBoundary: true,
  });
}

it("shows real project threads separately from tasks and routes compound thread identities", async () => {
  using _storage = arrangeStorage();
  const router = makeRouter();
  await using screen = await render(<RouterProvider router={router} />, { router: false });
  const toggle = screen.getByRole("button", { name: /^Threads 15$/ });
  await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
  await expect
    .element(screen.getByRole("link", { name: new RegExp(independentTitle) }))
    .not.toBeInTheDocument();
  const task = screen.getByRole("button", { name: new RegExp(taskTitle) });
  await expect.element(task.getByText(linkedTitle, { exact: true })).toBeVisible();
  expect(task.element().closest("li")?.getAttribute("draggable")).toBe("true");
  expect(task.element().querySelector("a, button")).toBeNull();
  await screen.getByRole("button", { name: "List view", exact: true }).click();
  const listTask = screen.getByRole("row").filter({ hasText: taskTitle });
  await expect.element(listTask.getByText(linkedTitle, { exact: true })).toBeVisible();
  expect(listTask.getByRole("link").query()).toBeNull();
  await screen.getByRole("button", { name: "Board view", exact: true }).click();
  const taskSearch = screen.getByRole("searchbox", { name: "Search tasks" });
  const total = screen.getByText("Total", { exact: true }).element().parentElement?.parentElement;
  expect(total?.textContent).toBe("Total2");
  await toggle.click();
  const threads = screen.getByRole("region", { name: "Threads", exact: true });
  const list = threads.getByRole("list").element();
  expect(list.firstElementChild?.textContent).toContain(linkedTitle);
  const linked = threads.getByRole("link", { name: new RegExp(linkedTitle) });
  await expect.element(linked).toHaveAttribute("href", "/alpha-fixture/same-fixture-thread");
  expect(linked.element().textContent).toContain("Awaiting Input");
  expect(linked.element().querySelector("time")?.getAttribute("datetime")).toBe(activeTime);
  expect(threads.element().textContent).not.toMatch(
    /Previous quiet|Archived conversation|Deleted conversation|Unknown project conversation|synthetic-not-for-display/,
  );
  await expect
    .element(threads.getByRole("link", { name: new RegExp(independentTitle) }))
    .toBeVisible();
  const threadSearch = threads.getByRole("searchbox", { name: "Search threads" });
  await threadSearch.fill("beta");
  await expect.element(linked).not.toBeInTheDocument();
  const betaLink = threads.getByRole("link", { name: new RegExp(remoteTitle) });
  await expect.element(betaLink).toHaveAttribute("href", "/beta-fixture/same-fixture-thread");
  await expect.element(taskSearch).toHaveValue("");
  await expect.element(task).toBeVisible();
  expect(total?.textContent).toBe("Total2");
  await screen.getByRole("button", { name: "All projects", exact: true }).click();
  await page.getByRole("button", { name: "Empty project", exact: true }).click();
  await expect
    .element(threads.getByRole("button", { name: /^Threads 0$/ }))
    .toHaveAttribute("aria-expanded", "true");
  await expect.element(threads.getByText("No threads found", { exact: true })).toBeVisible();
  await expect.element(threadSearch).toHaveValue("beta");
  const emptyTrigger = screen
    .getByRole("button", { name: "Empty project", exact: true })
    .elements()
    .find((node) => node.getAttribute("data-slot") === "popover-trigger");
  if (!emptyTrigger) throw new Error("Missing existing project filter trigger");
  await page.elementLocator(emptyTrigger).click();
  await page.getByRole("button", { name: "Beta project", exact: true }).click();
  await expect
    .element(threads.getByRole("button", { name: /^Threads 1$/ }))
    .toHaveAttribute("aria-expanded", "true");
  await expect.element(task).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("button", { name: new RegExp(remoteTaskTitle) }))
    .toBeVisible();
  (betaLink.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(screen.getByText("Synthetic conversation destination")).toBeVisible();
  expect(router.state.location.pathname).toBe("/beta-fixture/same-fixture-thread");
  expect(localStorage.getItem(boardKey)).toBe(boardFixture);
  expect(startTurn).not.toHaveBeenCalled();
});

it.each([
  { width: 320, height: 620, locale: "zh", uiStyle: "liquid-glass" },
  { width: 1390, height: 850, locale: "en", uiStyle: "flat" },
] as const)(
  "keeps scoped conversations usable without changing board tasks at $width px ($locale)",
  async ({ width, height, locale, uiStyle }) => {
    using _storage = arrangeStorage();
    const oldStyle = readUiStylePreferences();
    const previousViewport = { width: window.innerWidth, height: window.innerHeight };
    const scope = new URLSearchParams({ project: `${alpha}:${sharedProject}` });
    const router = makeRouter(`/agent-board?${scope}`);
    const labels =
      locale === "zh"
        ? { threads: "会话", search: "搜索会话" }
        : { threads: "Threads", search: "Search threads" };
    try {
      await page.viewport(width, height);
      await act(() =>
        updateUiStylePreferences({ uiStyle, reducedTransparency: true, reducedMotion: true }),
      );
      await using screen = await render(<RouterProvider router={router} />, {
        router: false,
        locale,
      });
      const region = screen.getByRole("region", { name: labels.threads, exact: true });
      const toggle = region.getByRole("button", { name: new RegExp(`^${labels.threads} 14$`) });
      await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
      (toggle.element() as HTMLElement).focus();
      await userEvent.keyboard("{Enter}");
      await expect.element(toggle).toHaveAttribute("aria-expanded", "true");
      await userEvent.keyboard("{Tab}");
      const search = region.getByRole("searchbox", { name: labels.search, exact: true });
      await expect.element(search).toHaveFocus();
      const list = region.getByRole("list").element() as HTMLElement;
      const outline = region.element().getBoundingClientRect();
      expect(outline.right).toBeLessThanOrEqual(width + 1);
      expect(list.scrollWidth).toBeLessThanOrEqual(list.clientWidth + 1);
      expect(list.clientHeight).toBeLessThanOrEqual(Math.min(208, height * 0.27) + 1);
      expect(list.scrollHeight).toBeGreaterThan(list.clientHeight);
      if (locale === "zh") {
        const time = region
          .getByRole("link", { name: new RegExp(linkedTitle) })
          .element()
          .querySelector("time");
        expect(time?.getAttribute("datetime")).toBe(activeTime);
        expect(time?.textContent).toMatch(/2026年\s*12月\s*14日/);
      }
      await expect
        .element(screen.getByRole("button", { name: new RegExp(taskTitle) }))
        .toBeVisible();
      expect(screen.getByRole("button", { name: new RegExp(remoteTaskTitle) }).query()).toBeNull();
      await search.fill("beta");
      expect(region.getByRole("link").query()).toBeNull();
      await search.fill("Independent alpha");
      const independent = region.getByRole("link", { name: new RegExp(independentTitle) });
      await expect.element(independent).toHaveAttribute("href", "/alpha-fixture/alpha-only");
      await userEvent.keyboard("{Tab}");
      await expect.element(independent).toHaveFocus();
      await userEvent.keyboard("{Enter}");
      await expect.element(screen.getByText("Synthetic conversation destination")).toBeVisible();
      expect(router.state.location.pathname).toBe("/alpha-fixture/alpha-only");
      expect(localStorage.getItem(boardKey)).toBe(boardFixture);
      expect(startTurn).not.toHaveBeenCalled();
    } finally {
      await act(() => updateUiStylePreferences(oldStyle));
      await page.viewport(previousViewport.width, previousViewport.height);
    }
  },
);

// The default global registry can retain the first spec's static fixture for a later mount.
function renderIsolatedBoard(router: ReturnType<typeof makeRouter>, locale: string) {
  const registry = AtomRegistry.make();
  return render(
    <RegistryContext.Provider value={registry}>
      <RouterProvider router={router} />
    </RegistryContext.Provider>,
    { router: false, locale },
  );
}

it.each([
  { width: 320, height: 620, locale: "zh", uiStyle: "liquid-glass" },
  { width: 1390, height: 850, locale: "en", uiStyle: "flat" },
] as const)(
  "distinguishes same-name board conversations across environments at $width px",
  async ({ width, height, locale, uiStyle }) => {
    using _storage = arrangeStorage();
    const oldStyle = readUiStylePreferences();
    const previousViewport = { width: window.innerWidth, height: window.innerHeight };
    const labels =
      locale === "zh"
        ? { threads: "会话", search: "搜索会话" }
        : { threads: "Threads", search: "Search threads" };
    duplicatesEnabled.current = true;
    try {
      await page.viewport(width, height);
      await act(() =>
        updateUiStylePreferences({ uiStyle, reducedTransparency: false, reducedMotion: true }),
      );
      const router = makeRouter();
      {
        await using screen = await renderIsolatedBoard(router, locale);
        const region = screen.getByRole("region", { name: labels.threads, exact: true });
        await region.getByRole("button", { name: new RegExp(`^${labels.threads} 17$`) }).click();
        const identicalTitleRows = region.getByRole("link", { name: new RegExp(duplicateTitle) });
        const rows = identicalTitleRows.elements();
        expect(rows).toHaveLength(2);
        expect(rows.map((row) => row.getAttribute("href"))).toEqual([
          "/alpha-fixture/duplicate-thread",
          "/beta-fixture/duplicate-thread",
        ]);
        expect(rows[0]?.textContent, "visible label on alpha row").toContain("Desk station");
        expect(rows[1]?.textContent, "visible label on beta row").toContain("Build lab");
        const desk = region.getByRole("link", {
          name: new RegExp(`${duplicateTitle}.*Desk station`),
        });
        const lab = region.getByRole("link", { name: new RegExp(`${duplicateTitle}.*Build lab`) });
        await expect.element(desk).toHaveAttribute("href", "/alpha-fixture/duplicate-thread");
        await expect.element(lab).toHaveAttribute("href", "/beta-fixture/duplicate-thread");
        expect(region.element().textContent).not.toMatch(
          /example\.invalid|private-worktree|fixture.*duplicate-thread/,
        );
        const list = region.getByRole("list").element();
        expect(list.scrollWidth).toBeLessThanOrEqual(list.clientWidth + 1);
        const taskSearch = screen.getByRole("searchbox", {
          name: locale === "zh" ? "搜索任务" : "Search tasks",
        });
        const search = region.getByRole("searchbox", { name: labels.search, exact: true });
        await search.fill("Build lab");
        await expect.element(desk).not.toBeInTheDocument();
        await expect.element(lab).toBeVisible();
        await expect.element(taskSearch).toHaveValue("");
        await expect
          .element(screen.getByRole("button", { name: new RegExp(taskTitle) }))
          .toBeVisible();
        await userEvent.keyboard("{Tab}");
        await expect.element(lab).toHaveFocus();
        await userEvent.keyboard("{Enter}");
        await expect.element(screen.getByText("Synthetic conversation destination")).toBeVisible();
        expect(router.state.location.pathname).toBe("/beta-fixture/duplicate-thread");
      }
      {
        const scope = new URLSearchParams({ project: `${alpha}:${duplicateProject}` });
        const localRouter = makeRouter(`/agent-board?${scope}`);
        await using screen = await renderIsolatedBoard(localRouter, locale);
        const region = screen.getByRole("region", { name: labels.threads, exact: true });
        await region.getByRole("button", { name: new RegExp(`^${labels.threads} 1$`) }).click();
        await expect
          .element(region.getByRole("link", { name: new RegExp(duplicateTitle) }))
          .toHaveAttribute("href", "/alpha-fixture/duplicate-thread");
        expect(region.element().textContent).not.toMatch(/Desk station|Build lab/);
      }
      expect(localStorage.getItem(boardKey)).toBe(boardFixture);
      expect(startTurn).not.toHaveBeenCalled();
    } finally {
      duplicatesEnabled.current = false;
      await act(() => updateUiStylePreferences(oldStyle));
      await page.viewport(previousViewport.width, previousViewport.height);
    }
  },
);

function isInsideConversationViewport(row: Element, list: Element) {
  const rowRect = row.getBoundingClientRect();
  const listRect = list.getBoundingClientRect();
  return rowRect.top >= listRect.top - 1 && rowRect.bottom <= listRect.bottom + 1;
}

it.each([
  { width: 320, height: 620, locale: "zh", uiStyle: "liquid-glass", hasMorePages: false },
  { width: 1390, height: 850, locale: "en", uiStyle: "flat", hasMorePages: true },
] as const)(
  "reveals newly loaded board conversations within the scroll pane at $width px",
  async ({ width, height, locale, uiStyle, hasMorePages }) => {
    using _storage = arrangeStorage();
    const oldStyle = readUiStylePreferences();
    const previousViewport = { width: window.innerWidth, height: window.innerHeight };
    extraOlderCount.current = hasMorePages ? 15 : 0;
    const words =
      locale === "zh"
        ? { threads: "会话", more: "显示更多", fewer: "收起" }
        : { threads: "Threads", more: "Show more", fewer: "Show fewer" };
    try {
      await page.viewport(width, height);
      await act(() =>
        updateUiStylePreferences({ uiStyle, reducedTransparency: false, reducedMotion: true }),
      );
      const router = makeRouter();
      await using screen = await renderIsolatedBoard(router, locale);
      const region = screen.getByRole("region", { name: words.threads, exact: true });
      const count = hasMorePages ? 30 : 15;
      await region.getByRole("button", { name: new RegExp(`^${words.threads} ${count}$`) }).click();
      const list = region.getByRole("list").element();
      expect(list.children.length).toBe(12);
      expect(list.scrollTop).toBe(0);
      const pager = region.getByRole("button", { name: words.more, exact: true });
      const pagerNode = pager.element() as HTMLElement;
      // Reach the control as a user would before measuring whether the action moves the outer pane.
      pagerNode.scrollIntoView({ block: "nearest" });
      const pagerRect = pagerNode.getBoundingClientRect();
      expect(
        pagerNode.contains(
          document.elementFromPoint(
            pagerRect.x + pagerRect.width / 2,
            pagerRect.y + pagerRect.height / 2,
          ),
        ),
      ).toBe(true);
      const listTop = list.getBoundingClientRect().top;
      if (hasMorePages) {
        pagerNode.focus();
        await userEvent.keyboard("{Enter}");
        await expect.element(pager).toHaveFocus();
      } else {
        await pager.click();
      }
      expect(list.children.length).toBe(hasMorePages ? 24 : 15);
      expect(
        isInsideConversationViewport(list.children[12]!, list),
        "first appended thread is actually in view",
      ).toBe(true);
      expect(list.scrollTop).toBeGreaterThan(0);
      expect(list.getBoundingClientRect().top).toBeCloseTo(listTop, 0);
      if (hasMorePages) {
        await userEvent.keyboard("{Enter}");
        expect(list.children.length).toBe(30);
        expect(
          isInsideConversationViewport(list.children[24]!, list),
          "second page's first thread is inside list",
        ).toBe(true);
      }
      const fewer = region.getByRole("button", { name: words.fewer, exact: true });
      expect(fewer.element()).toBe(pagerNode);
      if (hasMorePages) {
        await expect.element(fewer).toHaveFocus();
        await userEvent.keyboard("{Enter}");
        await expect.element(pager).toHaveFocus();
      } else {
        await fewer.click();
      }
      expect(list.children.length).toBe(12);
      expect(list.scrollTop).toBeLessThanOrEqual(2);
      expect(isInsideConversationViewport(list.children[0]!, list)).toBe(true);
      expect(list.getBoundingClientRect().top).toBeCloseTo(listTop, 0);
      expect(
        region
          .getByRole("button", { name: new RegExp(`^${words.threads} ${count}$`) })
          .element()
          .getAttribute("aria-expanded"),
      ).toBe("true");
      expect(router.state.location.pathname).toBe("/agent-board");
      expect(localStorage.getItem(boardKey)).toBe(boardFixture);
      expect(startTurn).not.toHaveBeenCalled();
    } finally {
      extraOlderCount.current = 0;
      await act(() => updateUiStylePreferences(oldStyle));
      await page.viewport(previousViewport.width, previousViewport.height);
    }
  },
);

const inspectorThreadCases = [
  { width: 390, height: 844, locale: "zh", uiStyle: "liquid-glass", inactive: "archived" },
  { width: 1390, height: 850, locale: "en", uiStyle: "flat", inactive: "deleted" },
] as const;

const inspectorWords = {
  zh: { details: "任务详情", respond: "在会话中回复", running: "打开运行中的会话" },
  en: { details: "Task details", respond: "Respond in thread", running: "Open running thread" },
};

function inspectorTurnFixture() {
  const [first] = JSON.parse(boardFixture);
  const attempt = first.attempts[0];
  return JSON.stringify([
    {
      ...first,
      title: "Alpha task with inactive thread",
      decision: "open",
      attempts: [
        {
          ...attempt,
          threadId: ThreadId.make("deleted"),
          commandId: "earlier-command",
          messageId: "earlier-message",
        },
        attempt,
      ],
    },
    {
      ...first,
      id: "active-remote",
      environmentId: beta,
      title: "Beta task with active thread",
      decision: "open",
      attempts: [attempt],
    },
    {
      ...first,
      id: "unseen-shell",
      title: "Alpha task waiting for thread sync",
      decision: "open",
      attempts: [{ ...attempt, threadId: ThreadId.make("awaiting-shell") }],
    },
  ]);
}

function inspectorRoute(task: string, environmentId: EnvironmentId) {
  const query = new URLSearchParams({ task, project: `${environmentId}:${sharedProject}` });
  return makeRouter(`/agent-board?${query}`);
}

it.each(inspectorThreadCases)(
  "does not open a $inactive thread from a real task inspector at $width px",
  async ({ width, height, locale, uiStyle, inactive }) => {
    const fixture = inspectorTurnFixture();
    using _storage = arrangeStorage(fixture);
    const oldStyle = readUiStylePreferences();
    const previousViewport = { width: window.innerWidth, height: window.innerHeight };
    inactiveFixture.current = inactive;
    try {
      await page.viewport(width, height);
      await act(() =>
        updateUiStylePreferences({ uiStyle, reducedTransparency: false, reducedMotion: true }),
      );
      const words = inspectorWords[locale];
      {
        const route = inspectorRoute("linked-task", alpha);
        await using screen = await renderIsolatedBoard(route, locale);
        const inspector = screen.getByRole("complementary", { name: words.details, exact: true });
        await expect
          .element(inspector.getByText("Alpha task with inactive thread", { exact: true }))
          .toBeVisible();
        const inactiveAction = inspector.getByRole("link", {
          name: inactive === "archived" ? words.respond : words.running,
        });
        expect(
          inactiveAction.query()?.getAttribute("href") ?? null,
          "inactive thread must not be offered by inspector",
        ).toBeNull();
        await expect.element(inspector.getByText("#1", { exact: true })).toBeVisible();
        await expect.element(inspector.getByText("#2", { exact: true })).toBeVisible();
        expect(inspector.element().querySelector('a[href="/alpha-fixture/deleted"]')).toBeNull();
        const historicalThread = inspector
          .element()
          .querySelector<HTMLAnchorElement>('a[href="/alpha-fixture/same-fixture-thread"]');
        if (inactive === "deleted") {
          expect(historicalThread).toBeNull();
        } else {
          expect(historicalThread).not.toBeNull();
        }
        if (locale === "zh") {
          await screen.getByRole("combobox", { name: "任务状态" }).selectOptions("running");
          const card = screen.getByRole("button", { name: /Alpha task with inactive thread/ });
          await expect.element(card).toBeVisible();
          expect(card.element().textContent).not.toContain(words.respond);
        }
        expect(route.state.location.pathname).toBe("/agent-board");
        if (historicalThread) {
          historicalThread.focus();
          await userEvent.keyboard("{Enter}");
          await expect
            .element(screen.getByText("Synthetic conversation destination"))
            .toBeVisible();
          expect(route.state.location.pathname).toBe("/alpha-fixture/same-fixture-thread");
        }
      }
      {
        const route = inspectorRoute("active-remote", beta);
        await using screen = await renderIsolatedBoard(route, locale);
        const inspector = screen.getByRole("complementary", { name: words.details, exact: true });
        const control = inspector.getByRole("link", {
          name: inactive === "archived" ? words.respond : words.running,
        });
        await expect.element(control).toHaveAttribute("href", "/beta-fixture/same-fixture-thread");
        expect(
          inspector.element().querySelectorAll('a[href="/beta-fixture/same-fixture-thread"]'),
        ).toHaveLength(2);
        (control.element() as HTMLElement).focus();
        await userEvent.keyboard("{Enter}");
        await expect.element(screen.getByText("Synthetic conversation destination")).toBeVisible();
        expect(route.state.location.pathname).toBe("/beta-fixture/same-fixture-thread");
      }
      {
        const route = inspectorRoute("unseen-shell", alpha);
        await using screen = await renderIsolatedBoard(route, locale);
        const inspector = screen.getByRole("complementary", { name: words.details, exact: true });
        const control = inspector.getByRole("link", { name: words.running });
        await expect.element(control).toHaveAttribute("href", "/alpha-fixture/awaiting-shell");
      }
      expect(localStorage.getItem(boardKey)).toBe(fixture);
      expect(startTurn).not.toHaveBeenCalled();
    } finally {
      inactiveFixture.current = null;
      await act(() => updateUiStylePreferences(oldStyle));
      await page.viewport(previousViewport.width, previousViewport.height);
    }
  },
);

const scopedDeviceSearchCases = [
  { width: 390, height: 844, uiStyle: "liquid-glass" },
  { width: 1390, height: 850, uiStyle: "flat" },
] as const;

async function selectProjectWhileSearchingDevice(
  { width, height, uiStyle }: (typeof scopedDeviceSearchCases)[number],
  capture?: (region: Element) => Promise<void>,
) {
  using _storage = arrangeStorage();
  const previousStyle = readUiStylePreferences();
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  try {
    await page.viewport(width, height);
    await act(() =>
      updateUiStylePreferences({ uiStyle, reducedMotion: true, reducedTransparency: false }),
    );
    const router = makeRouter();
    await using screen = await renderIsolatedBoard(router, "en");
    const region = screen.getByRole("region", { name: "Threads", exact: true });
    await region.getByRole("button", { name: /^Threads 15$/ }).click();
    const query = region.getByRole("searchbox", { name: "Search threads" });
    const match = region.getByRole("link", { name: new RegExp(remoteTitle) });
    await query.fill("Build lab");
    await expect.element(match).toHaveAttribute("href", "/beta-fixture/same-fixture-thread");
    expect(region.getByRole("link").elements()).toHaveLength(1);

    await screen.getByRole("button", { name: "All projects", exact: true }).click();
    await page.getByRole("button", { name: "Beta project", exact: true }).click();
    await expect
      .element(region.getByRole("button", { name: /^Threads 1$/ }))
      .toHaveAttribute("aria-expanded", "true");
    await expect.element(query).toHaveValue("Build lab");

    if (capture) {
      await capture(region.element());
      return;
    }

    expect(
      match.query()?.getAttribute("href") ?? null,
      "device-name match survives narrowing to that device's project",
    ).toBe("/beta-fixture/same-fixture-thread");
    expect(region.getByRole("link").elements()).toHaveLength(1);
    // A single-device view needs no badge, but it can still search by device.
    expect(match.element().textContent).not.toContain("Build lab");
    (query.element() as HTMLElement).focus();
    await userEvent.keyboard("{Tab}");
    await expect.element(match).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(screen.getByText("Synthetic conversation destination")).toBeVisible();
    expect(router.state.location.pathname).toBe("/beta-fixture/same-fixture-thread");
    expect(localStorage.getItem(boardKey)).toBe(boardFixture);
    expect(startTurn).not.toHaveBeenCalled();
  } finally {
    await act(() => updateUiStylePreferences(previousStyle));
    await page.viewport(viewport.width, viewport.height);
  }
}

it.each(scopedDeviceSearchCases)(
  "keeps a device-name conversation match when choosing its project at $width px",
  (options) => selectProjectWhileSearchingDevice(options),
);

async function chooseHistoryProject(
  screen: Awaited<ReturnType<typeof render>>,
  before: string,
  after: string,
) {
  const match = screen.getByRole("button", { name: before, exact: true });
  await expect.element(match).toBeVisible();
  const trigger = match
    .elements()
    .find((node) => node.getAttribute("data-slot") === "popover-trigger");
  if (!(trigger instanceof HTMLElement)) throw new Error("Missing board project trigger");
  await page.elementLocator(trigger).click();
  await page.getByRole("button", { name: after, exact: true }).click();
  await expect.element(screen.getByRole("button", { name: after, exact: true })).toBeVisible();
}

it("restores the prior project's task scope when returning from a board conversation", async () => {
  using _storage = arrangeStorage();
  await page.viewport(960, 720);
  const router = makeRouter();
  await using screen = await render(<RouterProvider router={router} />, { router: false });
  const originalIndex = router.state.location.state.__TSR_index;
  await chooseHistoryProject(screen, "All projects", "Beta project");
  expect(router.state.location.href).toBe("/agent-board");
  expect(router.state.location.state.__TSR_index).toBe(originalIndex);
  await expect
    .element(screen.getByRole("button", { name: new RegExp(taskTitle) }))
    .not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("button", { name: new RegExp(remoteTaskTitle) }))
    .toBeVisible();
  await screen.getByRole("button", { name: /^Threads 1$/ }).click();
  const remoteLink = screen.getByRole("link", { name: new RegExp(remoteTitle) });
  await expect.element(remoteLink).toHaveAttribute("href", "/beta-fixture/same-fixture-thread");
  (remoteLink.element() as HTMLAnchorElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(screen.getByText("Synthetic conversation destination")).toBeVisible();
  expect(router.state.location.href).toBe("/beta-fixture/same-fixture-thread");
  expect(router.state.location.state.__TSR_index).toBe(originalIndex + 1);

  router.history.back();
  await expect.poll(() => router.state.location.pathname).toBe("/agent-board");
  await expect.element(screen.getByRole("searchbox", { name: "Search tasks" })).toBeVisible();
  expect(router.state.location.href).toBe("/agent-board");
  expect(router.state.location.state.__TSR_index).toBe(originalIndex);
  const trigger = screen.container.querySelector(
    '[data-workspace-filters] [data-slot="popover-trigger"]',
  );
  expect(trigger?.textContent, "return restores the project filter on this history entry").toBe(
    "Beta project",
  );
  await expect
    .element(screen.getByRole("button", { name: new RegExp(taskTitle) }))
    .not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("button", { name: new RegExp(remoteTaskTitle) }))
    .toBeVisible();

  await router.navigate({
    to: "/$environmentId/$threadId",
    params: { environmentId: alpha, threadId: sharedThread },
  });
  await expect.element(screen.getByText("Synthetic conversation destination")).toBeVisible();
  await router.navigate({ to: "/agent-board" });
  await expect
    .element(screen.getByRole("button", { name: "All projects", exact: true }))
    .toBeVisible();
  await expect.element(screen.getByRole("button", { name: new RegExp(taskTitle) })).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: new RegExp(remoteTaskTitle) }))
    .toBeVisible();
  expect(localStorage.getItem(boardKey)).toBe(boardFixture);
  expect(startTurn).not.toHaveBeenCalled();
});

it("keeps a deep-link project on fresh entry but remembers an explicit clear on that entry", async () => {
  using _storage = arrangeStorage();
  await page.viewport(960, 720);
  const query = new URLSearchParams({ project: `${beta}:${sharedProject}` });
  const originalHref = `/agent-board?${query}`;
  const router = makeRouter(originalHref);
  await using screen = await render(<RouterProvider router={router} />, { router: false });
  const originalIndex = router.state.location.state.__TSR_index;
  await expect
    .element(screen.getByRole("button", { name: "Beta project", exact: true }))
    .toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: new RegExp(taskTitle) }))
    .not.toBeInTheDocument();
  await screen.getByRole("button", { name: "Clear filters", exact: true }).click();
  await expect
    .element(screen.getByRole("button", { name: "All projects", exact: true }))
    .toBeVisible();
  await expect.element(screen.getByRole("searchbox", { name: "Search tasks" })).toHaveFocus();
  expect(router.state.location.href).toBe(originalHref);
  expect(router.state.location.state.__TSR_index).toBe(originalIndex);
  await screen.getByRole("button", { name: /^Threads 15$/ }).click();
  await screen.getByRole("link", { name: new RegExp(linkedTitle) }).click();
  await expect.element(screen.getByText("Synthetic conversation destination")).toBeVisible();
  router.history.back();
  await expect.poll(() => router.state.location.pathname).toBe("/agent-board");
  await expect.element(screen.getByRole("searchbox", { name: "Search tasks" })).toBeVisible();
  expect(router.state.location.href).toBe(originalHref);
  const trigger = screen.container.querySelector(
    '[data-workspace-filters] [data-slot="popover-trigger"]',
  );
  expect(trigger?.textContent, "return preserves an explicitly cleared project override").toBe(
    "All projects",
  );
  await expect.element(screen.getByRole("button", { name: new RegExp(taskTitle) })).toBeVisible();
  await expect
    .element(screen.getByRole("button", { name: new RegExp(remoteTaskTitle) }))
    .toBeVisible();
  expect(localStorage.getItem(boardKey)).toBe(boardFixture);
  expect(startTurn).not.toHaveBeenCalled();
});

async function refineConversationList(
  width: number,
  height: number,
  capture?: (region: Element) => Promise<void>,
) {
  using _storage = arrangeStorage();
  const previousStyle = readUiStylePreferences();
  try {
    await page.viewport(width, height);
    await act(() =>
      updateUiStylePreferences({
        uiStyle: "liquid-glass",
        reducedMotion: true,
        reducedTransparency: false,
      }),
    );
    const router = makeRouter();
    await using screen = await renderIsolatedBoard(router, "en");
    const region = screen.getByRole("region", { name: "Threads", exact: true });
    await region.getByRole("button", { name: /^Threads 15$/ }).click();
    const search = region.getByRole("searchbox", { name: "Search threads" });
    const list = region.getByRole("list");
    const listElement = list.element() as HTMLUListElement;
    await expect.element(list.getByRole("listitem")).toHaveLength(12);
    (search.element() as HTMLInputElement).focus();
    listElement.scrollTop = listElement.scrollHeight;
    await expect.poll(() => listElement.scrollTop).toBeGreaterThan(100);
    await search.fill("Older synthetic");
    await expect.element(list.getByRole("listitem")).toHaveLength(12);
    const first = list.getByRole("link", { name: /^Older synthetic thread 12 / });
    await expect.element(first).toBeInTheDocument();
    expect(listElement.firstElementChild?.contains(first.element())).toBe(true);
    if (capture) {
      await capture(region.element());
      return;
    }
    const firstBox = first.element().getBoundingClientRect();
    const firstOffset = Math.round(firstBox.top - listElement.getBoundingClientRect().top);
    expect(
      listElement.scrollTop,
      `refining the conversation query must reveal its first result (first row offset ${firstOffset}px)`,
    ).toBe(0);
    expect(firstBox.top).toBeGreaterThanOrEqual(listElement.getBoundingClientRect().top);
    await expect.element(search).toHaveFocus();
    await userEvent.keyboard("{Tab}");
    await expect.element(first).toHaveFocus();
    expect(first.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
      listElement.getBoundingClientRect().top,
    );
    await userEvent.keyboard("{Enter}");
    await expect.element(screen.getByText("Synthetic conversation destination")).toBeVisible();
    expect(router.state.location.pathname).toBe("/alpha-fixture/older-11");
    expect(localStorage.getItem(boardKey)).toBe(boardFixture);
    expect(startTurn).not.toHaveBeenCalled();
  } finally {
    await act(() => updateUiStylePreferences(previousStyle));
  }
}

it.each([
  { width: 390, height: 620 },
  { width: 1024, height: 720 },
])("reveals the first refined conversation result at $width px", ({ width, height }) =>
  refineConversationList(width, height),
);

it.each([
  { width: 390, height: 620, uiStyle: "liquid-glass" },
  { width: 1024, height: 720, uiStyle: "flat" },
] as const)(
  "can collapse a partially revealed board conversation list at $width px",
  async ({ width, height, uiStyle }) => {
    using _storage = arrangeStorage();
    const prefs = readUiStylePreferences();
    extraOlderCount.current = 14;
    try {
      await page.viewport(width, height);
      await act(() =>
        updateUiStylePreferences({ uiStyle, reducedMotion: true, reducedTransparency: false }),
      );
      const router = makeRouter();
      await using screen = await renderIsolatedBoard(router, "en");
      const region = screen.getByRole("region", { name: "Threads", exact: true });
      await region.getByRole("button", { name: /^Threads 29$/ }).click();
      const rows = region.getByRole("listitem");
      const list = region.getByRole("list").element() as HTMLUListElement;
      const more = region.getByRole("button", { name: "Show more", exact: true });
      const fewer = region.getByRole("button", { name: "Show fewer", exact: true });
      await expect.element(rows).toHaveLength(12);
      await expect.element(fewer).not.toBeInTheDocument();
      (more.element() as HTMLElement).focus();
      await userEvent.keyboard("{Enter}");
      await expect.element(rows).toHaveLength(24);
      await expect.element(more).toBeVisible();
      expect(
        fewer.elements().length,
        "Show fewer must be available before all 29 threads have been exposed",
      ).toBe(1);
      for (const control of [more, fewer]) {
        const bounds = control.element().getBoundingClientRect();
        expect(bounds.left).toBeGreaterThanOrEqual(0);
        expect(bounds.right).toBeLessThanOrEqual(width);
      }
      await userEvent.keyboard("{Tab}");
      await expect.element(fewer).toHaveFocus();
      await userEvent.keyboard("{Enter}");
      await expect.element(rows).toHaveLength(12);
      await expect.element(more).toHaveFocus();
      await expect.element(fewer).not.toBeInTheDocument();
      expect(list.scrollTop).toBe(0);
      await userEvent.keyboard("{Enter}");
      await expect.element(rows).toHaveLength(24);
      await userEvent.keyboard("{Enter}");
      await expect.element(rows).toHaveLength(29);
      await expect.element(fewer).toHaveFocus();
      await expect.element(more).not.toBeInTheDocument();
      await userEvent.keyboard("{Enter}");
      await expect.element(rows).toHaveLength(12);
      await expect.element(more).toHaveFocus();
      const search = region.getByRole("searchbox", { name: "Search threads" });
      await search.fill("Older synthetic");
      await expect.element(rows).toHaveLength(12);
      await more.click();
      await expect.element(rows).toHaveLength(24);
      await fewer.click();
      await expect.element(rows).toHaveLength(12);
      await expect.element(search).toHaveValue("Older synthetic");
      expect(router.state.location.pathname).toBe("/agent-board");
      expect(localStorage.getItem(boardKey)).toBe(boardFixture);
      expect(startTurn).not.toHaveBeenCalled();
    } finally {
      extraOlderCount.current = 0;
      await act(() => updateUiStylePreferences(prefs));
    }
  },
);

it.each([390, 960])(
  "restores the thread search and revealed page after returning from a board thread at %i px",
  async (width) => {
    using _storage = arrangeStorage();
    await page.viewport(width, 720);
    const router = makeRouter();
    await using screen = await render(<RouterProvider router={router} />, { router: false });
    const originalIndex = router.state.location.state.__TSR_index;
    await screen.getByRole("button", { name: /^Threads 15$/ }).click();
    const region = screen.getByRole("region", { name: "Threads", exact: true });
    const search = region.getByRole("searchbox", { name: "Search threads" });
    await search.fill("Alpha");
    const target = region.getByRole("link", { name: /Older synthetic thread 2\b/ });
    await expect.element(target).not.toBeInTheDocument();
    await region.getByRole("button", { name: "Show more", exact: true }).click();
    await expect.element(target).toBeVisible();
    if (width === 390) await target.click();
    else {
      (target.element() as HTMLAnchorElement).focus();
      await userEvent.keyboard("{Enter}");
    }
    await expect.element(screen.getByText("Synthetic conversation destination")).toBeVisible();
    const threadHref = router.state.location.href;
    expect(router.state.location.state.__TSR_index).toBe(originalIndex + 1);
    router.history.back();
    await expect.poll(() => router.state.location.pathname).toBe("/agent-board");
    await expect.element(screen.getByRole("searchbox", { name: "Search tasks" })).toBeVisible();
    expect(search.query(), "return keeps the open thread panel").not.toBeNull();
    await expect.element(search).toHaveValue("Alpha");
    expect(region.getByRole("list").element().scrollTop).toBeGreaterThan(0);
    await expect.element(target).toHaveAttribute("href", threadHref);
    expect(router.state.location.href).toBe("/agent-board");
    expect(router.state.location.state.__TSR_index).toBe(originalIndex);
    await router.navigate({ href: threadHref });
    await expect.element(screen.getByText("Synthetic conversation destination")).toBeVisible();
    await router.navigate({ to: "/agent-board" });
    await expect
      .element(screen.getByRole("button", { name: /^Threads 15$/ }))
      .toHaveAttribute("aria-expanded", "false");
    expect(localStorage.getItem(boardKey)).toBe(boardFixture);
    expect(startTurn).not.toHaveBeenCalled();
  },
);
