import "~/index.css";
import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { act, render } from "../../test/render";
import { openCommandPalette } from "../commandPaletteBus";
import { useCommandPaletteStore } from "../commandPaletteStore";
import { LAST_USED_PROJECT_STORAGE_KEY } from "../hooks/useHandleNewThread";
import { removeLocalStorageItem } from "../hooks/useLocalStorage";
import type { Project, Thread } from "../types";
import { CommandPalette } from "./CommandPalette";

const entities = vi.hoisted(() => ({
  projects: [] as ReadonlyArray<Project>,
  threads: [] as ReadonlyArray<Thread>,
  activeThread: undefined as Thread | undefined,
  handleNewThread: vi.fn(async () => undefined),
}));
vi.mock("../state/server", async (original) => {
  const actual = await original<typeof import("../state/server")>();
  const { Atom } = await import("effect/reactivity");
  const { compileResolvedKeybindingsConfig } = await import("@t3tools/shared/keybindings");
  const { THREAD_JUMP_KEYBINDING_COMMANDS } = await import("@t3tools/contracts");
  // The default jump bindings are desktop-only; these hold in the browser too.
  const jumpBindings = compileResolvedKeybindingsConfig(
    THREAD_JUMP_KEYBINDING_COMMANDS.map((command, index) => ({
      key: `mod+${index + 1}`,
      command,
    })),
  );
  return { ...actual, primaryServerKeybindingsAtom: Atom.make(jumpBindings) };
});
vi.mock("../hooks/useHandleNewThread", async (original) => {
  const actual = await original<typeof import("../hooks/useHandleNewThread")>();
  return {
    ...actual,
    useHandleNewThread: () => ({
      ...actual.useHandleNewThread(),
      activeThread: entities.activeThread,
      handleNewThread: entities.handleNewThread,
    }),
  };
});
vi.mock("../state/entities", async (original) => ({
  ...(await original<typeof import("../state/entities")>()),
  useProjects: () => entities.projects,
  useVisibleThreadShells: () => entities.threads,
}));

function setup(state: Partial<typeof entities> = {}) {
  // Earlier browser test files share this origin's localStorage; a remembered project
  // that is not listed here hides the default "New thread in <project>" row.
  removeLocalStorageItem(LAST_USED_PROJECT_STORAGE_KEY);
  useCommandPaletteStore.setState(useCommandPaletteStore.getInitialState(), true);
  entities.projects = state.projects ?? [];
  entities.threads = state.threads ?? [];
  entities.activeThread = state.activeThread;
  entities.handleNewThread.mockClear();
}

function makeProject(title: string): Project {
  return {
    id: ProjectId.make(title),
    environmentId: EnvironmentId.make("local"),
    title,
    workspaceRoot: `/work/${title}`,
    repositoryIdentity: null,
    defaultModelSelection: null,
    createdAt: "2026-03-01T00:00:00.000Z",
    updatedAt: "2026-03-01T00:00:00.000Z",
    scripts: [],
  };
}

const searchFixture = vi.hoisted(() => ({
  pending: false,
  listeners: new Set<() => void>(),
  empty: [],
}));

vi.mock(import("../state/queries"), async (original) => {
  const { useSyncExternalStore } = await import("react");
  const subscribe = (notify: () => void) => {
    searchFixture.listeners.add(notify);
    return () => searchFixture.listeners.delete(notify);
  };
  return {
    ...(await original()),
    useThreadSearch: (_ids, query) => {
      const pending = useSyncExternalStore(subscribe, () => searchFixture.pending);
      return {
        matches: searchFixture.empty,
        query,
        isPending: Boolean(query.trim()) && pending,
        isSettled: !pending,
        failed: false,
      };
    },
  };
});

async function setPending(pending: boolean) {
  await act(() => {
    searchFixture.pending = pending;
    for (const notify of searchFixture.listeners) notify();
  });
}

it.each([390, 900])("preserves the focused project action while message search status changes (%i px)", async (width) => {
  setup({ projects: [makeProject("Acme"), makeProject("Beta")] });
  await setPending(false);
  await page.viewport(width, 730);
  try {
    await using _screen = await render(
      <CommandPalette><button type="button">Outside palette</button></CommandPalette>,
    );
    await act(() => openCommandPalette({ query: "synthetic message" }));
    const dialog = page.getByRole("dialog", { name: "Command palette", exact: true });
    const search = dialog.getByRole("combobox");
    const footer = dialog.getByRole("button", { name: "Filter by project", exact: true });
    await expect.element(search).toHaveFocus();
    await userEvent.tab();
    await expect.element(footer).toHaveFocus();
    const original = footer.element();

    for (const pending of [true, false, true]) {
      await setPending(pending);
      const statusText = dialog.getByText("Searching messages…", { exact: true });
      if (pending) await expect.element(statusText).toBeVisible();
      else await expect.element(statusText).not.toBeInTheDocument();
      expect(original.isConnected).toBe(true);
      expect(footer.element()).toBe(original);
      await expect.element(footer).toHaveFocus();
      expect(dialog.element().contains(document.activeElement)).toBe(true);
      if (pending) {
        expect(statusText.element().getAttribute("role")).toBe("status");
        const statusRect = statusText.element().getBoundingClientRect();
        const buttonRect = original.getBoundingClientRect();
        const overlapX = Math.min(statusRect.right, buttonRect.right) - Math.max(statusRect.left, buttonRect.left);
        const overlapY = Math.min(statusRect.bottom, buttonRect.bottom) - Math.max(statusRect.top, buttonRect.top);
        expect(overlapX <= 0 || overlapY <= 0).toBe(true);
        expect(buttonRect.right).toBeLessThanOrEqual(dialog.element().getBoundingClientRect().right);
      }
    }

    await userEvent.tab({ shift: true });
    await expect.element(search).toHaveFocus();
    await userEvent.tab();
    await expect.element(footer).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    const acme = dialog.getByRole("option", { name: /^Acme/ }).first();
    await expect.element(acme).toBeVisible();
    await expect.element(dialog.getByRole("option", { name: /^Beta/ }).first()).toBeVisible();
    await acme.click();
    await expect.element(dialog.getByRole("button", { name: "Remove project filter" })).toHaveTextContent("Acme");
    await expect.element(search).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect.element(dialog).not.toBeInTheDocument();
    expect(useCommandPaletteStore.getState().open).toBe(false);
    expect(entities.handleNewThread).not.toHaveBeenCalled();
  } finally {
    await setPending(false);
    useCommandPaletteStore.setState(useCommandPaletteStore.getInitialState(), true);
  }
}, 20000);
