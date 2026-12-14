import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { useSnapShotShortcutRecorder } from "./useSnapShotShortcutRecorder";

const { suppress } = vi.hoisted(() => ({ suppress: vi.fn<(enabled: boolean) => Promise<void>>() }));
vi.mock(import("../../lib/desktopSnapShot"), () => {
  const bridge = { setSnapShotShortcutSuppressed: suppress };
  return { getDesktopSnapShotBridge: (() => bridge) as never };
});

it("lets a second activation cancel shortcut recording without a physical keyboard", async () => {
  suppress.mockReset();
  suppress.mockResolvedValue(undefined);
  const onRecord = vi.fn(),
    onError = vi.fn();
  function Example() {
    return useSnapShotShortcutRecorder({
      shortcut: { kind: "both-shift-keys" },
      onRecord,
      onError,
    }).input;
  }
  await using screen = await render(<Example />);
  const recorder = screen.getByRole("button", { name: /Record snapshot shortcut/ });
  await recorder.click();
  await expect.element(recorder).toHaveAttribute("aria-pressed", "true");
  expect(suppress).toHaveBeenLastCalledWith(true);
  await recorder.click();
  await expect.element(recorder, { timeout: 1500 }).toHaveAttribute("aria-pressed", "false");
  await expect.element(recorder).toHaveFocus();
  expect(suppress).toHaveBeenLastCalledWith(false);
  await recorder.click();
  await expect.element(recorder).toHaveAttribute("aria-pressed", "true");
  await userEvent.keyboard("{Escape}");
  await expect.element(recorder).toHaveAttribute("aria-pressed", "false");
  expect(suppress).toHaveBeenLastCalledWith(false);
  expect(onRecord).not.toHaveBeenCalled();
  expect(onError).not.toHaveBeenCalled();
});
