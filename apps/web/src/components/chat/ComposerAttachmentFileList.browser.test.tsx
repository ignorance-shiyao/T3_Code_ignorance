import { ChatAttachmentId, EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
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
