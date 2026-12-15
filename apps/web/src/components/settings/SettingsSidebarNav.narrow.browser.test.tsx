import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import { SidebarProvider } from "../ui/sidebar";
import { SettingsSidebarNav } from "./SettingsSidebarNav";
import { type SettingsSearchItem } from "./settingsSearch";

const THEME_ITEM: SettingsSearchItem = { id: "theme", title: "Theme", to: "/settings/appearance" };
const settingsSearch = vi.hoisted((): { items: ReadonlyArray<SettingsSearchItem> } => ({
  items: [],
}));

function setup(items: ReadonlyArray<SettingsSearchItem> = [THEME_ITEM]) {
  settingsSearch.items = items;
}

vi.mock("./useAvailableSettingsSearchItems", () => ({
  useAvailableSettingsSearchItems: () => settingsSearch.items,
  useHasSecretProvidersEnvironment: () => false,
  useHasMcpGatewayEnvironment: () => false,
}));
vi.mock("../chat/GlobalVoiceInputIndicator", () => ({ GlobalVoiceInputIndicator: () => null }));

vi.mock("./useSettingsSectionPrefetch", () => ({ useSettingsSectionPrefetch: () => () => {} }));

it("returns to the compact settings search trigger after clearing and dismissing with Escape", async () => {
  setup();
  await page.viewport(390, 720);
  await using screen = await render(
    <SidebarProvider defaultOpen>
      <SettingsSidebarNav pathname="/settings/general" />
    </SidebarProvider>,
    { router: "/settings/general" },
  );
  const trigger = page.getByRole("button", { name: "Search settings", exact: true });
  await trigger.click();
  const search = page.getByRole("combobox", { name: "Search settings", exact: true });
  await expect.element(search).toHaveFocus();
  await search.fill("theme");
  await expect.element(page.getByRole("option", { name: /Theme/ })).toBeVisible();
  const imeEscape = new KeyboardEvent("keydown", {
    key: "Escape",
    isComposing: true,
    bubbles: true,
    cancelable: true,
  });
  search.element().dispatchEvent(imeEscape);
  expect(imeEscape.defaultPrevented).toBe(false);
  await expect.element(search).toHaveValue("theme");
  await userEvent.keyboard("{Escape}");
  await expect.element(search).toHaveValue("");
  await expect.element(search).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(trigger).toHaveFocus();
  const input = screen.container.querySelector<HTMLInputElement>('[role="combobox"]');
  expect(input?.getClientRects().length).toBe(0);
  expect(screen.router?.state.location.pathname).toBe("/settings/general");
});

it("keeps the desktop settings search available when Escape clears the query", async () => {
  setup();
  await page.viewport(1200, 720);
  await using screen = await render(
    <SidebarProvider defaultOpen>
      <SettingsSidebarNav pathname="/settings/general" />
    </SidebarProvider>,
    { router: "/settings/general" },
  );
  const search = page.getByRole("combobox", { name: "Search settings", exact: true });
  await search.fill("theme");
  await expect.element(page.getByRole("option", { name: /Theme/ })).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(search).toHaveValue("");
  await expect.element(search).toHaveFocus();
  expect(screen.router?.state.location.pathname).toBe("/settings/general");
});

it("retains a valid active settings result when availability changes mid-search", async () => {
  setup([
    { ...THEME_ITEM, id: "theme-alpha", title: "Theme alpha" },
    { ...THEME_ITEM, id: "theme-beta", title: "Theme beta" },
    { ...THEME_ITEM, id: "theme-gamma", title: "Theme gamma" },
  ]);
  await page.viewport(390, 720);
  const navigation = () => (
    <SidebarProvider defaultOpen>
      <SettingsSidebarNav pathname="/settings/general" />
    </SidebarProvider>
  );
  await using screen = await render(navigation(), { router: "/settings/general" });
  await page.getByRole("button", { name: "Search settings", exact: true }).click();
  const search = page.getByRole("combobox", { name: "Search settings", exact: true });
  await search.fill("theme");
  await userEvent.keyboard("{ArrowDown}");
  await expect
    .element(search)
    .toHaveAttribute("aria-activedescendant", "settings-search-result-theme-beta");
  setup([
    { ...THEME_ITEM, id: "theme-beta", title: "Theme beta" },
    { ...THEME_ITEM, id: "theme-gamma", title: "Theme gamma" },
  ]);
  await screen.rerender(navigation());
  await expect.element(page.getByRole("option", { name: /Theme beta/ })).toBeVisible();
  await expect
    .element(search, { timeout: 1800 })
    .toHaveAttribute("aria-activedescendant", "settings-search-result-theme-beta");
  setup([{ ...THEME_ITEM, id: "theme-gamma", title: "Theme gamma" }]);
  await screen.rerender(navigation());
  await expect
    .element(search, { timeout: 1800 })
    .toHaveAttribute("aria-activedescendant", "settings-search-result-theme-gamma");
  await expect.element(search).toHaveFocus();
  await expect.element(search).toHaveValue("theme");
});
