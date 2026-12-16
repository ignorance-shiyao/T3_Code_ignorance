import "~/index.css";

import { EnvironmentId, ProjectId, ProviderInstanceId, ThreadId } from "@t3tools/contracts";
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
import { render } from "../../../test/render";
import { FLEET_STORAGE_KEY } from "../../workspace/fleet/fleetGraph";
import { Route as agentBoardFileRoute } from "../../routes/_chat.agent-board";
import { getThemeSnapshot, setAppearanceMode } from "../../hooks/useTheme";
import { readUiStylePreferences, updateUiStylePreferences } from "../../workspace/uiStyleStore";

const { startTurn } = vi.hoisted(() => ({ startTurn: vi.fn() }));
const environments = [
  EnvironmentId.make("route-fixture-alpha"),
  EnvironmentId.make("route-fixture-beta"),
];
const sharedProject = ProjectId.make("shared-project");
const sharedThread = ThreadId.make("shared-thread");
const instanceId = ProviderInstanceId.make("synthetic-provider");
const model = { instanceId, model: "synthetic-model" };
const time = "2026-12-15T12:00:00Z";
const projectTitles = ["Alpha space", "Beta space"];
const threadTitles = ["Alpha synthetic session", "Beta synthetic session"] as const;
const taskTitles = ["Alpha synthetic task", "Beta synthetic task"] as const;

vi.mock("../../state/entities", () => ({
  useThreadProjection: () => undefined,
  useProjects: () =>
    environments.map((environmentId, index) => ({
      id: sharedProject,
      environmentId,
      title: projectTitles[index],
      workspaceRoot: "/synthetic-unused",
      defaultModelSelection: model,
    })),
}));
vi.mock("../../state/environments", () => ({
  useEnvironments: () => ({
    environments: environments.map((environmentId, index) => ({
      environmentId,
      label: `Synthetic host ${index + 1}`,
      connection: { phase: "offline" },
      relayManaged: false,
    })),
  }),
  useEnvironmentProviders: () => new Map(),
  useEnvironmentIdentities: () => [],
}));
vi.mock("../../state/threads", () => ({
  environmentThreadShells: {
    threadShellsAtom: Atom.make(() =>
      environments.map((environmentId, index) => ({
        environmentId,
        id: sharedThread,
        projectId: sharedProject,
        title: threadTitles[index],
        updatedAt: time,
        modelSelection: model,
        archivedAt: null,
        deletedAt: null,
        settledAt: null,
        settledOverride: null,
        snoozedUntil: null,
        hasPendingApprovals: false,
        hasPendingUserInput: false,
        hasActionableProposedPlan: false,
        lineage: { parentThreadId: null, relationshipToParent: null },
        runtime: { status: "running", pendingBackgroundTasks: [] },
      })),
    ),
    quietThreadShellsAtom: Atom.make([]),
  },
  environmentThreadStateAtom: () => Atom.make(AsyncResult.initial()),
  threadEnvironment: { startTurn: undefined },
}));
vi.mock("../../state/use-orchestration-command", () => ({
  useOrchestrationCommand: () => startTurn,
}));

const boardKey = "t3.agent-board.v1";
const storageKeys = [boardKey, "t3.agent-board.surface-tab.v1", "t3.agent-board.task-layout.v1", FLEET_STORAGE_KEY];
const fixture = JSON.stringify(environments.map((environmentId, index) => ({
  id: `synthetic-task-${index}`,
  environmentId,
  projectId: sharedProject,
  title: taskTitles[index],
  goal: "Validate navigation without starting an attempt",
  acceptance: "Reproduce with synthetic local data only",
  decision: "open",
  priority: index===0?"high":"medium",
  attempts: [{
    threadId: sharedThread, commandId: "synthetic-command", messageId: "synthetic-message",
    model, role: "implementation", text: "Synthetic attempt", worktree: false,
    createdAt: time, launch: "accepted",
  }],
})));

function arrangeStorage() {
  const previous = storageKeys.map((key) => localStorage.getItem(key));
  localStorage.setItem(boardKey, fixture);
  localStorage.setItem(storageKeys[1]!, "board");
  localStorage.setItem(storageKeys[2]!, "list");
  localStorage.removeItem(FLEET_STORAGE_KEY);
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

function makeRouter(scope: number | null) {
  const root = createRootRoute({ component: Outlet });
  const shell = createRoute({ getParentRoute: () => root, id: "_chat", component: Outlet });
  const { validateSearch, component } = agentBoardFileRoute.options;
  if (!validateSearch || !component) throw new Error("Missing Board route contract");
  const board = createRoute({
    getParentRoute: () => shell,
    path: "/agent-board",
    validateSearch,
    component,
  });
  const initial =
    scope === null
      ? "/agent-board"
      : `/agent-board?${new URLSearchParams({ project: `${environments[scope]}:${sharedProject}` })}`;
  return createRouter({
    routeTree: root.addChildren([shell.addChildren([board])]),
    history: createMemoryHistory({ initialEntries: [initial] }),
    disableGlobalCatchBoundary: true,
  });
}

async function openBetaFromTopology(screen: Awaited<ReturnType<typeof render>>) {
  const views = screen.getByRole("tablist", { name: "Orchestration view" });
  await views.getByRole("tab", { name: "Topology", exact: true }).click();
  const topology = screen.getByRole("tabpanel", { name: "Topology", exact: true });
  const card = topology.getByRole("group", { name: threadTitles[1], exact: true });
  await expect.element(card).toBeVisible();
  (card.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  const openTask = topology.getByRole("button", { name: "View on board", exact: true });
  await expect.element(openTask).toBeVisible();
  await expect.element(topology.getByText(taskTitles[1]!, { exact: true })).toBeVisible();
  (openTask.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  const board = screen.getByRole("tabpanel", { name: "Board", exact: true });
  await expect.element(board).toBeVisible();
  const inspector = board.getByRole("complementary", { name: "Task details" });
  await expect
    .element(inspector.getByRole("heading", { name: taskTitles[1], exact: true }))
    .toBeVisible();
  return { board, inspector };
}

it.each([
  { initialScope: 0, own: true, label: "conflicting project" },
  { initialScope: 1, own: true, label: "same project" },
  { initialScope: null, own: false, label: "all projects" },
] as const)("opens the linked topology task on the right Board for $label", async ({ initialScope, own }) => {
  using _storage = arrangeStorage();
  const router = makeRouter(initialScope);
  await page.viewport(1390, 820);
  await using screen = await render(<RouterProvider router={router} />, { router: false });
  const { board, inspector } = await openBetaFromTopology(screen);
  const table = board.getByRole("table");
  const displayedTasks = table.getByRole("button", { name: /^(Alpha|Beta) synthetic task$/ });
  expect(displayedTasks.elements().map((entry) => entry.textContent?.trim()),
    "the linked task's owning project must match the visible Board"
  ).toEqual(own ? [taskTitles[1]] : taskTitles);
  await expect
    .element(board.getByRole("button", { name: own ? "Beta space" : "All projects", exact: true }))
    .toBeVisible();
  await expect.element(inspector).toHaveFocus();
  expect(router.history.location.state.agentBoardProjectFilter).toBe(
    initialScope === 0 ? JSON.stringify([environments[1], sharedProject]) : undefined,
  );
  expect(router.history.length).toBe(1);
  expect(localStorage.getItem(boardKey)).toBe(fixture);
  expect(startTurn).not.toHaveBeenCalled();
}, 20000);

const locatingViews = [
  {width:390,style:"liquid-glass",query:"Alpha synthetic",priority:"All priorities",blockedSearch:true,blockedPriority:false},
  {width:1390,style:"flat",query:" synthetic task ",priority:"P0 · High",blockedSearch:false,blockedPriority:true},
  {width:1390,style:"flat",query:" synthetic task ",priority:"P1 · Medium",blockedSearch:false,blockedPriority:false},
] as const;

it.each(locatingViews)(
  "shows the actual targeted topology task in the current board at $width px (search: $blockedSearch; priority: $blockedPriority)",
  async ({width,style,query,priority,blockedSearch,blockedPriority}) => {
    using _storage=arrangeStorage();
    const prefs=readUiStylePreferences();
    const appearance=getThemeSnapshot().appearanceMode;
    try {
      await page.viewport(width,844);
      setAppearanceMode(style==="flat"?"light":"dark");
      updateUiStylePreferences({uiStyle:style,reducedMotion:true,reducedTransparency:false});
      const router=makeRouter(null);
      await using screen=await render(<div style={{height:"100dvh",width:"100%"}}><RouterProvider router={router}/></div>,{router:false});
      const search=screen.getByRole("searchbox",{name:"Search tasks",exact:true});
      await search.fill(query);
      if (priority!=="All priorities") {
        await screen.getByRole("button",{name:"All priorities",exact:true}).click();
        await page.getByRole("button",{name:priority,exact:true}).click();
      }
      const beta=()=>screen.getByRole("table").getByRole("button",{name:taskTitles[1],exact:true});
      if (blockedSearch||blockedPriority) {
        await expect.element(beta()).not.toBeInTheDocument();
        await expect.element(screen.getByRole("table").getByRole("button",{name:taskTitles[0],exact:true})).toBeVisible();
      } else {
        await expect.element(beta()).toBeVisible();
      }

      const tabs=screen.getByRole("tablist",{name:"Orchestration view"});
      await tabs.getByRole("tab",{name:"Topology",exact:true}).click();
      await tabs.getByRole("tab",{name:"Board",exact:true}).click();
      await expect.element(search).toHaveValue(query);
      await expect.element(screen.getByRole("button",{name:priority,exact:true})).toBeVisible();

      const {inspector}=await openBetaFromTopology(screen);
      expect(beta().elements().length,"The requested Beta task must actually be visible in the Board list alongside its inspector").toBe(1);
      await expect.element(beta()).toBeVisible();
      if (width===390) {
        const table=screen.getByRole("table").element() as HTMLTableElement;
        const wrapper=table.parentElement!;
        const row=beta().element().closest("tr")!;
        expect(wrapper.getBoundingClientRect().height,"The vertically split Board list must not collapse below one task row")
          .toBeGreaterThanOrEqual(row.getBoundingClientRect().height);
        const pane=table.closest(".overflow-auto")!;
        expect((inspector.element() as HTMLElement).scrollTop).toBe(0);
        const button=beta().element();
        const box=button.getBoundingClientRect(), viewport=pane.getBoundingClientRect();
        expect(box.top).toBeGreaterThanOrEqual(viewport.top-1);
        expect(box.bottom).toBeLessThanOrEqual(viewport.bottom+1);
        expect(button.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2))).toBe(true);
      }
      await expect.element(inspector).toHaveFocus();
      await expect.element(search).toHaveValue(blockedSearch?"":query);
      await expect.element(screen.getByRole("button",{name:blockedPriority?"All priorities":priority,exact:true})).toBeVisible();
      expect(router.history.length).toBe(1);
      expect(router.state.location.pathname).toBe("/agent-board");
      expect(localStorage.getItem(boardKey)).toBe(fixture);
      expect(startTurn).not.toHaveBeenCalled();
    } finally {
      updateUiStylePreferences(prefs);
      setAppearanceMode(appearance);
    }
  },
);

it.each([
  { width: 390, style: "liquid-glass", lane: "todo" },
  { width: 390, style: "liquid-glass", lane: "running" },
  { width: 1390, style: "flat", lane: null },
] as const)("opens the linked task in the visible Grid lane at $width px (previous lane: $lane)", async ({width,style,lane}) => {
  using _storage = arrangeStorage();
  localStorage.setItem(storageKeys[2]!, "board");
  const prefs=readUiStylePreferences();
  const appearance=getThemeSnapshot().appearanceMode;
  try {
    await page.viewport(width,844);
    setAppearanceMode(style==="flat"?"light":"dark");
    updateUiStylePreferences({uiStyle:style,reducedMotion:true,reducedTransparency:false});
    const router=makeRouter(null);
    await using screen=await render(<div style={{height:"100dvh",width:"100%"}}><RouterProvider router={router}/></div>,{router:false});
    const status=screen.getByLabelText("Task status", {exact:true});
    const beta=()=>screen.getByRole("button",{name:/Beta synthetic task/});
    const tabs=screen.getByRole("tablist",{name:"Orchestration view"});
    if (lane!==null) {
      await status.selectOptions(lane);
      await tabs.getByRole("tab",{name:"Topology",exact:true}).click();
      await tabs.getByRole("tab",{name:"Board",exact:true}).click();
      await expect.element(status).toHaveValue(lane);
      expect(beta().elements().length).toBe(lane==="running"?1:0);
    } else {
      await expect.element(beta()).toBeVisible();
    }
    const {inspector}=await openBetaFromTopology(screen);
    // R253_FIXED_PHOTO
    expect(beta().elements().length,"The targeted task must be in the currently visible Grid lane").toBe(1);
    await expect.element(beta()).toBeVisible();
    await expect.element(beta()).toHaveAttribute("aria-pressed","true");
    if (lane!==null) {
      await expect.element(status).toHaveValue("running");
      const button=beta().element();
      const box=button.getBoundingClientRect();
      expect(button.contains(document.elementFromPoint(box.left+box.width/2,box.top+box.height/2))).toBe(true);
    }
    await expect.element(inspector).toHaveFocus();
    expect(router.history.length).toBe(1);
    expect(router.state.location.pathname).toBe("/agent-board");
    expect(router.history.location.state.agentBoardProjectFilter).toBeUndefined();
    expect(localStorage.getItem(boardKey)).toBe(fixture);
    expect(startTurn).not.toHaveBeenCalled();
  } finally {
    updateUiStylePreferences(prefs);
    setAppearanceMode(appearance);
  }
},20000);
