import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import { SettingsGroup } from "./SettingsGroup";

it.each(["light", "dark"] as const)(
  "gives grouped settings a two-edge glass rim without filtering or changing plain sections (%s)",
  async (mode) => {
    const root = document.documentElement;
    const previousClass = root.className;
    const previousStyle = root.getAttribute("data-ui-style");
    const previousTransparency = root.getAttribute("data-reduced-transparency");
    root.classList.toggle("dark", mode === "dark");
    root.setAttribute("data-ui-style", "flat");
    root.removeAttribute("data-reduced-transparency");
    try {
      await using _screen = await render(
        <>
          <SettingsGroup aria-label="Workspace preferences">Workspace preferences</SettingsGroup>
          <div data-provider-detail="">
            <SettingsGroup aria-label="Provider fields">Provider fields</SettingsGroup>
          </div>
          <SettingsGroup aria-label="Theme gallery" variant="plain">
            Theme gallery
          </SettingsGroup>
        </>,
      );
      const card = await page.getByLabelText("Workspace preferences").element();
      const plain = await page.getByLabelText("Theme gallery").element();
      const providerFields = await page.getByLabelText("Provider fields").element();
      const flatCardShadow = getComputedStyle(card).boxShadow;
      const flatPlainShadow = getComputedStyle(plain).boxShadow;
      root.setAttribute("data-ui-style", "liquid-glass");
      expect(getComputedStyle(providerFields).backgroundColor).toBe("rgba(0, 0, 0, 0)");
      expect(getComputedStyle(providerFields).boxShadow).toBe("none");
      const glass = getComputedStyle(card);
      expect(glass.boxShadow).not.toBe(flatCardShadow);
      expect(glass.boxShadow).toMatch(/0px -1px 0px 0px inset/);
      expect(glass.backdropFilter).toBe("none");
      expect(getComputedStyle(plain).boxShadow).toBe(flatPlainShadow);
      expect(getComputedStyle(plain).backgroundColor).toBe("rgba(0, 0, 0, 0)");
      root.setAttribute("data-reduced-transparency", "true");
      expect(getComputedStyle(card).boxShadow).not.toMatch(/ inset/);
      expect(getComputedStyle(card).backdropFilter).toBe("none");
      const paint = document.createElement("canvas").getContext("2d");
      if (!paint) throw new Error("Canvas 2D not available");
      paint.fillStyle = getComputedStyle(card).backgroundColor;
      paint.fillRect(0, 0, 1, 1);
      expect(paint.getImageData(0, 0, 1, 1).data[3]).toBe(255);
    } finally {
      root.className = previousClass;
      for (const [key, value] of [
        ["data-ui-style", previousStyle],
        ["data-reduced-transparency", previousTransparency],
      ] as const) {
        if (value === null) root.removeAttribute(key);
        else root.setAttribute(key, value);
      }
    }
  },
);
