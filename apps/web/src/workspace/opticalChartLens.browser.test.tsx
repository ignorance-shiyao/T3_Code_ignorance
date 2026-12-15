import { useRef } from "react";
import { expect, it, vi } from "vite-plus/test";
import { act, render } from "../../test/render";
import { OpticalChartLens } from "./useOpticalGlass";

vi.mock("./uiStyleStore", () => ({
  useUiStyle: () => ({ uiStyle: "liquid-glass" }),
  useReducedMotion: () => true,
  useReducedTransparency: () => false,
}));

function Fixture() {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div ref={ref} style={{ position: "relative", width: 320, height: 200 }}>
      <OpticalChartLens active containerRef={ref} />
    </div>
  );
}

function exercise(lens: HTMLDivElement) {
  lens.style.position = "absolute";
  lens.style.width = "184px";
  let owner: number | undefined;
  const set = vi.spyOn(lens, "setPointerCapture").mockImplementation((id) => {
    owner = id;
  });
  const has = vi.spyOn(lens, "hasPointerCapture").mockImplementation((id) => owner === id);
  const release = vi.spyOn(lens, "releasePointerCapture").mockImplementation(() => {
    owner = undefined;
  });
  return {
    get owner() {
      return owner;
    },
    pointer(type: string, x: number, id = 11) {
      lens.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          pointerId: id,
          pointerType: "mouse",
          button: 0,
          buttons: 1,
          clientX: x,
          clientY: 100,
        }),
      );
    },
    [Symbol.dispose]() {
      release.mockRestore();
      has.mockRestore();
      set.mockRestore();
    },
  };
}

it("ignores a different pointer even when the lens has room to move in both directions", async () => {
  await using screen = await render(<Fixture />, { router: false });
  const lens = screen.getByText("Optical lens").element().closest<HTMLDivElement>("div")!;
  using drag = exercise(lens);
  const left = lens.getBoundingClientRect().left;
  await act(() => {
    drag.pointer("pointerdown", left + 20);
    drag.pointer("pointermove", left - 65);
  });
  expect(lens.style.left).toBe("95px");
  await act(() => {
    drag.pointer("pointermove", left - 113, 12);
  });
  expect(lens.style.left).toBe("95px"); // Old handler moves to 47 px, within the 136 px bound.
  await act(() => {
    drag.pointer("pointermove", left - 43);
  });
  expect(lens.style.left).toBe("117px"); // The owning pointer still works.
  await act(() => {
    drag.pointer("pointerup", left - 43);
  });
});

it("releases capture when the document hides and freezes the last valid position", async () => {
  const original = Object.getOwnPropertyDescriptor(document, "visibilityState");
  let visibility: DocumentVisibilityState = "visible";
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
  try {
    await using screen = await render(<Fixture />, { router: false });
    const lens = screen.getByText("Optical lens").element().closest<HTMLDivElement>("div")!;
    using drag = exercise(lens);
    const left = lens.getBoundingClientRect().left;
    await act(() => {
      drag.pointer("pointerdown", left + 20);
      drag.pointer("pointermove", left - 65);
    });
    expect(lens.style.left).toBe("95px");
    expect(drag.owner).toBe(11);
    await act(() => {
      visibility = "hidden";
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(drag.owner).toBeUndefined();
    await act(() => {
      visibility = "visible";
      document.dispatchEvent(new Event("visibilitychange"));
      drag.pointer("pointermove", left - 113);
    });
    expect(lens.style.left).toBe("95px");
  } finally {
    if (original) Object.defineProperty(document, "visibilityState", original);
    else Reflect.deleteProperty(document, "visibilityState");
  }
});
