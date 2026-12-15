import "~/index.css";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { PreviewUnreachable } from "./PreviewUnreachable";

it("exposes expanded connection details and adapts their surface without changing actions", async () => {
  const html = document.documentElement;
  const style = html.getAttribute("data-ui-style");
  const transparency = html.getAttribute("data-reduced-transparency");
  const dark = html.classList.contains("dark");
  const reload = vi.fn();
  const move = vi.fn();
  try {
    html.dataset.uiStyle = "flat";
    html.classList.add("dark");
    await page.viewport(390, 440);
    await using screen = await render(
      <div className="h-96">
        <PreviewUnreachable
          url="https://example.invalid"
          code={-102}
          description="ERR_CONNECTION_REFUSED"
          onReload={reload}
          move={{ label: "Open in browser", onMove: move }}
        />
      </div>,
      { router: false },
    );
    const toggle = screen.getByRole("button", { name: "Details", exact: true });
    await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click();
    const close = screen.getByRole("button", { name: "Hide details" });
    await expect.element(close).toHaveAttribute("aria-expanded", "true");
    const details = document.getElementById(close.element().getAttribute("aria-controls")!);
    expect(details?.textContent).toContain("Checking your connection");
    const flat = getComputedStyle(details!).backgroundColor;
    html.dataset.uiStyle = "liquid-glass";
    expect(getComputedStyle(details!).backgroundColor).not.toBe(flat);
    expect(getComputedStyle(details!).backdropFilter).toContain("blur");
    html.dataset.reducedTransparency = "true";
    expect(getComputedStyle(details!).backdropFilter).toBe("none");
    await expect.element(close).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(toggle).toHaveAttribute("aria-expanded", "false");
    await screen.getByRole("button", { name: "Open in browser" }).click();
    await screen.getByRole("button", { name: "Reload" }).click();
    expect(move).toHaveBeenCalledTimes(1);
    expect(reload).toHaveBeenCalledTimes(1);
  } finally {
    if (style === null) html.removeAttribute("data-ui-style");
    else html.setAttribute("data-ui-style", style);
    if (transparency === null) html.removeAttribute("data-reduced-transparency");
    else html.setAttribute("data-reduced-transparency", transparency);
    html.classList.toggle("dark", dark);
  }
}, 25000);

it("keeps every connection action inside a narrow embedded pane with a long environment name", async () => {
  await page.viewport(820, 560);
  const reload = vi.fn(), move = vi.fn();
  const label = "Open in Design Lab Workstation's browser";
  await using screen = await render(
    <div data-narrow-preview="" className="h-[480px] w-[280px]">
      <PreviewUnreachable
        url="https://preview.example.invalid"
        code={-102}
        description="ERR_CONNECTION_REFUSED"
        onReload={reload}
        move={{ label, onMove: move }}
      />
    </div>,
    { router: false },
  );
  const pane = screen.container.querySelector("[data-narrow-preview]")!;
  const button = screen.getByRole("button", { name: label });
  const retry = screen.getByRole("button", { name: "Reload" });
  const box = pane.getBoundingClientRect();
  for (const action of [button,retry]) {
    const rect = action.element().getBoundingClientRect();
    expect(rect.left).toBeGreaterThanOrEqual(box.left);
    expect(rect.right).toBeLessThanOrEqual(box.right);
  }
  await button.click();
  await retry.click();
  expect(move).toHaveBeenCalledTimes(1);
  expect(reload).toHaveBeenCalledTimes(1);
});
