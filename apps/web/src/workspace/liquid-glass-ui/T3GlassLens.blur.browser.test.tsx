import { useState } from "react";
import { expect, it } from "vite-plus/test";
import { render } from "../../../test/render";
import { Toggle, ToggleGroup } from "~/components/ui/toggle-group";
import "~/index.css";
import { readUiStylePreferences, updateUiStylePreferences } from "../uiStyleStore";

function Fixture({ disableActive = false }: { disableActive?: boolean }) {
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
      <Toggle value="active" disabled={disableActive}>Active</Toggle>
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

it(
  "stops a settling selected lens even when focus is lost after the pointer was released",
  async () => {
    const prior = readUiStylePreferences();
    try {
      updateUiStylePreferences({
        uiStyle: "liquid-glass",
        reducedMotion: false,
        reducedTransparency: false,
      });
      await using screen = await render(<Fixture />);
      const target = screen.getByRole("radio", { name: "All", exact: true });
      const group = target.element().closest("[data-glass-host]")!;
      const canvas = group.querySelector("canvas");
      expect(canvas).not.toBeNull();
      await new Promise((resolve) => setTimeout(resolve, 160));
      const bounds = target.element().getBoundingClientRect();
      const pointer = (x: number) => ({
        pointerId: 15,
        pointerType: "mouse",
        button: 0,
        bubbles: true,
        clientX: x,
        clientY: bounds.y + bounds.height / 2,
      });
      const x = bounds.x + bounds.width / 2;
      target.element().dispatchEvent(new PointerEvent("pointerdown", pointer(x)));
      window.dispatchEvent(new PointerEvent("pointermove", pointer(x + 6)));
      await expect.poll(() => group.hasAttribute("data-glass-moving"), { timeout: 5000 }).toBe(true);
      window.dispatchEvent(new PointerEvent("pointerup", pointer(x + 6)));
      // A native pointerup has happened, but the optical lens has not yet settled.
      expect(group.hasAttribute("data-glass-moving")).toBe(true);
      window.dispatchEvent(new FocusEvent("blur"));
      expect(group.hasAttribute("data-glass-moving")).toBe(false);
      expect(group.querySelector("canvas")).toBe(canvas);
      await expect.element(target).toHaveAttribute("aria-checked", "true");
      await expect
        .element(screen.getByRole("radio", { name: "Active", exact: true }))
        .toHaveAttribute("aria-checked", "false");
    } finally {
      updateUiStylePreferences(prior);
    }
  },
  15000,
);


it("does not animate or select a disabled glass option on pointer press", async () => {
  const prior = readUiStylePreferences();
  try {
    updateUiStylePreferences({
      uiStyle: "liquid-glass",
      reducedMotion: false,
      reducedTransparency: false,
    });
    await using screen = await render(<Fixture disableActive />);
    const active = screen.getByRole("radio", { name: "Active", exact: true });
    const all = screen.getByRole("radio", { name: "All", exact: true });
    const group = all.element().closest("[data-glass-host]")!;
    const canvas = group.querySelector("canvas");
    expect(canvas).not.toBeNull();
    await new Promise((resolve) => setTimeout(resolve, 180));
    const target = active.element();
    const bounds = target.getBoundingClientRect();
    const pointer = { pointerId: 21, pointerType: "touch", button: 0, bubbles: true,
      clientX: bounds.x + bounds.width / 2, clientY: bounds.y + bounds.height / 2 };
    target.dispatchEvent(new PointerEvent("pointerdown",pointer));
    await new Promise((resolve) => setTimeout(resolve, 300));
    const moving = group.hasAttribute("data-glass-moving");
    window.dispatchEvent(new PointerEvent("pointercancel",pointer));
    expect(moving).toBe(false);
    expect(group.querySelector("canvas")).toBe(canvas);
    await expect.element(all).toHaveAttribute("aria-checked", "true");
    await expect.element(active).toHaveAttribute("aria-checked", "false");
  } finally {
    updateUiStylePreferences(prior);
  }
}, 15000);
