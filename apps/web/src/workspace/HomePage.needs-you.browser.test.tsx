import { EnvironmentId, ProjectId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import "~/index.css";
import { cdp, page, userEvent } from "vite-plus/test/browser";
import { act, render } from "../../test/render";
import { getThemeSnapshot, setAppearanceMode } from "../hooks/useTheme";
import { HomePage } from "./HomePage";
import type { ActivityQuotaAlertInput } from "../components/activity/activityCenter.logic";
import { DISMISSED_STORAGE_KEY, type DecisionQueueItem } from "./decisionQueue";
import { readUiStylePreferences, updateUiStylePreferences } from "./uiStyleStore";

const fixture = vi.hoisted(() => ({
  items: [] as DecisionQueueItem[],
  triageQuotas: null as readonly ActivityQuotaAlertInput[] | null,
  projects: [] as { environmentId: EnvironmentId; id: ProjectId; title: string }[],
}));
vi.mock(import("../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() => fixture.projects) as never,
  useThreadProjection: () => null,
}));
vi.mock(import("./decisionQueue"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    buildDecisionQueue: (input: Parameters<typeof actual.buildDecisionQueue>[0]) =>
      fixture.triageQuotas
        ? actual.buildDecisionQueue({ ...input, quotaAlerts: fixture.triageQuotas })
        : {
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
          },
  };
});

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

const alphaQuota = { driverId: "r193-alpha", label: "Alpha synthetic quota", remainingPercent: 10 };
const betaQuota = { driverId: "r193-beta", label: "Beta synthetic quota", remainingPercent: 11 };
const snoozedStorage = "t3code:decision-queue:snoozed:v1";

function quotaCard(screen: Awaited<ReturnType<typeof render>>, label: string) {
  const article = screen.getByText(label, { exact: true }).element().closest("article");
  if (!article) throw new Error("Synthetic quota card is missing");
  return page.elementLocator(article);
}

function isolateTriage(options: readonly ActivityQuotaAlertInput[]) {
  const prior = fixture.triageQuotas;
  const entries = [DISMISSED_STORAGE_KEY, snoozedStorage].map(
    (key) => [key, localStorage.getItem(key)] as const,
  );
  for (const [key] of entries) localStorage.removeItem(key);
  fixture.triageQuotas = options;
  return {
    [Symbol.dispose]() {
      fixture.triageQuotas = prior;
      for (const [key, value] of entries) {
        if (value === null) localStorage.removeItem(key);
        else localStorage.setItem(key, value);
      }
    },
  };
}

const triageViews = [
  { width: 320, style: "liquid-glass", action: "Snooze for 1 hour" },
  { width: 390, style: "flat", action: "Ignore" },
  { width: 1390, style: "liquid-glass", action: "Snooze for 1 hour" },
] as const;

it.each(triageViews)(
  "keeps keyboard context after $action removes a Needs You card ($width)",
  async ({ width, style, action }) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const appearance = getThemeSnapshot().appearanceMode;
    const preferences = readUiStylePreferences();
    using _triage = isolateTriage([alphaQuota, betaQuota]);
    try {
      await page.viewport(width, width > 600 ? 850 : 690);
      await act(() => {
        setAppearanceMode(style === "liquid-glass" ? "dark" : "light");
        updateUiStylePreferences({
          uiStyle: style,
          reducedMotion: true,
          reducedTransparency: false,
        });
      });
      await using screen = await render(<HomePage />);
      const beta = quotaCard(screen, betaQuota.label);
      const button = quotaCard(screen, alphaQuota.label).getByRole("button", {
        name: action,
        exact: true,
      });
      button.element().focus();
      await userEvent.keyboard("{Enter}");
      await expect
        .element(screen.getByText(alphaQuota.label, { exact: true }))
        .not.toBeInTheDocument();
      const alphaKey = "quota:r193-alpha:low_quota:10";
      const betaKey = "quota:r193-beta:low_quota:11";
      if (action === "Ignore") {
        expect(JSON.parse(localStorage.getItem(DISMISSED_STORAGE_KEY) ?? "[]")).toEqual([alphaKey]);
      } else {
        const snoozed = JSON.parse(localStorage.getItem(snoozedStorage) ?? "{}") as Record<
          string,
          number
        >;
        expect(Object.keys(snoozed)).toEqual([alphaKey]);
        expect(snoozed[alphaKey]).toBeGreaterThan(1_700_000_000_000);
      }
      await expect.poll(() => document.activeElement === beta.element()).toBe(true);
      await expect
        .poll(() => {
          const css = getComputedStyle(beta.element());
          return {
            style: css.outlineStyle,
            width: css.outlineWidth,
            hasColor: css.outlineColor !== "rgba(0, 0, 0, 0)",
          };
        })
        .toEqual({ style: "solid", width: "2px", hasColor: true });

      // Pressing Enter again while reading the new non-action target must not triage it.
      await userEvent.keyboard("{Enter}{Enter}");
      await expect.element(screen.getByText(betaQuota.label, { exact: true })).toBeVisible();
      expect(localStorage.getItem(DISMISSED_STORAGE_KEY) ?? "").not.toContain(betaKey);
      expect(localStorage.getItem(snoozedStorage) ?? "").not.toContain(betaKey);

      await userEvent.keyboard("{Tab}");
      await expect
        .element(beta.getByRole("link", { name: "Check usage", exact: true }))
        .toHaveFocus();
      const ignore = beta.getByRole("button", { name: "Ignore", exact: true });
      ignore.element().focus();
      await userEvent.keyboard("{Enter}");
      await expect.element(screen.getByText("No pending decisions", { exact: true })).toBeVisible();
      await expect
        .element(screen.getByRole("heading", { name: "Needs You", exact: true }))
        .toHaveFocus();
    } finally {
      await act(() => {
        setAppearanceMode(appearance);
        updateUiStylePreferences(preferences);
      });
      await page.viewport(viewport.width, viewport.height);
    }
  },
);

it("does not reclaim focus when it already moved during a Needs You keyboard removal", async () => {
  using _triage = isolateTriage([alphaQuota, betaQuota]);
  await using screen = await render(<HomePage />);
  const running = screen.getByRole("button", { name: "Running", exact: true });
  const button = quotaCard(screen, alphaQuota.label).getByRole("button", {
    name: "Ignore",
    exact: true,
  });
  const node = button.element();
  node.addEventListener("click", () => queueMicrotask(() => running.element().focus()), {
    once: true,
  });
  node.focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(screen.getByText(alphaQuota.label, { exact: true })).not.toBeInTheDocument();
  await expect.element(running).toHaveFocus();
});

it("leaves pointer triage on its existing native path", async () => {
  using _triage = isolateTriage([alphaQuota, betaQuota]);
  await using screen = await render(<HomePage />);
  const beta = quotaCard(screen, betaQuota.label);
  await quotaCard(screen, alphaQuota.label)
    .getByRole("button", { name: "Ignore", exact: true })
    .click();
  await expect.element(screen.getByText(alphaQuota.label, { exact: true })).not.toBeInTheDocument();
  await expect.poll(() => document.activeElement !== beta.element()).toBe(true);
});

function visibleQuotaHeading(node: Element): boolean {
  const range = document.createRange();
  range.selectNodeContents(node);
  const box = node.getBoundingClientRect();
  const lines = Array.from(range.getClientRects());
  return (
    lines.length > 0 &&
    lines.every(
      (line) =>
        line.width > 0 &&
        line.left >= box.left - 1 &&
        line.right <= box.right + 1 &&
        line.top >= box.top - 1 &&
        line.bottom <= box.bottom + 1,
    )
  );
}

function quotaActions(card: ReturnType<typeof quotaCard>) {
  return [
    card.getByRole("link", { name: "Check usage", exact: true }).element(),
    card.getByRole("button", { name: "Snooze for 1 hour", exact: true }).element(),
    card.getByRole("button", { name: "Ignore", exact: true }).element(),
  ];
}

function targetIsHit(node: Element) {
  const r = node.getBoundingClientRect();
  return Boolean(node.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)));
}

it.each(triageViews)(
  "keeps the ordinary queue title and actions readable without horizontal scrolling ($width)",
  async ({ width, style }) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const appearance = getThemeSnapshot().appearanceMode;
    const preferences = readUiStylePreferences();
    using _triage = isolateTriage([betaQuota]);
    try {
      await page.viewport(width, width > 600 ? 850 : 690);
      await act(() => {
        setAppearanceMode(style === "liquid-glass" ? "dark" : "light");
        updateUiStylePreferences({
          uiStyle: style,
          reducedMotion: true,
          reducedTransparency: false,
        });
      });
      await using screen = await render(<HomePage />);
      const card = quotaCard(screen, betaQuota.label);
      const title = card.getByText(betaQuota.label, { exact: true }).element();
      const actions = quotaActions(card);
      title.scrollIntoView({ block: "center" });
      await expect.poll(() => visibleQuotaHeading(title)).toBe(true);
      const titleBox = title.getBoundingClientRect();
      const actionBoxes = actions.map((node) => node.getBoundingClientRect());
      const wrapper = card.element();
      const bounds = wrapper.getBoundingClientRect();
      expect(wrapper.scrollWidth).toBeLessThanOrEqual(wrapper.clientWidth + 1);
      for (const [i, action] of actionBoxes.entries()) {
        expect(action.left).toBeGreaterThanOrEqual(bounds.left);
        expect(action.right).toBeLessThanOrEqual(bounds.right);
        expect(targetIsHit(actions[i]!)).toBe(true);
        if (width < 400) expect(action.top).toBeGreaterThan(titleBox.bottom);
        else expect(action.top).toBeLessThan(titleBox.bottom);
      }
      (actions[0] as HTMLElement).focus();
      await userEvent.keyboard("{Tab}");
      expect(document.activeElement).toBe(actions[1]);
      await userEvent.keyboard("{Tab}");
      expect(document.activeElement).toBe(actions[2]);
      expect(localStorage.getItem(DISMISSED_STORAGE_KEY)).toBeNull();
    } finally {
      await act(() => {
        setAppearanceMode(appearance);
        updateUiStylePreferences(preferences);
      });
      await page.viewport(viewport.width, viewport.height);
    }
  },
);

async function tapQuotaAction(node: Element) {
  const rect = node.getBoundingClientRect();
  let x = rect.left + rect.width / 2;
  let y = rect.top + rect.height / 2;
  for (
    let current = window;
    current.frameElement;
    current = current.parent as Window & typeof globalThis
  ) {
    const frame = current.frameElement.getBoundingClientRect();
    x += frame.left + current.frameElement.clientLeft;
    y += frame.top + current.frameElement.clientTop;
  }
  await cdp().send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await cdp().send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

it("gives narrow touch actions separate 44px targets and activates only the tapped quota", async () => {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  const preferences = readUiStylePreferences();
  using _triage = isolateTriage([alphaQuota, betaQuota]);
  try {
    await page.viewport(320, 690);
    await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    await expect.poll(() => matchMedia("(pointer: coarse)").matches).toBe(true);
    await act(() => updateUiStylePreferences({ uiStyle: "flat", reducedMotion: true }));
    await using screen = await render(<HomePage />);
    const card = quotaCard(screen, alphaQuota.label);
    card.element().scrollIntoView({ block: "center" });
    const actions = quotaActions(card);
    for (const [index, node] of actions.entries()) {
      const r = node.getBoundingClientRect();
      expect(r.width).toBeGreaterThanOrEqual(44);
      expect(r.height).toBeGreaterThanOrEqual(44);
      expect(targetIsHit(node)).toBe(true);
      for (const other of actions.slice(index + 1)) {
        const o = other.getBoundingClientRect();
        expect(
          Math.min(r.right, o.right) <= Math.max(r.left, o.left) ||
            Math.min(r.bottom, o.bottom) <= Math.max(r.top, o.top),
        ).toBe(true);
      }
    }
    const pointerTypes: string[] = [];
    const onPointer = (event: PointerEvent) => pointerTypes.push(event.pointerType);
    document.addEventListener("pointerdown", onPointer, true);
    try {
      await tapQuotaAction(actions[2]!);
    } finally {
      document.removeEventListener("pointerdown", onPointer, true);
    }
    expect(pointerTypes).toEqual(["touch"]);
    await expect
      .element(screen.getByText(alphaQuota.label, { exact: true }))
      .not.toBeInTheDocument();
    await expect.element(screen.getByText(betaQuota.label, { exact: true })).toBeVisible();
    expect(JSON.parse(localStorage.getItem(DISMISSED_STORAGE_KEY) ?? "[]")).toEqual([
      "quota:r193-alpha:low_quota:10",
    ]);
    expect(localStorage.getItem(snoozedStorage)).toBeNull();
  } finally {
    await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: false });
    await act(() => updateUiStylePreferences(preferences));
    await page.viewport(viewport.width, viewport.height);
  }
});

it("keeps account-wide quota alerts in All projects but not in a scoped empty project", async () => {
  using _triage = isolateTriage([alphaQuota]);
  const env = EnvironmentId.make("r249-quota-environment");
  const first = ProjectId.make("r249-quota-project");
  const second = ProjectId.make("r249-quota-other");
  fixture.projects = [
    { environmentId: env, id: first, title: "Local quota fixture" },
    { environmentId: env, id: second, title: "Another quota fixture" },
  ];
  try {
    await using screen = await render(<HomePage />);
    const selection = screen.getByRole("combobox", { name: "Filter by project", exact: true });
    const quotaLabel = screen.getByText(alphaQuota.label, { exact: true });
    await expect.element(quotaLabel).toBeVisible();
    await selection.selectOptions(`${env}:${first}`);
    await expect.element(quotaLabel).not.toBeInTheDocument();
    await expect.element(screen.getByText("No pending decisions", { exact: true })).toBeVisible();
    await selection.selectOptions("all");
    await expect.element(quotaLabel).toBeVisible();
    expect(localStorage.getItem(snoozedStorage)).toBeNull();
    expect(localStorage.getItem(DISMISSED_STORAGE_KEY)).toBeNull();
  } finally {
    fixture.projects = [];
  }
});
