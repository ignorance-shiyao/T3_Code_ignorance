import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import "~/index.css";

import { act, render, type Screen } from "../../test/render";
import type { IssueListPreferences } from "./issue/issueListPreferences";
import { ISSUE_SAVED_VIEWS } from "./issue/issueSavedViews";
import type { PullRequestListPreferences } from "./pullRequest/pullRequestListPreferences";
import { PULL_REQUEST_SAVED_VIEWS } from "./pullRequest/pullRequestSavedViews";
import { SavedViewsMenu, type SavedView } from "./SavedViewsMenu";
import { SharedTooltipProvider } from "./ui/shared-tooltip";

const PULL_REQUEST_SAVED_VIEWS_KEY = PULL_REQUEST_SAVED_VIEWS.storageKey;

const { toastAdd } = vi.hoisted(() => ({ toastAdd: vi.fn() }));
vi.mock("./ui/toast", () => ({ toastManager: { add: toastAdd } }));

const reviewing = {
  involvement: "reviewing",
  state: "open",
  q: "bug",
  draft: "hide",
  sort: "updated",
} as const satisfies PullRequestListPreferences;

function setup() {
  localStorage.clear();
  const onApply = vi.fn();
  toastAdd.mockClear();
  return {
    onApply,
    menu: (preferences: PullRequestListPreferences = reviewing) => (
      <SavedViewsMenu kind={PULL_REQUEST_SAVED_VIEWS} preferences={preferences} onApply={onApply} />
    ),
    [Symbol.dispose]() {
      localStorage.clear();
      vi.restoreAllMocks();
    },
  };
}

async function openMenu(screen: Screen) {
  await act(() =>
    screen.container
      .querySelector<HTMLButtonElement>('[aria-label="Saved pull request views"]')!
      .click(),
  );
}

async function choose(label: string) {
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (element) => element.textContent === label,
  );
  expect(item, label).toBeDefined();
  await act(() => item!.click());
}

async function nameView(name: string) {
  const input = document.querySelector<HTMLInputElement>("input")!;
  await act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, name);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function submit() {
  await act(() =>
    document
      .querySelector("form")!
      .dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })),
  );
}

function storedViews(): ReadonlyArray<SavedView<PullRequestListPreferences>> {
  return JSON.parse(localStorage.getItem(PULL_REQUEST_SAVED_VIEWS_KEY) ?? "[]");
}

describe("SavedViewsMenu", () => {
  it("announces the active saved filter and unsaved changes for reviews and issues", async () => {
    using fixture = setup();
    const p = { status: "open", who: "all", q: "crash" } as const;
    localStorage.setItem(
      PULL_REQUEST_SAVED_VIEWS_KEY,
      JSON.stringify([{ id: "r", name: "Review queue", preferences: reviewing }]),
    );
    localStorage.setItem(
      ISSUE_SAVED_VIEWS.storageKey,
      JSON.stringify([{ id: "i", name: "Crash triage", preferences: p }]),
    );
    const issues = (preferences: IssueListPreferences = p) => (
      <SavedViewsMenu kind={ISSUE_SAVED_VIEWS} preferences={preferences} onApply={vi.fn()} />
    );
    const ui = (changed = false) => (
      <SharedTooltipProvider>
        {fixture.menu(changed ? { ...reviewing, q: "regression" } : reviewing)}
        {issues(changed ? { ...p, q: "recent" } : p)}
      </SharedTooltipProvider>
    );
    await using screen = await render(ui());
    const pullRequests = screen.getByRole("button", { name: "Saved pull request views" });
    const issueMenu = screen.getByRole("button", { name: "Saved issue views" });
    await expect.element(pullRequests).toHaveAccessibleDescription("Review queue");
    await expect.element(issueMenu).toHaveAccessibleDescription("Crash triage");
    await userEvent.hover(pullRequests);
    await vi.waitFor(() =>
      expect(document.querySelector('[data-slot="tooltip-popup"]')?.textContent).toContain(
        "Review queue",
      ),
    );
    await expect.element(pullRequests).toHaveAccessibleDescription("Review queue");
    await screen.rerender(ui(true));
    await expect.element(pullRequests).toHaveAccessibleDescription("Review queue. Modified view");
    await expect.element(issueMenu).toHaveAccessibleDescription("Crash triage. Modified view");
    await screen.rerender(ui());
    await expect.element(issueMenu).toHaveAccessibleDescription("Crash triage");
  });

  it("saves a named filter setup and restores it after remounting", async () => {
    using fixture = setup();
    const { menu } = fixture;
    await using first = await render(menu());
    await openMenu(first);
    await choose("Save current view…");
    expect(document.querySelector("input")?.value).toBe("PRs Requesting My Review");
    await submit();
    expect(storedViews()).toEqual([
      { id: expect.any(String), name: "PRs Requesting My Review", preferences: reviewing },
    ]);

    await first.unmount();
    const merged = { involvement: "all", state: "merged", checks: "failing" } as const;
    await using screen = await render(menu(merged));
    await openMenu(screen);
    await choose("PRs Requesting My Review");
    expect(fixture.onApply).toHaveBeenCalledExactlyOnceWith(reviewing);
  });

  it("updates, renames, and deletes a view without affecting another saved view", async () => {
    using fixture = setup();
    const { menu } = fixture;
    localStorage.setItem(
      PULL_REQUEST_SAVED_VIEWS_KEY,
      JSON.stringify([
        { id: "reviewing", name: "Review queue", preferences: reviewing },
        { id: "authored", name: "My PRs", preferences: { involvement: "authored", state: "open" } },
      ]),
    );
    await using screen = await render(menu());
    await openMenu(screen);
    await choose("Review queue");
    await screen.rerender(menu({ ...reviewing, checks: "passing" }));
    await openMenu(screen);
    await choose("Update saved view");
    expect(storedViews()[0]?.preferences.checks).toBe("passing");
    await openMenu(screen);
    await choose("Rename view…");
    await nameView("My PRs");
    expect(document.body.textContent).toContain("A view with this name already exists.");
    await nameView("  Ready to review  ");
    await submit();
    expect(storedViews()[0]?.name).toBe("Ready to review");
    await openMenu(screen);
    await choose("Delete view");
    expect(storedViews().map((view) => view.id)).toEqual(["authored"]);
  });
});
