import { CommandId, EnvironmentId, MessageId, ProjectId, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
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
import { environmentSummaries } from "../../state/presentation";
import { render } from "../../../test/render";
import { Route as agentBoardFileRoute } from "../../routes/_chat.agent-board";
import { SpacesPage } from "../../workspace/SpacesPage";
import { HomePage } from "../../workspace/HomePage";
import { getThemeSnapshot, setAppearanceMode } from "../../hooks/useTheme";
import { readUiStylePreferences, updateUiStylePreferences } from "../../workspace/uiStyleStore";
import type { BoardTask } from "./boardState";

const { startTurn, scopeLabels } = vi.hoisted(() => ({ startTurn: vi.fn(), scopeLabels: { mode: "normal" } }));
const alphaEnvironment = EnvironmentId.make("alpha-env");
const otherEnvironment = EnvironmentId.make("other-env");
const projectId = ProjectId.make("shared-project-id");
const siblingProjectId = ProjectId.make("sibling-id");
const instanceId = ProviderInstanceId.make("fixture-provider");
const alphaKey = `${alphaEnvironment}:${projectId}`;
const remoteKey = `${otherEnvironment}:${projectId}`;
const siblingKey = `${alphaEnvironment}:${siblingProjectId}`;
const alphaTask = "task-alpha";

vi.mock("../../state/entities", () => ({
  useThreadProjection: () => undefined,
  // Deliberately put a project with the same ID but a different environment first.
  useProjects: () => [
    {
      id: projectId,
      environmentId: otherEnvironment,
      title: scopeLabels.mode === "normal" ? "Remote space" : "Shared synthesis",
      workspaceRoot: "/fixture-remote",
      defaultModelSelection: { instanceId, model: "fixture" },
    },
    {
      id: projectId,
      environmentId: alphaEnvironment,
      title: scopeLabels.mode === "normal" ? "Alpha space" : "Shared synthesis",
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
vi.mock(import("@effect/atom-react"), async (original) => {
  const actual=await original();
  return {
    ...actual,
    useAtomValue: ((atom: Parameters<typeof actual.useAtomValue>[0]) =>
      atom===environmentSummaries.identitiesAtom && scopeLabels.mode!=="normal"
        ? [{environmentId:otherEnvironment,label:scopeLabels.mode==="unsafe"?"/synthetic/HiddenLabel":"Remote workstation"},
           {environmentId:alphaEnvironment,label:scopeLabels.mode==="identical"?"Remote workstation":"Local workstation"}]
        : actual.useAtomValue(atom)) as typeof actual.useAtomValue,
  };
});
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
const boardFixture = JSON.stringify(
  [
    { id: alphaTask, environmentId: alphaEnvironment, projectId, title: "Alpha scope task" },
    { id: "task-remote", environmentId: otherEnvironment, projectId, title: "Remote scope task" },
    {
      id: "task-sibling",
      environmentId: alphaEnvironment,
      projectId: siblingProjectId,
      title: "Sibling scope task",
    },
  ].map((task) => ({
    ...task,
    goal: "Verify project context",
    acceptance: "Do not run or save",
    decision: "open",
    attempts: [],
  })),
);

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
  const home = createRoute({ getParentRoute: () => shell, path: "/home", component: HomePage });
  const { validateSearch, component } = agentBoardFileRoute.options;
  if (!validateSearch || !component)
    throw new Error("Agent Board route must expose its validator and component");
  const board = createRoute({
    getParentRoute: () => shell,
    path: "/agent-board",
    validateSearch,
    component,
  });
  return createRouter({
    routeTree: root.addChildren([shell.addChildren([spaces, home, board])]),
    history: createMemoryHistory({ initialEntries: [entry] }),
    disableGlobalCatchBoundary: true,
  });
}

it("retains the owning Space behind a task and defaults new drafts to it", async () => {
  using _storage = arrangeStorage();
  const router = makeRouter("/spaces");
  await page.viewport(1280, 820);
  await using screen = await render(<RouterProvider router={router} />, { router: false });
  await screen.getByRole("button", { name: /^Alpha space/ }).click();
  const card = screen.getByRole("link", { name: /^Alpha scope task/ });
  await expect.element(card).toBeVisible();
  (card.element() as HTMLAnchorElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => router.state.location.pathname).toBe("/agent-board");
  const inspector = screen.getByRole("complementary", { name: "Task details" });
  await expect
    .element(inspector.getByRole("heading", { name: "Alpha scope task", exact: true }))
    .toBeVisible();
  await expect.element(inspector).toHaveFocus();
  expect(router.state.location.search).toEqual({ task: alphaTask, project: alphaKey });

  const table = screen.getByRole("table");
  await expect.element(table.getByText("Alpha scope task", { exact: true })).toBeVisible();
  await expect
    .element(table.getByText("Remote scope task", { exact: true }))
    .not.toBeInTheDocument();
  await expect
    .element(table.getByText("Sibling scope task", { exact: true }))
    .not.toBeInTheDocument();

  const newTask = screen
    .getByRole("button", { name: "New task", exact: true })
    .filter({ hasText: "New task" });
  await newTask.click();
  const modal = page.getByRole("dialog", { name: "New task" });
  await expect
    .element(modal.getByRole("button", { name: "Alpha space", exact: true }))
    .toBeVisible();
  await expect
    .element(modal.getByRole("button", { name: "Remote space", exact: true }))
    .not.toBeInTheDocument();
  await modal.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect.element(modal).not.toBeInTheDocument();
  await expect
    .element(inspector.getByRole("heading", { name: "Alpha scope task", exact: true }))
    .toBeVisible();
  expect(localStorage.getItem(boardKey)).toBe(boardFixture);
  expect(startTurn).not.toHaveBeenCalled();
}, 20000);

it.each([
  { requested: alphaKey, scoped: true },
  { requested: remoteKey, scoped: false },
  { requested: siblingKey, scoped: false },
  { requested: undefined, scoped: false },
])(
  "uses a board link's project only when it owns the task ($requested)",
  async ({ requested, scoped }) => {
    using _storage = arrangeStorage();
    const search = new URLSearchParams({ task: alphaTask });
    if (requested) search.set("project", requested);
    const router = makeRouter(`/agent-board?${search}`);
    await page.viewport(1280, 820);
    await using screen = await render(<RouterProvider router={router} />, { router: false });
    const inspector = screen.getByRole("complementary", { name: "Task details" });
    await expect
      .element(inspector.getByRole("heading", { name: "Alpha scope task", exact: true }))
      .toBeVisible();
    const table = screen.getByRole("table");
    await expect.element(table.getByText("Alpha scope task", { exact: true })).toBeVisible();
    for (const label of ["Remote scope task", "Sibling scope task"]) {
      const task = table.getByText(label, { exact: true });
      if (scoped) await expect.element(task).not.toBeInTheDocument();
      else await expect.element(task).toBeVisible();
    }
    expect(localStorage.getItem(boardKey)).toBe(boardFixture);
    expect(startTurn).not.toHaveBeenCalled();
  },
  20000,
);

const handoffText = "Fixture handoff: verify the pending inventory check.";
const remoteHandoffText = "Fixture handoff from the separate remote project.";
const handoffFixture = JSON.stringify(
  JSON.parse(boardFixture).map((task: { id: string }) => ({
    ...task,
    ...(task.id === alphaTask ? { handoffSummary: handoffText } : {}),
    ...(task.id === "task-remote" ? { handoffSummary: remoteHandoffText } : {}),
  })),
);

it("opens a handoff task from its own Space summary without dispatching", async () => {
  using _storage = arrangeStorage();
  localStorage.setItem(boardKey, handoffFixture);
  const initialSpacesState = localStorage.getItem("t3code:spaces:v1");
  const router = makeRouter("/spaces");
  await page.viewport(1280, 820);
  await using screen = await render(<RouterProvider router={router} />, { router: false });
  await screen.getByRole("button", { name: /^Alpha space/ }).click();

  const summary = screen.getByText(handoffText, { exact: true });
  await expect.element(summary).toBeVisible();
  await expect
    .element(screen.getByText(remoteHandoffText, { exact: true }))
    .not.toBeInTheDocument();
  const handoffCard = summary.element().parentElement!;
  const title = page
    .elementLocator(handoffCard)
    .getByRole("link", { name: "Alpha scope task", exact: true });
  expect(title.query(), "the displayed handoff needs its own exact task link").not.toBeNull();
  expect(new URL((title.element() as HTMLAnchorElement).href).searchParams.get("task")).toBe(
    alphaTask,
  );
  expect(new URL((title.element() as HTMLAnchorElement).href).searchParams.get("project")).toBe(
    alphaKey,
  );

  const note = screen.getByRole("textbox", {
    name: "Record an architectural decision or handoff note for this space...",
  });
  (note.element() as HTMLInputElement).focus({ preventScroll: true });
  await userEvent.tab();
  await expect.element(title).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => router.state.location.pathname).toBe("/agent-board");
  const inspector = screen.getByRole("complementary", { name: "Task details" });
  await expect
    .element(inspector.getByRole("heading", { name: "Alpha scope task", exact: true }))
    .toBeVisible();
  expect(router.state.location.search).toEqual({ task: alphaTask, project: alphaKey });
  const table = screen.getByRole("table");
  await expect.element(table.getByText("Alpha scope task", { exact: true })).toBeVisible();
  await expect
    .element(table.getByText("Remote scope task", { exact: true }))
    .not.toBeInTheDocument();
  expect(localStorage.getItem(boardKey)).toBe(handoffFixture);
  expect(localStorage.getItem("t3code:spaces:v1")).toBe(initialSpacesState);
  expect(startTurn).not.toHaveBeenCalled();
});

it("closes the old inspector only when explicitly changing to a different owning project", async () => {
  using _storage = arrangeStorage();
  const initial = `/agent-board?${new URLSearchParams({ task: alphaTask, project: alphaKey })}`;
  const router = makeRouter(initial);
  await page.viewport(1390, 820);
  await using screen = await render(<RouterProvider router={router} />, { router: false });
  const inspector = screen.getByRole("complementary", { name: "Task details" });
  const alphaHeading = inspector.getByRole("heading", { name: "Alpha scope task", exact: true });
  await expect.element(alphaHeading).toBeVisible();
  const selectProject = async (currentLabel: string, nextLabel: string) => {
    const trigger = screen.getByRole("button", { name: currentLabel, exact: true });
    await trigger.click();
    const popup = page.elementLocator(document.body).getByRole("dialog");
    const option = popup.getByRole("button", { name: nextLabel, exact: true });
    await expect.element(option).toBeVisible();
    (option.element() as HTMLButtonElement).focus();
    await userEvent.keyboard("{Enter}");
    return screen.getByRole("button", { name: nextLabel, exact: true });
  };

  await selectProject("Alpha space", "Alpha space");
  await expect.element(alphaHeading).toBeVisible();
  const search = screen.getByRole("searchbox", { name: "Search tasks" });
  await search.fill("not a task");
  await expect.element(alphaHeading).toBeVisible();
  await search.fill("");
  await selectProject("Alpha space", "All projects");
  await expect.element(alphaHeading).toBeVisible();

  const remoteTrigger = await selectProject("All projects", "Remote space");
  const table = screen.getByRole("table");
  const remote = table.getByRole("button", { name: "Remote scope task", exact: true });
  await expect.element(remote).toBeVisible();
  await expect
    .element(table.getByText("Alpha scope task", { exact: true }))
    .not.toBeInTheDocument();
  expect(
    inspector.query(),
    "the old project inspector must close after the explicit scope change",
  ).toBeNull();
  await expect.element(remoteTrigger).toHaveFocus();
  expect(router.state.location.search).toEqual({ task: alphaTask, project: alphaKey });
  expect(router.history.location.state.agentBoardProjectFilter).toBe(
    JSON.stringify([otherEnvironment, projectId]),
  );

  await remote.click();
  await expect
    .element(inspector.getByRole("heading", { name: "Remote scope task", exact: true }))
    .toBeVisible();
  expect(localStorage.getItem(boardKey)).toBe(boardFixture);
  expect(startTurn).not.toHaveBeenCalled();
}, 20000);

const homeViews = [
  {width:390, theme:"liquid-glass", pointer:false},
  {width:1390, theme:"flat", pointer:true},
] as const;

function arrangeHomeReviewTasks() {
  const storage = arrangeStorage();
  const realFixture = JSON.parse(boardFixture).map((task: BoardTask) => ({
    ...task,
    attempts: [{
      threadId: ThreadId.make("fixture-review-thread-" + task.id),
      commandId: CommandId.make("fixture-review-command-" + task.id),
      messageId: MessageId.make("fixture-review-message-" + task.id),
      model: {instanceId, model:"fixture"},
      role:"review", text:"Synthetic handoff only", worktree:false,
      createdAt:"2026-03-01T00:00:00Z", launch:"accepted",
    }],
  }));
  const orphan = {...realFixture[0], id:"task-removed-project", projectId:ProjectId.make("removed-space"), title:"Unlisted task"};
  const taskJson = JSON.stringify([...realFixture,orphan]);
  localStorage.setItem(boardKey,taskJson);
  return {taskJson,[Symbol.dispose](){storage[Symbol.dispose]();}};
}

it.each(homeViews)("opens the exact pending review from Home at $width px", async ({width,theme,pointer}) => {
  using fixture = arrangeHomeReviewTasks();
  const preferences = readUiStylePreferences();
  const appearance = getThemeSnapshot().appearanceMode;
  try {
    await page.viewport(width,844);
    setAppearanceMode(theme==="flat"?"light":"dark");
    updateUiStylePreferences({uiStyle:theme,reducedTransparency:false,reducedMotion:true});
    const router = makeRouter("/home");
    await using screen = await render(
      <div style={{height:"100dvh", width:"100%"}}><RouterProvider router={router} /></div>,
      {router:false},
    );
    const card = screen.getByRole("article",{name:"Alpha scope task",exact:true});
    const action = card.getByRole("link",{name:"Review task",exact:true});
    await expect.element(action).toBeVisible();
    const anchor = action.element() as HTMLAnchorElement;
    expect(anchor.querySelector("button")).toBeNull();
    if (pointer) await action.click();
    else {
      anchor.focus();
      await userEvent.tab();
      await expect.element(card.getByRole("button",{name:"Snooze for 1 hour",exact:true})).toHaveFocus();
      await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
      await expect.element(action).toHaveFocus();
      await userEvent.keyboard("{Enter}");
    }
    await expect.poll(() => router.state.location.pathname).toBe("/agent-board");
    expect(router.state.location.search,
      "the exact task and owning environment/project must survive the real Home review link").toEqual({task:alphaTask,project:alphaKey});
    const inspector=screen.getByRole("complementary",{name:"Task details"});
    await expect.element(inspector.getByRole("heading",{name:"Alpha scope task",exact:true})).toBeVisible();
    const table=screen.getByRole("table");
    await expect.element(table.getByText("Remote scope task",{exact:true})).not.toBeInTheDocument();
    expect(localStorage.getItem(boardKey)).toBe(fixture.taskJson);
    expect(startTurn).not.toHaveBeenCalled();
  } finally {
    setAppearanceMode(appearance);
    updateUiStylePreferences(preferences);
  }
});

it("does not route an unavailable project's Home review to a different accessible project", async () => {
  using fixture=arrangeHomeReviewTasks();
  const router=makeRouter("/home");
  await using screen=await render(<RouterProvider router={router} />,{router:false});
  const card=screen.getByRole("article",{name:"Unlisted task",exact:true});
  const action=card.getByRole("link",{name:"Review task",exact:true});
  await expect.element(action).toHaveAttribute("href","/agent-board");
  expect(localStorage.getItem(boardKey)).toBe(fixture.taskJson);
  expect(startTurn).not.toHaveBeenCalled();
});

const filterChoices = [
  { width: 390, theme: "liquid-glass", action: "filter" },
  { width: 1390, theme: "flat", action: "new task" },
] as const;

it.each(filterChoices)("disambiguates same-named scoped projects in $action", async ({width,theme,action}) => {
  using _storage=arrangeStorage();
  const appearance=getThemeSnapshot().appearanceMode;
  const prefs=readUiStylePreferences();
  scopeLabels.mode="duplicate";
  try {
    await page.viewport(width,844);
    setAppearanceMode(theme==="flat"?"light":"dark");
    updateUiStylePreferences({uiStyle:theme,reducedTransparency:false,reducedMotion:true});
    const router=makeRouter(`/agent-board?project=${encodeURIComponent(alphaKey)}`);
    await using screen=await render(<div style={{height:"100dvh",width:"100%"}}><RouterProvider router={router}/></div>,{router:false});
    const title=action==="filter"?screen:page.getByRole("dialog",{name:"New task",exact:true});
    if (action==="new task") await screen.getByRole("button",{name:"New task",exact:true}).filter({hasText:"New task"}).click();
    const trigger=title.getByRole("button",{name:/^Shared synthesis(?: · Local workstation)?$/});
    await expect.element(trigger).toBeVisible();
    (trigger.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    await expect.poll(()=>document.querySelectorAll('[data-slot="popover-popup"][data-open]').length).toBe(1);
    const popup=document.querySelector<HTMLElement>('[data-slot="popover-popup"][data-open]');
    expect(popup).not.toBeNull();
    const options=[...popup!.querySelectorAll("button")];
    const labels=options.map((node)=>node.textContent?.trim());
    expect(labels).toContain("Shared synthesis · Remote workstation");
    expect(labels).toContain("Shared synthesis · Local workstation");
    expect(labels).toContain("Sibling space");
    const target=options.find((node)=>node.textContent?.trim()==="Shared synthesis · Remote workstation")!;
    target.focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(title.getByRole("button",{name:"Shared synthesis · Remote workstation",exact:true})).toBeVisible();
    if (action==="filter") {
      await expect.element(screen.getByRole("table").getByText("Remote scope task",{exact:true})).toBeVisible();
      await expect.element(screen.getByRole("table").getByText("Alpha scope task",{exact:true})).not.toBeInTheDocument();
      const selected=title.getByRole("button",{name:"Shared synthesis · Remote workstation",exact:true}).element();
      const priority=screen.getByRole("button",{name:"All priorities",exact:true});
      await expect.element(priority).toBeVisible();
      const rect=selected.getBoundingClientRect();
      const priorityRect=priority.element().getBoundingClientRect();
      expect(Math.abs(rect.top-priorityRect.top),"Selected project and priority stay on the same 390px row").toBeLessThan(2);
      expect(rect.right).toBeLessThanOrEqual(priorityRect.left);
      const scope=[...selected.querySelectorAll('span[aria-hidden="true"] span')].find((el)=>el.textContent==="Remote workstation");
      expect(scope?.getBoundingClientRect().width,"Visible mobile environment hint").toBeGreaterThan(0);
      (priority.element() as HTMLElement).focus();
      await userEvent.keyboard("{Enter}");
      await expect.element(page.getByRole("button",{name:/P0 · High/})).toBeVisible();
      await userEvent.keyboard("{Escape}");
    } else {
      await page.getByRole("dialog").getByRole("button",{name:"Cancel",exact:true}).click();
      await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
      await expect.element(screen.getByRole("table").getByText("Alpha scope task",{exact:true})).toBeVisible();
    }
    expect(localStorage.getItem(boardKey)).toBe(boardFixture);
    expect(startTurn).not.toHaveBeenCalled();
  } finally {
    scopeLabels.mode="normal";
    setAppearanceMode(appearance);
    updateUiStylePreferences(prefs);
  }
},20000);
