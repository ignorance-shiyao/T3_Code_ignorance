import { useRef } from "react";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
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
  const noop=()=>{};
  function Fixture(){
    const input=useRef<HTMLInputElement>(null);
    return <section>
      <PreviewChromeRow url="https://example.invalid/" loading={false}
        canGoBack={false} canGoForward={false} refreshDisabled={false} urlInputRef={input}
        onBack={noop} onForward={noop} onRefresh={noop} onStopLoading={noop} onSubmit={noop}/>
      <button type="button">Next workspace control</button>
    </section>;
  }
  await using screen=await render(<Fixture/>,{router:false});
  const address=screen.getByRole("textbox",{name:"Search or enter URL"});
  const next=screen.getByRole("button",{name:"Next workspace control"});
  address.element().focus();
  next.element().focus();
  await new Promise<void>((resolve) => queueMicrotask(resolve));
  await expect.element(next).toHaveFocus();

  const input=address.element() as HTMLInputElement;
  input.focus();
  await new Promise<void>((resolve) => queueMicrotask(resolve));
  await expect.element(address).toHaveFocus();
  expect(input.selectionStart).toBe(0);
  expect(input.selectionEnd).toBe(input.value.length);
});
