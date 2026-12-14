import "~/index.css";

import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";

const mocks = vi.hoisted(() => ({ update: vi.fn() }));
vi.mock(import("~/hooks/useSettings"), async (original) => ({
  ...(await original()),
  useClientSettings: ((select: (settings: unknown) => unknown) =>
    select({
      browserDefaultViewport: { _tag: "freeform", width: 1280, height: 720 },
    })) as never,
}));
vi.mock(import("./useScopedSettings"), async (original) => ({
  ...(await original()),
  useUpdateScopedSettings: (() => mocks.update) as never,
}));

import { BrowserViewportSetting } from "./IntegrationsSettings";

it("styles the actual browser viewport dimension fields without changing their commit or Flat behavior", async () => {
  const html = document.documentElement;
  const style = html.getAttribute("data-ui-style");
  const transparency = html.getAttribute("data-reduced-transparency");
  try {
    await page.viewport(880, 550);
    html.dataset.uiStyle = "flat";
    mocks.update.mockClear();
    await using screen = await render(<BrowserViewportSetting disabled={false} />);
    const field = screen.getByLabelText("Default viewport width");
    const control = field.element().closest('[data-slot="number-field-group"]')!;
    const flatRadius = getComputedStyle(control).borderRadius;
    html.dataset.uiStyle = "liquid-glass";
    expect(getComputedStyle(control).borderRadius).toBe("10px");
    await field.fill("1400");
    expect(mocks.update).not.toHaveBeenCalled();
    await userEvent.keyboard("{Enter}");
    expect(mocks.update).toHaveBeenCalledWith({
      browserDefaultViewport: { _tag: "freeform", width: 1400, height: 720 },
    });
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d")!;
    html.dataset.reducedTransparency = "true";
    ctx.fillStyle = getComputedStyle(control).backgroundColor;
    ctx.fillRect(0, 0, 1, 1);
    expect(ctx.getImageData(0, 0, 1, 1).data[3]).toBe(255);
    html.dataset.uiStyle = "flat";
    expect(getComputedStyle(control).borderRadius).toBe(flatRadius);
  } finally {
    if (style === null) html.removeAttribute("data-ui-style");
    else html.setAttribute("data-ui-style", style);
    if (transparency === null) html.removeAttribute("data-reduced-transparency");
    else html.setAttribute("data-reduced-transparency", transparency);
  }
}, 25000);
