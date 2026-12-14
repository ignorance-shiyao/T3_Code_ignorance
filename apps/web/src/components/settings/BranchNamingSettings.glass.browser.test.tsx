import { RegistryProvider } from "@effect/atom-react";
import { DEFAULT_SERVER_SETTINGS } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import { BranchNamingSettings } from "./BranchNamingSettings";

const fixture = vi.hoisted(() => ({ mode: "static" as "static" | "custom", update: vi.fn() }));
vi.mock(import("./useScopedSettings"), async (original) => ({
  ...(await original()),
  useScopedSettings: (() => ({
    ...DEFAULT_SERVER_SETTINGS,
    branchNamingMode: fixture.mode,
  })) as never,
  useScopedSettingsMixed: () => false,
  useUpdateScopedSettings: () => fixture.update,
}));
vi.mock(import("./SettingsScopeContext"), async (original) => {
  const local = { environmentId: "fixture", label: "Fixture environment" };
  const scope = {
    targets: [],
    scope: { kind: "all", environmentIds: ["fixture"] },
    environments: [local],
    connectedEnvironments: [local],
  };
  return {
    ...(await original()),
    useSettingsScope: (() => scope) as never,
    useOptionalSettingsScope: (() => scope) as never,
  };
});
vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => true,
  useEnvironmentsWithScope: () => new Set(["fixture"]) as never,
}));
vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  usePrimaryEnvironmentId: () => null,
  usePrimaryEnvironment: () => null,
}));
vi.mock(import("../../hooks/useSettings"), async (original) => ({
  ...(await original()),
  usePrimarySettingsAvailable: () => true,
}));

it.each([
  ["static", "Branch prefix", "input-control"],
  ["custom", "Branch naming instructions", "textarea-control"],
] as const)(
  "applies the shallow glass field to %s without changing blur-save",
  async (mode, label, slot) => {
    fixture.mode = mode;
    fixture.update.mockClear();
    const html = document.documentElement;
    const saved = html.getAttribute("data-ui-style");
    try {
      html.dataset.uiStyle = "liquid-glass";
      await using screen = await render(
        <RegistryProvider>
          <div>
            <BranchNamingSettings />
            <button type="button">Leave field</button>
          </div>
        </RegistryProvider>,
      );
      const modeChoice = page.getByRole("combobox", { name: "Worktree branch naming" });
      const input = screen.getByRole("textbox", { name: label, exact: true });
      await expect.element(input).toBeVisible();
      expect(getComputedStyle(modeChoice.element()).borderRadius).toBe("10px");
      expect(
        getComputedStyle(input.element().closest(`[data-slot="${slot}"]`) ?? input.element())
          .borderRadius,
      ).toBe("10px");
      await userEvent.clear(input);
      const next = mode === "static" ? "demo/" : "Use a synthetic issue ID";
      await userEvent.type(input, next);
      expect((input.element() as HTMLInputElement | HTMLTextAreaElement).value).toBe(next);
      expect(fixture.update).not.toHaveBeenCalled();
      await userEvent.click(screen.getByRole("button", { name: "Leave field" }));
      expect(fixture.update).toHaveBeenCalledExactlyOnceWith(
        mode === "static"
          ? { branchNamePrefix: "demo/" }
          : { branchNameInstructions: "Use a synthetic issue ID" },
      );
    } finally {
      if (saved === null) html.removeAttribute("data-ui-style");
      else html.setAttribute("data-ui-style", saved);
    }
  },
  25000,
);
