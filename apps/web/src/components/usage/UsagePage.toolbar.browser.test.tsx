import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId, USAGE_CONTRACT_VERSION } from "@t3tools/contracts";
import { mergeUsage } from "@t3tools/shared/usageMerge";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { updateUiStylePreferences } from "../../workspace/uiStyleStore";
import { render } from "../../../test/render";
import { UsagePage } from "./UsagePage";
import { saveUsagePagePreferences } from "./usagePagePreferences";

vi.mock(import("../../state/usage"), async (original) => {
  const actual = await original();
  const environments = ["Alpha", "Beta"].map((label) => ({
    environmentId: EnvironmentId.make(label.toLowerCase()),
    label,
    pinned: false,
    accessRequests: [],
    isPending: false,
    canReadDiagnostics: false,
    isConnected: false,
    error: null,
    summary: null,
  }));
  return {
    ...actual,
    useUsage: (_input, ids) => ({
      merged: mergeUsage([], USAGE_CONTRACT_VERSION),
      environments,
      selectedEnvironments:
        ids === null || ids === undefined
          ? environments
          : environments.filter((e) => ids.has(e.environmentId)),
      shown: null,
      isPartial: false,
      isPending: false,
      refresh: async () => undefined,
    }),
  };
});
vi.mock(import("./UsageLimits"), () => ({ UsageLimitsSection: () => <p>Limits fixture</p> }));

afterEach(() => {
  document.documentElement.classList.remove("dark");
  updateUiStylePreferences({ uiStyle: "flat", reducedTransparency: false });
  localStorage.removeItem("t3code:usage-page-preferences:v1");
});

it("preserves multiple environment choices across compact usage and limits views", async () => {
  document.documentElement.classList.add("dark");
  updateUiStylePreferences({ uiStyle: "liquid-glass", reducedTransparency: false });
  saveUsagePagePreferences({ metric: "cost", windowDays: 30 });
  const container = document.createElement("div");
  container.style.width = "320px";
  await using screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <UsagePage />
    </RegistryContext.Provider>,
    { container, router: "/usage" },
  );

  const pressEnter = async (target: ReturnType<typeof screen.getByRole>) => {
    target.element().focus();
    await userEvent.keyboard("{Enter}");
  };
  const metric = screen.getByRole("combobox", { name: "Usage metric" });
  await expect.element(metric).toBeVisible();
  await pressEnter(screen.getByRole("button", { name: "All environments" }));
  const alpha = page.getByRole("menuitemcheckbox", { name: /Alpha/ });
  const beta = page.getByRole("menuitemcheckbox", { name: /Beta/ });
  await expect.element(alpha).toHaveAttribute("aria-checked", "true");
  await expect.element(beta).toHaveAttribute("aria-checked", "true");
  await pressEnter(alpha);
  await expect.element(alpha).toHaveAttribute("aria-checked", "false");
  await expect.element(beta).toHaveAttribute("aria-checked", "true");
  await userEvent.keyboard("{Escape}");
  const chosenEnvironment = screen.getByRole("button", { name: "Beta" });
  await expect.element(chosenEnvironment).toHaveFocus();

  await pressEnter(metric);
  await pressEnter(page.getByRole("option", { name: "Limits", exact: true }));
  await expect.element(screen.getByRole("button", { name: "Refresh limits" })).toBeVisible();
  await expect.element(screen.getByText("Limits fixture")).toBeVisible();
  await expect.element(metric).toHaveFocus();
  await pressEnter(chosenEnvironment);
  await expect.element(alpha).toHaveAttribute("aria-checked", "false");
  await expect.element(beta).toHaveAttribute("aria-checked", "true");
  await userEvent.keyboard("{Escape}");

  const rects = Array.from(screen.container.querySelectorAll("[data-usage-toolbar] button"))
    .filter((node) => node.getClientRects().length > 0)
    .map((node) => ({ rect: node.getBoundingClientRect(), label: node.textContent }));
  const bar = screen.container.querySelector("[data-usage-toolbar]")!.getBoundingClientRect();
  for (const { rect, label } of rects) {
    expect(rect.left, String(label)).toBeGreaterThanOrEqual(bar.left);
    expect(rect.right, String(label)).toBeLessThanOrEqual(bar.right + 1);
  }
}, 45000);

it.each([
  { width: 320, uiStyle: "flat" },
  { width: 360, uiStyle: "liquid-glass" },
  { width: 720, uiStyle: "flat" },
] as const)(
  "keeps toolbar controls from overlapping at $width pixels in $uiStyle",
  async ({ width, uiStyle }) => {
    updateUiStylePreferences({ uiStyle });
    document.documentElement.classList.toggle("dark", uiStyle === "liquid-glass");
    saveUsagePagePreferences({ metric: "cost", windowDays: 30 });
    const container = document.createElement("div");
    container.style.width = `${width}px`;
    await using screen = await render(
      <RegistryContext.Provider value={appAtomRegistry}>
        <UsagePage />
      </RegistryContext.Provider>,
      { container, router: "/usage" },
    );
    await expect.element(screen.getByRole("combobox", { name: "Usage period" })).toBeVisible();
    const overlap = (a: DOMRect, b: DOMRect) =>
      Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 &&
      Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    const header = screen.container.querySelector("[data-usage-toolbar]")!;
    const breadcrumb = header.querySelector("nav")!;
    const shown = (root: Element) =>
      Array.from(root.querySelectorAll("button")).filter(
        (node) => node.getClientRects().length > 0,
      );
    const filters = shown(breadcrumb);
    const actions = shown(header).filter((button) => !breadcrumb.contains(button));
    expect(filters).toHaveLength(2);
    expect(actions).toHaveLength(3);
    for (const filter of filters) {
      for (const action of actions) {
        expect(
          overlap(filter.getBoundingClientRect(), action.getBoundingClientRect()),
          `${filter.textContent} overlaps ${action.getAttribute("aria-label")}`,
        ).toBe(false);
      }
    }
  },
  45000,
);
