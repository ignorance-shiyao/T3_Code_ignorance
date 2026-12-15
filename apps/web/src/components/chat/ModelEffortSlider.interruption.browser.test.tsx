import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { act, render } from "../../../test/render";
import { ModelEffortSlider } from "./ModelEffortSlider";

vi.mock("../../workspace/liquid-glass-ui/T3LiquidGlassAdapter", () => ({
  // Exercise the real native range and CSS thumb without allocating WebGL.
  useWebGL2GlassActive: () => true,
  T3GlassLayer: () => null,
}));

const choices = [
  { id: "low", label: "Low" },
  { id: "medium", label: "Medium" },
  { id: "high", label: "High" },
];
type Interruption = "window blur" | "document hidden" | "lost capture";

function Fixture({ onChange }: { onChange: (value: string) => void }) {
  const [value, setValue] = useState("medium");
  return (
    <ModelEffortSlider
      label="Thinking"
      choices={choices}
      value={value}
      valueLabel={null}
      locked={false}
      onChange={(next) => {
        onChange(next);
        setValue(next);
      }}
    />
  );
}

it.each<Interruption>(["window blur", "document hidden", "lost capture"])(
  "restores the thumb after %s without changing the selected effort",
  async (interruption) => {
    const onChange = vi.fn();
    const hiddenBefore = Object.getOwnPropertyDescriptor(document, "hidden");
    let hidden = false;
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
    let held = false;
    await using screen = await render(<Fixture onChange={onChange} />, { router: false });
    const slider = screen.getByRole("slider", { name: "Thinking" });
    try {
      const input = slider.element() as HTMLInputElement;
      const doc = input.ownerDocument;
      const win = doc.defaultView!;
      const thumb = input.parentElement!.querySelector("[data-glass-host]")!;
      const width = () => Math.round(thumb.getBoundingClientRect().width);
      await expect.poll(width).toBe(20);

      const rect = input.getBoundingClientRect();
      let pointerId = -1;
      input.addEventListener("pointerdown", (event) => { pointerId = event.pointerId; }, { once: true });
      await userEvent.pointer([
        { target: slider, coords: { x: rect.width / 2, y: rect.height / 2 }, keys: "[MouseLeft>]" },
      ]);
      held = true;
      expect(pointerId).toBeGreaterThanOrEqual(0);
      await expect.poll(width).toBe(36);
      await expect.element(slider).toHaveFocus();
      await expect.element(slider).toHaveAttribute("aria-valuetext", "Medium");
      onChange.mockClear();

      const lostCapture = (id: number) => input.dispatchEvent(
        new PointerEvent("lostpointercapture", { bubbles: true, pointerId: id }),
      );
      await act(() => { lostCapture(pointerId + 100); });
      expect(width()).toBe(36);

      await act(() => {
        if (interruption === "window blur") win.dispatchEvent(new Event("blur"));
        if (interruption === "lost capture") lostCapture(pointerId);
        if (interruption === "document hidden") {
          hidden = true;
          doc.dispatchEvent(new Event("visibilitychange"));
        }
      });
      // Never call input.blur(): that path already settled the old implementation.
      await expect.element(slider).toHaveFocus();
      await expect.poll(width).toBe(20);
      expect(onChange).not.toHaveBeenCalled();
      await expect.element(slider).toHaveAttribute("aria-valuetext", "Medium");
      hidden = false;
      doc.dispatchEvent(new Event("visibilitychange"));
      await userEvent.pointer([{ target: slider, keys: "[/MouseLeft]" }]);
      held = false;
      await expect.poll(width).toBe(20);
      expect(onChange).not.toHaveBeenCalled();
      await userEvent.keyboard("{ArrowRight}");
      await expect.element(slider).toHaveAttribute("aria-valuetext", "High");
      expect(onChange).toHaveBeenCalledExactlyOnceWith("high");
    } finally {
      if (hiddenBefore === undefined) Reflect.deleteProperty(document, "hidden");
      else Object.defineProperty(document, "hidden", hiddenBefore);
      if (held) await userEvent.pointer([{ target: slider, keys: "[/MouseLeft]" }]);
    }
  },
  15000,
);
