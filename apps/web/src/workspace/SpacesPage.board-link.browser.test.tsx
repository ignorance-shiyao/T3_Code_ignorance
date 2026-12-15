import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../test/render";
import { SpacesPage } from "./SpacesPage";

it("exposes task orchestration as one link and one keyboard stop", async () => {
  await page.viewport(390, 844);
  await using screen = await render(<SpacesPage />);
  const boardLink = screen.getByRole("link", { name: "Task orchestration", exact: true });
  await expect.element(boardLink).toHaveAttribute("href", "/agent-board");
  const el = boardLink.element() as HTMLElement;
  expect(el.querySelector("button")).toBeNull();
  el.focus();
  await userEvent.keyboard("{Tab}");
  await expect.element(screen.getByRole("searchbox", { name: "Filter spaces..." })).toHaveFocus();
});
