import {
  ProviderDriverKind,
  ProviderInstanceId,
  type ResolvedKeybindingsConfig,
} from "@t3tools/contracts";
import { useState } from "react";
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
import { MODEL_PICKER_VIEW_KEY, ModelPickerViewSchema } from "./modelPickerTiles";
import { cn } from "~/lib/utils";

const instanceId = ProviderInstanceId.make("codex");
const claudeId = ProviderInstanceId.make("claude");

function Picker({
  keybindings = [],
  docked = false,
}: {
  keybindings?: ResolvedKeybindingsConfig;
  docked?: boolean;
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
        {...(docked ? { effortColumn: <div /> } : {})}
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
