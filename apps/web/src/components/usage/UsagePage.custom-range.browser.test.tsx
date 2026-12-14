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

it("opens mobile dates from the real period selector and restores focus after every exit", async () => {
  saveUsagePagePreferences({ metric: "cost", windowDays: 30 });
  const container = document.createElement("div");
  container.style.width = "320px";
  await using screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <UsagePage />
    </RegistryContext.Provider>,
    { container, router: "/usage" },
  );
  const period = screen.getByRole("combobox", { name: "Usage period" });
  const popover = page.getByText("Custom date range", { exact: true });
  const open = async () => {
    period.element().focus();
    await userEvent.keyboard("{Enter}");
    const custom = page.getByRole("option", { name: "Custom", exact: true });
    await expect.element(custom).toBeVisible();
    custom.element().focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(popover).toBeVisible();
    const date = page.getByRole("button", { name: /^Start/ });
    await expect.element(date).toHaveFocus();
  };
  const close = async () => {
    await expect.element(popover).not.toBeInTheDocument();
    await expect.element(period).toHaveFocus();
  };
  await expect.element(period).toBeVisible();
  expect(period.element().parentElement?.getAttribute("tabindex")).toBeNull();
  await open();
  await userEvent.keyboard("{Escape}");
  await close();
  await open();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await close();
  await open();
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await close();
  await expect.element(period).toHaveTextContent("Custom");
  await open();
  await userEvent.keyboard("{Escape}");
  await close();
}, 60000);

it("dismisses a compact date picker immediately when its responsive anchor becomes hidden", async () => {
  await page.viewport(414, 896);
  saveUsagePagePreferences({ metric: "cost", windowDays: 30 });
  const container = document.createElement("div");
  container.style.width = "320px";
  await using screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}>
      <UsagePage />
    </RegistryContext.Provider>,
    { container, router: "/usage" },
  );
  const period = screen.getByRole("combobox", { name: "Usage period" });
  await expect.element(period).toBeVisible();
  period.element().focus();
  await userEvent.keyboard("{Enter}");
  const custom = page.getByRole("option", { name: "Custom", exact: true });
  await expect.element(custom).toBeVisible();
  custom.element().focus();
  await userEvent.keyboard("{Enter}");
  const caption = page.getByText("Custom date range", { exact: true });
  await expect.element(caption).toBeVisible();
  await page.viewport(1360, 760);
  container.style.width = "1360px";
  await expect.element(caption).not.toBeInTheDocument();
  const wide = screen.getByRole("button", { name: "Custom", exact: true });
  await expect.element(wide).toHaveFocus();
  wide.element().focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(caption).toBeVisible();
  await page.viewport(414, 896);
  container.style.width = "320px";
  await expect.element(caption).not.toBeInTheDocument();
  await expect.element(period).toHaveFocus();
  await expect.element(period).toHaveTextContent("30 days");
}, 25000);
