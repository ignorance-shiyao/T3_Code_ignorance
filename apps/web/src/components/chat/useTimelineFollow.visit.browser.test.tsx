import "~/index.css";
import type { LegendListRef } from "@legendapp/list/react";
import type { MessageId } from "@t3tools/contracts";
import { useRef, useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { act, render } from "../../../test/render";
import { rememberTimelinePosition } from "./timelineScrollAnchoring";
import { ScrollToEndButton } from "./TimelineOverlays";
import { useTimelineFollow } from "./useTimelineFollow";

function VisitTimeline({ scope, list }: { scope: string; list: LegendListRef }) {
  const listRef = useRef<LegendListRef | null>(list);
  const [anchor, setTimelineAnchor] = useState<{ threadKey: string | null; messageId: MessageId | null }>({ threadKey: scope, messageId: null });
  const follow = useTimelineFollow({
    legendListRef: listRef,
    composerTimelineInset: 0,
    routeThreadKey: scope,
    activeThreadKey: scope,
    isServerThread: false,
    serverProjection: null,
    threadStatus: "live",
    activeActivityRun: null,
    activeRunningTurnId: null,
    timelineEntries: [],
    timelineAnchorMessageId: anchor.threadKey === scope ? anchor.messageId : null,
    setTimelineAnchor,
  });
  return (
    <section className="relative flex h-80 w-full max-w-[640px] flex-col" aria-label={scope}>
      <div data-testid="timeline" className="h-64 overflow-y-auto bg-background text-foreground">
        {Array.from({ length: 12 }, (_, index) => <p className="h-24 border-b px-4 py-3" key={index}>{scope} message {index + 1}</p>)}
      </div>
      <output data-testid="follow">{follow.timelineLiveFollowEnabled ? "following" : "reading"}</output>
      {follow.showScrollToBottom && <ScrollToEndButton bottom={2} summary={null} onScrollToEnd={() => follow.scrollToEnd(true)} />}
    </section>
  );
}
const nextFrame = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
it.each([
  { width: 390, routeChanges: true },
  { width: 1390, routeChanges: true },
  { width: 1390, routeChanges: false },
])("settles the jump only in its originating visit at $width px (switch=$routeChanges)", async ({ width, routeChanges }) => {
  await page.viewport(width, 844);
  const a = `synthetic:A-${width}-${routeChanges}`;
  const b = `synthetic:B-${width}-${routeChanges}`;
  rememberTimelinePosition(a, { rowId: "old-row", offsetWithinRow: 0, scrollOffset: 0, atEnd: false }, false);
  let viewport: HTMLElement | null = null;
  let finishJump!: () => void;
  const scrollToEnd = vi.fn(() => new Promise<void>((resolve) => { finishJump = resolve; }));
  const scrollToOffset = vi.fn(async ({ offset }: { offset: number }) => { if (viewport) viewport.scrollTop = offset; });
  const list = { scrollToEnd, scrollToOffset, getScrollableNode: () => viewport } as unknown as LegendListRef;
  await using screen = await render(<VisitTimeline scope={a} list={list} />, { router: false });
  const initial = screen.getByTestId("timeline").element() as HTMLElement;
  viewport = initial;
  await expect.element(screen.getByTestId("follow")).toHaveTextContent("reading");
  await screen.getByRole("button", { name: "Scroll to end", exact: true }).click();
  await expect.poll(() => scrollToEnd.mock.calls.length).toBe(1);
  if (routeChanges) await screen.rerender(<VisitTimeline scope={b} list={list} />);
  expect(screen.getByTestId("timeline").element()).toBe(initial);
  await expect.element(screen.getByTestId("follow")).toHaveTextContent("following");
  initial.scrollTop = 244;
  const offset = initial.scrollTop;
  const logicalEnd = initial.scrollHeight - initial.clientHeight;
  expect(logicalEnd).toBeGreaterThan(offset + 200);
  await act(async () => { finishJump(); await nextFrame(); await nextFrame(); await nextFrame(); await nextFrame(); });
  console.log("R264 timeline pixels", width, routeChanges, offset, initial.scrollTop, logicalEnd);
  if (routeChanges) {
    expect(initial.scrollTop, "A's old jump must not move B's visible message position").toBe(offset);
    expect(scrollToOffset).not.toHaveBeenCalled();
  } else {
    expect(initial.scrollTop, "the same visit still reconciles the measured end").toBe(logicalEnd);
    expect(scrollToOffset).toHaveBeenCalledExactlyOnceWith({ offset: logicalEnd, animated: false });
  }
});
