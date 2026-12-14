import "~/index.css";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../test/render";
import { BrowserDeviceToolbar } from "./BrowserDeviceToolbar";

const alpha = (color: string) => {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = color;
  ctx.fillRect(0, 0, 1, 1);
  return ctx.getImageData(0, 0, 1, 1).data[3];
};

it("matches the device toolbar and width field to Liquid Glass without losing cancellation", async () => {
  const html = document.documentElement;
  const were = [
    html.getAttribute("data-ui-style"),
    html.getAttribute("data-reduced-transparency"),
  ] as const;
  const dark = html.classList.contains("dark");
  const previousStyle = document.body.style.cssText;
  const update = vi.fn(async () => {});
  try {
    await page.viewport(540, 280);
    document.body.style.backgroundColor = "var(--background)";
    document.body.style.color = "var(--foreground)";
    document.body.style.padding = "12px";
    html.dataset.uiStyle = "flat";
    html.classList.add("dark");
    await using screen = await render(
      <BrowserDeviceToolbar
        setting={{ _tag: "freeform", width: 1280, height: 720 }}
        width={500}
        aspectRatio={null}
        onAspectRatioChange={() => {}}
        onChange={update}
      />,
      { router: false },
    );
    const bar = screen.getByRole("toolbar", { name: "Browser device toolbar" }).element();
    const field = screen.getByRole("spinbutton", { name: "Viewport width" });
    const control = field.element().closest('[data-slot="input-control"]')!;
    const flatRadius = getComputedStyle(control).borderRadius;
    html.dataset.uiStyle = "liquid-glass";
    expect(getComputedStyle(control).borderRadius).not.toBe(flatRadius);
    expect(alpha(getComputedStyle(control).backgroundColor)).toBeLessThan(255);
    expect(alpha(getComputedStyle(bar).backgroundColor)).toBeLessThan(255);
    html.dataset.reducedTransparency = "true";
    expect(alpha(getComputedStyle(control).backgroundColor)).toBe(255);
    expect(alpha(getComputedStyle(bar).backgroundColor)).toBe(255);
    expect(getComputedStyle(bar).backdropFilter).toBe("none");
    await field.fill("1480");
    await userEvent.keyboard("{Escape}");
    expect((field.element() as HTMLInputElement).value).toBe("1280");
    expect(update).not.toHaveBeenCalled();
    html.dataset.uiStyle = "flat";
    expect(getComputedStyle(control).borderRadius).toBe(flatRadius);
  } finally {
    for (const [i, key] of ["data-ui-style", "data-reduced-transparency"].entries()) {
      const before = were[i];
      if (before === null || before === undefined) html.removeAttribute(key);
      else html.setAttribute(key, before);
    }
    html.classList.toggle("dark", dark);
    document.body.style.cssText = previousStyle;
  }
}, 25000);
