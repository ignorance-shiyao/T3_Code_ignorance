import "~/index.css";
import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render } from "../../../test/render";
import { RightPanelSheet } from "../RightPanelSheet";
import { DiffCommentAnnotation } from "./DiffCommentAnnotation";

it.each(["textbox", "button"] as const)(
  "Escape from a diff comment %s cancels the comment without closing the right panel sheet",
  async (target) => {
    const onCloseSheet = vi.fn();
    function Draft() {
      const [open, setOpen] = useState(true);
      if (!open) return null;
      return (
        <DiffCommentAnnotation
          kind="draft"
          rangeLabel="3"
          text=""
          focusOnMount={false}
          onCancel={() => setOpen(false)}
          onComment={() => {}}
        />
      );
    }
    await using _screen = await render(
      <RightPanelSheet animationDurationMs={0} open onClose={onCloseSheet}>
        <Draft />
      </RightPanelSheet>,
    );
    const draft = page.getByRole("textbox", { name: "Comment on lines 3" });
    await act(() => (draft.element() as HTMLElement).focus());
    if (target === "button") {
      await userEvent.tab();
      await expect.element(page.getByRole("button", { name: "Cancel" })).toHaveFocus();
    }

    await userEvent.keyboard("{Escape}");
    expect(onCloseSheet).not.toHaveBeenCalled();
    await expect.element(draft).not.toBeInTheDocument();

    await userEvent.keyboard("{Escape}");
    expect(onCloseSheet).toHaveBeenCalledOnce();
  },
);

it.each([
  ["flat", false, false],
  ["liquid-glass", false, false],
  ["liquid-glass", true, false],
  ["liquid-glass", true, true],
] as const)(
  "uses an even thin border and keyboard deletion in %s (dark: %s, reduced transparency: %s)",
  async (uiStyle, dark, reduced) => {
    const onDelete = vi.fn();
    const root = document.documentElement;
    const previous = {
      style: root.dataset.uiStyle,
      reduced: root.dataset.reducedTransparency,
      dark: root.classList.contains("dark"),
    };
    root.dataset.uiStyle = uiStyle;
    root.dataset.reducedTransparency = String(reduced);
    root.classList.toggle("dark", dark);
    try {
      await using _screen = await render(
        <div>
          <span
            data-expected-surface
            style={{
              backgroundColor: reduced
                ? "var(--card)"
                : uiStyle === "liquid-glass"
                  ? "var(--lg-surface-card)"
                  : "var(--muted)",
            }}
          />
          <DiffCommentAnnotation
            kind="comment"
            rangeLabel="3"
            text="Check the error state."
            onCancel={() => {}}
            onComment={() => {}}
            onDelete={onDelete}
          />
        </div>,
      );
      const annotation = page
        .getByText("Check the error state.")
        .element()
        .closest<HTMLElement>("[data-diff-comment-annotation]");
      expect(annotation).not.toBeNull();
      const style = getComputedStyle(annotation!);
      expect([
        style.borderTopWidth,
        style.borderRightWidth,
        style.borderBottomWidth,
        style.borderLeftWidth,
      ]).toEqual(["1px", "1px", "1px", "1px"]);
      expect(style.backgroundColor).toBe(
        getComputedStyle(document.querySelector("[data-expected-surface]")!).backgroundColor,
      );
      expect(style.backdropFilter).toBe("none");

      const deleteButton = page.getByRole("button", { name: "Delete comment" });
      await act(() => (deleteButton.element() as HTMLElement).focus());
      await expect.element(deleteButton).toHaveFocus();
      await userEvent.keyboard("{Enter}");
      expect(onDelete).toHaveBeenCalledOnce();
    } finally {
      if (previous.style === undefined) delete root.dataset.uiStyle;
      else root.dataset.uiStyle = previous.style;
      if (previous.reduced === undefined) delete root.dataset.reducedTransparency;
      else root.dataset.reducedTransparency = previous.reduced;
      root.classList.toggle("dark", previous.dark);
    }
  },
);
