import "~/index.css";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../test/render";
import { getThemeSnapshot, setAppearanceMode } from "../hooks/useTheme";
import { Route as actualHomeRoute } from "../routes/_chat.home";
import { DISMISSED_STORAGE_KEY } from "./decisionQueue";
import { readUiStylePreferences, updateUiStylePreferences } from "./uiStyleStore";

const projectId = ProjectId.make("shared-synthetic-project");
const threadId = ThreadId.make("shared-synthetic-thread");
const title = "Release verification";
const environments = [
  EnvironmentId.make("fixture-local-id"),
  EnvironmentId.make("fixture-remote-id"),
  EnvironmentId.make("fixture-opaque-id"),
  EnvironmentId.make("fixture-unique-id"),
  EnvironmentId.make("fixture-same-label-one-id"),
  EnvironmentId.make("fixture-same-label-two-id"),
];
const names = [
  "Local workspace",
  "Remote workspace",
  "/fixture/private/path",
  "Unique workspace",
  "Shared workspace",
  "Shared workspace",
];
const projectTitles = [title, title, title, "Unique project", "Mirror project", "Mirror project"];
const threadTitles = ["Verify local rollout", "Verify remote rollout", "Verify opaque rollout"];

vi.mock(import("../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() =>
    environments.map((environmentId, i) => ({
      environmentId,
      id: projectId,
      title: projectTitles[i],
    }))) as never,
}));
vi.mock(import("../state/presentation"), async (original) => ({
  ...(await original()),
  environmentSummaries: {
    ...(await original()).environmentSummaries,
    identitiesAtom: Atom.make(() =>
      environments.map((environmentId, i) => ({ environmentId, label: names[i]! })),
    ) as never,
  },
}));
vi.mock(import("../state/threads"), async (original) => ({
  ...(await original()),
  environmentThreadShells: {
    ...(await original()).environmentThreadShells,
    quietThreadShellsAtom: Atom.make([]) as never,
    threadShellsAtom: Atom.make(() =>
      environments.slice(0, 3).map((environmentId, i) => ({
        environmentId,
        projectId,
        id: threadId,
        title: threadTitles[i],
        archivedAt: null,
        deletedAt: null,
        settledAt: null,
        updatedAt: "2026-12-16T12:00:00Z",
        hasPendingApprovals: false,
        hasPendingUserInput: false,
        latestRun: { status: "failed" },
        runtime: { lastError: "Synthetic run failed" },
      })),
    ) as never,
  },
}));

function makeRouter() {
  const root = createRootRoute({ component: Outlet });
  const shell = createRoute({ getParentRoute: () => root, id: "_chat", component: Outlet });
  const component = actualHomeRoute.options.component;
  if (!component) throw new Error("Missing Home route component");
  const home = createRoute({ getParentRoute: () => shell, path: "/home", component });
  const thread = createRoute({
    getParentRoute: () => shell,
    path: "/$environmentId/$threadId",
    component: () => <main>Synthetic destination view</main>,
  });
  return createRouter({
    routeTree: root.addChildren([shell.addChildren([home, thread])]),
    history: createMemoryHistory({ initialEntries: ["/home"] }),
    disableGlobalCatchBoundary: true,
  });
}

it.each([
  { width: 390, style: "liquid-glass" },
  { width: 1390, style: "flat" },
] as const)(
  "lets the user identify and inspect the right same-name Home project at $width",
  async ({ width, style }) => {
    const prefs = readUiStylePreferences();
    const appearance = getThemeSnapshot().appearanceMode;
    const previousDismissed = localStorage.getItem(DISMISSED_STORAGE_KEY);
    localStorage.removeItem(DISMISSED_STORAGE_KEY);
    try {
      await page.viewport(width, 844);
      setAppearanceMode(style === "flat" ? "light" : "dark");
      updateUiStylePreferences({ uiStyle: style, reducedMotion: true, reducedTransparency: false });
      const router = makeRouter();
      await using screen = await render(
        <div style={{ height: "100dvh", width: "100%" }}>
          <RouterProvider router={router} />
        </div>,
        { router: false },
      );
      const picker = screen.getByRole("combobox", { name: "Filter by project", exact: true });
      await expect.element(picker).toHaveValue("all");
      for (const item of threadTitles)
        await expect.element(screen.getByText(item, { exact: true })).toBeVisible();
      const options = Array.from((picker.element() as HTMLSelectElement).options);
      const remoteKey = `${environments[1]}:${projectId}`;
      const remoteLabel = `${title} · ${names[1]}`;
      const publicRemoteOption = options.find((option) => option.label === remoteLabel);
      const labels = options.map((option) => option.label);
      const select = picker.element() as HTMLSelectElement;
      const computed = getComputedStyle(select);
      const canvas = document.createElement("canvas").getContext("2d");
      if (!canvas) throw new Error("Could not measure the real selected label");
      canvas.font = `${computed.fontSize} ${computed.fontFamily}`;
      const usableWidth =
        select.clientWidth -
        parseFloat(computed.paddingLeft) -
        parseFloat(computed.paddingRight) -
        12;
      if (publicRemoteOption)
        expect(canvas.measureText(remoteLabel).width).toBeLessThanOrEqual(usableWidth);
      const projectBounds = select.getBoundingClientRect();
      expect(projectBounds.right).toBeLessThanOrEqual(width);
      // Use exact accessible label when present. On the old version, prove the same
      // scoped value still routes correctly before failing on its unreadable label.
      await picker.selectOptions(publicRemoteOption?.value ?? remoteKey);
      await expect.element(picker).toHaveValue(remoteKey);
      await expect.element(screen.getByText(threadTitles[1]!, { exact: true })).toBeVisible();
      await expect
        .element(screen.getByText(threadTitles[0]!, { exact: true }))
        .not.toBeInTheDocument();
      // R254_FIXED_PHOTO
      const inspect = screen.getByRole("button", { name: "Inspect", exact: true });
      (inspect.element() as HTMLElement).focus();
      await userEvent.keyboard("{Enter}");
      await expect.element(screen.getByText("Synthetic destination view")).toBeVisible();
      expect(router.state.location.pathname).toBe(`/${environments[1]}/${threadId}`);
      expect(router.history.length).toBe(2);
      expect(localStorage.getItem(DISMISSED_STORAGE_KEY)).toBeNull();
      expect(
        labels,
        "Home must expose unique public labels for same-name projects without inventing unavailable names",
      ).toEqual([
        "All projects",
        `${title} · ${names[0]}`,
        remoteLabel,
        title,
        "Unique project",
        "Mirror project",
        "Mirror project",
      ]);
    } finally {
      if (previousDismissed !== null)
        localStorage.setItem(DISMISSED_STORAGE_KEY, previousDismissed);
      updateUiStylePreferences(prefs);
      setAppearanceMode(appearance);
    }
  },
);
