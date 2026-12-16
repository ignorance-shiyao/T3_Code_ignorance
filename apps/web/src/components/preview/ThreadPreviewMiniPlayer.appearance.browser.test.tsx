import "~/index.css";

import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { act, render } from "../../../test/render";
import { browserMiniPlayerSource, usePreviewMiniPlayerStore } from "../../previewMiniPlayerStore";
import { readUiStylePreferences, updateUiStylePreferences } from "../../workspace/uiStyleStore";
import { ChatCanvasContext } from "../chat/ChatCanvasContext";
import { resolveChatCanvasLayout } from "../chat/chatCanvasLayout";
import { MiniPlayerShell } from "./ThreadPreviewMiniPlayer";

const thread = {
  environmentId: EnvironmentId.make("appearance-pip-fixture"),
  threadId: ThreadId.make("floating-surface"),
};
const source = browserMiniPlayerSource("appearance-frame");
const key = "browser:appearance-frame";
const sourceSize = { width: 960, height: 540 };
const container = { width: 660, height: 395 };

function Fixture({ onOpen, onPinned }: { onOpen: () => void; onPinned: () => void }) {
  const player = usePreviewMiniPlayerStore((state) => state.byThreadKey[scopedThreadKey(thread)]);
  if (!player) return null;
  const layout = resolveChatCanvasLayout({
    container,
    preview: { key, width: player.width, position: player.position, source: sourceSize },
  });
  return (
    <div
      className="relative text-foreground border border-border/70 rounded-xl bg-background"
      style={container}
    >
      <div className="p-4 font-medium">Floating preview surface check</div>
      <ChatCanvasContext.Provider
        value={{
          container,
          layout,
          previewKey: key,
          lane: { padding: 48, minChatWidth: 380 },
          detailsCardTopInset: 0,
          measureDetailsCard: () => {},
          preferredDetailsCard: null,
          detailsCardPlacement: null,
        }}
      >
        <MiniPlayerShell
          threadRef={thread}
          miniPlayer={player}
          sourceSize={sourceSize}
          label="Floating preview fixture"
          onOpenInPanel={onOpen}
          pinnedAction={
            <button
              className="size-6 rounded-md text-sm text-popover-foreground"
              type="button"
              aria-label="Capture fixture preview"
              onClick={onPinned}
            >
              ◉
            </button>
          }
        >
          {() => (
            <div
              className="absolute inset-0 z-[48] overflow-hidden rounded-[inherit]"
              style={{
                backgroundColor: "#162c43",
                backgroundImage:
                  "conic-gradient(#159bbd 25%, #17273b 0 50%, #be7c40 0 75%, #222b3f 0)",
                backgroundSize: "20px 20px",
              }}
            >
              <span className="absolute inset-x-4 bottom-4 rounded-md bg-black/80 p-2 text-xs text-white">
                Synthetic preview content
              </span>
            </div>
          )}
        </MiniPlayerShell>
      </ChatCanvasContext.Provider>
    </div>
  );
}

function frameStats(node: HTMLElement) {
  const current = getComputedStyle(node);
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d")!;
  context.fillStyle = current.backgroundColor;
  context.fillRect(0, 0, 1, 1);
  return { blur: current.backdropFilter, alpha: context.getImageData(0, 0, 1, 1).data[3] };
}

async function inMiniPlayer(
  check: (fixture: {
    floating: HTMLElement;
    pinned: HTMLElement;
    onOpen: ReturnType<typeof vi.fn>;
    onPinned: ReturnType<typeof vi.fn>;
    screen: Awaited<ReturnType<typeof render>>;
  }) => Promise<void>,
) {
  const styles = readUiStylePreferences();
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  const store = usePreviewMiniPlayerStore.getState();
  store.open(thread, source);
  store.resize(thread, key, 415, { x: 110, y: 64 });
  const onOpen = vi.fn();
  const onPinned = vi.fn();
  try {
    root.classList.add("dark");
    await page.viewport(690, 430);
    await act(() =>
      updateUiStylePreferences({
        uiStyle: "liquid-glass",
        reducedTransparency: false,
        reducedMotion: true,
      }),
    );
    await using screen = await render(<Fixture onOpen={onOpen} onPinned={onPinned} />, {
      router: false,
    });
    const floating = screen
      .getByRole("button", { name: "Open preview in right panel" })
      .element().parentElement!;
    const pinned = screen
      .getByRole("button", { name: "Capture fixture preview" })
      .element().parentElement!;
    await check({ floating, pinned, onOpen, onPinned, screen });
  } finally {
    store.close(thread);
    root.classList.toggle("dark", wasDark);
    await act(() => updateUiStylePreferences(styles));
  }
}

it.each(["flat", "reduced transparency"] as const)(
  "removes translucent double blur from both floating preview control surfaces in %s",
  async (appearance) => {
    await inMiniPlayer(async ({ floating, pinned, onOpen, onPinned, screen }) => {
      for (const surface of [floating, pinned]) {
        expect(frameStats(surface).alpha).toBeLessThan(255);
        expect(frameStats(surface).blur).toContain("blur(");
      }
      const open = screen.getByRole("button", { name: "Open preview in right panel" });
      (open.element() as HTMLElement).focus();
      await act(() =>
        updateUiStylePreferences(
          appearance === "flat" ? { uiStyle: "flat" } : { reducedTransparency: true },
        ),
      );
      expect(
        [frameStats(floating), frameStats(pinned)],
        "floating preview controls must use opaque, unblurred surfaces in accessible appearance",
      ).toEqual([
        { blur: "none", alpha: 255 },
        { blur: "none", alpha: 255 },
      ]);
      await expect.element(open).toHaveFocus();
      await open.click();
      await screen.getByRole("button", { name: "Capture fixture preview" }).click();
      expect(onOpen).toHaveBeenCalledOnce();
      expect(onPinned).toHaveBeenCalledOnce();
      if (appearance !== "flat") {
        await act(() => updateUiStylePreferences({ reducedTransparency: false }));
        expect(frameStats(floating).blur).toContain("blur(");
        expect(frameStats(pinned).alpha).toBeLessThan(255);
      }
    });
  },
);
