import type { ScopedThreadRef } from "@t3tools/contracts";
import "~/index.css";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { PreviewRecentUrlCard } from "./PreviewRecentUrlCard";

vi.mock(import("~/browserFaviconStore"), async (original) => ({
  ...(await original()),
  useFaviconForThreadUrl: () => null,
}));

it("keeps the recent-preview remove button visible and keyboard reachable without opening the URL", async () => {
  const html = document.documentElement;
  const old = html.getAttribute("data-ui-style");
  const oldDark = html.classList.contains("dark");
  const previousStyle = document.body.style.cssText;
  const open = vi.fn(),
    remove = vi.fn();
  try {
    await page.viewport(410, 300);
    html.dataset.uiStyle = "liquid-glass";
    html.classList.add("dark");
    document.body.style.backgroundColor = "var(--background)";
    document.body.style.padding = "16px";
    await using screen = await render(
      <div className="rounded-xl border border-border bg-card">
        <PreviewRecentUrlCard
          threadRef={{ environmentId: "fixture", threadId: "fixture" } as ScopedThreadRef}
          entry={{
            url: "https://example.test/synthetic",
            title: "Example preview",
            lastVisitedAt: 1700000000000,
          }}
          onOpen={open}
          onRemove={remove}
        />
      </div>,
      { router: false },
    );
    const button = screen.getByRole("button", {
      name: /Remove example\.test\/synthetic from history/,
    });
    const preview = screen.getByRole("button", { name: /Example preview/ });
    expect(getComputedStyle(button.element()).opacity).toBe("1");
    await userEvent.keyboard("{Tab}");
    await expect.element(preview).toHaveFocus();
    await userEvent.keyboard("{Tab}");
    await expect.element(button).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(remove).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
    html.dataset.uiStyle = "flat";
    expect(getComputedStyle(button.element()).opacity).toBe("1");
  } finally {
    if (old === null) html.removeAttribute("data-ui-style");
    else html.setAttribute("data-ui-style", old);
    html.classList.toggle("dark", oldDark);
    document.body.style.cssText = previousStyle;
  }
}, 25000);
