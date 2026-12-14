import "~/index.css";

import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { CustomModelEditor } from "./CustomModelEditor";

const entry = {
  slug: "demo-model",
  name: "Demo Model",
  capabilities: {
    optionDescriptors: [
      {
        id: "effort",
        label: "Reasoning effort",
        type: "select" as const,
        options: [{ id: "balanced", label: "Balanced", isDefault: true }],
      },
    ],
  },
};
const alpha = (color: string) => {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  return ctx.getImageData(0, 0, 1, 1).data[3];
};

it("keeps the real custom model editor fields in the active surface style while preserving the draft and save shortcut", async () => {
  const html = document.documentElement;
  const style = html.getAttribute("data-ui-style");
  const transparency = html.getAttribute("data-reduced-transparency");
  const wasDark = html.classList.contains("dark");
  const save = vi.fn();
  try {
    await page.viewport(780, 515);
    html.classList.remove("dark");
    html.dataset.uiStyle = "flat";
    await using screen = await render(
      <CustomModelEditor
        entry={entry}
        instanceId="synthetic"
        driverKind={null}
        builtInModels={[]}
        onSave={save}
        onCancel={vi.fn()}
        onDraftChange={vi.fn()}
      />,
    );
    const name = screen.getByRole("textbox", { name: "Display name" });
    const option = screen.getByRole("textbox", { name: "Choice value" });
    const panel = (name.element() as HTMLInputElement).closest("[data-custom-model-editor]");
    const control = option.element().closest<HTMLElement>('[data-slot="input-control"]')!;
    const flatRadius = getComputedStyle(control).borderRadius;
    await name.fill("Synthetic benchmark");
    (name.element() as HTMLInputElement).blur();
    html.dataset.uiStyle = "liquid-glass";
    expect(getComputedStyle(control).borderRadius).not.toBe(flatRadius);
    expect(alpha(getComputedStyle(control).backgroundColor)).toBeLessThan(255);
    expect(panel).not.toBeNull();
    await expect.element(name).toHaveValue("Synthetic benchmark");
    html.classList.add("dark");
    expect(alpha(getComputedStyle(control).backgroundColor)).toBeLessThan(255);
    html.dataset.reducedTransparency = "true";
    expect(alpha(getComputedStyle(control).backgroundColor)).toBe(255);
    expect(alpha(getComputedStyle(panel!).backgroundColor)).toBe(255);
    html.dataset.uiStyle = "flat";
    expect(getComputedStyle(control).borderRadius).toBe(flatRadius);
    await name.click();
    await userEvent.keyboard("{Enter}");
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ slug: "demo-model", name: "Synthetic benchmark" }),
    );
  } finally {
    if (style === null) html.removeAttribute("data-ui-style");
    else html.setAttribute("data-ui-style", style);
    if (transparency === null) html.removeAttribute("data-reduced-transparency");
    else html.setAttribute("data-reduced-transparency", transparency);
    html.classList.toggle("dark", wasDark);
  }
}, 30000);
