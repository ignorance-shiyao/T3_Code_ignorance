import { expect, it } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import VirtualTablePreview from "./VirtualTablePreview";
import { PREVIEW_PAGE_ROWS } from "./largeTextProtocol";

const rows = Array.from({ length: 80 }, (_, row) =>
  Array.from({ length: 18 }, (_, column) => `R${row + 1} C${column + 1}`),
);

const getRows = (index: number) =>
  rows.slice(index * PREVIEW_PAGE_ROWS, (index + 1) * PREVIEW_PAGE_ROWS);

const fixtures = [
  { width: 390, dark: false },
  { width: 880, dark: true },
];

function alphaOf(color: string) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("2d")!;
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  return context.getImageData(0, 0, 1, 1).data[3];
}

it.each(fixtures)("keeps the table header solid and aligned at $width px", async ({ width, dark }) => {
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  const attrs = ["data-ui-style", "data-reduced-transparency"] as const;
  const previous = attrs.map((name) => root.getAttribute(name));
  try {
    await page.viewport(width, 560);
    root.classList.toggle("dark", dark);
    await using screen = await render(
      <div className="flex h-[350px] flex-col bg-background text-foreground">
        <VirtualTablePreview
          name="Fixture data"
          count={rows.length}
          columns={rows[0]!.length}
          getRows={getRows}
        />
      </div>,
      { router: false },
    );
    const table = screen.getByRole("table", { name: "Fixture data" });
    const column = table.getByRole("columnheader", { name: "C", exact: true });
    await expect.element(column).toBeVisible();
    await expect.element(table.getByText("R1 C3", { exact: true })).toBeVisible();
    const element = table.element();
    const header = column.element().closest<HTMLElement>('[role="row"]')!;
    const xScroll = element.parentElement!;
    const yScroll = element.querySelector<HTMLElement>("[aria-keyshortcuts]")!;
    expect(xScroll.scrollWidth).toBeGreaterThan(xScroll.clientWidth);
    expect(yScroll.scrollHeight).toBeGreaterThan(yScroll.clientHeight);

    for (const [style, reduced] of [
      ["flat", false],
      ["liquid-glass", false],
      ["liquid-glass", true],
      ["flat", true],
    ] as const) {
      root.setAttribute("data-ui-style", style);
      if (reduced) root.setAttribute("data-reduced-transparency", "true");
      else root.removeAttribute("data-reduced-transparency");
      expect(getComputedStyle(header).backdropFilter, style).toBe("none");
      expect(alphaOf(getComputedStyle(header).backgroundColor), style).toBe(255);
    }

    const initialTop = header.getBoundingClientRect().top;
    const initialColumnLeft = column.element().getBoundingClientRect().left;
    const initialRow = element.querySelector("[data-preview-row]")?.getAttribute("data-preview-row");
    xScroll.scrollTo({ left: 224, behavior: "auto" });
    yScroll.scrollTo({ top: 1120, behavior: "auto" });
    await expect.poll(() => xScroll.scrollLeft).toBe(224);
    await expect.poll(() => yScroll.scrollTop).toBeGreaterThan(1000);
    await expect.poll(
      () => element.querySelector("[data-preview-row]")?.getAttribute("data-preview-row"),
    ).not.toBe(initialRow);
    expect(header.getBoundingClientRect().top).toBeCloseTo(initialTop, 1);
    const columnRect = column.element().getBoundingClientRect();
    expect(columnRect.left).toBeCloseTo(initialColumnLeft - 224, 0);
    const cell = element.querySelector('[data-preview-row] [role="cell"][aria-colindex="3"]');
    expect(cell).not.toBeNull();
    expect(cell!.getBoundingClientRect().left).toBeCloseTo(columnRect.left, 1);
    expect(cell!.getBoundingClientRect().width).toBeCloseTo(columnRect.width, 1);
  } finally {
    root.classList.toggle("dark", wasDark);
    attrs.forEach((name, index) => {
      const value = previous[index];
      if (value == null) root.removeAttribute(name);
      else root.setAttribute(name, value);
    });
  }
}, 20000);
