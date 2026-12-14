import "~/index.css";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render } from "../../test/render";
import { BrowserDeviceToolbar } from "./BrowserDeviceToolbar";

it("Escape cancels both drafted viewport dimensions without blurring or saving them", async () => {
  const change = vi.fn(async () => {});
  const parent = vi.fn();
  await page.viewport(520, 285);
  await using screen = await render(
    <section
      onKeyDown={(event) => {
        if (event.key === "Escape") parent();
      }}
    >
      <BrowserDeviceToolbar
        setting={{ _tag: "freeform", width: 1280, height: 720 }}
        width={500}
        aspectRatio={16 / 9}
        onAspectRatioChange={() => {}}
        onChange={change}
      />
      <div className="m-3 rounded-lg border border-border p-4">
        <button type="button">Focus outside toolbar</button>
      </div>
    </section>,
    { router: false },
  );
  const width = screen.getByRole("spinbutton", { name: "Viewport width" });
  const height = screen.getByRole("spinbutton", { name: "Viewport height" });
  await width.fill("1440");
  expect((height.element() as HTMLInputElement).value).toBe("810");
  await userEvent.keyboard("{Escape}");
  expect((width.element() as HTMLInputElement).value).toBe("1280");
  expect((height.element() as HTMLInputElement).value).toBe("720");
  await expect.element(width).toHaveFocus();
  expect(parent).not.toHaveBeenCalled();
  expect(change).not.toHaveBeenCalled();
  await screen.getByRole("button", { name: "Focus outside toolbar" }).click();
  expect(change).not.toHaveBeenCalled();
  await width.click();
  await userEvent.keyboard("{Escape}");
  expect(parent).toHaveBeenCalledTimes(1);
  await height.fill("900");
  await userEvent.keyboard("{Enter}");
  expect(change).toHaveBeenLastCalledWith({ _tag: "freeform", width: 1600, height: 900 });
}, 25000);
