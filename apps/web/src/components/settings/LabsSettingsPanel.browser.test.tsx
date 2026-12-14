import "~/index.css";
import { DEFAULT_UNIFIED_SETTINGS, type UnifiedSettings } from "@t3tools/contracts/settings";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";

const state = vi.hoisted(() => ({
  enabled: false,
  multiline: false,
  save: vi.fn(),
  listeners: new Set<() => void>(),
}));
vi.mock(import("./useScopedSettings"), async (original) => {
  const { useSyncExternalStore } = await import("react");
  const subscribe = (fn: () => void) => {
    state.listeners.add(fn);
    return () => {
      state.listeners.delete(fn);
    };
  };
  return {
    ...(await original()),
    useScopedSettings: <T = UnifiedSettings,>(selector?: (settings: UnifiedSettings) => T): T => {
      const flags = useSyncExternalStore(
        subscribe,
        () => Number(state.enabled) + 2 * Number(state.multiline),
      );
      const snapshot = {
        ...DEFAULT_UNIFIED_SETTINGS,
        boringSidebarEnabled: Boolean(flags & 1),
        boringSidebarMultilineRows: Boolean(flags & 2),
      };
      return selector ? selector(snapshot) : (snapshot as T);
    },
    useUpdateScopedSettings: () => state.save,
    useScopedSettingsMixed: () => false,
  };
});
vi.mock(import("./SettingsScopeContext"), async (original) => ({
  ...(await original()),
  useOptionalSettingsScope: () => null,
  useSettingsScope: (() => ({ scope: { kind: "device" }, connectedEnvironments: [] })) as never,
}));

import { LabsSettingsPanel } from "./LabsSettingsPanel";

it("keeps the optional two-line setting linked to the sidebar switch without a left rail", async () => {
  await page.viewport(560, 740);
  state.enabled = false;
  state.multiline = false;
  state.save.mockReset();
  state.save.mockImplementation((patch) => {
    if ("boringSidebarEnabled" in patch) state.enabled = patch.boringSidebarEnabled;
    if ("boringSidebarMultilineRows" in patch) state.multiline = patch.boringSidebarMultilineRows;
    for (const listener of state.listeners) listener();
  });
  const panel = () => <LabsSettingsPanel />;
  await using screen = await render(panel());
  const parent = screen.getByRole("switch", { name: "Boring sidebar (group by project)" });
  const child = screen.getByRole("switch", { name: "Two-line folder rows" });
  await expect.element(child).not.toBeInTheDocument();
  await userEvent.click(parent);
  expect(state.save).toHaveBeenLastCalledWith({ boringSidebarEnabled: true });
  await expect.element(child).toBeVisible();
  const info = screen.getByText("Show folder threads on two lines:", { exact: false }).element();
  const group = info.closest("[data-labs-sidebar-options]")!;
  const style = getComputedStyle(group);
  expect([
    style.borderTopWidth,
    style.borderRightWidth,
    style.borderBottomWidth,
    style.borderLeftWidth,
  ]).toEqual(["1px", "1px", "1px", "1px"]);
  expect(style.backdropFilter).toBe("none");
  await userEvent.click(child);
  expect(state.save).toHaveBeenLastCalledWith({ boringSidebarMultilineRows: true });
  await userEvent.click(parent);
  await expect.element(child).not.toBeInTheDocument();
});
