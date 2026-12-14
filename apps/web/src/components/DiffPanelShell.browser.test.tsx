import "~/index.css";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import { render } from "../../test/render";
import { DiffPanelShell } from "./DiffPanelShell";

vi.mock("~/env", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/env")>()),
  isElectron: true,
}));

it("themes the desktop diff header without losing its window drag affordance", async () => {
  const root = document.documentElement;
  const style = root.getAttribute("data-ui-style"),
    reduced = root.getAttribute("data-reduced-transparency");
  const isDark = root.classList.contains("dark");
  const click = vi.fn();
  try {
    await page.viewport(520, 330);
    root.classList.add("dark");
    root.dataset.uiStyle = "flat";
    await using screen = await render(
      <div className="h-72">
        <DiffPanelShell
          mode="inline"
          header={
            <>
              <strong className="text-sm">Example changes</strong>
              <button
                type="button"
                className="no-drag rounded-md border border-border px-2 py-1 text-xs"
                onClick={click}
              >
                Review
              </button>
            </>
          }
        >
          <div className="bg-background p-5 text-sm">Example diff content stays solid</div>
        </DiffPanelShell>
      </div>,
      { router: false },
    );
    const header = screen.getByText("Example changes").element().parentElement!;
    const body = screen.getByText("Example diff content stays solid").element();
    const base = getComputedStyle(header).backgroundColor;
    const baseBody = getComputedStyle(body).backgroundColor;
    expect(header.classList.contains("drag-region")).toBe(true);
    root.dataset.uiStyle = "liquid-glass";
    expect(getComputedStyle(header).backgroundColor).not.toBe(base);
    expect(getComputedStyle(header).backdropFilter).toContain("blur");
    expect(getComputedStyle(body).backgroundColor).toBe(baseBody);
    root.dataset.reducedTransparency = "true";
    expect(getComputedStyle(header).backdropFilter).toBe("none");
    await screen.getByRole("button", { name: "Review" }).click();
    expect(click).toHaveBeenCalledTimes(1);
    root.dataset.uiStyle = "flat";
    expect(getComputedStyle(header).backgroundColor).toBe(base);
  } finally {
    if (style === null) root.removeAttribute("data-ui-style");
    else root.setAttribute("data-ui-style", style);
    if (reduced === null) root.removeAttribute("data-reduced-transparency");
    else root.setAttribute("data-reduced-transparency", reduced);
    root.classList.toggle("dark", isDark);
  }
});
