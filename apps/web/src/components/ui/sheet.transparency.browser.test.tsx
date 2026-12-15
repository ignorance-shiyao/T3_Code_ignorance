import { Dialog as SheetPrimitive } from "@base-ui/react/dialog";
import { useRef, useState } from "react";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import { Sheet, SheetDescription, SheetPopup, SheetTitle } from "./sheet";

function Fixture({ mobileSidebar }: { mobileSidebar: boolean }) {
  const [open, setOpen] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetPrimitive.Trigger>Open sample sheet</SheetPrimitive.Trigger>
      <SheetPopup
        side={mobileSidebar ? "left" : "right"}
        initialFocus={field}
        {...(mobileSidebar ? { backdropClassName: "ade-mobile-sidebar-backdrop" } : {})}
      >
        <SheetTitle>Sample settings sheet</SheetTitle>
        <SheetDescription>Example settings; no network data.</SheetDescription>
        <input ref={field} aria-label="Example input" defaultValue="Synthetic value" />
      </SheetPopup>
    </Sheet>
  );
}

it.each([
  { style: "flat", dark: false, mobileSidebar: false, normalBlur: "blur(4px)" },
  { style: "liquid-glass", dark: true, mobileSidebar: false, normalBlur: "blur(4px)" },
  { style: "flat", dark: true, mobileSidebar: true, normalBlur: "blur(4px)" },
  { style: "liquid-glass", dark: true, mobileSidebar: true, normalBlur: "none" },
])("updates a visible $style sheet backdrop without losing focus (mobile=$mobileSidebar)", async ({
  style, dark, mobileSidebar, normalBlur,
}) => {
  await page.viewport(390, 844);
  const root = document.documentElement;
  const previousStyle = root.getAttribute("data-ui-style");
  const previousReduced = root.getAttribute("data-reduced-transparency");
  const wasDark = root.classList.contains("dark");
  try {
    root.dataset.uiStyle = style;
    root.classList.toggle("dark", dark);
    root.removeAttribute("data-reduced-transparency");
    await using _screen = await render(<Fixture mobileSidebar={mobileSidebar} />, { router: false });
    const trigger = page.getByRole("button", { name: "Open sample sheet" });
    await trigger.click();
    const field = page.getByRole("textbox", { name: "Example input" });
    await expect.element(field).toHaveFocus();
    const overlay = document.querySelector('[data-slot="sheet-backdrop"]');
    expect(overlay).not.toBeNull();
    expect(getComputedStyle(overlay!).backdropFilter).toBe(normalBlur);
    const normalColor = getComputedStyle(overlay!).backgroundColor;

    root.dataset.reducedTransparency = "true";
    await expect.poll(() => getComputedStyle(overlay!).backdropFilter).toBe("none");
    expect(getComputedStyle(overlay!).backgroundColor).not.toBe(normalColor);
    expect(getComputedStyle(overlay!).transitionProperty).toBe("opacity");
    await expect.element(field).toHaveFocus();
    await expect.element(field).toHaveValue("Synthetic value");
    await userEvent.keyboard("{Escape}");
    await expect.element(field).not.toBeInTheDocument();
    await expect.element(trigger).toHaveFocus();
  } finally {
    if (previousStyle === null) root.removeAttribute("data-ui-style");
    else root.setAttribute("data-ui-style", previousStyle);
    if (previousReduced === null) root.removeAttribute("data-reduced-transparency");
    else root.setAttribute("data-reduced-transparency", previousReduced);
    root.classList.toggle("dark", wasDark);
  }
});
