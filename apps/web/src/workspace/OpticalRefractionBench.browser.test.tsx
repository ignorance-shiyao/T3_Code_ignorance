import "~/index.css";

import { expect, it, vi } from "vite-plus/test";
import { act, render } from "../../test/render";
import { OpticalRefractionBench } from "./OpticalRefractionBench";
import { readUiStylePreferences, updateUiStylePreferences } from "./uiStyleStore";

vi.mock(import("./liquid-glass-ui/webGL2Support"), () => ({
  detectWebGL2Support: () => false,
}));

it("describes SVG refraction correctly on systems without WebGL2", async () => {
  const initial = readUiStylePreferences();
  try {
    await act(() =>
      updateUiStylePreferences({
        uiStyle: "liquid-glass",
        reducedMotion: false,
        reducedTransparency: false,
      }),
    );
    await using screen = await render(<OpticalRefractionBench />);
    const active = document.querySelector("[data-optical-engine-badge]");
    const lens = document.querySelector('[data-optical-bench-lens="webgl2"]');
    expect(active?.getAttribute("data-optical-engine-badge")).toBe("svg-optical");
    expect(lens?.textContent).toContain("SVG Optical Refraction Active");
    expect(lens?.textContent).not.toContain("Uniform blur, no edge bending");
    expect(lens?.querySelector("canvas")).toBeNull();
    await expect.element(screen.getByRole("slider", { name: "Shift backdrop" })).toBeVisible();
  } finally {
    await act(() => updateUiStylePreferences(initial));
  }
});
