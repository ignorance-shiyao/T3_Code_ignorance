import { DEFAULT_UNIFIED_SETTINGS } from "@t3tools/contracts/settings";
import { describe, expect, it, vi } from "vite-plus/test";
import "~/index.css";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { AppearanceSettingsPanel } from "./AppearanceSettingsPanel";

vi.mock(import("./useScopedSettings"), async (original) => ({
  ...(await original()),
  useScopedSettings: (() => DEFAULT_UNIFIED_SETTINGS) as never,
  useUpdateScopedSettings: () => () => {},
}));
vi.mock(import("./SettingsFontPreviews"), () => ({
  CodeFontPreview: () => <div />,
  PromptFontPreview: () => <div />,
  TerminalFontPreview: () => <div />,
}));

describe("appearance keyboard navigation", () => {
  it("selects both segmented radio groups with arrows and keeps a single tab stop", async () => {
    await using screen = await render(<AppearanceSettingsPanel />);
    const styles = screen.getByRole("radiogroup", { name: "UI style", exact: true });
    const flat = styles.getByRole("radio", { name: "T3 Flat" });
    const glass = styles.getByRole("radio", { name: "Liquid Glass" });
    await flat.click();
    await userEvent.keyboard("{ArrowRight}");
    await expect.element(glass).toHaveAttribute("aria-checked", "true");
    await expect.element(glass).toHaveFocus();
    await expect.element(flat).toHaveAttribute("tabindex", "-1");
    await userEvent.keyboard("{ArrowLeft}");
    await expect.element(flat).toHaveFocus();
    await expect.element(flat).toHaveAttribute("aria-checked", "true");
    const bubbles = screen.getByRole("radiogroup", {
      name: "Conversation bubble style",
      exact: true,
    });
    const standard = bubbles.getByRole("radio", { name: "Default" });
    const alternate = bubbles.getByRole("radio", { name: "iMessage" });
    await standard.click();
    await userEvent.keyboard("{ArrowRight}");
    await expect.element(alternate).toHaveFocus();
    await expect.element(alternate).toHaveAttribute("aria-checked", "true");
    await expect.element(standard).toHaveAttribute("tabindex", "-1");
    await userEvent.keyboard("{ArrowLeft}");
    await expect.element(standard).toHaveFocus();
    await expect.element(standard).toHaveAttribute("aria-checked", "true");
  });
});
