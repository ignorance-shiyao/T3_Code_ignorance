import * as Atom from "effect/reactivity/Atom";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../test/render";
import { SpacesPage } from "./SpacesPage";

const navigate = vi.hoisted(() => vi.fn(async () => {}));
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
    threadShellsAtom: Atom.make(
      Array.from({ length: 16 }, (_, i) => ({
        environmentId: "spaces-visual-fixture",
        projectId: "project-a",
        id: `session-${i + 1}`,
        title: `Linked fixture ${String(i + 1).padStart(2, "0")}`,
        updatedAt: `2026-01-${String(28 - i).padStart(2, "0")}`,
      })),
    ),
    quietThreadShellsAtom: Atom.make([]),
  },
}));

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
