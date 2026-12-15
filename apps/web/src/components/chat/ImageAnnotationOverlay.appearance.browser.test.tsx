import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import { ImageAnnotationOverlay } from "./ImageAnnotationOverlay";
import { ZoomableImageNaturalSize } from "./ZoomableImage";

const size = { width: 480, height: 240 };

function makeCanvas(width: number, height: number) {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Expected a Canvas 2D context");
  return context;
}

async function makeOfflinePng() {
  const context = makeCanvas(size.width, size.height);
  context.fillStyle = "#536479";
  context.fillRect(0, 0, size.width, size.height);
  const blob = await new Promise<Blob>((resolve, reject) => {
    context.canvas.toBlob((result) => {
      if (!result) reject(new Error("Synthetic PNG encoding failed"));
      else resolve(result);
    }, "image/png");
  });
  return new File([blob], "sample-attachment.png", { type: "image/png" });
}

function readSurface(element: HTMLElement) {
  const style = getComputedStyle(element);
  const context = makeCanvas(1, 1);
  context.fillStyle = style.backgroundColor;
  context.fillRect(0, 0, 1, 1);
  return { blur: style.backdropFilter, alpha: context.getImageData(0, 0, 1, 1).data[3] };
}

it.each([false, true])("keeps image annotation tools usable across appearances (dark=%s)", async (dark) => {
  const root = document.documentElement;
  const styles = ["data-ui-style", "data-reduced-transparency"] as const;
  const previous = styles.map((attribute) => root.getAttribute(attribute));
  const wasDark = root.classList.contains("dark");
  const file = await makeOfflinePng();
  const src = URL.createObjectURL(file);
  const save = vi.fn(async () => null);
  const solid = { blur: "none", alpha: 255 };
  try {
    // This checks the app preference independently of the OS media query.
    expect(window.matchMedia("(prefers-reduced-transparency: reduce)").matches).toBe(false);
    root.classList.toggle("dark", dark);
    root.setAttribute("data-ui-style", "flat");
    root.removeAttribute("data-reduced-transparency");
    await using _screen = await render(
      <div className="relative mx-auto mt-24 w-full max-w-[480px]">
        <img alt="Synthetic attachment" width={size.width} height={size.height} src={src} />
        <ZoomableImageNaturalSize value={size}>
          <ImageAnnotationOverlay
            target={{ file, name: file.name, mimeType: file.type, save }}
            onStatusChange={() => {}}
            onSaved={() => {}}
            onExit={() => {}}
          />
        </ZoomableImageNaturalSize>
      </div>,
      { router: false },
    );
    const image = page.getByRole("img", { name: "Synthetic attachment", exact: true }).element() as HTMLImageElement;
    await image.decode();
    expect(image.naturalWidth).toBe(size.width);

    const tool = page.getByRole("button", { name: "Draw an arrow (A)", exact: true });
    await tool.click();
    await expect.element(tool).toHaveAttribute("aria-pressed", "true");
    const toolbar = tool.element().closest("[data-slot=toggle-group]")?.parentElement?.parentElement;
    const done = page.getByRole("button", { name: "Done", exact: true });
    expect(toolbar?.contains(done.element())).toBe(true);
    expect(readSurface(toolbar!)).toEqual(solid);

    root.setAttribute("data-ui-style", "liquid-glass");
    const glass = readSurface(toolbar!);
    expect(glass.blur).toMatch(/^blur\(/);
    expect(glass.alpha).toBeGreaterThanOrEqual(235);
    expect(glass.alpha).toBeLessThan(255);
    const glassBounds = toolbar!.getBoundingClientRect().toJSON();

    root.setAttribute("data-reduced-transparency", "true");
    expect(readSurface(toolbar!)).toEqual(solid);
    expect(toolbar!.getBoundingClientRect().toJSON()).toEqual(glassBounds);
    root.setAttribute("data-ui-style", "flat");
    expect(readSurface(toolbar!)).toEqual(solid);
    expect(toolbar?.contains(done.element())).toBe(true);
    await expect.element(tool).toHaveAttribute("aria-pressed", "true");
    expect(save).not.toHaveBeenCalled();
  } finally {
    URL.revokeObjectURL(src);
    root.classList.toggle("dark", wasDark);
    styles.forEach((attribute, index) => {
      const value = previous[index];
      if (value == null) root.removeAttribute(attribute);
      else root.setAttribute(attribute, value);
    });
  }
}, 20000);
