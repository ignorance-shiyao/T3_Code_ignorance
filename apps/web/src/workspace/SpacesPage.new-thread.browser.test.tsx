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
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { act, render } from "../../test/render";
import { useComposerDraftStore } from "../composerDraftStore";
import { Route as spacesFileRoute } from "../routes/_chat.spaces";
import { resolveThreadRouteTarget } from "../threadRoutes";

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
  return { ...actual, useProjects: () => projects, readProjects: () => projects };
});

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
  // The native draft route has no component: the full app normally mounts ChatView in its parent.
  const draft = createRoute({ getParentRoute: () => shell, path: "/draft/$draftId" });
  return createRouter({
    routeTree: root.addChildren([shell.addChildren([spaces, draft])]),
    history: createMemoryHistory({ initialEntries: ["/spaces"] }),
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
