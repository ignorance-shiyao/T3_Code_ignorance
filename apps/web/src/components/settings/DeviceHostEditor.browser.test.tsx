import "~/index.css";

import { RegistryProvider } from "@effect/atom-react";
import { DeviceHostId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { DeviceHostEditor } from "./DeviceHostEditor";

it("keeps device-host fields consistent in glass without sending any connection check", async () => {
  const html = document.documentElement;
  const original = html.getAttribute("data-ui-style");
  const transparency = html.getAttribute("data-reduced-transparency");
  try {
    await page.viewport(840, 600);
    html.dataset.uiStyle = "flat";
    const save = vi.fn();
    await using screen = await render(
      <RegistryProvider>
        <DeviceHostEditor
          host={{
            id: DeviceHostId.make("example-host"),
            kind: "ssh",
            label: "Synthetic machine",
            target: "synthetic.invalid",
            port: 2222,
          }}
          isNew={false}
          targets={[]}
          busy={false}
          onSave={save}
          onClose={vi.fn()}
        />
      </RegistryProvider>,
    );
    const address = screen.getByRole("textbox", { name: "SSH target" });
    const port = screen.getByRole("spinbutton", { name: "Port" });
    await expect.element(address).toHaveValue("synthetic.invalid");
    await expect.element(port).toHaveValue(2222);
    const flat = getComputedStyle(address.element()).borderRadius;
    html.dataset.uiStyle = "liquid-glass";
    expect(getComputedStyle(address.element()).borderRadius).toBe("10px");
    expect(getComputedStyle(port.element()).borderRadius).toBe("10px");
    await address.fill("fixture.invalid");
    await port.fill("65536");
    const submit = screen.getByRole("button", { name: "Save host" });
    await expect.element(submit).toBeDisabled();
    await port.fill("2002");
    expect(save).not.toHaveBeenCalled();
    html.dataset.reducedTransparency = "true";
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = getComputedStyle(
      address.element().closest('[data-slot="input-control"]')!,
    ).backgroundColor;
    ctx.fillRect(0, 0, 1, 1);
    expect(ctx.getImageData(0, 0, 1, 1).data[3]).toBe(255);
    html.dataset.uiStyle = "flat";
    expect(getComputedStyle(address.element()).borderRadius).toBe(flat);
    await submit.click();
    expect(save).toHaveBeenCalledOnce();
    expect(save).toHaveBeenCalledWith(
      expect.objectContaining({ target: "fixture.invalid", port: 2002 }),
    );
  } finally {
    if (original === null) html.removeAttribute("data-ui-style");
    else html.setAttribute("data-ui-style", original);
    if (transparency === null) html.removeAttribute("data-reduced-transparency");
    else html.setAttribute("data-reduced-transparency", transparency);
  }
}, 25000);
