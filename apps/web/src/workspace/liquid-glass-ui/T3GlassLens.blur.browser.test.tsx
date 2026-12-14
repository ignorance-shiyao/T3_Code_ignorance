import { useState } from "react";
import { expect, it } from "vite-plus/test";
import { render } from "../../../test/render";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import "~/index.css";
import { readUiStylePreferences, updateUiStylePreferences } from "../uiStyleStore";

function Fixture() {
  const [mode, setMode] = useState<readonly string[]>(["all"]);
  return (
    <ToggleGroup
      value={mode}
      onValueChange={(next) => {
        if (next.length) setMode(next);
      }}
      aria-label="Preview scope"
    >
      <Toggle value="all">All</Toggle>
      <Toggle value="active">Active</Toggle>
    </ToggleGroup>
  );
}

it.each(["blur", "hidden"] as const)(
  "drops the dragged lens on %s without selecting the hovered option",
  async (mode) => {
    const prior = readUiStylePreferences();
    try {
      updateUiStylePreferences({
        uiStyle: "liquid-glass",
        reducedMotion: false,
        reducedTransparency: false,
      });
      await using screen = await render(<Fixture />);
      const selected = screen.getByRole("radio", { name: "All", exact: true });
      const alternative = screen.getByRole("radio", { name: "Active", exact: true });
      const group = selected.element().closest("[data-glass-host]");
      expect(group).not.toBeNull();
      const canvas = group!.querySelector("canvas");
      await new Promise((r) => setTimeout(r, 160));
      const a = selected.element().getBoundingClientRect(),
        b = alternative.element().getBoundingClientRect();
      const pointer = (r: DOMRect) => ({
        pointerId: 12,
        pointerType: "mouse",
        button: 0,
        bubbles: true,
        clientX: r.x + r.width / 2,
        clientY: r.y + r.height / 2,
      });
      selected.element().dispatchEvent(new PointerEvent("pointerdown", pointer(a)));
      window.dispatchEvent(new PointerEvent("pointermove", pointer(b)));
      await expect
        .poll(() => group!.hasAttribute("data-glass-moving"), { timeout: 5000 })
        .toBe(true);
      if (mode === "blur") window.dispatchEvent(new FocusEvent("blur"));
      else {
        Object.defineProperty(document, "hidden", { value: true, configurable: true });
        try {
          document.dispatchEvent(new Event("visibilitychange"));
        } finally {
          Reflect.deleteProperty(document, "hidden");
        }
      }
      await expect
        .poll(() => group!.hasAttribute("data-glass-moving"), { timeout: 1800 })
        .toBe(false);
      expect(group!.querySelector("canvas")).toBe(canvas);
      await expect.element(selected).toHaveAttribute("aria-checked", "true");
      await expect.element(alternative).toHaveAttribute("aria-checked", "false");
      await alternative.click();
      await expect.element(alternative).toHaveAttribute("aria-checked", "true");
    } finally {
      updateUiStylePreferences(prior);
    }
  },
  15000,
);
