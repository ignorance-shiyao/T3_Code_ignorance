import { expect, it, vi } from "vite-plus/test";
import "~/index.css";
import { act, render } from "../../../test/render";
import { PreviewFindBar } from "./PreviewFindBar";

type MatchEvent = { tabId: string; matches: number; activeMatchOrdinal: number };
const bridge = vi.hoisted(() => ({
  listener: undefined as ((event: MatchEvent) => void) | undefined,
  findInPage: vi.fn(async () => {}),
  stopFindInPage: vi.fn(async () => {}),
}));
vi.mock("./previewBridge", () => ({
  previewBridge: {
    findInPage: bridge.findInPage,
    stopFindInPage: bridge.stopFindInPage,
    onFindResult: (listener: (event: MatchEvent) => void) => {
      bridge.listener = listener;
      return () => {
        bridge.listener = undefined;
      };
    },
  },
}));

it("ignores late find results after clearing the address preview search", async () => {
  await using screen = await render(
    <PreviewFindBar tabId="fixture" focusRequestId={1} onClose={() => {}} />,
    { router: false },
  );
  const field = screen.getByRole("searchbox", { name: "Find in page" });
  const next = screen.getByRole("button", { name: "Next match" });
  const prev = screen.getByRole("button", { name: "Previous match" });
  const report = async (n: number) =>
    act(() => {
      bridge.listener?.({ tabId: "fixture", matches: n, activeMatchOrdinal: 1 });
    });
  await field.fill("first");
  await report(3);
  await expect.element(next).not.toBeDisabled();
  await expect.element(screen.getByText("1/3")).toBeVisible();
  await field.clear();
  await expect.element(next).toBeDisabled();
  await report(4);
  await expect.element(next).toBeDisabled();
  await expect.element(prev).toBeDisabled();
  await expect.element(screen.getByText("1/4")).not.toBeInTheDocument();

  await field.fill("second");
  await expect.element(next).toBeDisabled();
  await report(2);
  await expect.element(next).not.toBeDisabled();
  await expect.element(screen.getByText("1/2")).toBeVisible();
  await field.fill("third");
  await expect.element(next).toBeDisabled();
  await expect.element(screen.getByText("1/2")).not.toBeInTheDocument();
  await act(() => {
    bridge.listener?.({ tabId: "other-fixture", matches: 9, activeMatchOrdinal: 1 });
  });
  await expect.element(next).toBeDisabled();
  await report(1);
  await expect.element(screen.getByText("1/1")).toBeVisible();
});
