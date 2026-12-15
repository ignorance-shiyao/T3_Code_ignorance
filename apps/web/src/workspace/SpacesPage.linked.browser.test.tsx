import * as Atom from "effect/reactivity/Atom";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../test/render";
import { SpacesPage } from "./SpacesPage";

const navigate = vi.hoisted(() => vi.fn(async () => {}));
const fixture = vi.hoisted(() => ({ count: 16 }));
vi.mock(import("@tanstack/react-router"), async (original) => ({
  ...(await original()),
  useNavigate: (() => navigate) as never,
}));
vi.mock(import("../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() => [
    { environmentId: "spaces-visual-fixture", id: "project-a", title: "Sample operations" },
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
        ? Array.from({ length: fixture.count }, (_, i) => ({
            environmentId: "spaces-visual-fixture",
            projectId: "project-a",
            id: `session-${i + 1}`,
            title: `Linked fixture ${String(i + 1).padStart(2, "0")}`,
            updatedAt: `2026-01-${String(28 - i).padStart(2, "0")}`,
          }))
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
