import "~/index.css";

import { RegistryProvider } from "@effect/atom-react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { OpenSourceLicensesPanel } from "./OpenSourceLicenses";

it("formats license filtering as glass, preserves IME Escape, and restores Settings focus on ordinary Escape", async () => {
  const html = document.documentElement;
  const style = html.getAttribute("data-ui-style");
  const transparency = html.getAttribute("data-reduced-transparency");
  const fetch = globalThis.fetch.bind(globalThis);
  vi.stubGlobal("fetch", (request: RequestInfo | URL, init?: RequestInit) => {
    const url = request instanceof Request ? request.url : String(request);
    if (url.includes("third-party-licenses.json")) {
      return Promise.resolve(
        Response.json({
          schemaVersion: 1,
          entries: ["Synthetic Notice", "Second Fixture"].map((name) => ({
            name,
            bundles: ["desktop"],
            kind: "package",
            license: "MIT",
            noticeText: "Synthetic test notice.",
            sourceUrl: null,
            version: "1.0",
          })),
        }),
      );
    }
    return fetch(request, init);
  });
  try {
    await page.viewport(840, 580);
    document.body.style.backgroundColor = "var(--background)";
    html.dataset.uiStyle = "flat";
    await using screen = await render(
      <RegistryProvider>
        <div data-app-modal="" tabIndex={-1}>
          <OpenSourceLicensesPanel />
        </div>
      </RegistryProvider>,
    );
    await screen.getByRole("button", { name: "Search open-source licenses" }).click();
    const search = screen.getByRole("searchbox", { name: "Search open-source licenses" });
    await search.fill("synthetic");
    await expect.element(screen.getByText("Synthetic Notice")).toBeVisible();
    await expect.element(screen.getByText("Second Fixture")).not.toBeInTheDocument();
    const group = search.element().closest('[data-slot="input-group"]')!;
    const flatRadius = getComputedStyle(group).borderRadius;
    html.dataset.uiStyle = "liquid-glass";
    expect(getComputedStyle(group).borderRadius).toBe("10px");
    html.classList.add("dark");
    html.dataset.reducedTransparency = "true";
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = getComputedStyle(group).backgroundColor;
    ctx.fillRect(0, 0, 1, 1);
    expect(ctx.getImageData(0, 0, 1, 1).data[3]).toBe(255);
    search.element().dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Escape",
        bubbles: true,
        isComposing: true,
        cancelable: true,
      }),
    );
    await expect.element(search).toHaveValue("synthetic");
    const legacyImeEscape = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(legacyImeEscape, "keyCode", { value: 229 });
    expect(legacyImeEscape.isComposing).toBe(false);
    search.element().dispatchEvent(legacyImeEscape);
    await expect.element(search).toHaveValue("synthetic");
    await expect.element(search).toHaveFocus();
    html.dataset.uiStyle = "flat";
    expect(getComputedStyle(group).borderRadius).toBe(flatRadius);
    await userEvent.keyboard("{Escape}");
    await expect
      .element(screen.getByRole("button", { name: "Search open-source licenses" }))
      .toBeVisible();
    await expect.element(screen.getByText("Second Fixture")).toBeVisible();
    expect(document.activeElement?.hasAttribute("data-app-modal")).toBe(true);

    await page.viewport(390, 640);
    const status = screen.getByRole("status");
    await expect.element(status).toBeInTheDocument();
    const statusNode = status.element();
    await screen.getByRole("button", { name: "Search open-source licenses" }).click();
    await search.fill("synthetic");
    await expect.element(status).toHaveTextContent("1 of 2");
    await expect.element(status).toBeVisible();
    await expect.element(search).toHaveFocus();
    await search.fill("nothing matches");
    await expect.element(status).toHaveTextContent("0 of 2");
    expect(status.element()).toBe(statusNode);
    await expect.element(screen.getByText("No licenses match that search.")).toBeVisible();
    await userEvent.keyboard("{Escape}");
    expect(statusNode.textContent).toBe("");
  } finally {
    vi.unstubAllGlobals();
    document.body.style.removeProperty("background-color");
    html.classList.remove("dark");
    if (style === null) html.removeAttribute("data-ui-style");
    else html.setAttribute("data-ui-style", style);
    if (transparency === null) html.removeAttribute("data-reduced-transparency");
    else html.setAttribute("data-reduced-transparency", transparency);
  }
}, 25000);
