import { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import "~/index.css";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render } from "../../test/render";
import { getThemeSnapshot, setAppearanceMode } from "../hooks/useTheme";
import { HomePage } from "./HomePage";
import type { DecisionQueueItem } from "./decisionQueue";
import { readUiStylePreferences, updateUiStylePreferences } from "./uiStyleStore";

const fixture = vi.hoisted(() => ({
  items: [] as DecisionQueueItem[],
  projects: [] as { environmentId: EnvironmentId; id: ProjectId; title: string }[],
}));
vi.mock(import("../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() => fixture.projects) as never,
  useThreadProjection: () => null,
}));
vi.mock(import("./decisionQueue"), async (original) => ({
  ...(await original()),
  buildDecisionQueue: () => ({
    items: fixture.items,
    counts: {
      approval: 0,
      question: 0,
      board_review: 0,
      failed: fixture.items.filter((item) => item.kind === "failed").length,
      low_quota: fixture.items.filter((item) => item.kind === "low_quota").length,
    },
    dismissedCount: 0,
    snoozedCount: 0,
  }),
}));

it("falls back to All when the selected Needs You category disappears", async () => {
  const failed: DecisionQueueItem = {
    id: "fixture-failed",
    dismissKey: "fixture-failed",
    title: "Failed sync fixture",
    subtitle: "Synthetic item",
    kind: "failed",
    priority: 65,
  };
  const other: DecisionQueueItem = {
    id: "fixture-quota",
    dismissKey: "fixture-quota",
    title: "Remaining quota fixture",
    subtitle: "Synthetic item",
    kind: "low_quota",
    priority: 50,
  };
  fixture.items = [failed, other];
  await using screen = await render(<HomePage />);
  const filters = screen.getByRole("radiogroup", { name: "Needs You filter" });
  await filters.getByRole("radio", { name: /^Failed/ }).click();
  await expect.element(screen.getByText(failed.title)).toBeVisible();
  await expect.element(screen.getByText(other.title)).not.toBeInTheDocument();

  fixture.items = [other];
  await screen.rerender(<HomePage />);
  await expect
    .element(filters.getByRole("radio", { name: /^All/ }))
    .toHaveAttribute("aria-checked", "true");
  await expect.element(screen.getByText(other.title)).toBeVisible();
});

it("keeps the selected project when falling back from a disappearing category", async () => {
  const environmentId = EnvironmentId.make("queue-fixture-env");
  const alpha = ProjectId.make("queue-fixture-alpha");
  const beta = ProjectId.make("queue-fixture-beta");
  const mkItem = (
    title: string,
    id: string,
    projectId: ProjectId,
    kind: DecisionQueueItem["kind"],
  ): DecisionQueueItem => ({
    id,
    dismissKey: id,
    title,
    subtitle: "Synthetic queue fixture",
    kind,
    priority: 65,
    environmentId,
    projectId,
  });
  const failed = mkItem("Beta failed fixture", "beta-failed", beta, "failed");
  const alphaQuota = mkItem("Alpha quota fixture", "alpha-quota", alpha, "low_quota");
  const betaQuota = mkItem("Beta quota fixture", "beta-quota", beta, "low_quota");
  fixture.projects = [
    { id: alpha, title: "Alpha queue fixture", environmentId },
    { id: beta, title: "Beta queue fixture", environmentId },
  ];
  fixture.items = [failed, alphaQuota, betaQuota];
  try {
    await using screen = await render(<HomePage />);
    const project = screen.getByRole("combobox", { name: "Filter by project" });
    await project.selectOptions(`${environmentId}:${beta}`);
    const filters = screen.getByRole("radiogroup", { name: "Needs You filter" });
    await filters.getByRole("radio", { name: /^Failed/ }).click();
    await expect.element(screen.getByText(failed.title)).toBeVisible();
    (project.element() as HTMLSelectElement).focus();
    fixture.items = [alphaQuota, betaQuota];
    await screen.rerender(<HomePage />);
    await expect.element(project).toHaveFocus();
    await expect.element(project).toHaveValue(`${environmentId}:${beta}`);
    await expect
      .element(filters.getByRole("radio", { name: /^All/ }))
      .toHaveAttribute("aria-checked", "true");
    await expect.element(screen.getByText(betaQuota.title)).toBeVisible();
    await expect.element(screen.getByText(alphaQuota.title)).not.toBeInTheDocument();
  } finally {
    fixture.projects = [];
    fixture.items = [];
  }
});

it("clears a missing project filter without reapplying it when the project returns", async () => {
  const environmentId = EnvironmentId.make("demo-home-queue");
  const alpha = ProjectId.make("alpha");
  const beta = ProjectId.make("beta");
  const alphaProject = { environmentId, id: alpha, title: "Alpha queue fixture" };
  const betaProject = { environmentId, id: beta, title: "Beta queue fixture" };
  const item = (projectId: ProjectId, title: string): DecisionQueueItem => ({
    id: projectId,
    dismissKey: projectId,
    title,
    subtitle: "Synthetic fixture",
    priority: 65,
    kind: "failed",
    environmentId,
    projectId,
  });
  const first = item(alpha, "Alpha needs review");
  const second = item(beta, "Beta needs review");
  fixture.projects = [alphaProject, betaProject];
  fixture.items = [first, second];
  try {
    await using screen = await render(<HomePage />);
    const chooser = screen.getByRole("combobox", { name: "Filter by project" });
    await chooser.selectOptions(`${environmentId}:${beta}`);
    await expect.element(screen.getByText(first.title)).not.toBeInTheDocument();

    fixture.projects = [alphaProject];
    fixture.items = [first];
    await screen.rerender(<HomePage />);
    await expect.element(chooser).not.toBeInTheDocument();
    await expect.element(screen.getByText(first.title)).toBeVisible();

    fixture.projects = [alphaProject, betaProject];
    fixture.items = [first, second];
    await screen.rerender(<HomePage />);
    await expect.element(chooser).toHaveValue("all");
    await expect.element(screen.getByText(first.title)).toBeVisible();
    await expect.element(screen.getByText(second.title)).toBeVisible();
  } finally {
    fixture.projects = [];
    fixture.items = [];
  }
});

it("keeps keyboard focus in the category strip when the focused category disappears", async () => {
  const failed: DecisionQueueItem = {
    id: "fixture-failed",
    dismissKey: "fixture-failed",
    title: "Synthetic failed item",
    subtitle: "Synthetic",
    kind: "failed",
    priority: 65,
  };
  const quotas: DecisionQueueItem = {
    id: "fixture-quota",
    dismissKey: "fixture-quota",
    title: "Synthetic remaining item",
    subtitle: "Synthetic",
    kind: "low_quota",
    priority: 50,
  };
  fixture.items = [failed, quotas];
  await page.viewport(390, 844);
  await using screen = await render(<HomePage />);
  const filters = screen.getByRole("radiogroup", { name: "Needs You filter" });
  const lost = filters.getByRole("radio", { name: /^Failed/ });
  (lost.element() as HTMLButtonElement).focus();
  await userEvent.keyboard("{Space}");
  await expect.element(lost).toHaveFocus();
  await expect.element(lost).toHaveAttribute("aria-checked", "true");
  fixture.items = [quotas];
  await screen.rerender(<HomePage />);
  const all = filters.getByRole("radio", { name: /^All/ });
  await expect.element(all).toHaveAttribute("aria-checked", "true");
  await expect.element(all).toHaveFocus();
  fixture.items = [];
  await screen.rerender(<HomePage />);
  await expect.element(screen.getByRole("heading", { name: "Needs You" })).toHaveFocus();
});

it("uses arrow keys to move and choose the next visible Needs You filter", async () => {
  fixture.items = [
    {
      id: "failed",
      dismissKey: "failed",
      title: "Synthetic failure",
      subtitle: "Synthetic",
      kind: "failed",
      priority: 70,
    },
    {
      id: "quota",
      dismissKey: "quota",
      title: "Synthetic quota",
      subtitle: "Synthetic",
      kind: "low_quota",
      priority: 50,
    },
  ];
  await page.viewport(390, 844);
  await using screen = await render(<HomePage />);
  const group = screen.getByRole("radiogroup", { name: "Needs You filter" });
  const all = group.getByRole("radio", { name: /^All/ });
  const failure = group.getByRole("radio", { name: /^Failed/ });
  const quota = group.getByRole("radio", { name: /^Quotas/ });
  await expect.element(all).toHaveAttribute("tabindex", "0");
  await expect.element(failure).toHaveAttribute("tabindex", "-1");
  (all.element() as HTMLButtonElement).focus();
  await expect.element(all).toHaveFocus();
  await userEvent.keyboard("{ArrowRight}");
  expect(document.activeElement === failure.element()).toBe(true);
  await expect.element(failure).toHaveAttribute("aria-checked", "true");
  await expect.element(screen.getByText("Synthetic quota")).not.toBeInTheDocument();
  await expect.element(failure).toHaveAttribute("tabindex", "0");
  await expect.element(all).toHaveAttribute("tabindex", "-1");
  await userEvent.keyboard("{ArrowLeft}{ArrowLeft}");
  await expect.element(quota).toHaveFocus();
  await expect.element(quota).toHaveAttribute("aria-checked", "true");
  await expect.element(screen.getByText("Synthetic failure")).not.toBeInTheDocument();
  await all.click();
  await expect.element(all).toHaveAttribute("aria-checked", "true");
  await expect.element(screen.getByText("Synthetic failure")).toBeVisible();
});

it("uses readable selected filter foreground in dark themes without changing the light accent", async () => {
  fixture.items = [
    {
      id: "fixture-quota",
      dismissKey: "fixture-quota",
      title: "Synthetic quota",
      subtitle: "Synthetic item",
      kind: "low_quota",
      priority: 50,
    },
  ];
  const appearance = getThemeSnapshot().appearanceMode;
  const preferences = readUiStylePreferences();
  const swatch = document.createElement("span");
  document.body.append(swatch);
  try {
    await using screen = await render(<HomePage />);
    const filters = screen.getByRole("radiogroup", { name: "Needs You filter" });
    const quota = filters.getByRole("radio", { name: /^Quotas/ });
    await quota.click();
    await expect.element(quota).toHaveAttribute("aria-checked", "true");
    const selected = quota.getByText("Quotas", { exact: true }).element();
    for (const [mode, uiStyle, reducedTransparency] of [
      ["light", "flat", false],
      ["dark", "flat", false],
      ["dark", "liquid-glass", false],
      ["dark", "liquid-glass", true],
    ] as const) {
      await act(() => {
        setAppearanceMode(mode);
        updateUiStylePreferences({ uiStyle, reducedTransparency });
      });
      swatch.className = mode === "dark" ? "text-foreground" : "text-primary";
      await expect
        .poll(() => getComputedStyle(selected).color)
        .toBe(getComputedStyle(swatch).color);
    }
  } finally {
    swatch.remove();
    fixture.items = [];
    await act(() => {
      setAppearanceMode(appearance);
      updateUiStylePreferences(preferences);
    });
  }
});

it("uses the Glass toolbar colors for the native project selector only in Glass mode", async () => {
  const environmentId = EnvironmentId.make("demo-home-style");
  const alpha = ProjectId.make("alpha");
  const beta = ProjectId.make("beta");
  fixture.projects = [
    { environmentId, id: alpha, title: "Alpha queue fixture" },
    { environmentId, id: beta, title: "Beta queue fixture" },
  ];
  fixture.items = [
    {
      environmentId,
      projectId: alpha,
      id: "notice-a",
      dismissKey: "notice-a",
      title: "Synthetic failure",
      subtitle: "Synthetic",
      kind: "failed",
      priority: 65,
    },
  ];
  const appearance = getThemeSnapshot().appearanceMode;
  const preferences = readUiStylePreferences();
  const swatch = document.createElement("span");
  document.body.append(swatch);
  try {
    await using screen = await render(<HomePage />);
    const chooser = screen.getByRole("combobox", { name: "Filter by project" });
    for (const [mode, uiStyle, reducedTransparency] of [
      ["light", "flat", false],
      ["light", "liquid-glass", false],
      ["dark", "liquid-glass", false],
      ["dark", "liquid-glass", true],
    ] as const) {
      await act(() => {
        setAppearanceMode(mode);
        updateUiStylePreferences({ uiStyle, reducedTransparency });
      });
      swatch.style.backgroundColor =
        uiStyle === "flat" ? "var(--background)" : "var(--lg-surface-standard)";
      const control = chooser.element();
      await expect
        .poll(() => getComputedStyle(control).backgroundColor)
        .toBe(getComputedStyle(swatch).backgroundColor);
      expect(control.tagName).toBe("SELECT");
      expect(getComputedStyle(control).backdropFilter).toBe("none");
    }
    await chooser.selectOptions(`${environmentId}:${alpha}`);
    await expect.element(screen.getByText("Synthetic failure")).toBeVisible();
  } finally {
    swatch.remove();
    fixture.items = [];
    fixture.projects = [];
    await act(() => {
      setAppearanceMode(appearance);
      updateUiStylePreferences(preferences);
    });
  }
});

it("uses one tab stop for each Needs You navigation action", async () => {
  const previous = fixture.items;
  fixture.items = [
    {
      id: "fixture-task-link",
      dismissKey: "fixture-task-link",
      title: "Task review fixture",
      subtitle: "",
      kind: "board_review",
      priority: 60,
    },
    {
      id: "fixture-quota-link",
      dismissKey: "fixture-quota-link",
      title: "Quota review fixture",
      subtitle: "",
      kind: "low_quota",
      priority: 55,
    },
  ];
  try {
    await page.viewport(390, 844);
    await using screen = await render(<HomePage />);
    for (const [label, href] of [
      ["Review task", "/agent-board"],
      ["Check usage", "/usage"],
    ] as const) {
      const link = screen.getByRole("link", { name: label, exact: true });
      await expect.element(link).toHaveAttribute("href", href);
      const anchor = link.element() as HTMLAnchorElement;
      expect(anchor.querySelector("button")).toBeNull();
      const next = anchor.closest("article")?.querySelector('[aria-label="Snooze for 1 hour"]');
      expect(next).not.toBeNull();
      anchor.focus();
      await userEvent.keyboard("{Tab}");
      expect(document.activeElement).toBe(next);
    }
  } finally {
    fixture.items = previous;
  }
});
