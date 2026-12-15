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

it("disables only the zoom actions that cannot change the preview", async () => {
  const noop=()=>{};
  const zoomIn=vi.fn(),zoomOut=vi.fn(),resetZoom=vi.fn();
  const item=(name:string)=>page.getByRole("menuitem",{name,exact:true});
  const menu=(zoomFactor:number)=><PreviewMoreMenu enabled zoomFactor={zoomFactor}
    colorScheme="system" deviceToolbarVisible={false} onToggleDeviceToolbar={noop} profileName={undefined}
    actions={{hardReload:noop,setColorScheme:noop,zoomOut,zoomIn,resetZoom,clearCookies:noop,clearCache:noop}}/>;
  await using screen=await render(menu(.25));
  await screen.getByRole("button",{name:"Preview menu"}).click();
  await expect.element(item("Zoom out")).toHaveAttribute("aria-disabled","true");
  await expect.element(item("Zoom in")).not.toHaveAttribute("aria-disabled","true");
  await expect.element(item("Reset zoom")).not.toHaveAttribute("aria-disabled","true");
  await screen.rerender(menu(5));
  await expect.element(item("Zoom in")).toHaveAttribute("aria-disabled","true");
  await expect.element(item("Zoom out")).not.toHaveAttribute("aria-disabled","true");
  await item("Zoom out").click();
  expect(zoomOut).toHaveBeenCalledOnce();
  await screen.rerender(menu(1));
  await expect.element(item("Reset zoom")).toHaveAttribute("aria-disabled","true");
  await expect.element(item("Zoom in")).not.toHaveAttribute("aria-disabled","true");
  await expect.element(item("Zoom out")).not.toHaveAttribute("aria-disabled","true");
  expect(zoomIn).not.toHaveBeenCalled();
  expect(resetZoom).not.toHaveBeenCalled();
});
