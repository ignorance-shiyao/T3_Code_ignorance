import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../test/render";
import { ReviewCenterPage } from "./ReviewCenterPage";

it.each([
  { locale: "en", kind: "Design annotation", status: "Needs reverify" },
  { locale: "zh", kind: "设计批注", status: "待复验" },
])(
  "uses the $locale filter labels on review cards without changing stored keys",
  async ({ locale, kind, status }) => {
    const key = "t3code:review-center:v1";
    const previous = localStorage.getItem(key);
    const fixture = JSON.stringify([
      {
        id: "review-label-fixture",
        kind: "design_annotation",
        status: "needs_reverify",
        title: "Synthetic review label check",
        detail: "",
        createdAt: "",
        updatedAt: "",
      },
    ]);
    try {
      localStorage.setItem(key, fixture);
      await page.viewport(390, 790);
      await using screen = await render(<ReviewCenterPage />, { locale });
      const card = screen.getByRole("article");
      await expect.element(card.getByText(kind, { exact: true })).toBeVisible();
      await expect.element(card.getByText(status, { exact: true })).toBeVisible();
      expect(JSON.parse(localStorage.getItem(key) ?? "[]")[0]).toMatchObject({
        kind: "design_annotation",
        status: "needs_reverify",
      });
    } finally {
      if (previous === null) localStorage.removeItem(key);
      else localStorage.setItem(key, previous);
    }
  },
);
