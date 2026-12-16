import * as Atom from "effect/reactivity/Atom";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../test/render";
import { SpacesPage } from "./SpacesPage";

const navigate = vi.hoisted(() => vi.fn(async () => {}));
const fixture = vi.hoisted(() => ({ count: 16, second: false }));
vi.mock(import("@tanstack/react-router"), async (original) => ({
  ...(await original()),
  useNavigate: (() => navigate) as never,
}));
vi.mock(import("../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() => [
    { environmentId: "spaces-visual-fixture", id: "project-a", title: "Sample operations" },
    ...(fixture.second ? [
      { environmentId: "spaces-visual-other", id: "project-a", title: "Second project space" },
    ] : []),
  ]) as never,
}));
vi.mock("../state/threads", () => ({
  environmentThreadShells: {
    threadShellsAtom: Atom.make([]),
    quietThreadShellsAtom: Atom.make([]),
  },
}));
vi.mock(import("@effect/atom-react"), async (original) => {
  const actual = await original();
  const { environmentThreadShells } = await import("../state/threads");
  return {
    ...actual,
    useAtomValue: ((atom: Parameters<typeof actual.useAtomValue>[0]) =>
      atom === environmentThreadShells.threadShellsAtom
        ? [...Array.from({ length: fixture.count }, (_, i) => ({
            environmentId: "spaces-visual-fixture",
            projectId: "project-a",
            id: `session-${i + 1}`,
            title: `Linked fixture ${String(i + 1).padStart(2, "0")}`,
            updatedAt: `2026-01-${String(28 - i).padStart(2, "0")}`,
          })), ...(fixture.second ? [{
            environmentId: "spaces-visual-other",
            projectId: "project-a",
            id: "session-16",
            title: "Secondary independent session",
            updatedAt: "2026-02-10",
          }, {
            environmentId: "spaces-visual-other",
            projectId: "project-a",
            id: "archived-session",
            title: "Archived synthetic thread",
            archivedAt: "2026-02-11",
            updatedAt: "2026-02-10",
          }] : [])]
        : actual.useAtomValue(atom)) as typeof actual.useAtomValue,
  };
});

it("reveals linked conversations beyond the first batch with the keyboard", async () => {
  await page.viewport(390, 844);
  await using screen = await render(
    <div style={{ width: "100%", height: "100dvh" }}>
      <SpacesPage />
    </div>,
  );
  const last = screen.getByRole("button", { name: /Linked fixture 16/ });
  await expect.element(last).not.toBeInTheDocument();
  const more = screen.getByRole("button", { name: "Show more", exact: true });
  (more.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(last).toBeVisible();
  await expect.element(screen.getByRole("button", { name: /Linked fixture 13/ })).toHaveFocus();
  const fewer = screen.getByRole("button", { name: "Show fewer", exact: true });
  (fewer.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(last).not.toBeInTheDocument();
  await expect.element(more).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(last).toBeVisible();
  await last.click();
  expect(navigate).toHaveBeenCalledExactlyOnceWith({
    to: "/$environmentId/$threadId",
    params: { environmentId: "spaces-visual-fixture", threadId: "session-16" },
  });
});

it("keeps keyboard focus when collapsing after the expanded thread list shrinks", async () => {
  fixture.count = 16;
  const layout = () => (
    <div style={{ width: "100%", height: "100dvh" }}>
      <SpacesPage />
    </div>
  );
  await page.viewport(390, 844);
  try {
    await using screen = await render(layout());
    const more = screen.getByRole("button", { name: "Show more", exact: true });
    const fewer = screen.getByRole("button", { name: "Show fewer", exact: true });
    const first = screen.getByRole("button", { name: /Linked fixture 01/ });
    const search = screen.getByRole("searchbox", { name: "Filter spaces..." });
    await more.click();
    fixture.count = 12;
    await screen.rerender(layout());
    await expect.element(more).not.toBeInTheDocument();
    (fewer.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(fewer).not.toBeInTheDocument();
    await expect.element(first).toHaveFocus();

    (search.element() as HTMLElement).focus();
    fixture.count = 13;
    await screen.rerender(layout());
    await expect.element(more).toBeVisible();
    await expect.element(search).toHaveFocus();
  } finally {
    fixture.count = 16;
  }
});

// uses local shell rows only; no remote search or a real conversation.
it("finds a linked conversation beyond the default batch within its project", async () => {
  await page.viewport(390, 844);
  navigate.mockClear();
  await using screen = await render(
    <div style={{ width: "100%", height: "100dvh" }}>
      <SpacesPage />
    </div>,
  );
  const beyondBatch = screen.getByRole("button", { name: "Linked fixture 16", exact: true });
  await expect.element(beyondBatch).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "Show more", exact: true })).toBeVisible();
  const filter = screen.getByRole("searchbox", { name: "Search threads", exact: true });
  expect(screen.container.querySelector('input[type="search"][aria-label="Search threads"]'),
    "the active project needs a local way to locate a cached thread beyond its initial batch").not.toBeNull();
  await filter.fill(" fixture 16 ");
  await expect.element(beyondBatch).toBeVisible();
  await expect.element(screen.getByRole("button", { name: /Linked fixture 01/ })).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: /Sample operations/ })).toBeVisible();
  await expect.element(screen.getByRole("searchbox", { name: "Filter spaces..." })).toHaveValue("");
  await userEvent.keyboard("{Escape}");
  await expect.element(filter).toHaveValue("");
  await expect.element(filter).toHaveFocus();
  await expect.element(beyondBatch).not.toBeInTheDocument();
  await filter.fill("16");
  await userEvent.tab();
  await expect.element(screen.getByRole("button", {name: "Clear search", exact: true})).toHaveFocus();
  await userEvent.tab();
  await expect.element(beyondBatch).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  expect(navigate).toHaveBeenCalledExactlyOnceWith({
    to: "/$environmentId/$threadId",
    params: { environmentId: "spaces-visual-fixture", threadId: "session-16" },
  });
});

it("isolates a linked search from another environment with the same project and thread IDs", async () => {
  fixture.second = true;
  navigate.mockClear();
  await page.viewport(390, 844);
  try {
    await using screen = await render(
      <div style={{ width: "100%", height: "100dvh" }}>
        <SpacesPage />
      </div>,
    );
    const filter = screen.getByRole("searchbox", { name: "Search threads", exact: true });
    const second = screen.getByRole("button", { name: "Secondary independent session Lead", exact: true });
    await filter.fill("Secondary independent");
    await expect.element(screen.getByText("No threads found", { exact: true })).toBeVisible();
    await expect.element(second).not.toBeInTheDocument();
    await screen.getByRole("button", { name: /Second project space/ }).click();
    await expect.element(filter).toHaveValue("");
    await expect.element(second).toBeVisible();
    await filter.fill("Archived synthetic");
    await expect.element(screen.getByText("No threads found", { exact: true })).toBeVisible();
    await filter.fill("独立会话");
    const imeEscape = new KeyboardEvent("keydown", {
      key: "Escape", bubbles: true, cancelable: true, isComposing: true,
    });
    filter.element().dispatchEvent(imeEscape);
    await expect.element(filter).toHaveValue("独立会话");
    await filter.fill("Secondary independent");
    await second.click();
    expect(navigate).toHaveBeenCalledExactlyOnceWith({
      to: "/$environmentId/$threadId",
      params: { environmentId: "spaces-visual-other", threadId: "session-16" },
    });
  } finally {
    fixture.second = false;
  }
});
