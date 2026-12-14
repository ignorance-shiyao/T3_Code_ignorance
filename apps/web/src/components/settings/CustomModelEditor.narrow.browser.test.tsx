import "~/index.css";

import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { CustomModelEditor } from "./CustomModelEditor";

it("gives each editable choice field useful space on a narrow screen and keeps its default toggle reachable", async () => {
  const html = document.documentElement;
  const previous = html.getAttribute("data-ui-style");
  const previousStyle = document.body.style.cssText;
  const save = vi.fn();
  try {
    await page.viewport(320, 570);
    html.dataset.uiStyle = "liquid-glass";
    document.body.style.backgroundColor = "var(--background)";
    document.body.style.color = "var(--foreground)";
    document.body.style.padding = "7px";
    await using screen = await render(
      <CustomModelEditor
        entry={{
          slug: "demo-model",
          name: "Synthetic Model",
          capabilities: {
            optionDescriptors: [
              {
                id: "effort",
                label: "Reasoning effort",
                type: "select",
                options: [
                  { id: "very-balanced", label: "Very Balanced" },
                  { id: "high", label: "High", isDefault: true },
                ],
              },
            ],
          },
        }}
        instanceId="narrow-synthetic"
        driverKind={null}
        builtInModels={[]}
        onSave={save}
        onCancel={vi.fn()}
        onDraftChange={vi.fn()}
      />,
    );
    const value = screen.getByRole("textbox", { name: "Choice value" }).first();
    const label = screen.getByRole("textbox", { name: "Choice label" }).first();
    const defaultChoice = screen.getByRole("switch", { name: "Default choice" }).first();
    (document.activeElement as HTMLElement | null)?.blur();
    const panel = value.element().closest("[data-custom-model-editor]")!;
    const right = panel.getBoundingClientRect().right;
    const inputs = [
      value.element().getBoundingClientRect(),
      label.element().getBoundingClientRect(),
    ];
    expect(inputs.every((r) => r.width >= 90 && r.right <= right)).toBe(true);
    const optionLabel = screen.getByRole("textbox", { name: "Option label" });
    expect(optionLabel.element().getBoundingClientRect().width).toBeGreaterThanOrEqual(90);
    expect(defaultChoice.element().getBoundingClientRect().right).toBeLessThan(right);
    await label.fill("Balanced response");
    await defaultChoice.click();
    await screen.getByRole("button", { name: "Save", exact: true }).click();
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({
        capabilities: expect.objectContaining({
          optionDescriptors: expect.arrayContaining([
            expect.objectContaining({
              currentValue: "very-balanced",
              options: expect.arrayContaining([
                expect.objectContaining({ id: "very-balanced", label: "Balanced response" }),
              ]),
            }),
          ]),
        }),
      }),
    );
  } finally {
    if (previous === null) html.removeAttribute("data-ui-style");
    else html.setAttribute("data-ui-style", previous);
    document.body.style.cssText = previousStyle;
  }
}, 30000);
