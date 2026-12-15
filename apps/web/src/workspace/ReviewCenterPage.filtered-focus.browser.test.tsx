import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../test/render";
import { ReviewCenterPage } from "./ReviewCenterPage";

it("returns keyboard focus to status filtering when a completed item leaves the filtered list", async () => {
  const key = "t3code:review-center:v1",
    previous = localStorage.getItem(key);
  try {
    localStorage.setItem(
      key,
      JSON.stringify([
        {
          id: "review-focus-fixture",
          kind: "code_diff",
          status: "pending",
          title: "Check synthetic note",
          detail: "Review in a separate fixture",
          createdAt: "",
          updatedAt: "",
        },
      ]),
    );
    await page.viewport(390, 790);
    await using screen = await render(<ReviewCenterPage />);
    const status = screen.getByRole("combobox", { name: "Filter by status" });
    await status.selectOptions("pending");
    const resolve = screen.getByRole("button", { name: "Resolve", exact: true });
    (resolve.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    await expect
      .element(screen.getByText("Check synthetic note", { exact: true }))
      .not.toBeInTheDocument();
    await expect.element(status).toHaveFocus();
    await expect.element(status).toHaveValue("pending");
    await status.selectOptions("resolved");
    await expect.element(screen.getByText("Check synthetic note", { exact: true })).toBeVisible();
  } finally {
    if (previous === null) localStorage.removeItem(key);
    else localStorage.setItem(key, previous);
  }
});
