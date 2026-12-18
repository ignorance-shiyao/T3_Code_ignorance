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
  extraModels = 0,
}: {
  keybindings?: ResolvedKeybindingsConfig;
  docked?: boolean;
  effortColumn?: ReactNode;
  extraModels?: number;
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
                ...Array.from({ length: extraModels }, (_, index) => ({
                  slug: `fixture-${index}`,
                  name: `Fixture model ${index + 1}`,
                })),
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

function ShortPickerEffort() {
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
                {
                  id: "effort",
                  label: "Thinking",
                  role: "reasoning",
                  type: "select",
                  currentValue: "medium",
                  options: [
                    { id: "low", label: "Low" },
                    { id: "medium", label: "Medium" },
                    { id: "high", label: "High" },
                  ],
                },
              ],
            }),
          },
        ],
        modelOptions: options,
        onModelOptionsChange: (next) => setOptions(next ?? []),
      }}
    />
  );
}

it.each([
  { width: 390, height: 250, uiStyle: "liquid-glass" },
  { width: 390, height: 250, uiStyle: "flat" },
  { width: 320, height: 250, uiStyle: "liquid-glass" },
  { width: 390, height: 800, uiStyle: "liquid-glass" },
  { width: 1280, height: 800, uiStyle: "flat" },
] as const)(
  "keeps composer effort reachable immediately at $width x $height ($uiStyle)",
  async ({ width, height, uiStyle }) => {
    const previousStyle = readUiStylePreferences();
    const previousView = getLocalStorageItem(MODEL_PICKER_VIEW_KEY, ModelPickerViewSchema);
    const previousViewport = { width: window.innerWidth, height: window.innerHeight };
    try {
      await page.viewport(width, height);
      setLocalStorageItem(MODEL_PICKER_VIEW_KEY, "list", ModelPickerViewSchema);
      await act(() =>
        updateUiStylePreferences({ uiStyle, reducedTransparency: true, reducedMotion: true }),
      );
      await using screen = await render(
        <Picker docked extraModels={24} effortColumn={<ShortPickerEffort />} />,
      );
      const trigger = screen.getByRole("button", { name: "Choose model" });
      await trigger.click();
      const search = page.getByPlaceholder("Search models...");
      await expect.element(search).toHaveFocus();
      const slider = page.getByRole("slider", { name: "Thinking" });
      await expect.element(slider).toHaveAttribute("aria-valuetext", "Medium");
      await document.fonts.ready;
      const node = slider.element();
      const popup = node.closest("[data-model-picker-optical]")!;
      await Promise.allSettled(
        [...(popup.parentElement?.getAnimations() ?? []), ...popup.getAnimations()].map(
          (animation) => animation.finished,
        ),
      );
      const viewport = popup.querySelector<HTMLElement>('[data-slot="popover-viewport"]')!;
      const listPanel = popup.querySelector<HTMLElement>("[data-model-picker-content]")!;
      const {
        top,
        bottom,
        left,
        width: sliderWidth,
        height: sliderHeight,
      } = node.getBoundingClientRect();
      const popupBounds = viewport.getBoundingClientRect();
      expect(top).toBeGreaterThanOrEqual(popupBounds.top - 1);
      expect(
        bottom,
        "effort slider must be inside the initially visible popup",
      ).toBeLessThanOrEqual(Math.min(height, popupBounds.bottom) + 1);
      const hit = document.elementFromPoint(left + sliderWidth / 2, top + sliderHeight / 2);
      expect(hit, "the visible effort track must directly receive the pointer").toBe(node);
      expect(viewport.scrollTop).toBe(0);
      if (width === 390 && height === 800) {
        expect(listPanel.offsetHeight).toBe(240);
      }
      await slider.click();
      await expect.element(slider).toHaveFocus();
      await userEvent.keyboard("{End}");
      await expect.element(slider).toHaveAttribute("aria-valuetext", "High");
      await expect
        .element(screen.getByRole("status", { name: "Selected model" }))
        .toHaveTextContent("original");

      if (height === 800) {
        const modelScroll = listPanel.querySelector<HTMLElement>(".scrollbar-gutter-stable")!;
        expect(modelScroll.scrollHeight).toBeGreaterThan(modelScroll.clientHeight);
        await page.elementLocator(modelScroll).wheel({ delta: { y: 320, x: 0 } });
        await expect.poll(() => modelScroll.scrollTop).toBeGreaterThan(0);
        await search.fill("Target");
        await userEvent.keyboard("{Enter}");
        await expect
          .element(screen.getByRole("status", { name: "Selected model" }))
          .toHaveTextContent("target");
      }

      await userEvent.keyboard("{Escape}");
      await expect.element(search).not.toBeInTheDocument();
      await expect.element(trigger).toHaveFocus();
    } finally {
      if (previousView === null) removeLocalStorageItem(MODEL_PICKER_VIEW_KEY);
      else setLocalStorageItem(MODEL_PICKER_VIEW_KEY, previousView, ModelPickerViewSchema);
      await act(() => updateUiStylePreferences(previousStyle));
      await page.viewport(previousViewport.width, previousViewport.height);
    }
  },
  20000,
);

it.each([320, 390, 1280])(
  "sorts the docked model list and grid with the same keyboard order at %i px",
  async (width) => {
    const sortKey = "t3.model-picker.sort.v1:unscoped";
    const previousView = getLocalStorageItem(MODEL_PICKER_VIEW_KEY, ModelPickerViewSchema);
    await page.viewport(width, 800);
    removeLocalStorageItem(sortKey);
    try {
      await using screen = await render(
        <Picker
          docked
          keybindings={[
            {
              command: "modelPicker.jump.1",
              shortcut: {
                key: "1",
                metaKey: true,
                ctrlKey: false,
                altKey: false,
                shiftKey: false,
                modKey: false,
              },
            },
          ]}
        />,
      );
      await page.getByRole("button", { name: "Choose model", exact: true }).click();
      const sort = page.getByRole("button", { name: "Sort models", exact: true });
      const names = () =>
        page
          .getByRole("option", { name: /Original model|Target model|Claude Sonnet/ })
          .elements()
          .map((item) =>
            ["Original model", "Target model", "Claude Sonnet"].find((name) =>
              item.textContent?.includes(name),
            ),
          );
      await sort.click();
      await page.getByRole("menuitemradio", { name: "Name A–Z", exact: true }).click();
      await expect.poll(names).toEqual(["Claude Sonnet", "Original model", "Target model"]);
      await expect
        .element(screen.getByRole("status", { name: "Selected model" }))
        .toHaveTextContent("original");
      await page.getByRole("button", { name: "List view" }).click();
      await expect.poll(names).toEqual(["Claude Sonnet", "Original model", "Target model"]);
      await sort.click();
      await page.getByRole("menuitemradio", { name: "Name Z–A", exact: true }).click();
      await expect.poll(names).toEqual(["Target model", "Original model", "Claude Sonnet"]);
      await userEvent.keyboard("{Meta>}1{/Meta}");
      await expect
        .element(screen.getByRole("status", { name: "Selected model" }))
        .toHaveTextContent("target");
      await expect.element(page.getByPlaceholder("Search models...")).toBeVisible();
    } finally {
      removeLocalStorageItem(sortKey);
      if (previousView === null) removeLocalStorageItem(MODEL_PICKER_VIEW_KEY);
      else setLocalStorageItem(MODEL_PICKER_VIEW_KEY, previousView, ModelPickerViewSchema);
    }
  },
);

it("reorders providers and models by dragging and persists both orders across reopen", async () => {
  const providerOrderKey = "t3.providers.settings-order.v1:unscoped";
  const modelOrderKey = "t3.model-picker.model-order.v1:unscoped";
  const sortKey = "t3.model-picker.sort.v1:unscoped";
  const previousView = getLocalStorageItem(MODEL_PICKER_VIEW_KEY, ModelPickerViewSchema);
  removeLocalStorageItem(providerOrderKey);
  removeLocalStorageItem(modelOrderKey);
  removeLocalStorageItem(sortKey);
  setLocalStorageItem(MODEL_PICKER_VIEW_KEY, "list", ModelPickerViewSchema);
  try {
    await using screen = await render(<Picker docked />);
    await page.getByRole("button", { name: "Choose model", exact: true }).click();
    await expect.element(page.getByPlaceholder("Search models...")).toBeVisible();

    const sidebarProviders = () =>
      Array.from(
        document.querySelectorAll<HTMLElement>(
          '[data-model-picker-sidebar] [data-model-picker-provider]:not([data-model-picker-provider="all"]):not([data-model-picker-provider="favorites"])',
        ),
      ).map((el) => el.dataset.modelPickerProvider);

    const modelNames = () =>
      page
        .getByRole("option", { name: /Original model|Target model|Claude Sonnet/ })
        .elements()
        .map((item) =>
          ["Original model", "Target model", "Claude Sonnet"].find((name) =>
            item.textContent?.includes(name),
          ),
        );

    expect(sidebarProviders()).toEqual(["codex", "claude"]);
    expect(modelNames()).toEqual(["Original model", "Target model", "Claude Sonnet"]);

    // Drag the second provider (claude) above the first provider (codex)
    const firstProviderEl = document.querySelector<HTMLElement>(
      '[data-model-picker-sidebar] [data-model-picker-provider="codex"]',
    )!;
    const secondProviderEl = document.querySelector<HTMLElement>(
      '[data-model-picker-sidebar] [data-model-picker-provider="claude"]',
    )!;
    const r1 = firstProviderEl.getBoundingClientRect();
    const r2 = secondProviderEl.getBoundingClientRect();
    await userEvent.pointer([
      { coords: { x: r2.left + r2.width / 2, y: r2.top + r2.height / 2 }, keys: "[MouseLeft>]" },
      { coords: { x: r2.left + r2.width / 2, y: r2.top + r2.height / 2 - 12 } },
      { coords: { x: r1.left + r1.width / 2, y: r1.top + r1.height / 2 } },
      { coords: { x: r1.left + r1.width / 2, y: r1.top + r1.height / 2 }, keys: "[/MouseLeft]" },
    ]);
    await expect.poll(sidebarProviders).toEqual(["claude", "codex"]);

    // Drag Target model above Claude Sonnet via HTML5 drag & drop
    const targetOption = page.getByRole("option", { name: /Target model/ }).element();
    const firstOption = page.getByRole("option", { name: /Claude Sonnet/ }).element();
    const dt = new DataTransfer();
    targetOption.dispatchEvent(
      new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: dt }),
    );
    firstOption.dispatchEvent(
      new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }),
    );
    firstOption.dispatchEvent(
      new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }),
    );
    targetOption.dispatchEvent(
      new DragEvent("dragend", { bubbles: true, cancelable: true, dataTransfer: dt }),
    );
    await expect.poll(modelNames).toEqual(["Target model", "Claude Sonnet", "Original model"]);

    // Clicking a reordered model still selects it normally
    await page.getByRole("option", { name: /Target model/ }).click();
    await expect
      .element(screen.getByRole("status", { name: "Selected model" }))
      .toHaveTextContent("target");

    // Reopen and verify both custom orders persisted
    await page.getByRole("button", { name: "Choose model", exact: true }).click();
    await expect.poll(sidebarProviders).toEqual(["claude", "codex"]);
    await expect.poll(modelNames).toEqual(["Target model", "Claude Sonnet", "Original model"]);
  } finally {
    removeLocalStorageItem(providerOrderKey);
    removeLocalStorageItem(modelOrderKey);
    removeLocalStorageItem(sortKey);
    if (previousView === null) removeLocalStorageItem(MODEL_PICKER_VIEW_KEY);
    else setLocalStorageItem(MODEL_PICKER_VIEW_KEY, previousView, ModelPickerViewSchema);
  }
});
