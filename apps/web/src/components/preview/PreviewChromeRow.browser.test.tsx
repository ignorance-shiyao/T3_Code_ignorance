import { useRef } from "react";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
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
