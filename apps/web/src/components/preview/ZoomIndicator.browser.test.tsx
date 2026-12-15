import { expect, it } from "vite-plus/test";
import { render } from "../../../test/render";
import { ZoomIndicator } from "./ZoomIndicator";

it("still hides the zoom notice when a sub-threshold zoom update follows", async () => {
  await using screen = await render(<ZoomIndicator zoomFactor={1} />);
  await screen.rerender(<ZoomIndicator zoomFactor={1.1} />);
  const percent = screen.getByText("110%", { exact: true });
  await expect.element(percent).toHaveAttribute("aria-hidden", "false");
  await screen.rerender(<ZoomIndicator zoomFactor={1.1002} />);
  await expect.poll(() => percent.element().getAttribute("aria-hidden"), { timeout: 2500 })
    .toBe("true");
});
