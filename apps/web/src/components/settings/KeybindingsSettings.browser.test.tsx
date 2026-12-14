import "~/index.css";

import { RegistryProvider } from "@effect/atom-react";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { compileResolvedKeybindingsConfig } from "@t3tools/shared/keybindings";
import * as atomCommands from "../../state/use-atom-command";

vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: () => true,
  useEnvironmentsWithScope: ((environments: ReadonlyArray<{ environmentId: string }>) =>
    new Set(environments.map(({ environmentId }) => environmentId))) as never,
  readEnvironmentScope: () => true,
}));
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: vi.fn(() => vi.fn()) as never,
}));
vi.mock(import("./SettingsScopeContext"), async (original) => ({
  ...(await original()),
  useSettingsScope: (() => {
    const environment = {
      environmentId: "env",
      label: "Build workstation",
      serverConfig: {
        keybindings: compileResolvedKeybindingsConfig([
          { command: "composer.sendBackground", key: "mod+alt+enter", when: "false" },
        ]),
        keybindingsConfigPath: null,
        availableEditors: [],
      },
    };
    return {
      scope: { kind: "environment" },
      environment,
      environments: [environment],
      connectedEnvironments: [environment],
      targets: [],
      target: null,
    };
  }) as never,
}));
import { KeybindingsSettingsPanel } from "./KeybindingsSettings";

it("unassigns a default shortcut and restores its condition when one is assigned again", async () => {
  const mutate = vi.fn(async () => ({ _tag: "Success", value: [] }));
  await vi.mocked(atomCommands.useAtomCommand).withImplementation(
    () => mutate as never,
    async () => {
      await using screen = await render(<KeybindingsSettingsPanel />);

      await screen.getByRole("button", { name: "Actions for Sidebar: Toggle" }).click();
      await screen.getByRole("menuitem", { name: "Unassign" }).click();
      expect(mutate).toHaveBeenLastCalledWith({
        environmentId: "env",
        input: {
          command: "sidebar.toggle",
          key: "mod+b",
          when: "false",
          replace: { command: "sidebar.toggle", key: "mod+b" },
        },
      });

      const unassigned = screen.getByRole("button", {
        name: "Edit shortcut for Composer: Start in Background: Unassigned",
      });
      const save = screen.getByRole("button", { name: "Save" });
      await unassigned.click();
      await userEvent.keyboard("{Control>}{Alt>}j{/Alt}{/Control}");
      await expect.element(save).toBeVisible();
      await userEvent.keyboard("{Escape}");
      await expect.element(save).not.toBeInTheDocument();

      await unassigned.click();
      await userEvent.keyboard("{Control>}{Alt>}j{/Alt}{/Control}");
      await save.click();
      expect(mutate).toHaveBeenLastCalledWith({
        environmentId: "env",
        input: expect.objectContaining({
          command: "composer.sendBackground",
          when: "composerFocus && draftThreadRoute",
          replace: { command: "composer.sendBackground", key: "mod+alt+enter", when: "false" },
        }),
      });
    },
  );
});

it("re-enables Save when a When editor closes on an expression it could not parse", async () => {
  await using screen = await render(
    <RegistryProvider>
      <KeybindingsSettingsPanel />
    </RegistryProvider>,
  );
  const whenTrigger = screen.getByRole("button", { name: "Edit when clause for Terminal: Toggle" });
  const expression = screen.getByRole("textbox", { name: "When expression" });

  await whenTrigger.click();
  await userEvent.type(expression, "terminalFocus");
  await userEvent.type(expression, " &&");
  await expect.element(screen.getByRole("button", { name: "Save" })).toBeDisabled();

  await userEvent.keyboard("{Escape}");
  await whenTrigger.click();

  await expect.element(expression).toHaveValue("terminalFocus");
  await expect.element(screen.getByRole("button", { name: "Save" })).toBeEnabled();
});

it("clears a shortcut search by button or keyboard and returns focus to the search", async () => {
  await using screen = await render(
    <RegistryProvider>
      <KeybindingsSettingsPanel />
    </RegistryProvider>,
  );
  const search = screen.getByRole("searchbox", { name: "Search keybindings" });
  const clear = screen.getByRole("button", { name: "Clear search" });
  const defaultRow = screen.getByRole("button", { name: "Actions for Sidebar: Toggle" });
  await expect.element(defaultRow).toBeVisible();
  await expect.element(clear).not.toBeInTheDocument();
  await search.fill("no-result-shortcut-zqx705");
  await expect.element(defaultRow).not.toBeInTheDocument();
  await expect.element(clear).toBeVisible();
  await clear.click();
  await expect.element(search).toHaveValue("");
  await expect.element(search).toHaveFocus();
  await expect.element(defaultRow).toBeVisible();
  await search.fill("no-result-shortcut-zqx705");
  await userEvent.keyboard("{Tab}");
  await expect.element(clear).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(search).toHaveValue("");
  await expect.element(search).toHaveFocus();
});

it("matches the shortcut search to the glass control radius without changing Flat or keyboard reset", async () => {
  const html = document.documentElement;
  const style = html.getAttribute("data-ui-style");
  const transparency = html.getAttribute("data-reduced-transparency");
  try {
    html.dataset.uiStyle = "flat";
    await using screen = await render(
      <RegistryProvider>
        <KeybindingsSettingsPanel />
      </RegistryProvider>,
    );
    const search = screen.getByRole("searchbox", { name: "Search keybindings" });
    const box = search.element().closest('[data-slot="input-group"]');
    expect(box).not.toBeNull();
    const original = getComputedStyle(box!).borderRadius;
    html.dataset.uiStyle = "liquid-glass";
    expect(getComputedStyle(box!).borderRadius).toBe("10px");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d")!;
    const alpha = () => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = getComputedStyle(box!).backgroundColor;
      ctx.fillRect(0, 0, 1, 1);
      return ctx.getImageData(0, 0, 1, 1).data[3];
    };
    expect(alpha()).toBeLessThan(240);
    html.dataset.reducedTransparency = "true";
    expect(alpha()).toBe(255);
    await search.fill("missing-keybinding-fixture");
    await search.click();
    await userEvent.keyboard("{Tab}");
    await expect.element(screen.getByRole("button", { name: "Clear search" })).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(search).toHaveValue("");
    await expect.element(search).toHaveFocus();
    html.dataset.uiStyle = "flat";
    expect(getComputedStyle(box!).borderRadius).toBe(original);
  } finally {
    if (style === null) html.removeAttribute("data-ui-style");
    else html.setAttribute("data-ui-style", style);
    if (transparency === null) html.removeAttribute("data-reduced-transparency");
    else html.setAttribute("data-reduced-transparency", transparency);
  }
}, 25000);
