import { expect, it, vi } from "vite-plus/test";
import "~/index.css";
import { render } from "../../test/render";
import { SpacesPage } from "./SpacesPage";

vi.mock(import("../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() => [
    { environmentId: "fixture-env", id: "fixture-project", title: "Operations sample" },
  ]) as never,
}));
vi.mock(import("./decisionQueue"), async (original) => ({
  ...(await original()),
  useBoardTasksSnapshot: (() =>
    ["open", "done", "returned"].map((decision) => ({
      id: `task-${decision}`,
      environmentId: "fixture-env",
      projectId: "fixture-project",
      title: `Sample task ${decision}`,
      goal: "",
      decision,
      attempts: [],
    }))) as never,
}));
it("shows human-readable decisions for related board tasks", async () => {
  await using screen = await render(<SpacesPage />);
  await expect.element(screen.getByRole("heading", { name: "Board tasks (3)" })).toBeVisible();
  await expect.element(screen.getByText("Open", { exact: true }), { timeout: 2000 }).toBeVisible();
  await expect.element(screen.getByText("Done", { exact: true }), { timeout: 2000 }).toBeVisible();
  await expect
    .element(screen.getByText("Returned", { exact: true }), { timeout: 2000 })
    .toBeVisible();
});

it("shows the same task decisions in simplified Chinese", async () => {
  await using screen = await render(<SpacesPage />, { locale: "zh" });
  await expect
    .element(screen.getByText("待处理", { exact: true }), { timeout: 2000 })
    .toBeVisible();
  const completed = screen.getByText("Sample task done", { exact: true });
  expect(completed.element().parentElement?.lastElementChild?.textContent).toBe("完成");
  await expect
    .element(screen.getByText("已退回", { exact: true }), { timeout: 2000 })
    .toBeVisible();
});

it("links each project task directly to its corresponding board detail", async () => {
  await using screen = await render(<SpacesPage />);
  const link = screen.getByRole("link", { name: /Sample task returned/ });
  await expect.element(link).toBeVisible();
  const taskLink = new URL(link.element().getAttribute("href") ?? "", "https://example.invalid");
  expect(taskLink.pathname).toBe("/agent-board");
  expect(
    [...taskLink.searchParams.entries()].sort(([left], [right]) => left.localeCompare(right)),
  ).toEqual([
    ["project", "fixture-env:fixture-project"],
    ["task", "task-returned"],
  ]);
  const contextual = screen.getByRole("link", { name: "Open board", exact: true });
  const href = contextual.element().getAttribute("href") ?? "";
  expect(new URL(href, "https://example.invalid").searchParams.get("project")).toBe(
    "fixture-env:fixture-project",
  );
  await expect
    .element(screen.getByRole("link", { name: "Task orchestration", exact: true }))
    .toHaveAttribute("href", "/agent-board");
});
