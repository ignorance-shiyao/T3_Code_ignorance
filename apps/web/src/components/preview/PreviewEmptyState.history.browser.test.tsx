import type { EnvironmentId, ScopedThreadRef } from "@t3tools/contracts";
import { useState } from "react";
import "~/index.css";
import { expect, it, vi } from "vite-plus/test";
import { commands, page, userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { PreviewEmptyState } from "./PreviewEmptyState";

vi.mock("./useDiscoveredLocalServers", () => ({ useDiscoveredLocalServers: () => [] }));
vi.mock(import("~/browserFaviconStore"), async (previous) => ({
  ...(await previous()),
  useFaviconForThreadUrl: () => null,
}));
const t = 1700000000000;
const first = { url: "https://example.test/one", title: "First preview", lastVisitedAt: t };
const second = { url: "https://example.test/two", title: "Second preview", lastVisitedAt: t + 1 };
const third = { url: "https://example.test/three", title: "Third preview", lastVisitedAt: t + 2 };

it("moves keyboard focus to the next preview, the previous row, then the empty state after removals", async () => {
  const open = vi.fn();
  const html = document.documentElement;
  const style = html.getAttribute("data-ui-style");
  function Fixture() {
    const [items, setItems] = useState([first, second, third]);
    return (
      <PreviewEmptyState
        threadRef={{ environmentId: "fixture", threadId: "fixture" } as ScopedThreadRef}
        environmentId={"fixture" as EnvironmentId}
        recentEntries={items}
        onRemoveRecent={(url) => setItems((current) => current.filter((item) => item.url !== url))}
        onOpenUrl={open}
      />
    );
  }
  try {
    html.dataset.uiStyle = "liquid-glass";
    await page.viewport(440, 540);
    await using screen = await render(<Fixture />, { router: false });
    const secondRemove = screen.getByRole("button", {
      name: /Remove example\.test\/two from history/,
    });
    (secondRemove.element() as HTMLButtonElement).focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(screen.getByRole("button", { name: /Third preview/ })).toHaveFocus();
    const thirdRemove = screen.getByRole("button", {
      name: /Remove example\.test\/three from history/,
    });
    (thirdRemove.element() as HTMLButtonElement).focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(screen.getByRole("button", { name: /First preview/ })).toHaveFocus();
    const firstRemove = screen.getByRole("button", {
      name: /Remove example\.test\/one from history/,
    });
    (firstRemove.element() as HTMLButtonElement).focus();
    await userEvent.keyboard("{Enter}");
    expect(document.activeElement?.textContent).toContain("No preview yet");
    expect(document.activeElement).not.toBe(document.body);
    expect(open).not.toHaveBeenCalled();
  } finally {
    if (style === null) html.removeAttribute("data-ui-style");
    else html.setAttribute("data-ui-style", style);
  }
}, 25000);

it("does not use the held removal key to open a neighboring recent preview", async () => {
  const open = vi.fn();
  const presses: Array<{ key: string; repeat: boolean; trusted: boolean; target: string | null }> =
    [];
  function Fixture() {
    const [items, setItems] = useState([first, second, third]);
    return (
      <div
        className="h-[480px] w-[400px] overflow-hidden bg-background"
        data-r229-view=""
        onKeyDownCapture={(event) => {
          if (event.key !== "Enter") return;
          presses.push({
            key: event.key,
            repeat: event.repeat,
            trusted: event.nativeEvent.isTrusted,
            target:
              (event.target as HTMLElement)
                .closest("button")
                ?.getAttributeNames()
                .find((name) => name.startsWith("data-preview-history-")) ?? null,
          });
        }}
      >
        <PreviewEmptyState
          threadRef={{ environmentId: "fixture", threadId: "fixture" } as ScopedThreadRef}
          environmentId={"fixture" as EnvironmentId}
          recentEntries={items}
          onRemoveRecent={(url) =>
            setItems((current) => current.filter((item) => item.url !== url))
          }
          onOpenUrl={open}
        />
      </div>
    );
  }
  await page.viewport(440, 540);
  await using screen = await render(<Fixture />, { router: false });
  const remove = screen.getByRole("button", { name: /Remove example\.test\/two from history/ });
  const neighbor = screen.getByRole("button", { name: /Third preview/ });
  (remove.element() as HTMLButtonElement).focus();
  await expect.element(remove).toHaveFocus();
  await commands.repeatEnterAcrossFrames();
  await expect.element(remove).not.toBeInTheDocument();
  await expect.element(neighbor).toHaveFocus();
  expect(presses).toEqual([
    { key: "Enter", repeat: false, trusted: true, target: "data-preview-history-remove" },
    { key: "Enter", repeat: true, trusted: true, target: "data-preview-history-open" },
  ]);
  expect(
    open,
    "The repeated removal keystroke must not open a neighboring URL",
  ).not.toHaveBeenCalled();
  await userEvent.keyboard("{Enter}");
  expect(open).toHaveBeenCalledExactlyOnceWith(third.url);
});
