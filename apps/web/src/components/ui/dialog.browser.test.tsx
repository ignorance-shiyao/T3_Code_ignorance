import { describe, expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";

import { requestConfirmDialog, resetConfirmDialogForTests } from "~/confirmDialog";
import { act, render } from "../../../test/render";
import { ConfirmDialogHost } from "../ConfirmDialogHost";

describe("dialog initial focus", () => {
  it.each([
    {
      label: "destructive opt-in",
      options: { variant: "destructive", initialFocus: "confirm" },
      focused: "Cancel",
      confirmed: false,
    },
    { label: "opt-in", options: { initialFocus: "confirm" }, focused: "Confirm", confirmed: true },
  ] as const)(
    "focuses $focused for a $label confirmation",
    async ({ options, focused, confirmed }) => {
      resetConfirmDialogForTests();
      await using _screen = await render(<ConfirmDialogHost />);
      let confirmation: Promise<boolean> | undefined;
      await act(() => {
        confirmation = requestConfirmDialog("Continue?", options);
      });

      await expect.element(page.getByRole("button", { name: focused, exact: true })).toHaveFocus();
      await userEvent.keyboard("{Enter}");
      await expect(confirmation).resolves.toBe(confirmed);
    },
  );
});

it("removes modal overlay blur as soon as reduced transparency is enabled", async () => {
  resetConfirmDialogForTests();
  const root = document.documentElement;
  const before = root.getAttribute("data-reduced-transparency");
  try {
    root.removeAttribute("data-reduced-transparency");
    await using _screen = await render(<ConfirmDialogHost />);
    let confirmation: Promise<boolean> | undefined;
    await act(() => { confirmation=requestConfirmDialog("Test accessible overlay", {initialFocus:"confirm"}); });
    await expect.element(page.getByRole("button",{name:"Confirm",exact:true})).toBeVisible();
    const overlay=document.querySelector(".dialog-backdrop");
    expect(overlay).not.toBeNull();
    expect(getComputedStyle(overlay!).backdropFilter).toBe("blur(4px)");
    root.dataset.reducedTransparency="true";
    expect(getComputedStyle(overlay!).backdropFilter).toBe("none");
    expect(getComputedStyle(overlay!).backgroundColor).not.toBe("rgba(0, 0, 0, 0)");
    expect(getComputedStyle(overlay!).transitionProperty).toBe("opacity");
    await expect.element(page.getByRole("button",{name:"Confirm",exact:true})).toHaveFocus();
    await userEvent.keyboard("{Escape}");
    await expect(confirmation).resolves.toBe(false);
  }finally{
    if(before===null)root.removeAttribute("data-reduced-transparency");
    else root.setAttribute("data-reduced-transparency",before);
  }
});
