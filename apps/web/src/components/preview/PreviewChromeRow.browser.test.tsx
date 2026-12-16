import { MoreVertical, PictureInPicture2 } from "lucide-react";
import { useRef } from "react";
import { expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { act, render } from "../../../test/render";
import { readUiStylePreferences, updateUiStylePreferences } from "../../workspace/uiStyleStore";
import { Button } from "../ui/button";
import { PreviewChromeRow } from "./PreviewChromeRow";

it("reaches Open in system browser directly from the address bar using Tab", async () => {
  const open = vi.fn();
  const submit = vi.fn();
  const noop = () => {};
  function Fixture() {
    const input = useRef<HTMLInputElement>(null);
    return (
      <PreviewChromeRow
        url="https://example.invalid/"
        loading={false}
        canGoBack={false}
        canGoForward={false}
        refreshDisabled={false}
        urlInputRef={input}
        onBack={noop}
        onForward={noop}
        onRefresh={noop}
        onStopLoading={noop}
        onSubmit={submit}
        onOpenInBrowser={open}
        trailingActions={<button type="button">Trailing preview action</button>}
      />
    );
  }

  await using screen = await render(<Fixture />, { router: false });
  const field = screen.getByRole("textbox", { name: "Search or enter URL" });
  await field.click();
  await expect.element(field).toHaveFocus();
  await userEvent.tab();
  const button = screen.getByRole("button", { name: "Open in system browser" });
  await expect.element(button).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  expect(open).toHaveBeenCalledTimes(1);
  expect(submit).not.toHaveBeenCalled();
  await userEvent.tab({ shift: true });
  await expect.element(field).toHaveFocus();
  await field.fill("https://example.invalid/draft");
  await userEvent.keyboard("{Escape}");
  await expect.element(field).toHaveValue("https://example.invalid/");
  await expect.element(field).not.toHaveFocus();
  expect(submit).not.toHaveBeenCalled();
});

it("preserves the address field and menu in a 360px preview with a long profile name", async () => {
  const submit = vi.fn();
  const noop = () => {};
  const profileName = "Synthetic Workspace Profile";
  function Fixture({ width }: { width: number }) {
    const input = useRef<HTMLInputElement>(null);
    return (
      <section data-preview-panel-mode="inline" style={{ width }}>
        <PreviewChromeRow
          url="https://example.invalid/"
          loading={false}
          canGoBack
          canGoForward
          refreshDisabled={false}
          urlInputRef={input}
          onBack={noop}
          onForward={noop}
          onRefresh={noop}
          onStopLoading={noop}
          onSubmit={submit}
          onOpenInBrowser={noop}
          onCapture={noop}
          onPickElement={noop}
          onPictureInPicture={noop}
          profileName={profileName}
          trailingActions={
            <>
              <Button variant="ghost" size="icon-xs" type="button" aria-label="Pop preview" />
              <Button variant="ghost" size="icon-xs" type="button" aria-label="Preview menu" />
            </>
          }
        />
      </section>
    );
  }

  await using screen = await render(<Fixture width={360} />, { router: false });
  const field = screen.getByRole("textbox", { name: "Search or enter URL" });
  const menu = screen.getByRole("button", { name: "Preview menu" });
  const form = field.element().closest("form")!;
  const badge = form.querySelector("[data-preview-profile]")!;
  await expect
    .poll(() => Math.round(field.element().getBoundingClientRect().width))
    .toBeGreaterThanOrEqual(72);
  expect(form.scrollWidth).toBeLessThanOrEqual(form.clientWidth + 1);
  expect(menu.element().getBoundingClientRect().right).toBeLessThanOrEqual(
    form.getBoundingClientRect().right,
  );
  expect(badge.getBoundingClientRect().width).toBeLessThan(30);

  await field.fill("https://example.invalid/demo");
  await userEvent.keyboard("{Enter}");
  expect(submit).toHaveBeenCalledExactlyOnceWith("https://example.invalid/demo");
  await screen.rerender(<Fixture width={700} />);
  await expect.poll(() => badge.getBoundingClientRect().width).toBeGreaterThan(80);
  expect(getComputedStyle(badge.querySelector("[data-slot=badge]")!).display).not.toBe("none");
});

it("does not recapture focus when leaving the preview address field before selection runs", async () => {
  const noop = () => {};
  function Fixture() {
    const input = useRef<HTMLInputElement>(null);
    return (
      <section>
        <PreviewChromeRow
          url="https://example.invalid/"
          loading={false}
          canGoBack={false}
          canGoForward={false}
          refreshDisabled={false}
          urlInputRef={input}
          onBack={noop}
          onForward={noop}
          onRefresh={noop}
          onStopLoading={noop}
          onSubmit={noop}
        />
        <button type="button">Next workspace control</button>
      </section>
    );
  }
  await using screen = await render(<Fixture />, { router: false });
  const address = screen.getByRole("textbox", { name: "Search or enter URL" });
  const next = screen.getByRole("button", { name: "Next workspace control" });
  address.element().focus();
  next.element().focus();
  await new Promise<void>((resolve) => queueMicrotask(resolve));
  await expect.element(next).toHaveFocus();

  const input = address.element() as HTMLInputElement;
  input.focus();
  await new Promise<void>((resolve) => queueMicrotask(resolve));
  await expect.element(address).toHaveFocus();
  expect(input.selectionStart).toBe(0);
  expect(input.selectionEnd).toBe(input.value.length);
});

function OpenBrowserTouchFixture({
  onOpen,
  onSubmit,
  onMenu,
}: {
  onOpen: () => void;
  onSubmit: (address: string) => void;
  onMenu: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const noop = () => {};
  return (
    <section data-preview-panel-mode="inline" className="relative mx-auto w-full max-w-[48rem]">
      <PreviewChromeRow
        url="https://example.invalid/"
        loading={false}
        canGoBack
        canGoForward
        refreshDisabled={false}
        urlInputRef={input}
        onBack={noop}
        onForward={noop}
        onRefresh={noop}
        onStopLoading={noop}
        onSubmit={onSubmit}
        onOpenInBrowser={onOpen}
        onCapture={noop}
        onPickElement={noop}
        onPictureInPicture={noop}
        profileName="Synthetic test profile"
        trailingActions={
          <>
            <Button variant="ghost" size="icon-xs" type="button" aria-label="Pop preview">
              <PictureInPicture2 />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              type="button"
              aria-label="Preview menu"
              onClick={onMenu}
            >
              <MoreVertical />
            </Button>
          </>
        }
      />
    </section>
  );
}

async function tapPreviewControl(node: Element) {
  const rect = node.getBoundingClientRect();
  let x = rect.left + rect.width / 2;
  let y = rect.top + rect.height / 2;
  // CDP dispatches in the top page's coordinates; Vitest mounts the actual UI in a frame.
  for (
    let current = window;
    current.frameElement;
    current = current.parent as Window & typeof globalThis
  ) {
    const frame = current.frameElement.getBoundingClientRect();
    x += frame.left + current.frameElement.clientLeft;
    y += frame.top + current.frameElement.clientTop;
  }
  await cdp().send("Input.dispatchTouchEvent", {
    type: "touchStart",
    touchPoints: [{ x, y }],
  });
  await cdp().send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

it("retains mouse hover and Tab on the desktop preview address action", async () => {
  const previousViewport = { width: window.innerWidth, height: window.innerHeight };
  const onOpen = vi.fn();
  const onSubmit = vi.fn();
  const onMenu = vi.fn();
  try {
    await page.viewport(1390, 780);
    await expect.poll(() => matchMedia("(hover: hover)").matches).toBe(true);
    await using screen = await render(
      <OpenBrowserTouchFixture {...{ onOpen, onSubmit, onMenu }} />,
      { router: false },
    );
    const open = screen.getByRole("button", { name: "Open in system browser" });
    const address = screen.getByRole("textbox", { name: "Search or enter URL" });
    const wrapper = open.element().parentElement?.closest("span.pointer-events-none");
    if (!wrapper) throw new Error("Missing real address action visibility wrapper");
    expect(getComputedStyle(wrapper).opacity).toBe("0");
    await address.hover();
    await expect.poll(() => getComputedStyle(wrapper).opacity).toBe("1");
    await address.click();
    await userEvent.keyboard("{Tab}");
    await expect.element(open).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    expect(onOpen).toHaveBeenCalledOnce();
    expect(onSubmit).not.toHaveBeenCalled();
    expect(onMenu).not.toHaveBeenCalled();
  } finally {
    await page.viewport(previousViewport.width, previousViewport.height);
  }
});

it.each([
  { width: 320, uiStyle: "flat" },
  { width: 390, uiStyle: "liquid-glass" },
] as const)(
  "allows a first touch on Open in system browser at $width px ($uiStyle)",
  async ({ width, uiStyle }) => {
    const previousViewport = { width: window.innerWidth, height: window.innerHeight };
    const previousStyle = readUiStylePreferences();
    const onOpen = vi.fn();
    const onSubmit = vi.fn();
    const onMenu = vi.fn();
    try {
      await page.viewport(width, 510);
      await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
      await expect
        .poll(
          () => matchMedia("(pointer: coarse)").matches && !matchMedia("(hover: hover)").matches,
        )
        .toBe(true);
      await act(() =>
        updateUiStylePreferences({ uiStyle, reducedTransparency: true, reducedMotion: true }),
      );
      await using screen = await render(
        <OpenBrowserTouchFixture {...{ onOpen, onSubmit, onMenu }} />,
        { router: false },
      );
      const address = screen.getByRole("textbox", { name: "Search or enter URL" });
      const open = screen.getByRole("button", { name: "Open in system browser" });
      const menu = screen.getByRole("button", { name: "Preview menu" });
      await expect.element(open).not.toHaveFocus();
      await expect.element(address).not.toHaveFocus();
      const node = open.element();
      const frame = node.parentElement?.closest("span.pointer-events-none");
      if (!frame) throw new Error("Missing real address action visibility wrapper");
      const { left, top, width: w, height: h } = node.getBoundingClientRect();
      const hit = document.elementFromPoint(left + w / 2, top + h / 2);
      const hitAction = hit instanceof Element && node.contains(hit);
      const pointerEvents: PointerEvent[] = [];
      const captureTouch = (event: PointerEvent) => pointerEvents.push(event);
      document.addEventListener("pointerdown", captureTouch, true);
      try {
        await tapPreviewControl(node);
      } finally {
        document.removeEventListener("pointerdown", captureTouch, true);
      }
      expect(pointerEvents.map((event) => event.pointerType)).toEqual(["touch"]);
      expect(
        hitAction,
        `the first real touch must hit the external-open button; opens=${onOpen.mock.calls.length}`,
      ).toBe(true);
      await expect.poll(() => onOpen.mock.calls.length).toBe(1);
      expect(getComputedStyle(frame).opacity).toBe("1");
      expect(onSubmit).not.toHaveBeenCalled();

      const menuNode = menu.element();
      await tapPreviewControl(menuNode);
      await expect.poll(() => onMenu.mock.calls.length).toBe(1);
      await tapPreviewControl(address.element());
      await expect.element(address).toHaveFocus();
      expect(address.element().getBoundingClientRect().width).toBeGreaterThanOrEqual(48);
      expect(onOpen).toHaveBeenCalledTimes(1);
      expect(onSubmit).not.toHaveBeenCalled();
    } finally {
      await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: false });
      await act(() => updateUiStylePreferences(previousStyle));
      await page.viewport(previousViewport.width, previousViewport.height);
    }
  },
  20000,
);
