import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { act, render } from "../../test/render";
import { getThemeSnapshot, setAppearanceMode } from "../hooks/useTheme";
import { readUiStylePreferences, updateUiStylePreferences } from "./uiStyleStore";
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

const keyboardReviewCases = [
  {
    width: 320,
    mode: "liquid-glass",
    status: "pending",
    result: "in_progress",
    action: "Start fix",
    next: "Ready to reverify",
  },
  {
    width: 390,
    mode: "flat",
    status: "in_progress",
    result: "needs_reverify",
    action: "Ready to reverify",
    next: "Resolve",
  },
  {
    width: 1390,
    mode: "liquid-glass",
    status: "needs_reverify",
    result: "resolved",
    action: "Resolve",
    next: "Reopen",
  },
] as const;
const reviewFixtureKey = "t3code:review-center:v1";
const reviewFixtureTitle = "Synthetic review decision";

function setupReview(status: string) {
  const before = localStorage.getItem(reviewFixtureKey);
  localStorage.setItem(
    reviewFixtureKey,
    JSON.stringify([
      {
        id: "r195-review-keyboard",
        kind: "code_diff",
        status,
        title: reviewFixtureTitle,
        detail: "Synthetic accessibility fixture",
        createdAt: "",
        updatedAt: "",
      },
    ]),
  );
  return {
    [Symbol.dispose]() {
      if (before === null) localStorage.removeItem(reviewFixtureKey);
      else localStorage.setItem(reviewFixtureKey, before);
    },
  };
}

function reviewStatus() {
  return (JSON.parse(localStorage.getItem(reviewFixtureKey) ?? "[]") as { status: string }[])[0]
    ?.status;
}

it.each(keyboardReviewCases)(
  "keeps keyboard context after the visible card changes status ($width / $action)",
  async ({ width, mode, status, result, action, next }) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const previousAppearance = getThemeSnapshot().appearanceMode;
    const preferences = readUiStylePreferences();
    using _storage = setupReview(status);
    try {
      await page.viewport(width, width > 600 ? 850 : 690);
      await act(() => {
        setAppearanceMode(mode === "liquid-glass" ? "dark" : "light");
        updateUiStylePreferences({
          uiStyle: mode,
          reducedMotion: true,
          reducedTransparency: false,
        });
      });
      await using screen = await render(<ReviewCenterPage />);
      const card = screen.getByRole("article");
      const title = card.getByRole("heading", { name: reviewFixtureTitle, exact: true });
      const button = card.getByRole("button", { name: action, exact: true });
      const nextAction = card.getByRole("button", { name: next, exact: true });
      const filter = screen.getByRole("combobox", { name: "Filter by status", exact: true });
      await expect.element(filter).toHaveValue("all");
      button.element().focus();
      await userEvent.keyboard("{Enter}");
      expect(reviewStatus()).toBe(result);
      await expect.element(title).toBeVisible();
      expect(document.activeElement).toBe(title.element());

      // A repeated Enter must neither run nor reverse the next action.
      await userEvent.keyboard("{Enter}{Enter}");
      expect(reviewStatus()).toBe(result);
      await expect.element(nextAction).toBeEnabled();
      await expect.element(filter).toHaveValue("all");
      await userEvent.keyboard("{Tab}");
      await expect.element(nextAction).toHaveFocus();
    } finally {
      await act(() => {
        setAppearanceMode(previousAppearance);
        updateUiStylePreferences(preferences);
      });
      await page.viewport(viewport.width, viewport.height);
    }
  },
);

it("keeps the existing mouse path for a visible review status action", async () => {
  using _storage = setupReview("pending");
  await using screen = await render(<ReviewCenterPage />);
  const card = screen.getByRole("article");
  await card.getByRole("button", { name: "Start fix", exact: true }).click();
  expect(reviewStatus()).toBe("in_progress");
  expect(document.activeElement).not.toBe(
    card.getByRole("heading", { name: reviewFixtureTitle, exact: true }).element(),
  );
});

it.each(["all", "pending"] as const)(
  "does not reclaim focus already moved to the review form (%s filter)",
  async (filterValue) => {
    using _storage = setupReview("pending");
    await using screen = await render(<ReviewCenterPage />);
    const filter = screen.getByRole("combobox", { name: "Filter by status", exact: true });
    await filter.selectOptions(filterValue);
    const outside = screen.getByRole("textbox", { name: "Title", exact: true });
    const button = screen
      .getByRole("article")
      .getByRole("button", { name: "Start fix", exact: true });
    const source = button.element();
    source.addEventListener("click", () => outside.element().focus(), { once: true });
    source.focus();
    await userEvent.keyboard("{Enter}");
    expect(reviewStatus()).toBe("in_progress");
    await expect.element(outside).toHaveFocus();
    await expect.element(filter).toHaveValue(filterValue);
    if (filterValue === "pending")
      await expect.element(screen.getByRole("article")).not.toBeInTheDocument();
  },
);
