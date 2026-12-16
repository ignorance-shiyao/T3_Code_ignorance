import { ChatAttachmentId, EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { act, render } from "../../../test/render";
import { useRef, useState } from "react";
import { readUiStylePreferences, updateUiStylePreferences } from "~/workspace/uiStyleStore";
import { useAttachmentUploadStore } from "../../lib/attachmentUploadQueue";
import type { ComposerFileAttachment } from "../../composerDraftStore";
import { ComposerAttachmentFileList } from "./ComposerAttachmentStrip";

vi.mock(import("../../lib/attachmentUploadQueue"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    retryAttachmentUpload(input: Parameters<typeof actual.retryAttachmentUpload>[0]) {
      actual.useAttachmentUploadStore.setState({
        uploadsByImageId: {
          [input.image.id]: {
            status: "uploading",
            environmentId: input.environmentId,
            progress: 0,
          },
        },
      });
    },
  };
});

it("keeps keyboard focus in the attachment row after starting a retry", async () => {
  const environmentId = EnvironmentId.make("file-retry-fixture");
  const file: ComposerFileAttachment = {
    type: "file",
    id: ChatAttachmentId.make("file-retry"),
    name: "sample.txt",
    mimeType: "text/plain",
    sizeBytes: 4,
    file: new File(["test"], "sample.txt", { type: "text/plain" }),
  };
  useAttachmentUploadStore.setState({
    uploadsByImageId: {
      [file.id]: { status: "failed", environmentId, reason: "Synthetic retry" },
    },
  });
  using _uploads = {
    [Symbol.dispose]: () => useAttachmentUploadStore.setState({ uploadsByImageId: {} }),
  };
  const remove = vi.fn();
  await using screen = await render(
    <ComposerAttachmentFileList
      files={[file]}
      resolvedTheme="light"
      supportsAttachmentUploads
      maxFileAttachmentBytes={1_000_000}
      fileStagingLimit={1_000_000}
      environmentId={environmentId}
      attachmentDraftTarget={{ environmentId, threadId: ThreadId.make("fixture") }}
      canOperateThread
      onPreviewFile={() => {}}
      onRemoveFile={remove}
    />,
  );
  const retry = screen.getByRole("button", { name: "Retry upload for sample.txt" });
  await expect.element(retry).toBeVisible();
  (retry.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(retry).not.toBeInTheDocument();
  expect(document.activeElement).toBe(screen.container.querySelector("[data-file-upload-state]"));
  await userEvent.keyboard("{Enter}");
  expect(remove).not.toHaveBeenCalled();
  await userEvent.tab();
  await expect.element(screen.getByRole("button", { name: "Remove sample.txt" })).toHaveFocus();
});

interface FileRemoveCase {
  readonly names: readonly string[];
  readonly target: string;
  readonly landing: string | null;
  readonly style: "flat" | "liquid-glass";
  readonly input: "keyboard" | "pointer";
}

const removalCases = [
  {
    names: ["alpha.txt", "bravo.txt", "charlie.txt"],
    target: "bravo.txt",
    landing: "charlie.txt",
    style: "flat",
    input: "keyboard",
  },
  {
    names: ["alpha.txt", "bravo.txt", "charlie.txt"],
    target: "bravo.txt",
    landing: "charlie.txt",
    style: "liquid-glass",
    input: "keyboard",
  },
  {
    names: ["alpha.txt", "bravo.txt"],
    target: "bravo.txt",
    landing: "alpha.txt",
    style: "flat",
    input: "keyboard",
  },
  { names: ["alpha.txt"], target: "alpha.txt", landing: null, style: "flat", input: "keyboard" },
  {
    names: ["alpha.txt", "bravo.txt", "charlie.txt"],
    target: "bravo.txt",
    landing: null,
    style: "flat",
    input: "pointer",
  },
] as const satisfies readonly FileRemoveCase[];

const fixtureAttachmentId = (name: string) =>
  ChatAttachmentId.make(`focus-${name.replace(".txt", "")}`);

async function renderRemovalFixture(parameters: FileRemoveCase, reject = false) {
  const environmentId = EnvironmentId.make("file-removal-fixture");
  const files: ComposerFileAttachment[] = parameters.names.map((name) => ({
    type: "file",
    id: fixtureAttachmentId(name),
    name,
    mimeType: "text/plain",
    sizeBytes: 4,
    file: new File(["test"], name, { type: "text/plain" }),
  }));
  const remove = vi.fn();
  const preview = vi.fn();
  const submit = vi.fn();
  function Fixture() {
    const [items, setItems] = useState(files);
    const surface = useRef<HTMLDivElement>(null);
    return (
      <form
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <div
          ref={surface}
          data-removal-capture=""
          tabIndex={-1}
          className="bg-background text-foreground rounded-md focus-visible:outline-2 focus-visible:outline-ring"
          style={{ width: 420, height: 300, padding: 18 }}
        >
          <button type="button">Attachment controls</button>
          {items.length > 0 ? (
            <ComposerAttachmentFileList
              files={items}
              resolvedTheme={parameters.style === "flat" ? "light" : "dark"}
              supportsAttachmentUploads={false}
              maxFileAttachmentBytes={null}
              fileStagingLimit={1_000_000}
              environmentId={environmentId}
              attachmentDraftTarget={{ environmentId, threadId: ThreadId.make("fixture") }}
              canOperateThread
              onPreviewFile={preview}
              onFocusAfterLastFileRemoved={() => surface.current?.focus({ preventScroll: true })}
              onRemoveFile={(id) => {
                remove(id);
                if (reject) return false;
                setItems((current) => current.filter((item) => item.id !== id));
                return true;
              }}
            />
          ) : null}
          <textarea aria-label="Draft" defaultValue="Synthetic draft must not send" />
          <button type="submit">Send fixture</button>
        </div>
      </form>
    );
  }
  const screen = await render(<Fixture />, { locale: "en" });
  return { screen, remove, preview, submit };
}

it.each(removalCases)(
  "handles file removal focus equally ($style, $target, $input, next $landing)",
  async (parameters) => {
    const previous = readUiStylePreferences();
    using _preferences = { [Symbol.dispose]: () => updateUiStylePreferences(previous) };
    await act(() =>
      updateUiStylePreferences({
        uiStyle: parameters.style,
        reducedMotion: true,
        reducedTransparency: false,
      }),
    );
    const fixture = await renderRemovalFixture(parameters);
    await using screen = fixture.screen;
    const toolbar = screen.getByRole("button", { name: "Attachment controls" });
    const removeButton = screen.getByRole("button", {
      name: `Remove ${parameters.target}`,
      exact: true,
    });
    (toolbar.element() as HTMLButtonElement).focus();

    if (parameters.input === "pointer") {
      await removeButton.click();
    } else {
      const steps = parameters.names.findIndex((name) => name === parameters.target) * 2 + 2;
      for (let step = 0; step < steps; step++) await userEvent.tab();
      await expect.element(removeButton).toHaveFocus();
      await userEvent.keyboard("{Enter}");
    }

    await expect.element(removeButton).not.toBeInTheDocument();
    expect(fixture.remove).toHaveBeenCalledExactlyOnceWith(fixtureAttachmentId(parameters.target));
    const state =
      parameters.landing === null
        ? screen.container.querySelector("[data-removal-capture]")
        : screen
            .getByRole("button", { name: parameters.landing, exact: true })
            .element()
            .parentElement?.querySelector("[data-file-upload-state]");
    expect(state).toBeInstanceOf(HTMLElement);
    if (parameters.input === "pointer") {
      expect(document.activeElement).not.toBe(state);
      expect(document.activeElement?.matches("[data-file-upload-state]")).toBe(false);
    } else {
      expect(
        document.activeElement,
        "keyboard removal leaves focus on the requested safe landing",
      ).toBe(state);
      await userEvent.keyboard("{Enter}");
      expect(fixture.remove).toHaveBeenCalledExactlyOnceWith(
        fixtureAttachmentId(parameters.target),
      );
      expect(fixture.preview).not.toHaveBeenCalled();
      expect(fixture.submit).not.toHaveBeenCalled();
      if (parameters.landing !== null) {
        await userEvent.tab();
        await expect
          .element(
            screen.getByRole("button", { name: `Remove ${parameters.landing}`, exact: true }),
          )
          .toHaveFocus();
      }
    }
  },
);

it("keeps the original Remove focused when the composer rejects deletion", async () => {
  const fixture = await renderRemovalFixture(removalCases[0], true);
  await using screen = fixture.screen;
  const remove = screen.getByRole("button", { name: "Remove bravo.txt", exact: true });
  (remove.element() as HTMLButtonElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(remove).toHaveFocus();
  expect(fixture.remove).toHaveBeenCalledExactlyOnceWith(fixtureAttachmentId("bravo.txt"));
  expect(fixture.preview).not.toHaveBeenCalled();
  expect(fixture.submit).not.toHaveBeenCalled();
});
