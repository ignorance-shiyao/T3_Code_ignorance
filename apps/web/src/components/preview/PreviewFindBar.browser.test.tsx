import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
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

it("Escape closes Find from a focused navigation button without escaping to its parent", async () => {
  const closed = vi.fn();
  const parent = vi.fn();
  await using screen = await render(
    <section onKeyDown={parent}>
      <PreviewFindBar tabId="fixture" focusRequestId={1} onClose={closed} />
    </section>,
    { router: false },
  );
  await screen.getByRole("searchbox", { name: "Find in page" }).fill("example");
  await act(() => {
    bridge.listener?.({ tabId: "fixture", matches: 3, activeMatchOrdinal: 1 });
  });
  const previous = screen.getByRole("button", { name: "Previous match" });
  await expect.element(previous).not.toBeDisabled();
  (previous.element() as HTMLButtonElement).focus();
  await expect.element(previous).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  expect(bridge.findInPage).toHaveBeenLastCalledWith("fixture", "example", {
    forward: false,
    newSession: false,
  });
  const field = screen.getByRole("searchbox", { name: "Find in page" });
  (field.element() as HTMLInputElement).focus();
  await userEvent.keyboard("{Enter}");
  expect(bridge.findInPage).toHaveBeenLastCalledWith("fixture", "example", {
    forward: true,
    newSession: false,
  });
  await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
  expect(bridge.findInPage).toHaveBeenLastCalledWith("fixture", "example", {
    forward: false,
    newSession: false,
  });
  (previous.element() as HTMLButtonElement).focus();
  await act(() => {
    previous
      .element()
      .dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", isComposing: true, bubbles: true }),
      );
  });
  expect(closed).not.toHaveBeenCalled();
  parent.mockClear();
  await userEvent.keyboard("{Escape}");
  expect(closed).toHaveBeenCalledTimes(1);
  expect(parent).not.toHaveBeenCalled();
});

it("sends only the committed Chinese composition to preview search", async () => {
  bridge.findInPage.mockClear();
  await using screen = await render(
    <PreviewFindBar tabId="fixture-ime" focusRequestId={1} onClose={() => {}} />,
    { router: false },
  );
  const field = screen.getByRole("searchbox", { name: "Find in page" });
  const el = field.element();
  await act(() => {
    el.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
  });
  await field.fill("ji fang");
  await field.fill("机房");
  expect(bridge.findInPage).not.toHaveBeenCalled();
  await act(() => {
    el.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true, data: "机房" }));
  });
  expect(bridge.findInPage).toHaveBeenCalledExactlyOnceWith("fixture-ime", "机房", {
    forward: true,
    newSession: true,
  });
  await expect.element(field).toHaveFocus();
});

it("does not step a pending or empty preview find result with Enter", async () => {
  bridge.findInPage.mockClear();
  await using screen = await render(
    <PreviewFindBar tabId="fixture-no-matches" focusRequestId={1} onClose={() => {}} />,
    { router: false },
  );
  const field = screen.getByRole("searchbox", { name: "Find in page" });
  await field.fill("synthetic missing text");
  const next = screen.getByRole("button", { name: "Next match" });
  await expect.element(next).toBeDisabled();
  await userEvent.keyboard("{Enter}");
  expect(bridge.findInPage).toHaveBeenCalledTimes(1);
  await act(() => {
    bridge.listener?.({ tabId: "fixture-no-matches", matches: 0, activeMatchOrdinal: 0 });
  });
  await userEvent.keyboard("{Shift>}{Enter}{/Shift}");
  expect(bridge.findInPage).toHaveBeenCalledTimes(1);
  await act(() => {
    bridge.listener?.({ tabId: "fixture-no-matches", matches: 2, activeMatchOrdinal: 1 });
  });
  await expect.element(next).not.toBeDisabled();
  await userEvent.keyboard("{Enter}");
  expect(bridge.findInPage).toHaveBeenLastCalledWith("fixture-no-matches", "synthetic missing text", {
    forward: true,
    newSession: false,
  });
});

it("abandons an unfinished composition when focus leaves preview Find", async () => {
  bridge.findInPage.mockClear();
  await using screen = await render(
    <section>
      <PreviewFindBar tabId="fixture-abandon" focusRequestId={1} onClose={() => {}} />
      <button type="button">Leave search</button>
    </section>,
    { router: false },
  );
  const field=screen.getByRole("searchbox",{name:"Find in page"});
  await field.fill("existing");
  const input=field.element();
  await act(()=>input.dispatchEvent(new CompositionEvent("compositionstart",{bubbles:true})));
  await field.fill("jie dian");
  await screen.getByRole("button",{name:"Leave search"}).click();
  await act(()=>input.dispatchEvent(new CompositionEvent("compositionend",{bubbles:true,data:"节点"})));
  await expect.element(field).toHaveValue("existing");
  expect(bridge.findInPage).toHaveBeenCalledExactlyOnceWith("fixture-abandon","existing",{
    forward:true,newSession:true,
  });
  await field.fill("recovered");
  expect(bridge.findInPage).toHaveBeenLastCalledWith("fixture-abandon","recovered",{
    forward:true,newSession:true,
  });
});
