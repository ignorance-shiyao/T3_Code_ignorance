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

const usageFixture = vi.hoisted(() => ({
  loaded: false,
  mainQuery: null as unknown,
  refresh: vi.fn(async () => undefined),
}));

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
    useUsage: (window, ids) => {
      const visible = usageFixture.loaded
        ? environments.map((environment) => ({...environment, canReadDiagnostics: true}))
        : environments;
      const selectedEnvironments = ids == null ? visible : visible.filter((e) => ids.has(e.environmentId));
      const merged = mergeUsage([], USAGE_CONTRACT_VERSION);
      if (usageFixture.loaded && window.sinceDay === "2026-02-12") usageFixture.mainQuery = window;
      return {
        merged, environments: visible, selectedEnvironments,
        shown: usageFixture.loaded ? {window, merged, environments: selectedEnvironments} : null,
        isPartial: false, isPending: false,
        refresh: usageFixture.loaded ? usageFixture.refresh : async () => undefined,
      };
    },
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

const rangeCases = [
  { width: 320, uiStyle: "flat" },
  { width: 390, uiStyle: "liquid-glass" },
] as const;

it.each(rangeCases)("shows the applied usage dates with refresh on $width px", async ({width, uiStyle}) => {
  const customSinceDay = "2026-02-12";
  const customUntilDay = "2026-03-08";
  const expectedRange = "Feb 12 to Mar 8";
  usageFixture.loaded = true;
  usageFixture.refresh.mockClear();
  updateUiStylePreferences({uiStyle, reducedTransparency:false, reducedMotion:true});
  document.documentElement.classList.toggle("dark", uiStyle === "liquid-glass");
  await page.viewport(width, 844);
  saveUsagePagePreferences({metric:"cost",windowDays:30,customSinceDay,customUntilDay});
  const container = document.createElement("div");
  container.style.width = "100%";
  try {
    await using screen = await render(
      <RegistryContext.Provider value={appAtomRegistry}><UsagePage /></RegistryContext.Provider>,
      {container, router:"/usage"},
    );
    const period = screen.getByRole("combobox", {name:"Usage period",exact:true});
    const toolbar = screen.container.querySelector("[data-usage-toolbar]");
    if (!toolbar) throw new Error("Expected actual usage toolbar");
    const caption = screen.getByText(expectedRange, {exact:true});
    await expect.element(caption).not.toBeInTheDocument();
    (period.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    const custom = page.getByRole("option",{name:"Custom",exact:true});
    await expect.element(custom).toBeVisible();
    (custom.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    const apply = page.getByRole("button",{name:"Apply",exact:true});
    await expect.element(apply).toBeVisible();
    await apply.click();
    await expect.element(period).toHaveTextContent("Custom");
    await expect.element(period).toHaveFocus();
    expect(usageFixture.mainQuery).toMatchObject({sinceDay:customSinceDay,untilDay:customUntilDay});
    const range = [...toolbar.querySelectorAll("span")].find((item) => item.textContent === expectedRange);
    if (!range) throw new Error("The selected dates are absent from the usage toolbar");
    expect(range.getClientRects().length, "the applied custom range must not be hidden in the compact toolbar").toBeGreaterThan(0);
    await expect.element(caption).toBeVisible();
    await expect.element(period).toHaveAccessibleDescription(expectedRange);
    const rangeBounds = range.getBoundingClientRect();
    const toolbarBounds = toolbar.getBoundingClientRect();
    expect(rangeBounds.left).toBeGreaterThanOrEqual(toolbarBounds.left);
    expect(rangeBounds.right).toBeLessThanOrEqual(toolbarBounds.right + 1);
    const refresh = screen.getByRole("button", {name:"Refresh usage", exact:true});
    await expect.element(refresh).toBeEnabled();
    await refresh.click();
    expect(usageFixture.refresh).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
      sinceDay: customSinceDay, untilDay: customUntilDay, resolution: "day",
    }));
    await period.click();
    await page.getByRole("option", {name:"30 days", exact:true}).click();
    await expect.element(period).toHaveTextContent("30 days");
    await expect.element(caption).not.toBeInTheDocument();
    const metric = screen.getByRole("combobox", {name:"Usage metric",exact:true});
    await metric.click();
    await page.getByRole("option", {name:"Limits",exact:true}).click();
    await expect.element(period).not.toBeInTheDocument();
    await expect.element(caption).not.toBeInTheDocument();
    await expect.element(screen.getByRole("button", {name:"Refresh limits",exact:true})).toBeVisible();
  } finally {
    usageFixture.loaded = false;
  }
});

it("keeps the wide usage date label with the existing segmented period controls", async () => {
  await page.viewport(1390, 844);
  saveUsagePagePreferences({metric:"cost",windowMode:"custom",windowDays:30,customSinceDay:"2026-02-12",customUntilDay:"2026-03-08"});
  usageFixture.loaded = true;
  try {
    await using screen = await render(
      <RegistryContext.Provider value={appAtomRegistry}><UsagePage /></RegistryContext.Provider>,
      {router:"/usage"},
    );
    const label = screen.getByText("Feb 12 to Mar 8", {exact:true});
    await expect.element(label).toBeVisible();
    const group = screen.getByRole("group", {name:"Usage period",exact:true});
    await expect.element(group.getByRole("button", {name:"Custom",exact:true})).toBeVisible();
    expect(label.element().getBoundingClientRect().top).toBeLessThan(group.element().getBoundingClientRect().bottom);
  } finally {
    usageFixture.loaded = false;
  }
});
