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
import { resolveThreadRouteTarget } from "../threadRoutes";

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

function makeRouter(
  initialEntry = "/spaces",
  HomeComponent?: (typeof import("./HomePage"))["HomePage"],
) {
  const root = createRootRoute({ component: Outlet });
  const shell = createRoute({ getParentRoute: () => root, id: "_chat", component: Outlet });
  const { component } = spacesFileRoute.options;
  if (!component) throw new Error("Expected the Spaces route component");
  const spaces = createRoute({
    getParentRoute: () => shell,
    path: "/spaces",
    component,
  });
  const home = createRoute({
    getParentRoute: () => shell,
    path: "/home",
    ...(HomeComponent ? { component: HomeComponent } : {}),
  });
  // The native draft route has no component: the full app normally mounts ChatView in its parent.
  const draft = createRoute({ getParentRoute: () => shell, path: "/draft/$draftId" });
  const chat = createRoute({
    getParentRoute: () => shell,
    path: "/$environmentId/$threadId",
    component: () => <p>Native conversation fixture</p>,
  });
  return createRouter({
    routeTree: root.addChildren([shell.addChildren([spaces, home, draft, chat])]),
    history: createMemoryHistory({ initialEntries: [initialEntry] }),
    disableGlobalCatchBoundary: true,
  });
}

function takeDraft(router: ReturnType<typeof makeRouter>) {
  const target = resolveThreadRouteTarget(router.state.matches.at(-1)?.params ?? {});
  if (target?.kind !== "draft") throw new Error("Expected the native draft route");
  const session = useComposerDraftStore.getState().getDraftSession(target.draftId);
  if (!session) throw new Error("Expected a native draft session");
  return { ...session, draftId: target.draftId };
}

it.each([390, 1390])("opens the selected Space in a native draft at %i px", async (width) => {
  const originalDrafts = useComposerDraftStore.getState();
  try {
    await page.viewport(width, 844);
    const router = makeRouter();
    await using screen = await render(<RouterProvider router={router} />, { router: false });
    const enterProject = async (title: string) => {
      await screen.getByRole("button", { name: new RegExp("^" + title) }).click();
      await expect.element(screen.getByRole("heading", { name: title, exact: true })).toBeVisible();
      const button = screen.getByRole("button", { name: "New thread", exact: true });
      await expect.element(button, { timeout: 2_000 }).toBeVisible();
      (button.element() as HTMLElement).focus();
      await userEvent.keyboard("{Enter}");
      await expect.poll(() => router.state.location.pathname).toMatch(/^\/draft\//);
      return takeDraft(router);
    };
    const remote = await enterProject(remoteTitle);
    expect(remote).toMatchObject({ environmentId: remoteEnvironment, projectId });
    expect(remote.promotedTo ?? null).toBeNull();

    await act(() => router.navigate({ to: "/spaces" }));
    const reused = await enterProject(remoteTitle);
    expect(reused.draftId).toBe(remote.draftId);

    useComposerDraftStore.getState().setPrompt(remote.draftId, "Synthetic unsent notes");
    await act(() => router.navigate({ to: "/spaces" }));
    const newRemote = await enterProject(remoteTitle);
    expect(newRemote.draftId).not.toBe(remote.draftId);
    expect(useComposerDraftStore.getState().getComposerDraft(remote.draftId)?.prompt).toBe(
      "Synthetic unsent notes",
    );

    await act(() => router.navigate({ to: "/spaces" }));
    const local = await enterProject(localTitle);
    expect(local).toMatchObject({ environmentId: localEnvironment, projectId });
    expect(local.draftId).not.toBe(newRemote.draftId);
    expect(local.promotedTo ?? null).toBeNull();
    expect(readProjectFile).not.toHaveBeenCalled(); // Offline fixture hosts are not queried.
    expect(startTurn).not.toHaveBeenCalled();
  } finally {
    useComposerDraftStore.setState(originalDrafts, true);
    readProjectFile.mockClear();
    startTurn.mockClear();
  }
});

const historyCases = [
  { width: 390, css: "liquid-glass", mode: "restore" },
  { width: 1390, css: "flat", mode: "clear" },
  { width: 390, css: "flat", mode: "thread-removed" },
  { width: 390, css: "flat", mode: "project-removed" },
] as const;

it.each(historyCases)(
  "uses only the actual Spaces history entry at $width px ($mode)",
  async ({ width, css, mode }) => {
    fixtureHistory.projectVisible = true;
    await import("../state/threads");
    const releaseShells = fixtureHistory.threadAtom
      ? appAtomRegistry.mount(fixtureHistory.threadAtom)
      : () => {};
    setHistoryShells(true);
    const previous = readUiStylePreferences();
    const appearance = getThemeSnapshot().appearanceMode;
    try {
      await page.viewport(width, 844);
      setAppearanceMode(css === "flat" ? "light" : "dark");
      updateUiStylePreferences({ uiStyle: css, reducedTransparency: false, reducedMotion: true });
      const router = makeRouter();
      await using screen = await render(
        <div style={{ width: "100%", height: "100dvh" }}>
          <RegistryContext.Provider value={appAtomRegistry}>
            <RouterProvider router={router} />
          </RegistryContext.Provider>
        </div>,
        { router: false },
      );
      const entryIndex = router.state.location.state.__TSR_index;
      const threadPath = "/" + remoteEnvironment + "/shared-fixture-thread";
      const project = screen.getByRole("button", { name: /^Remote synthesis/ });
      await project.click();
      const query = screen.getByRole("searchbox", { name: "Search threads", exact: true });
      const target = screen.getByRole("link", { name: /Remote review target/ });
      await query.fill("review target");
      await expect.element(target).toBeVisible();
      if (mode === "clear") {
        await userEvent.keyboard("{Escape}");
        await expect.element(query).toHaveValue("");
        (target.element() as HTMLElement).focus();
      } else {
        await userEvent.tab();
        await expect
          .element(screen.getByRole("button", { name: "Clear search", exact: true }))
          .toHaveFocus();
        await userEvent.tab();
        await expect.element(target).toHaveFocus();
      }
      await userEvent.keyboard("{Enter}");
      await expect.poll(() => router.state.location.pathname).toBe(threadPath);
      await expect
        .element(screen.getByText("Native conversation fixture", { exact: true }))
        .toBeVisible();
      expect(router.state.location.state.__TSR_index).toBe(entryIndex + 1);
      if (mode === "thread-removed") setHistoryShells(false);
      if (mode === "project-removed") fixtureHistory.projectVisible = false;
      await act(() => router.history.back());
      await expect.poll(() => router.state.location.pathname).toBe("/spaces");
      expect(router.state.location.state.__TSR_index).toBe(entryIndex);
      expect(router.state.location.search).toEqual({});
      await expect
        .element(screen.getByRole("heading", { name: "Spaces", exact: true }))
        .toBeVisible();
      const heading = screen.getByRole("main").element().querySelector("h2");
      expect(
        heading?.textContent,
        "Back must restore the visible scoped project, never an unrelated same-ID project",
      ).toBe(mode === "project-removed" ? localTitle : remoteTitle);
      if (mode === "project-removed") {
        await expect.element(project).not.toBeInTheDocument();
        await expect.element(query).toHaveValue("");
        await expect
          .element(screen.getByRole("link", { name: /Local unrelated conversation/ }))
          .toBeVisible();
      } else {
        await expect.element(project).toHaveAttribute("aria-current", "true");
        await expect.element(query).toHaveValue(mode === "clear" ? "" : "review target");
        if (mode === "thread-removed") {
          await expect.element(target).not.toBeInTheDocument();
          await expect.element(screen.getByText("No threads found", { exact: true })).toBeVisible();
        } else {
          await expect.element(target).toBeVisible();
        }
      }
      if (mode === "restore") {
        await act(() => router.history.forward());
        await expect.poll(() => router.state.location.pathname).toBe(threadPath);
        expect(router.state.location.state.__TSR_index).toBe(entryIndex + 1);
        await act(() => router.history.back());
        await expect.element(query).toHaveValue("review target");
        expect(router.state.location.state.__TSR_index).toBe(entryIndex);
        await act(() => router.navigate({ to: "/spaces", state: {}, replace: false }));
        await expect
          .element(screen.getByRole("heading", { name: localTitle, exact: true }))
          .toBeVisible();
        await expect.element(query).toHaveValue("");
      }
      expect(startTurn).not.toHaveBeenCalled();
    } finally {
      fixtureHistory.projectVisible = true;
      if (fixtureHistory.threadAtom) appAtomRegistry.set(fixtureHistory.threadAtom, []);
      releaseShells();
      setAppearanceMode(appearance);
      updateUiStylePreferences(previous);
    }
  },
);

it.each([
  { width: 390, css: "liquid-glass" },
  { width: 1390, css: "flat" },
] as const)(
  "explains why the scoped conversation needs attention at $width px",
  async ({ width, css }) => {
    fixtureHistory.projectVisible = true;
    await import("../state/threads");
    const atom = fixtureHistory.threadAtom;
    if (!atom) throw new Error("Expected synthetic shell atom");
    const release = appAtomRegistry.mount(atom);
    const before = readUiStylePreferences();
    const appearance = getThemeSnapshot().appearanceMode;
    const rows = [
      {
        id: "shared-thread",
        environmentId: localEnvironment,
        projectId,
        title: "Other scope",
        updatedAt: "2026-03-03",
        hasPendingUserInput: true,
      },
      {
        id: "shared-thread",
        environmentId: remoteEnvironment,
        projectId,
        title: "Verify notes",
        updatedAt: "2026-03-02",
        hasPendingApprovals: true,
        hasPendingUserInput: true,
      },
      {
        id: "remote-question",
        environmentId: remoteEnvironment,
        projectId,
        title: "Check rollout",
        updatedAt: "2026-03-01",
        hasPendingUserInput: true,
      },
    ];
    appAtomRegistry.set(atom, rows);
    try {
      await page.viewport(width, 844);
      setAppearanceMode(css === "flat" ? "light" : "dark");
      updateUiStylePreferences({ uiStyle: css, reducedTransparency: false, reducedMotion: true });
      const router = makeRouter();
      await using screen = await render(
        <div style={{ width: "100%", height: "100dvh" }}>
          <RegistryContext.Provider value={appAtomRegistry}>
            <RouterProvider router={router} />
          </RegistryContext.Provider>
        </div>,
        { router: false },
      );
      await screen.getByRole("button", { name: new RegExp("^" + remoteTitle) }).click();
      const heading = screen.getByText("Needs You in this space (2)", { exact: true });
      await expect.element(heading).toBeVisible();
      const panel = heading.element().closest("section")!;
      const forTitle = (title: string) =>
        [...panel.querySelectorAll("button")].find((button) => button.textContent?.includes(title));
      expect(forTitle("Other scope")).toBeUndefined();
      expect(forTitle("Verify notes")?.textContent).toContain("Pending Approval");
      expect(forTitle("Verify notes")?.textContent).not.toContain("Awaiting Input");
      expect(forTitle("Check rollout")?.textContent).toContain("Awaiting Input");
      await act(() =>
        appAtomRegistry.set(
          atom,
          rows.map((row) =>
            row.id === "remote-question" ? { ...row, hasPendingUserInput: false } : row,
          ),
        ),
      );
      await expect
        .element(screen.getByText("Needs You in this space (1)", { exact: true }))
        .toBeVisible();
      expect(forTitle("Check rollout")).toBeUndefined();
      const approval = forTitle("Verify notes")!;
      approval.focus();
      await userEvent.keyboard("{Enter}");
      await expect
        .poll(() => router.state.location.pathname)
        .toBe("/" + remoteEnvironment + "/shared-thread");
      expect(startTurn).not.toHaveBeenCalled();
    } finally {
      setAppearanceMode(appearance);
      updateUiStylePreferences(before);
      appAtomRegistry.set(atom, []);
      release();
    }
  },
);

it.each([
  { width: 390, style: "liquid-glass" },
  { width: 1390, style: "flat" },
] as const)(
  "opens the exact workspace from its Home project card at $width px",
  async ({ width, style }) => {
    fixtureHistory.projectVisible = true;
    await import("../state/threads");
    const atom = fixtureHistory.threadAtom;
    if (!atom) throw new Error("Expected local-only thread fixture");
    const release = appAtomRegistry.mount(atom);
    setHistoryShells(true);
    const previous = readUiStylePreferences();
    const appearance = getThemeSnapshot().appearanceMode;
    try {
      await page.viewport(width, 844);
      setAppearanceMode(style === "flat" ? "light" : "dark");
      updateUiStylePreferences({ uiStyle: style, reducedTransparency: false, reducedMotion: true });
      const { HomePage } = await import("./HomePage");
      const router = makeRouter("/home", HomePage);
      await using screen = await render(
        <div style={{ width: "100%", height: "100dvh" }}>
          <RegistryContext.Provider value={appAtomRegistry}>
            <RouterProvider router={router} />
          </RegistryContext.Provider>
        </div>,
        { router: false },
      );
      const entry = router.state.location.state.__TSR_index;
      const homeCard = screen.getByRole("link", { name: new RegExp("^" + remoteTitle) });
      await expect.element(homeCard).toBeVisible();
      expect(homeCard.element().getAttribute("href")).toBe("/spaces");
      (homeCard.element() as HTMLElement).focus();
      await userEvent.keyboard("{Enter}");
      await expect.poll(() => router.state.location.pathname).toBe("/spaces");
      await expect
        .element(screen.getByRole("heading", { name: "Spaces", exact: true }))
        .toBeVisible();
      expect(
        screen.getByRole("main").element().querySelector("h2")?.textContent,
        "The named Home card must select its own compound workspace, not the default first project",
      ).toBe(remoteTitle);
      expect(router.state.location.href).toBe("/spaces");
      expect(router.state.location.state.__TSR_index).toBe(entry + 1);
      await expect
        .element(screen.getByRole("link", { name: /^Local unrelated conversation/ }))
        .not.toBeInTheDocument();
      await screen.getByRole("link", { name: /^Remote review target/ }).click();
      await expect
        .poll(() => router.state.location.pathname)
        .toBe("/" + remoteEnvironment + "/shared-fixture-thread");
      expect(router.state.location.state.__TSR_index).toBe(entry + 2);
      router.history.back();
      await expect
        .element(screen.getByRole("heading", { name: remoteTitle, exact: true }))
        .toBeVisible();
      router.history.back();
      await expect
        .element(screen.getByRole("link", { name: "View all spaces", exact: true }))
        .toBeVisible();
      await screen.getByRole("link", { name: "View all spaces", exact: true }).click();
      await expect
        .element(screen.getByRole("heading", { name: localTitle, exact: true }))
        .toBeVisible();
      expect(router.state.location.href).toBe("/spaces");
      expect(router.state.location.state.__TSR_index).toBe(entry + 1);
      expect(startTurn).not.toHaveBeenCalled();
    } finally {
      setAppearanceMode(appearance);
      updateUiStylePreferences(previous);
      appAtomRegistry.set(atom, []);
      release();
    }
  },
);

it.each([
  { width: 390, style: "liquid-glass" },
  { width: 1390, style: "flat" },
] as const)(
  "lets browsers handle modified opening of a scoped linked conversation at $width px",
  async ({ width, style }) => {
    fixtureHistory.projectVisible = true;
    await import("../state/threads");
    const atom = fixtureHistory.threadAtom;
    if (!atom) throw new Error("Missing isolated synthetic thread shell");
    const release = appAtomRegistry.mount(atom);
    setHistoryShells(true);
    const prefs = readUiStylePreferences();
    const appearance = getThemeSnapshot().appearanceMode;
    try {
      await page.viewport(width, 844);
      setAppearanceMode(style === "flat" ? "light" : "dark");
      updateUiStylePreferences({ uiStyle: style, reducedTransparency: false, reducedMotion: true });
      const router = makeRouter();
      await using screen = await render(
        <div style={{ width: "100%", height: "100dvh" }}>
          <RegistryContext.Provider value={appAtomRegistry}>
            <RouterProvider router={router} />
          </RegistryContext.Provider>
        </div>,
        { router: false },
      );
      await screen.getByRole("button", { name: new RegExp("^" + remoteTitle) }).click();
      const query = screen.getByRole("searchbox", { name: "Search threads", exact: true });
      await query.fill("review target");
      const section = screen
        .getByRole("heading", { name: "Linked threads (2)", exact: true })
        .element()
        .closest("section")!;
      const row = [...section.querySelectorAll<HTMLElement>("a,button")].find((node) =>
        node.textContent?.includes("Remote review target"),
      );
      expect(row).toBeDefined();
      const target = row!;
      target.scrollIntoView({ block: "nearest" });
      const observed: {
        event: string;
        ctrl: boolean;
        meta: boolean;
        button: number;
        defaultPrevented: boolean;
        href: string | null;
      }[] = [];
      const intercept = (event: MouseEvent) => {
        if (
          !(event.target instanceof Node) ||
          !target.contains(event.target) ||
          (!event.ctrlKey && !event.metaKey && event.button !== 1)
        )
          return;
        observed.push({
          event: event.type,
          ctrl: event.ctrlKey,
          meta: event.metaKey,
          button: event.button,
          defaultPrevented: event.defaultPrevented,
          href: target.getAttribute("href"),
        });
        // Observe the application decision, then suppress native tab creation in this isolated fixture.
        event.preventDefault();
      };
      const win = target.ownerDocument.defaultView!;
      win.addEventListener("click", intercept);
      win.addEventListener("auxclick", intercept);
      try {
        const rect = target.getBoundingClientRect();
        const x = rect.left + rect.width / 2,
          y = rect.top + rect.height / 2;
        const send = async (button: "left" | "middle", modifiers: number) => {
          const before = observed.length;
          await cdp().send("Input.dispatchMouseEvent", {
            type: "mousePressed",
            button,
            modifiers,
            x,
            y,
            clickCount: 1,
          });
          await cdp().send("Input.dispatchMouseEvent", {
            type: "mouseReleased",
            button,
            modifiers,
            x,
            y,
            clickCount: 1,
          });
          await expect.poll(() => observed.length).toBeGreaterThan(before);
        };
        const isMac = /Mac/i.test(navigator.platform);
        if (!isMac) {
          await send("left", 2);
          expect(
            router.state.location.pathname,
            "Ctrl-click must not navigate the current project tab",
          ).toBe("/spaces");
          expect(observed.at(-1)).toMatchObject({
            event: "click",
            ctrl: true,
            defaultPrevented: false,
            href: `/${remoteEnvironment}/shared-fixture-thread`,
          });
        }
        await send("left", 4);
        expect(router.state.location.pathname).toBe("/spaces");
        expect(observed.at(-1)).toMatchObject({
          event: "click",
          meta: true,
          defaultPrevented: false,
          href: `/${remoteEnvironment}/shared-fixture-thread`,
        });
        await send("middle", 0);
        expect(router.state.location.pathname).toBe("/spaces");
        expect(observed.at(-1)).toMatchObject({
          event: "auxclick",
          button: 1,
          defaultPrevented: false,
          href: `/${remoteEnvironment}/shared-fixture-thread`,
        });
      } finally {
        win.removeEventListener("click", intercept);
        win.removeEventListener("auxclick", intercept);
      }
      const link = screen.getByRole("link", { name: "Remote review target", exact: true });
      await expect
        .element(link)
        .toHaveAttribute("href", `/${remoteEnvironment}/shared-fixture-thread`);
      const originalIndex = router.state.location.state.__TSR_index;
      (link.element() as HTMLElement).focus();
      await userEvent.keyboard("{Enter}");
      await expect
        .poll(() => router.state.location.pathname)
        .toBe(`/${remoteEnvironment}/shared-fixture-thread`);
      expect(router.state.location.state.__TSR_index).toBe(originalIndex + 1);
      router.history.back();
      await expect
        .element(screen.getByRole("heading", { name: remoteTitle, exact: true }))
        .toBeVisible();
      await expect
        .element(screen.getByRole("searchbox", { name: "Search threads", exact: true }))
        .toHaveValue("review target");
      await expect
        .element(screen.getByRole("link", { name: "Remote review target", exact: true }))
        .toBeVisible();
      expect(startTurn).not.toHaveBeenCalled();
    } finally {
      release();
      setAppearanceMode(appearance);
      updateUiStylePreferences(prefs);
      appAtomRegistry.set(atom, []);
    }
  },
);
