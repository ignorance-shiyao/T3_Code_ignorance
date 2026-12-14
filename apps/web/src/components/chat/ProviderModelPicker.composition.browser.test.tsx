import { getThemeSnapshot, setAppearanceMode } from "../../hooks/useTheme";
import {
  ProviderDriverKind,
  ProviderInstanceId,
  type ResolvedKeybindingsConfig,
  type ProviderOptionSelection,
} from "@t3tools/contracts";
import { createModelCapabilities } from "@t3tools/shared/model";
import { type ReactNode, useState } from "react";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { act, render } from "../../../test/render";
import { deriveProviderInstanceEntries } from "../../providerInstances";
import {
  getLocalStorageItem,
  removeLocalStorageItem,
  setLocalStorageItem,
} from "../../hooks/useLocalStorage";
import { ProviderModelPicker } from "./ProviderModelPicker";
import { ComposerEffortColumn } from "./ComposerModelEffort";
import { MODEL_PICKER_VIEW_KEY, ModelPickerViewSchema } from "./modelPickerTiles";
import { cn } from "~/lib/utils";

const instanceId = ProviderInstanceId.make("codex");
const claudeId = ProviderInstanceId.make("claude");

function Picker({
  keybindings = [],
  docked = false,
  effortColumn,
}: {
  keybindings?: ResolvedKeybindingsConfig;
  docked?: boolean;
  effortColumn?: ReactNode;
}) {
  const [model, setModel] = useState("original");
  const [activeInstanceId, setInstanceId] = useState(instanceId);
  return (
    <div className={cn(docked && "flex min-h-dvh flex-col items-start justify-end gap-4 p-8")}>
      <output aria-label="Selected model">{model}</output>
      <ProviderModelPicker
        environmentId={null}
        activeInstanceId={activeInstanceId}
        model={model}
        lockedProvider={null}
        {...(docked ? { effortColumn: effortColumn ?? <div /> } : {})}
        instanceEntries={deriveProviderInstanceEntries(
          [instanceId, claudeId].map((id) => ({
            instanceId: id,
            driver: ProviderDriverKind.make(id === instanceId ? "codex" : "claudeAgent"),
            displayName: id === instanceId ? "Codex fixture" : "Claude fixture",
            enabled: true,
            installed: true,
            version: null,
            status: "ready",
            auth: { status: "authenticated" },
            checkedAt: "2026-01-01T00:00:00.000Z",
            models: [],
            slashCommands: [],
            skills: [],
          })),
        )}
        keybindings={keybindings}
        modelOptionsByInstance={
          new Map([
            [
              instanceId,
              [
                { slug: "original", name: "Original model" },
                { slug: "target", name: "Target model" },
                { slug: "older", name: "Older model", isLegacy: true },
              ],
            ],
            [claudeId, [{ slug: "sonnet", name: "Claude Sonnet" }]],
          ])
        }
        triggerAriaLabel="Choose model"
        onInstanceModelChange={(id, selected) => {
          setInstanceId(id);
          setModel(selected);
        }}
      />
    </div>
  );
}

it("keeps composition keys out of model selection and dismissal", async () => {
  await using screen = await render(<Picker />);
  await page.getByRole("button", { name: "Choose model" }).click();
  const search = page.getByPlaceholder("Search models...");
  await search.fill("Target");
  await expect.element(page.getByRole("option", { name: /Target model/ })).toBeVisible();

  for (const nativeEvent of [{ isComposing: true }, { keyCode: 229 }]) {
    for (const key of ["Enter", "Escape"]) {
      const event = new KeyboardEvent("keydown", {
        key,
        ...nativeEvent,
        bubbles: true,
        cancelable: true,
      });
      await act(() => search.element().dispatchEvent(event));
      expect(event.defaultPrevented).toBe(false);
      await expect.element(search).toBeVisible();
      await expect
        .element(screen.getByRole("status", { name: "Selected model" }))
        .toHaveTextContent("original");
    }
  }

  await userEvent.keyboard("{Enter}");
  await expect.element(search).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("status", { name: "Selected model" }))
    .toHaveTextContent("target");
  await page.getByRole("button", { name: "Choose model" }).click();
  await expect.element(search).toBeVisible();
  await userEvent.keyboard("{Escape}");
  await expect.element(search).not.toBeInTheDocument();
});

it.each([390, 1280])(
  "browses provider groups and keeps the docked picker open at %i px",
  async (width) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    await page.viewport(width, 800);
    await using _viewport = {
      [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
    };
    await using screen = await render(<Picker docked />);
    await page.getByRole("button", { name: "Choose model" }).click();
    await expect
      .element(page.getByRole("button", { name: "All models" }))
      .toHaveAttribute("aria-pressed", "true");
    await expect.element(page.getByRole("option", { name: /Original model/ })).toBeVisible();
    await expect.element(page.getByRole("option", { name: /Claude Sonnet/ })).toBeVisible();

    await page.getByRole("button", { name: "Claude fixture" }).click();
    await expect
      .element(page.getByRole("option", { name: /Original model/ }))
      .not.toBeInTheDocument();
    await page.getByRole("option", { name: /Claude Sonnet/ }).click();
    await expect
      .element(screen.getByRole("status", { name: "Selected model" }))
      .toHaveTextContent("sonnet");
    await expect.element(page.getByPlaceholder("Search models...")).toBeVisible();
  },
);

it("shows older models directly in the docked provider list", async () => {
  const previousView = getLocalStorageItem(MODEL_PICKER_VIEW_KEY, ModelPickerViewSchema);
  using _preference = {
    [Symbol.dispose]() {
      if (previousView === null) removeLocalStorageItem(MODEL_PICKER_VIEW_KEY);
      else setLocalStorageItem(MODEL_PICKER_VIEW_KEY, previousView, ModelPickerViewSchema);
    },
  };
  await using screen = await render(<Picker docked />);
  await page.getByRole("button", { name: "Choose model" }).click();
  await page.getByRole("button", { name: "List view" }).click();
  await page.getByRole("button", { name: "Codex fixture" }).click();
  await expect.element(page.getByRole("option", { name: /Original model/ })).toBeVisible();
  await expect
    .element(page.getByRole("option", { name: /Show more|Show less/ }))
    .not.toBeInTheDocument();
  await page.getByRole("option", { name: /Older model/ }).click();
  await expect
    .element(screen.getByRole("status", { name: "Selected model" }))
    .toHaveTextContent("older");
});

it("keeps ArrowUp in the Boolean reasoning group when the docked picker is open", async () => {
  function Reasoning() {
    const [options, setOptions] = useState<ReadonlyArray<ProviderOptionSelection>>([]);
    return (
      <ComposerEffortColumn
        traits={{
          provider: ProviderDriverKind.make("acpRegistry"),
          instanceId,
          model: "original",
          models: [
            {
              slug: "original",
              name: "Original model",
              isCustom: false,
              capabilities: createModelCapabilities({
                optionDescriptors: [
                  { id: "thinking", label: "Thinking", type: "boolean", currentValue: false },
                ],
              }),
            },
          ],
          modelOptions: options,
          onModelOptionsChange: (value) => setOptions(value ?? []),
        }}
      />
    );
  }

  await using screen = await render(<Picker docked effortColumn={<Reasoning />} />);
  await screen.getByRole("button", { name: "Choose model" }).click();
  const radios = page.getByRole("radiogroup", { name: "Thinking" });
  await radios.getByRole("radio", { name: "Off" }).click();
  await userEvent.keyboard("{ArrowUp}");
  const on = radios.getByRole("radio", { name: "On" });
  await expect.element(on).toHaveFocus();
  await expect.element(on).toHaveAttribute("aria-checked", "true");
  await expect.element(page.getByPlaceholder("Search models...")).not.toHaveFocus();
});

import { readUiStylePreferences, updateUiStylePreferences } from "../../workspace/uiStyleStore";

it("uses the existing optical layer on the docked picker without changing keyboard selection", async () => {
  const prior = readUiStylePreferences();
  const priorAppearance = getThemeSnapshot().appearanceMode;
  try {
    await act(() => {
      setAppearanceMode("dark");
      updateUiStylePreferences({
        uiStyle: "liquid-glass",
        reducedTransparency: false,
        reducedMotion: false,
      });
    });
    await using screen = await render(<Picker docked />);
    await page.getByRole("button", { name: "Choose model" }).click();
    const search = page.getByPlaceholder("Search models...");
    await expect.element(search).toHaveFocus();
    await expect
      .poll(() =>
        document
          .querySelector('[data-slot="popover-popup"][data-model-picker-optical]')
          ?.hasAttribute("data-glass-host"),
      )
      .toBe(true);
    await expect
      .poll(() =>
        document.querySelector('[data-slot="popover-popup"][data-model-picker-optical] > canvas'),
      )
      .not.toBeNull();
    await expect
      .poll(
        () => document.querySelector<HTMLElement>("[data-model-picker-optical]")?.dataset.glassTone,
      )
      .toBe("dark");
    await search.fill("Target");
    await userEvent.keyboard("{Enter}");
    await expect
      .element(screen.getByRole("status", { name: "Selected model" }))
      .toHaveTextContent("target");
    await expect.element(search).toBeVisible();
    await act(() => updateUiStylePreferences({ reducedMotion: true }));
    await expect.element(search).toBeVisible();
    expect(
      document.querySelector("[data-model-picker-optical]")?.hasAttribute("data-glass-host"),
    ).toBe(false);
    expect(document.querySelector("[data-model-picker-optical] > canvas")).toBeNull();
    await userEvent.keyboard("{Escape}");
    await expect.element(search).not.toBeInTheDocument();
  } finally {
    await act(() => {
      setAppearanceMode(priorAppearance);
      updateUiStylePreferences(prior);
    });
  }
});

it.each([
  ["dark", "liquid-glass", false],
  ["light", "liquid-glass", false],
  ["dark", "liquid-glass", true],
  ["light", "flat", false],
] as const)(
  "keeps the docked model search readable and keyboard visible in %s %s (reduce transparency %s)",
  async (appearance, uiStyle, reducedTransparency) => {
    const previousAppearance = getThemeSnapshot().appearanceMode;
    const previousStyle = readUiStylePreferences();
    const sample = document.createElement("span");
    document.body.append(sample);
    try {
      await act(() => {
        setAppearanceMode(appearance);
        updateUiStylePreferences({ uiStyle, reducedTransparency, reducedMotion: true });
      });
      await using screen = await render(<Picker docked />);
      await screen.getByRole("button", { name: "Choose model" }).click();
      const input = page.getByPlaceholder("Search models...");
      await expect.element(input).toHaveFocus();
      const element = input.element() as HTMLInputElement;
      const shell = element.closest("label")!;
      shell.after(sample);
      expect(document.documentElement.dataset.uiStyle).toBe(uiStyle);
      sample.style.backgroundColor = reducedTransparency
        ? "var(--sidebar)"
        : "var(--lg-surface-standard)";
      if (uiStyle === "liquid-glass") {
        const background = getComputedStyle(sample).backgroundColor;
        expect(background).not.toBe("rgba(0, 0, 0, 0)");
        await expect.poll(() => getComputedStyle(shell).backgroundColor).toBe(background);
        await expect.poll(() => getComputedStyle(shell).outlineWidth).toBe("2px");
        expect(getComputedStyle(shell).outlineStyle).toBe("solid");
      } else {
        expect(getComputedStyle(shell).backgroundColor).not.toBe(
          getComputedStyle(sample).backgroundColor,
        );
        expect(getComputedStyle(shell).outlineStyle).toBe("none");
      }
      expect(getComputedStyle(shell).backdropFilter).toBe("none");
      await input.fill("Target");
      await userEvent.keyboard("{Enter}");
      await expect
        .element(screen.getByRole("status", { name: "Selected model" }))
        .toHaveTextContent("target");
      await expect.element(input).toBeVisible();
    } finally {
      sample.remove();
      await act(() => {
        setAppearanceMode(previousAppearance);
        updateUiStylePreferences(previousStyle);
      });
    }
  },
);

it.each([
  ["dark", "liquid-glass", false],
  ["light", "liquid-glass", false],
  ["dark", "liquid-glass", true],
  ["light", "flat", false],
] as const)(
  "uses the docked model grid card surface in %s %s (reduce transparency %s)",
  async (appearance, uiStyle, reducedTransparency) => {
    const previousAppearance = getThemeSnapshot().appearanceMode;
    const previousStyle = readUiStylePreferences();
    const sample = document.createElement("span");
    try {
      await act(() => {
        setAppearanceMode(appearance);
        updateUiStylePreferences({ uiStyle, reducedTransparency, reducedMotion: true });
      });
      await using screen = await render(<Picker docked />);
      await screen.getByRole("button", { name: "Choose model" }).click();
      await page.getByRole("button", { name: "Card view" }).click();
      const option = page.getByRole("option", { name: /Target model/ });
      await expect.element(option).toBeVisible();
      const card = option
        .element()
        .querySelector<HTMLElement>('[data-slot="combobox-item-content"] > div')!;
      card.after(sample);
      sample.style.backgroundColor =
        uiStyle === "flat" ? "var(--popover)" : "var(--lg-surface-card)";
      const background = getComputedStyle(sample).backgroundColor;
      expect(background).not.toBe("rgba(0, 0, 0, 0)");
      await expect.poll(() => getComputedStyle(card).backgroundColor).toBe(background);
      expect(getComputedStyle(card).borderRadius).toBe(uiStyle === "flat" ? "12px" : "14px");
      expect(getComputedStyle(card).backdropFilter).toBe("none");

      await option.click();
      await expect
        .element(screen.getByRole("status", { name: "Selected model" }))
        .toHaveTextContent("target");
      await page.getByRole("button", { name: "List view" }).click();
      await expect.element(page.getByRole("option", { name: /Target model/ })).toBeVisible();
    } finally {
      sample.remove();
      await act(() => {
        setAppearanceMode(previousAppearance);
        updateUiStylePreferences(previousStyle);
      });
    }
  },
);

it("uses the narrow card space for the full model name instead of repeating it", async () => {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(390, 800);
  await using _viewport = {
    [Symbol.asyncDispose]: () => page.viewport(viewport.width, viewport.height),
  };
  await using screen = await render(<Picker docked />);
  await screen.getByRole("button", { name: "Choose model" }).click();
  await page.getByRole("button", { name: "Card view" }).click();
  const option = page.getByRole("option", { name: /Original model/ });
  await expect.element(option).toBeVisible();
  const name = option.getByText("Original model", { exact: true });
  await expect.poll(() => name.elements().length).toBe(1);
  const title = name.element();
  expect(getComputedStyle(title).webkitLineClamp).toBe("2");
  const textRange = document.createRange();
  textRange.selectNodeContents(title);
  for (const line of textRange.getClientRects()) {
    expect(line.bottom).toBeLessThanOrEqual(title.getBoundingClientRect().bottom + 1);
  }
  await expect.element(option.getByText("Codex fixture", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "List view" }).click();
  await expect.element(page.getByRole("option", { name: /Original model/ })).toBeVisible();
});
