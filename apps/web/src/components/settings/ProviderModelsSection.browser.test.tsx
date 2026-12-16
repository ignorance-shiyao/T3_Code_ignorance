import { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts";
import { type ComponentProps } from "react";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import "~/index.css";

import { act, render } from "../../../test/render";
import { ProviderModelsSection } from "./ProviderModelsSection";

vi.mock("../chat/GlobalVoiceInputIndicator", () => ({ GlobalVoiceInputIndicator: () => null }));

function section(props: Partial<ComponentProps<typeof ProviderModelsSection>>) {
  return (
    <ProviderModelsSection
      instanceId={ProviderInstanceId.make("claude")}
      driverKind={ProviderDriverKind.make("claude")}
      models={[]}
      customModels={[]}
      canManageCustomModels
      hiddenModels={[]}
      favoriteModels={[]}
      modelOrder={[]}
      onChange={async () => true}
      onHiddenModelsChange={() => {}}
      onFavoriteModelsChange={() => {}}
      onToggleFavorite={() => {}}
      onModelOrderChange={() => {}}
      {...props}
    />
  );
}

it("keeps custom model drafts until they save, so a failed save can be retried", async () => {
  const saves: Array<(saved: boolean) => void> = [];
  const onChange = () => new Promise<boolean>((resolve) => saves.push(resolve));
  const kept = { slug: "kept-model", name: "kept-model", capabilities: null };
  await using screen = await render(
    section({ onChange, models: [{ ...kept, isCustom: true }], customModels: [kept] }),
  );
  const addCustomModel = screen.getByRole("button", { name: "Add custom model" });
  const input = screen.getByRole("textbox");
  const add = screen.getByRole("button", { name: "Add", exact: true });

  await userEvent.click(addCustomModel);
  await userEvent.type(input, "my-model{Enter}");
  await expect.element(add).toBeDisabled();
  await userEvent.keyboard("{Enter}");
  expect(saves).toHaveLength(1);
  await act(() => saves[0]!(false));
  await expect.element(add).toBeEnabled();
  await expect.element(input).toHaveValue("my-model");

  await userEvent.click(add);
  await act(() => saves[1]!(true));
  await expect.element(input).not.toBeInTheDocument();

  // A save the user cancelled must not close the draft opened after it.
  await userEvent.click(addCustomModel);
  await userEvent.type(input, "other-model{Enter}");
  await userEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await userEvent.click(addCustomModel);
  await act(() => saves[2]!(true));
  await expect.element(add).toBeEnabled();

  await userEvent.click(screen.getByRole("button", { name: "Edit kept-model", exact: true }));
  const displayName = screen.getByRole("textbox", { name: "Display name", exact: true });
  await userEvent.fill(displayName, "Renamed");
  await userEvent.click(screen.getByRole("button", { name: "Save", exact: true }));
  await act(() => saves[3]!(false));
  await expect.element(displayName).toHaveValue("Renamed");
  await userEvent.click(screen.getByRole("button", { name: "Save", exact: true }));
  await act(() => saves[4]!(true));
  await expect.element(displayName).not.toBeInTheDocument();
});

it("returns focus to the same Edit button when a custom model edit is cancelled", async () => {
  const saved = { slug: "fixture-model", name: "Fixture model", capabilities: null };
  const onChange = vi.fn(async () => true);
  await using screen = await render(
    section({ models: [{ ...saved, isCustom: true }], customModels: [saved], onChange }),
  );
  const edit = screen.getByRole("button", { name: "Edit fixture-model", exact: true });
  const displayName = screen.getByRole("textbox", { name: "Display name", exact: true });
  await userEvent.click(edit);
  await userEvent.fill(displayName, "Unsaved model");
  await userEvent.keyboard("{Escape}");
  await expect.element(displayName).not.toBeInTheDocument();
  await expect.element(edit).toHaveFocus();
  expect(onChange).not.toHaveBeenCalled();
});

it("returns focus to Add custom model after cancelling a new draft", async () => {
  const onChange = vi.fn(async () => true);
  await using screen = await render(section({ onChange }));
  const trigger = screen.getByRole("button", { name: "Add custom model", exact: true });
  const input = screen.getByRole("textbox");
  for (const keyboard of [true, false]) {
    await userEvent.click(trigger);
    await expect.element(input).toHaveFocus();
    await expect.element(input).toHaveValue("");
    await userEvent.fill(input, "unsaved-model");
    if (keyboard) {
      await userEvent.keyboard("{Escape}");
    } else {
      await userEvent.click(screen.getByRole("button", { name: "Cancel", exact: true }));
    }
    await expect.element(input).not.toBeInTheDocument();
    await expect.element(trigger).toHaveFocus();
  }
  expect(onChange).not.toHaveBeenCalled();
});

it("associates a duplicate slug's existing feedback with the focused custom model input", async () => {
  const onChange = vi.fn(async () => true);
  const builtIn = { slug: "fixture-built-in", name: "Fixture built-in", capabilities: null };
  await using screen = await render(
    section({ models: [{ ...builtIn, isCustom: false }], onChange }),
    { locale: "en" },
  );

  const trigger = screen.getByRole("button", { name: "Add custom model", exact: true });
  await userEvent.click(trigger);
  const input = screen.getByRole("textbox");
  await userEvent.type(input, "fixture-built-in{Enter}");

  const message = "That model is already built in.";
  await expect.element(screen.getByText(message)).toBeVisible();
  await expect.element(input).toHaveFocus();
  expect(onChange).not.toHaveBeenCalled();
  // The styled error must also be programmatically associated with the field.
  await expect.element(input).toHaveAttribute("aria-invalid", "true");
  await expect.element(input).toHaveAccessibleDescription(message);
  const descriptionId = input.element().getAttribute("aria-describedby");
  const live = descriptionId ? document.getElementById(descriptionId) : null;
  expect(live?.getAttribute("aria-live")).toBe("polite");
  expect(live?.getAttribute("aria-atomic")).toBe("true");
  expect(live?.textContent).toBe(message);

  await userEvent.fill(input, "unique-fixture");
  await expect.element(input).not.toHaveAttribute("aria-invalid");
  await expect.element(input).not.toHaveAccessibleDescription();
  await expect.element(screen.getByText(message)).not.toBeInTheDocument();
  await userEvent.keyboard("{Escape}");
  await expect.element(trigger).toHaveFocus();
  expect(onChange).not.toHaveBeenCalled();
});
