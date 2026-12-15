import { useResizeDrag } from "~/hooks/useResizeDrag";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import stylesheet from "~/index.css?inline";
import { act, render, type Screen, stubGlobal } from "../../../test/render";
import { PreviewPanelShell } from "./PreviewPanelShell";

function Workspace(props: { open: boolean; present?: boolean; children?: ReactNode }) {
  return (
    <div>
      <div data-workspace-area="composer">
        <input aria-label="Message New thread" />
      </div>
      <button type="button" aria-label="Toggle right panel" data-right-panel-toggle />
      {(props.present ?? true) ? (
        <PreviewPanelShell mode="inline" open={props.open}>
          {props.children ?? <div role="region" aria-label="Open a surface" tabIndex={-1} />}
        </PreviewPanelShell>
      ) : null}
    </div>
  );
}

// Mirrors rightPanel.toggle from the composer: the panel opens and the shortcut focuses its content.
async function openPanelFromComposer(screen: Screen) {
  await userEvent.click(screen.getByRole("textbox", { name: "Message New thread" }));
  await screen.rerender(<Workspace open />);
  await act(() => screen.getByRole("region", { name: "Open a surface" }).element().focus());
}

describe("PreviewPanelShell focus", () => {
  it("returns focus to the composer when a panel opened from it collapses", async () => {
    await using screen = await render(<Workspace open={false} />);
    await openPanelFromComposer(screen);

    await screen.rerender(<Workspace open={false} />);

    await expect.element(screen.getByRole("textbox", { name: "Message New thread" })).toHaveFocus();
  });

  it("returns focus to the composer when a panel opened from it unmounts", async () => {
    await using screen = await render(<Workspace open={false} />);
    await openPanelFromComposer(screen);

    await screen.rerender(<Workspace open={false} present={false} />);

    await expect.element(screen.getByRole("textbox", { name: "Message New thread" })).toHaveFocus();
  });
});

describe("PreviewPanelShell resize", () => {
  it("lets the keyboard reach an inline preview separator and adjust its width", async () => {
    const storageKey = "test:preview-panel-keyboard-width";
    const panel = (mode: "inline" | "sheet", open: boolean, maximized = false) => (
      <div style={{ width: 1000 }}>
        <PreviewPanelShell
          mode={mode}
          defaultWidth={400}
          widthStorageKey={storageKey}
          open={open}
          maximized={maximized}
        >
          <div role="region" aria-label="Panel content" />
        </PreviewPanelShell>
      </div>
    );
    try {
      using _width = stubGlobal("innerWidth", 1200);
      await using screen = await render(panel("inline", true));
      const handle = screen.getByRole("separator", { name: "Workspace panel" });
      await expect.element(handle, { timeout: 2_000 }).toHaveAttribute("tabindex", "0");
      await userEvent.tab();
      await expect.element(handle).toHaveFocus();
      await expect.element(handle).toHaveAttribute("aria-valuenow", "400");
      await expect.element(handle).toHaveAttribute("aria-valuemin", "360");
      await expect.element(handle).toHaveAttribute("aria-valuemax", "640");
      await userEvent.keyboard("{ArrowLeft}");
      await expect.element(handle).toHaveAttribute("aria-valuenow", "416");
      await userEvent.keyboard("{ArrowRight}");
      await expect.element(handle).toHaveAttribute("aria-valuenow", "400");
      await userEvent.keyboard("{Control>}{ArrowLeft}{/Control}");
      await expect.element(handle).toHaveAttribute("aria-valuenow", "400");
      await userEvent.keyboard("{Home}{ArrowRight}");
      await expect.element(handle).toHaveAttribute("aria-valuenow", "360");
      await userEvent.keyboard("{End}{ArrowLeft}");
      await expect.element(handle).toHaveAttribute("aria-valuenow", "640");
      await expect.element(handle).toHaveFocus();
      expect(localStorage.getItem(storageKey)).toBe("640");
      await screen.rerender(panel("inline", false));
      await expect.element(handle).not.toBeInTheDocument();
      await screen.rerender(panel("inline", true, true));
      await expect.element(handle).not.toBeInTheDocument();
      await screen.rerender(panel("sheet", true));
      await expect.element(handle).not.toBeInTheDocument();
      await screen.rerender(panel("inline", true));
      await expect.element(handle).toHaveAttribute("aria-valuenow", "640");
    } finally {
      localStorage.removeItem(storageKey);
    }
  });

  it("resizes the clipped content without changing the width property on its descendants", async () => {
    const storageKey = "test:preview-panel-live-width";
    const styles = document.createElement("style");
    styles.textContent = stylesheet;
    document.head.append(styles);
    const panel = (open: boolean) => (
      <div style={{ width: 1000 }}>
        <PreviewPanelShell
          mode="inline"
          defaultWidth={400}
          widthStorageKey={storageKey}
          open={open}
        >
          <div role="region" aria-label="Panel content" />
        </PreviewPanelShell>
      </div>
    );
    try {
      using _width = stubGlobal("innerWidth", 1000);
      await using screen = await render(panel(true));
      const handle = screen.getByRole("separator").element();
      const host = handle.parentElement!;
      const content = screen.getByRole("region", { name: "Panel content" }).element();
      const inheritedWidth = () => getComputedStyle(content).getPropertyValue("--resizable-width");
      const before = inheritedWidth();
      const pointer = { bubbles: true, pointerId: 1, button: 0 };
      // Synthetic events have no active browser pointer to capture.
      using _capture = vi.spyOn(handle, "setPointerCapture").mockImplementation(() => {});
      await act(() => {
        handle.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, clientX: 500 }));
        handle.dispatchEvent(new PointerEvent("pointermove", { ...pointer, clientX: 460 }));
      });

      await vi.waitFor(() => {
        expect(host.getBoundingClientRect().width).toBe(440);
        expect(content.getBoundingClientRect().width).toBe(439);
      });
      expect(inheritedWidth()).toBe(before);

      await act(() => {
        handle.dispatchEvent(new PointerEvent("pointerup", { ...pointer, clientX: 460 }));
      });
      await screen.rerender(panel(false));
      expect(content.getBoundingClientRect().width).toBe(439);
    } finally {
      styles.remove();
      localStorage.removeItem(storageKey);
    }
  });

  it("commits the panel width and clears drag styles when the page hides without blur", async () => {
    const storageKey = "test:preview-panel-hide-during-resize";
    const original = Object.getOwnPropertyDescriptor(document, "visibilityState");
    let visible: DocumentVisibilityState = "visible";
    Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visible });
    const panel = (open: boolean) => (
      <div style={{ width: 1000 }}>
        <PreviewPanelShell mode="inline" defaultWidth={400} widthStorageKey={storageKey} open={open}>
          <div role="region" aria-label="Panel content" />
        </PreviewPanelShell>
      </div>
    );
    try {
      using _width = stubGlobal("innerWidth", 1000);
      await using screen = await render(panel(true));
      const handle = screen.getByRole("separator").element() as HTMLElement;
      const host = handle.parentElement!;
      const event = (name: string, clientX: number) => handle.dispatchEvent(new PointerEvent(name,{
        bubbles: true, pointerId: 13, button: 0, buttons: 1, clientX,
      }));
      let captured = false;
      using _start = vi.spyOn(handle, "setPointerCapture").mockImplementation(() => { captured = true; });
      using _end = vi.spyOn(handle, "releasePointerCapture").mockImplementation(() => { captured = false; });
      using _captured = vi.spyOn(handle, "hasPointerCapture").mockImplementation(() => captured);
      await act(() => { event("pointerdown",500); event("pointermove",460); });
      await vi.waitFor(() => expect(host.getBoundingClientRect().width).toBe(440));
      expect(document.body.style.cursor).toBe("col-resize");
      await act(() => { visible="hidden";document.dispatchEvent(new Event("visibilitychange")); });
      expect(captured).toBe(false);
      expect(document.body.style.cursor).not.toBe("col-resize");
      await expect.element(screen.getByRole("separator")).toHaveAttribute("aria-valuenow","440");
      await act(() => { visible="visible";document.dispatchEvent(new Event("visibilitychange"));event("pointermove",420); });
      expect(host.getBoundingClientRect().width).toBe(440);
    } finally {
      if(original)Object.defineProperty(document,"visibilityState",original);
      else Reflect.deleteProperty(document,"visibilityState");
      localStorage.removeItem(storageKey);
    }
  });
});

it("cancels transient restore gestures instead of committing when hidden", async () => {
  const finish = vi.fn();
  const cleanup = vi.fn();
  function CancelOnlyResize() {
    const { ref, onPointerDown, onPointerMove, onPointerUp } = useResizeDrag<HTMLButtonElement>(()=>({
      width:0,edge:"right",bounds:{min:0,max:300},cancelOnInterrupt:true,
      resize:(width)=>width,
      finish,
      cleanup,
    }));
    return <button type="button" ref={ref} onPointerDown={onPointerDown} onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}>Restore sidebar</button>;
  }
  const original=Object.getOwnPropertyDescriptor(document,"visibilityState");
  let state:DocumentVisibilityState="visible";
  Object.defineProperty(document,"visibilityState",{configurable:true,get:()=>state});
  try {
    await using screen=await render(<CancelOnlyResize/>);
    const h=screen.getByRole("button",{name:"Restore sidebar"}).element() as HTMLElement;
    using _capture=vi.spyOn(h,"setPointerCapture").mockImplementation(()=>{});
    const dispatch=(type:string,clientX:number)=>h.dispatchEvent(new PointerEvent(type,{
      bubbles:true,pointerType:"mouse",button:0,buttons:1,pointerId:18,clientX,
    }));
    await act(()=>{dispatch("pointerdown",0);dispatch("pointermove",80);});
    expect(document.body.style.cursor).toBe("col-resize");
    await act(()=>{state="hidden";document.dispatchEvent(new Event("visibilitychange"));});
    expect(cleanup).toHaveBeenCalledExactlyOnceWith(false);
    expect(finish).not.toHaveBeenCalled();
    await act(()=>{state="visible";document.dispatchEvent(new Event("visibilitychange"));dispatch("pointerup",80);});
    expect(finish).not.toHaveBeenCalled();
  } finally {
    if(original)Object.defineProperty(document,"visibilityState",original);
    else Reflect.deleteProperty(document,"visibilityState");
  }
});
