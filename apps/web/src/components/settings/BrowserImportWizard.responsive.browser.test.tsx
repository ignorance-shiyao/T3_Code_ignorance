import "~/index.css";

import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { render } from "../../../test/render";
import { BrowserImportWizard } from "./BrowserImportWizard";

const sourceName = "ReadOnlyMigrationProfile".repeat(5) + "North";
const targetPrefix = "项目归档与内部测试环境".repeat(4);
const targetName = targetPrefix + "乙";
const alternativeTarget = targetPrefix + "甲";
const fixtureSizes = [
  { width: 390, height: 844 },
  { width: 680, height: 680 },
  { width: 1390, height: 850 },
];

const onImport = vi.fn(async () => {
  throw new Error("Unexpected import in fixture");
});
const onClose = vi.fn();

async function renderFixture() {
  onImport.mockClear();
  onClose.mockClear();
  return render(
    <BrowserImportWizard
      source={{
        id: "helium",
        name: "Fixture browser",
        profiles: [
          { directory: "Default", name: "Read-only local" },
          { directory: "Synthetic Profile Two", name: sourceName },
        ],
      }}
      destinationEnvironmentName="Fixture environment"
      targetProfiles={[
        { id: "fixture-target-a", name: alternativeTarget },
        { id: "fixture-target-b", name: targetName },
      ]}
      canCreateProfile={false}
      onImport={onImport}
      onRefreshSource={async () => undefined}
      onOpenFullDiskAccessSettings={() => undefined}
      onClose={onClose}
    />,
    { locale: "en", router: false },
  );
}

describe("Browser import destination selection", () => {
  it.each(fixtureSizes)(
    "keeps both profile columns identifiable and operable at $width px",
    async ({ width, height }) => {
      const previous = { width: window.innerWidth, height: window.innerHeight };
      try {
        await page.viewport(width, height);
        await using _screen = await renderFixture();
        const dialog = page.getByRole("dialog");
        const targets = [
          dialog.getByRole("button", { name: new RegExp(alternativeTarget) }),
          dialog.getByRole("button", { name: new RegExp(targetName) }),
        ] as const;
        const source = dialog.getByRole("button", { name: new RegExp(sourceName) });

        await expect.element(dialog).toBeVisible();
        await expect.element(targets[0]).toHaveAttribute("aria-pressed", "true");
        const panel = dialog.element().querySelector<HTMLElement>('[data-slot="dialog-panel"]');
        const viewport = panel?.closest<HTMLElement>('[data-slot="scroll-area-viewport"]');
        expect(viewport, "real dialog scroll viewport").toBeTruthy();
        const bounds = viewport!.getBoundingClientRect();

        for (const locator of [source, ...targets]) {
          const button = locator.element() as HTMLElement;
          const buttonBounds = button.getBoundingClientRect();
          expect(buttonBounds.left, "profile button starts inside dialog").toBeGreaterThanOrEqual(
            bounds.left,
          );
          expect(buttonBounds.right, "profile button ends inside dialog").toBeLessThanOrEqual(
            bounds.right + 1,
          );
          const title = button.querySelector<HTMLElement>("span > span");
          expect(title, "profile title").toBeTruthy();
          const range = document.createRange();
          range.selectNodeContents(title!);
          const lastLine = Array.from(range.getClientRects()).at(-1);
          expect(lastLine, "visible last line of profile title").toBeTruthy();
          expect(
            lastLine!.right,
            "last profile characters distinguish the options without horizontal scroll",
          ).toBeLessThanOrEqual(title!.getBoundingClientRect().right + 1);
        }
        expect(viewport!.scrollLeft).toBe(0);
        expect(viewport!.scrollWidth).toBeLessThanOrEqual(viewport!.clientWidth + 1);

        await targets[1].click();
        await expect.element(targets[1]).toHaveAttribute("aria-pressed", "true");
        await expect.element(targets[0]).toHaveAttribute("aria-pressed", "false");
        await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
        await expect.element(targets[0]).toHaveFocus();
        await userEvent.keyboard(" ");
        await expect.element(targets[0]).toHaveAttribute("aria-pressed", "true");
        await dialog.getByRole("button", { name: "Cancel" }).click();
        expect(onClose).toHaveBeenCalledOnce();
        expect(onImport).not.toHaveBeenCalled();
      } finally {
        await page.viewport(previous.width, previous.height);
      }
    },
  );
});
