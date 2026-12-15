import type { DesktopPreviewFindResultEvent } from "@t3tools/contracts";
import "~/index.css";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render } from "../../../test/render";
import { PreviewFindBar } from "./PreviewFindBar";

const engine = vi.hoisted(() => ({
  find: vi.fn(async () => {}),
  stop: vi.fn(async () => {}),
  listener: undefined as ((result: DesktopPreviewFindResultEvent) => void) | undefined,
}));
vi.mock("./previewBridge", () => ({
  previewBridge: {
    findInPage: engine.find,
    stopFindInPage: engine.stop,
    onFindResult: (listener: (result: DesktopPreviewFindResultEvent) => void) => {
      engine.listener = listener;
      return () => { engine.listener = undefined; };
    },
  },
}));

it("uses glass only on the preview search surface and keeps keyboard search after switching themes", async () => {
  const html = document.documentElement;
  const initial = html.getAttribute("data-ui-style"),
    reduced = html.getAttribute("data-reduced-transparency");
  const dark = html.classList.contains("dark"),
    style = document.body.style.cssText;
  const close = vi.fn();
  try {
    await page.viewport(450, 310);
    document.body.style.backgroundColor = "var(--background)";
    document.body.style.color = "var(--foreground)";
    html.classList.add("dark");
    html.dataset.uiStyle = "flat";
    await using screen = await render(
      <div className="relative h-56 overflow-hidden rounded-xl border border-border bg-card">
        <p className="px-4 pt-16 text-sm text-muted-foreground">Synthetic preview content</p>
        <PreviewFindBar tabId="fixture" focusRequestId={1} onClose={close} />
      </div>,
      { router: false },
    );
    const bar = screen.getByRole("search", { name: "Find in page" }).element();
    const field = screen.getByRole("searchbox", { name: "Find in page" });
    const initialBackground = getComputedStyle(bar).backgroundColor;
    const initialFilter = getComputedStyle(bar).backdropFilter;
    await field.fill("sample");
    await act(() => {
      engine.listener?.({ tabId: "fixture", matches: 2, activeMatchOrdinal: 1 });
    });
    html.dataset.uiStyle = "liquid-glass";
    expect(getComputedStyle(bar).backgroundColor).not.toBe(initialBackground);
    expect(getComputedStyle(bar).backdropFilter).toContain("blur");
    await expect.element(field).toHaveValue("sample");
    html.dataset.reducedTransparency = "true";
    expect(getComputedStyle(bar).backdropFilter).toBe("none");
    await expect.element(field).toHaveFocus();
    await expect.element(screen.getByRole("button", { name: "Next match" })).not.toBeDisabled();
    await userEvent.keyboard("{Enter}");
    expect(engine.find).toHaveBeenLastCalledWith("fixture", "sample", {
      forward: true,
      newSession: false,
    });
    await userEvent.keyboard("{Escape}");
    expect(close).toHaveBeenCalledTimes(1);
    html.dataset.uiStyle = "flat";
    expect(getComputedStyle(bar).backdropFilter).toBe(initialFilter);
    expect(getComputedStyle(bar).backgroundColor).toBe(initialBackground);
  } finally {
    if (initial === null) html.removeAttribute("data-ui-style");
    else html.setAttribute("data-ui-style", initial);
    if (reduced === null) html.removeAttribute("data-reduced-transparency");
    else html.setAttribute("data-reduced-transparency", reduced);
    html.classList.toggle("dark", dark);
    document.body.style.cssText = style;
  }
}, 25000);
