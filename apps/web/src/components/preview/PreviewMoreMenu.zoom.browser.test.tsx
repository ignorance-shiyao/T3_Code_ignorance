import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import { PreviewMoreMenu } from "./PreviewMoreMenu";

it("reaches inline zoom actions via menu arrows without closing the popup", async () => {
  const noop = () => {};
  const zoomIn = vi.fn();
  await using screen = await render(
    <PreviewMoreMenu enabled zoomFactor={1.1} colorScheme="system" deviceToolbarVisible={false}
      onToggleDeviceToolbar={noop} profileName={undefined}
      actions={{hardReload:noop,setColorScheme:noop,zoomOut:noop,zoomIn,resetZoom:noop,clearCookies:noop,clearCache:noop}}
    />,
  );
  const trigger = screen.getByRole("button",{name:"Preview menu"});
  (trigger.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  const item = page.getByRole("menuitem",{name:"Zoom in",exact:true});
  await expect.element(item, { timeout: 2500 }).toBeVisible();
  const target = item.element();
  for(let n=0;n<10&&document.activeElement!==target;n++) {
    await userEvent.keyboard("{ArrowDown}");
  }
  await expect.element(item).toHaveFocus();
  expect(getComputedStyle(item.element()).outlineStyle).toBe("solid");
  await userEvent.keyboard("{Enter}");
  expect(zoomIn).toHaveBeenCalledOnce();
  await expect.element(item, { timeout: 2500 }).toBeVisible();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(page.getByRole("menuitem",{name:"Reset zoom",exact:true})).toHaveFocus();
});
