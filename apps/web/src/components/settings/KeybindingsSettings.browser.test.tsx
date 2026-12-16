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

function rgba(color: string): readonly [number, number, number, number] {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  const pixel = ctx.getImageData(0, 0, 1, 1).data;
  return [pixel[0]!, pixel[1]!, pixel[2]!, pixel[3]!];
}

function warningSurface(node: Element) {
  const style = getComputedStyle(node);
  const background = rgba(style.backgroundColor);
  const foreground = rgba(style.color);
  const relativeLuminance = (channels: typeof background) => {
    const r = channels[0] / 255;
    const g = channels[1] / 255;
    const b = channels[2] / 255;
    const linear = (channel: number) =>
      channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  };
  const fg = relativeLuminance(foreground);
  const bg = relativeLuminance(background);
  return {
    alpha: background[3],
    blur: style.backdropFilter,
    contrast:
      foreground[3] === 255 && background[3] === 255
        ? (Math.max(fg, bg) + 0.05) / (Math.min(fg, bg) + 0.05)
        : null,
  };
}

async function openInvalidWhenWarning(
  appearance: "flat" | "reduced transparency",
  capture?: (warning: HTMLElement) => Promise<void>,
) {
  const { page } = await import("vite-plus/test/browser");
  const { act } = await import("../../../test/render");
  const { readUiStylePreferences, updateUiStylePreferences } =
    await import("../../workspace/uiStyleStore");
  const root = document.documentElement;
  const prefs = readUiStylePreferences();
  const wasDark = root.classList.contains("dark");
  const mutate = vi.fn();
  try {
    await page.viewport(880, 700);
    root.classList.toggle("dark", appearance === "reduced transparency");
    await act(() =>
      updateUiStylePreferences({
        uiStyle: appearance === "flat" ? "flat" : "liquid-glass",
        reducedTransparency: appearance === "reduced transparency",
        reducedMotion: true,
      }),
    );
    await vi.mocked(atomCommands.useAtomCommand).withImplementation(
      () => mutate as never,
      async () => {
        await using screen = await render(
          <RegistryProvider>
            <KeybindingsSettingsPanel />
          </RegistryProvider>,
        );
        const when = screen.getByRole("button", { name: "Edit when clause for Terminal: Toggle" });
        await when.click();
        const expression = screen.getByRole("textbox", { name: "When expression" });
        const save = screen.getByRole("button", { name: "Save" });
        const valid = "terminalFocus && composerFocus && !draftThreadRoute";
        await expression.fill(valid);
        await expect.element(save).toBeEnabled();
        await expression.fill(`${valid} &&`);
        await expect.element(save).toBeDisabled();
        const warning = screen.getByText("Fix the expression above to continue editing visually.", {
          exact: true,
        });
        await expect.element(warning).toBeVisible();
        const node = warning.element() as HTMLElement;
        const editor = node.parentElement?.querySelector<HTMLElement>("[inert]");
        expect(
          editor,
          "the last valid rule chips still exist underneath the real warning",
        ).toBeTruthy();
        expect(editor?.querySelector('[aria-label="Negate terminalFocus"]')).not.toBeNull();
        expect(editor?.querySelector('[aria-label="Negate composerFocus"]')).not.toBeNull();
        await expect.element(expression).toHaveFocus();

        if (capture) {
          await capture(node);
          expect(mutate).not.toHaveBeenCalled();
          return;
        }
        const actual = warningSurface(node);
        expect(
          { alpha: actual.alpha, blur: actual.blur },
          "blocked editing warning must visually cover the inert controls",
        ).toEqual({ alpha: 255, blur: "none" });
        expect(actual.contrast).not.toBeNull();
        expect(actual.contrast!).toBeGreaterThanOrEqual(4.5);
        await expression.fill(valid);
        await expect.element(warning).not.toBeInTheDocument();
        await expect.element(save).toBeEnabled();
        await expect.element(expression).toHaveFocus();
        expect(mutate).not.toHaveBeenCalled();
      },
    );
  } finally {
    root.classList.toggle("dark", wasDark);
    await act(() => updateUiStylePreferences(prefs));
  }
}

it.each(["flat", "reduced transparency"] as const)(
  "keeps the invalid shortcut rule warning legible over disabled controls in %s",
  (appearance) => openInvalidWhenWarning(appearance),
);
