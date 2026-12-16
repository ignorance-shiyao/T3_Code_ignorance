import "~/index.css";

import { useRef, useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { act, render } from "../../../test/render";
import { readUiStylePreferences, updateUiStylePreferences } from "../../workspace/uiStyleStore";
import { ComposerAttachButton, ComposerAttachInput } from "./ComposerAttachmentStrip";

function AttachmentFixture({
  folders,
  onNativeFileRequest,
  onFolder,
  onSubmit,
}: {
  folders: boolean;
  onNativeFileRequest: () => void;
  onFolder: () => void;
  onSubmit: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<File[]>([]);
  return (
    <form
      className="mx-auto grid max-w-md gap-2 p-4"
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <textarea aria-label="Message draft" defaultValue="A synthetic unsent draft" />
      <output aria-label="Selected attachment">{files.map((file) => file.name).join(", ")}</output>
      <ComposerAttachInput ref={input} onPickFiles={setFiles} />
      <div className="flex items-center justify-between">
        <ComposerAttachButton
          onOpenPicker={() => {
            // Keep the real file input available; do not try to open a native modal during QA.
            if (input.current?.isConnected) onNativeFileRequest();
          }}
          onPickFolder={folders ? onFolder : undefined}
        />
        <button type="submit">Send</button>
      </div>
    </form>
  );
}

async function selectSyntheticFile(input: HTMLInputElement) {
  const transfer = new DataTransfer();
  transfer.items.add(new File(["fixture"], "attached.txt", { type: "text/plain" }));
  input.files = transfer.files;
  await act(() => input.dispatchEvent(new Event("change", { bubbles: true })));
}

it.each([
  { foldersAtStart: false, uiStyle: "flat" },
  { foldersAtStart: true, uiStyle: "liquid-glass" },
] as const)(
  "keeps attachment focus when folder support changes ($foldersAtStart, $uiStyle)",
  async ({ foldersAtStart, uiStyle }) => {
    const previousUiStyle = readUiStylePreferences();
    const previousViewport = { width: innerWidth, height: innerHeight };
    const onNativeFileRequest = vi.fn();
    const onFolder = vi.fn();
    const onSubmit = vi.fn();
    const view = (folders: boolean) => (
      <AttachmentFixture {...{ folders, onNativeFileRequest, onFolder, onSubmit }} />
    );
    const name = (folders: boolean) => (folders ? "Attach files or a folder" : "Attach files");
    try {
      await page.viewport(390, 650);
      await act(() =>
        updateUiStylePreferences({ uiStyle, reducedTransparency: true, reducedMotion: true }),
      );
      await using screen = await render(view(foldersAtStart));
      const draft = screen.getByRole("textbox", { name: "Message draft" });
      const input = screen.container.querySelector<HTMLInputElement>('input[type="file"]')!;
      await selectSyntheticFile(input);
      await expect
        .element(screen.getByRole("status", { name: "Selected attachment" }))
        .toHaveTextContent("attached.txt");
      await draft.click();
      await userEvent.keyboard("{Tab}");
      const old = screen.getByRole("button", { name: name(foldersAtStart), exact: true });
      await expect.element(old).toHaveFocus();
      const previous = old.element();
      await screen.rerender(view(!foldersAtStart));
      const next = screen.getByRole("button", { name: name(!foldersAtStart), exact: true });
      expect(previous.isConnected).toBe(false);
      expect(
        document.activeElement === next.element(),
        `focus is on ${document.activeElement?.nodeName}`,
      ).toBe(true);
      expect(onNativeFileRequest).not.toHaveBeenCalled();
      expect(onFolder).not.toHaveBeenCalled();
      await userEvent.keyboard("{Enter}");
      if (!foldersAtStart) {
        await expect.element(page.getByRole("menuitem", { name: /Files/ })).toBeVisible();
        await expect.element(page.getByRole("menuitem", { name: /Folder/ })).toBeVisible();
        expect(onNativeFileRequest).not.toHaveBeenCalled();
        await userEvent.keyboard("{Escape}");
        await expect.element(next).toHaveFocus();
        await userEvent.keyboard("{Enter}");
        await page.getByRole("menuitem", { name: /Folder/ }).click();
        expect(onFolder).toHaveBeenCalledTimes(1);
        await expect.element(next).toHaveFocus();
        await userEvent.keyboard("{Enter}");
        const filesItem = page.getByRole("menuitem", { name: /Files/ });
        await expect.element(filesItem).toBeVisible();
        (filesItem.element() as HTMLElement).focus();
        await userEvent.keyboard("{Enter}");
        expect(onNativeFileRequest).toHaveBeenCalledTimes(1);
      } else {
        expect(onNativeFileRequest).toHaveBeenCalledTimes(1);
        expect(page.getByRole("menu").query()).toBeNull();
      }
      expect(onSubmit).not.toHaveBeenCalled();
      expect(screen.container.querySelector('input[type="file"]')).toBe(input);
      await expect.element(draft).toHaveValue("A synthetic unsent draft");
      await expect
        .element(screen.getByRole("status", { name: "Selected attachment" }))
        .toHaveTextContent("attached.txt");
    } finally {
      await act(() => updateUiStylePreferences(previousUiStyle));
      await page.viewport(previousViewport.width, previousViewport.height);
    }
  },
);

it("does not pull focus from the editor or reopen an unavailable folder menu", async () => {
  const props = {
    onNativeFileRequest: vi.fn(),
    onFolder: vi.fn(),
    onSubmit: vi.fn(),
  };
  await using screen = await render(<AttachmentFixture {...props} folders={false} />);
  const draft = screen.getByRole("textbox", { name: "Message draft" });
  await draft.click();
  await screen.rerender(<AttachmentFixture {...props} folders />);
  await expect.element(draft).toHaveFocus();
  const trigger = screen.getByRole("button", { name: "Attach files or a folder" });
  await trigger.click();
  await expect.element(page.getByRole("menuitem", { name: /Files/ })).toBeVisible();
  await userEvent.keyboard("{ArrowDown}");
  expect(document.activeElement?.closest('[role="menu"]')).not.toBeNull();
  await screen.rerender(<AttachmentFixture {...props} folders={false} />);
  const next = screen.getByRole("button", { name: "Attach files", exact: true });
  await expect.element(next).not.toHaveFocus();
  await expect.element(page.getByRole("menu")).not.toBeInTheDocument();
  expect(props.onNativeFileRequest).not.toHaveBeenCalled();
  expect(props.onFolder).not.toHaveBeenCalled();
  expect(props.onSubmit).not.toHaveBeenCalled();
});
