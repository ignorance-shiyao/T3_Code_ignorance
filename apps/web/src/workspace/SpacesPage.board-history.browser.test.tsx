import { RegistryContext } from "@effect/atom-react";
import * as Atom from "effect/reactivity/Atom";
import { appAtomRegistry } from "../rpc/atomRegistry";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { act, render } from "../../test/render";
import { useComposerDraftStore } from "../composerDraftStore";
import { Route as spacesFileRoute } from "../routes/_chat.spaces";
import { getThemeSnapshot, setAppearanceMode } from "../hooks/useTheme";
import { readUiStylePreferences, updateUiStylePreferences } from "./uiStyleStore";

const fixtureHistory = vi.hoisted(() => ({
  projectVisible: true,
  threadAtom: null as Atom.Writable<readonly FixtureThread[], readonly FixtureThread[]> | null,
}));
interface FixtureThread {
  readonly id: string;
  readonly environmentId: string;
  readonly projectId: string;
  readonly title: string;
  readonly updatedAt: string;
  readonly hasPendingApprovals?: boolean;
  readonly hasPendingUserInput?: boolean;
}
const localEnvironment = EnvironmentId.make("fixture-space-local");
const remoteEnvironment = EnvironmentId.make("fixture-space-remote");
const projectId = ProjectId.make("fixture-shared-project-id");
const localTitle = "Local synthesis";
const remoteTitle = "Remote synthesis";
const { readProjectFile, startTurn } = vi.hoisted(() => ({
  readProjectFile: vi.fn(async () => null),
  startTurn: vi.fn(),
}));
vi.mock("../lib/t3ProjectFileDefaults", () => ({
  readT3ProjectFile: readProjectFile,
  peekT3ProjectFile: () => null,
}));
vi.mock(import("../state/use-orchestration-command"), async (original) => ({
  ...(await original()),
  useOrchestrationCommand: () => startTurn,
}));
vi.mock(import("../state/entities"), async (original) => {
  const actual = await original();
  const defaults = {
    id: projectId,
    defaultModelSelection: null,
    scripts: [],
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  };
  const projects: ReturnType<typeof actual.useProjects> = [
    {
      ...defaults,
      environmentId: localEnvironment,
      title: localTitle,
      workspaceRoot: "/fixture/local-synthesis",
    },
    {
      ...defaults,
      environmentId: remoteEnvironment,
      title: remoteTitle,
      workspaceRoot: "/fixture/remote-synthesis",
    },
  ];
  const available = () => (fixtureHistory.projectVisible ? projects : projects.slice(0, 1));
  return { ...actual, useProjects: available, readProjects: available };
});

vi.mock("../state/threads", async (original) => {
  const actual = await original<typeof import("../state/threads")>();
  const atom = Atom.make<readonly FixtureThread[]>([]);
  fixtureHistory.threadAtom = atom;
  return {
    ...actual,
    environmentThreadShells: {
      ...actual.environmentThreadShells,
      threadShellsAtom: atom,
      quietThreadShellsAtom: Atom.make([]),
    },
  };
});

function setHistoryShells(threadVisible: boolean) {
  if (!fixtureHistory.threadAtom) throw new Error("Expected read-only synthetic shell fixture");
  appAtomRegistry.set(fixtureHistory.threadAtom, [
    {
      id: "shared-fixture-thread",
      environmentId: localEnvironment,
      projectId,
      title: "Local unrelated conversation",
      updatedAt: "2026-03-02",
    },
    {
      id: "remote-control",
      environmentId: remoteEnvironment,
      projectId,
      title: "Remote unrelated conversation",
      updatedAt: "2026-03-01",
    },
    ...(threadVisible
      ? [
          {
            id: "shared-fixture-thread",
            environmentId: remoteEnvironment,
            projectId,
            title: "Remote review target",
            updatedAt: "2026-02-28",
          },
        ]
      : []),
  ]);
}

function makeRouter() {
  const root = createRootRoute({ component: Outlet });
  const shell = createRoute({ getParentRoute: () => root, id: "_chat", component: Outlet });
  const { component } = spacesFileRoute.options;
  if (!component) throw new Error("Expected the Spaces route component");
  const spaces = createRoute({
    getParentRoute: () => shell,
    path: "/spaces",
    component,
  });
  const board = createRoute({
    getParentRoute: () => shell,
    path: "/agent-board",
    component: () => <h1>Synthetic board destination</h1>,
  });
  return createRouter({
    routeTree: root.addChildren([shell.addChildren([spaces, board])]),
    history: createMemoryHistory({ initialEntries: ["/spaces"] }),
    disableGlobalCatchBoundary: true,
  });
}

vi.mock(import("./decisionQueue"), async (original) => ({
  ...(await original()),
  useBoardTasksSnapshot: (() => [
    {
      id: "task-alpha",
      environmentId: localEnvironment,
      projectId,
      title: "Local unrelated task",
      decision: "open",
      goal: "",
      attempts: [],
    },
    {
      id: "task-beta",
      environmentId: remoteEnvironment,
      projectId,
      title: "Remote release task",
      decision: "open",
      goal: "",
      attempts: [],
      handoffSummary: "Synthetic handoff summary",
    },
  ]) as never,
}));

it.each([
  { width: 390, name: /^Open board$/, task: null, uiStyle: "liquid-glass" },
  { width: 1390, name: /Remote release task/, task: "task-beta", uiStyle: "flat" },
] as const)(
  "restores the originating project after Board Back at $width px",
  async ({ width, name, task, uiStyle }) => {
    await import("../state/threads");
    const atom = fixtureHistory.threadAtom;
    if (!atom) throw new Error("Missing isolated synthetic thread shell");
    const release = appAtomRegistry.mount(atom);
    startTurn.mockClear();
    setHistoryShells(true);
    const previous = readUiStylePreferences();
    const appearance = getThemeSnapshot().appearanceMode;
    const drafts = useComposerDraftStore.getState().draftsByThreadKey;
    try {
      await page.viewport(width, 844);
      setAppearanceMode(uiStyle === "flat" ? "light" : "dark");
      updateUiStylePreferences({ uiStyle, reducedTransparency: false, reducedMotion: true });
      const router = makeRouter();
      await using screen = await render(
        <div className="h-dvh w-full">
          <RegistryContext.Provider value={appAtomRegistry}>
            <RouterProvider router={router} />
          </RegistryContext.Provider>
        </div>,
        { router: false },
      );
      const project = screen.getByRole("button", { name: new RegExp("^" + remoteTitle) });
      await project.click();
      const search = screen.getByRole("searchbox", { name: "Search threads", exact: true });
      await search.fill("review target");
      const main = screen.getByRole("main");
      const links = main.getByRole("link", { name }).elements();
      const link = links[0];
      if (!(link instanceof HTMLAnchorElement))
        throw new Error("Expected the project Board anchor");
      const href = new URL(link.href);
      expect(href.pathname).toBe("/agent-board");
      expect(href.searchParams.get("project")).toBe(`${remoteEnvironment}:${projectId}`);
      expect(href.searchParams.get("task")).toBe(task);
      const entry = router.state.location.state.__TSR_index;
      link.scrollIntoView({ block: "nearest" });
      const observed: { button: number; ctrl: boolean; meta: boolean; prevented: boolean }[] = [];
      const observe = (event: MouseEvent) => {
        if (
          !(event.target instanceof Node) ||
          !link.contains(event.target) ||
          (!event.ctrlKey && !event.metaKey && event.button !== 1)
        )
          return;
        observed.push({
          button: event.button,
          ctrl: event.ctrlKey,
          meta: event.metaKey,
          prevented: event.defaultPrevented,
        });
        // Observe native eligibility without opening a new browser tab in this test.
        event.preventDefault();
      };
      const owner = link.ownerDocument.defaultView!;
      owner.addEventListener("click", observe);
      owner.addEventListener("auxclick", observe);
      try {
        const isMac = /Mac/i.test(navigator.platform);
        const gestures = (
          isMac
            ? [
                ["left", 4],
                ["middle", 0],
              ]
            : [
                ["left", 2],
                ["left", 4],
                ["middle", 0],
              ]
        ) as readonly (readonly ["left" | "middle", number])[];
        const rect = link.getBoundingClientRect();
        for (const [button, modifiers] of gestures) {
          const position = {
            button,
            modifiers,
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
            clickCount: 1,
          };
          await cdp().send("Input.dispatchMouseEvent", { ...position, type: "mousePressed" });
          await cdp().send("Input.dispatchMouseEvent", { ...position, type: "mouseReleased" });
        }
        expect(observed).toEqual([
          ...(isMac ? [] : [{ button: 0, ctrl: true, meta: false, prevented: false }]),
          { button: 0, ctrl: false, meta: true, prevented: false },
          { button: 1, ctrl: false, meta: false, prevented: false },
        ]);
        expect(router.state.location.pathname).toBe("/spaces");
        expect(router.state.location.state.__TSR_index).toBe(entry);
        expect(router.state.location.state.spacesEntryContext).toBeUndefined();
      } finally {
        owner.removeEventListener("click", observe);
        owner.removeEventListener("auxclick", observe);
      }
      link.focus();
      await userEvent.keyboard("{Enter}");
      await expect
        .element(screen.getByRole("heading", { name: "Synthetic board destination" }))
        .toBeVisible();
      expect(router.state.location.state.__TSR_index).toBe(entry + 1);
      expect(new URL(router.state.location.href, location.origin).searchParams.get("project")).toBe(
        `${remoteEnvironment}:${projectId}`,
      );
      expect(new URL(router.state.location.href, location.origin).searchParams.get("task")).toBe(
        task,
      );
      await act(() => router.history.back());
      await expect
        .element(screen.getByRole("heading", { name: "Spaces", exact: true }))
        .toBeVisible();
      expect(router.state.location.state.__TSR_index).toBe(entry);
      expect(router.state.location.href).toBe("/spaces");
      // PHOTO
      expect(
        main.element().querySelector("h2")?.textContent,
        "Back restores the originating scoped project",
      ).toBe(remoteTitle);
      await expect.element(search).toHaveValue("review target");
      await expect
        .element(screen.getByRole("link", { name: "Remote review target", exact: true }))
        .toBeVisible();
      expect(useComposerDraftStore.getState().draftsByThreadKey).toBe(drafts);
      expect(startTurn).not.toHaveBeenCalled();
    } finally {
      setAppearanceMode(appearance);
      updateUiStylePreferences(previous);
      appAtomRegistry.set(atom, []);
      release();
    }
  },
);
