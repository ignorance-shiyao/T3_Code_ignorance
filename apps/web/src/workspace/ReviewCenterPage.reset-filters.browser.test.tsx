import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../test/render";
import { ReviewCenterPage } from "./ReviewCenterPage";

it("clears the category and status filters from no results without clearing the draft", async () => {
  const key = "t3code:review-center:v1";
  const previous = localStorage.getItem(key);
  try {
    localStorage.setItem(
      key,
      JSON.stringify([
        {
          id: "review-filter-fixture",
          kind: "code_diff",
          status: "resolved",
          title: "Existing review record",
          detail: "",
          createdAt: "",
          updatedAt: "",
        },
      ]),
    );
    await page.viewport(390, 850);
    await using screen = await render(<ReviewCenterPage />);
    const title = screen.getByRole("textbox", { name: "Title", exact: true });
    await title.fill("Unsaved field note");
    await screen.getByRole("radio", { name: "Design", exact: true }).click();
    const status = screen.getByRole("combobox", { name: "Filter by status" });
    await status.selectOptions("pending");
    await expect.element(screen.getByText("Existing review record")).not.toBeInTheDocument();
    const reset = screen.getByRole("button", { name: "Reset", exact: true });
    (reset.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(screen.getByText("Existing review record")).toBeVisible();
    await expect.element(status).toHaveValue("all");
    await expect.element(status).toHaveFocus();
    await expect.element(title).toHaveValue("Unsaved field note");
  } finally {
    if (previous === null) localStorage.removeItem(key);
    else localStorage.setItem(key, previous);
  }
});
