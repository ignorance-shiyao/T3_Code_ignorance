import { ChatAttachmentId, EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import { useAttachmentUploadStore } from "../../lib/attachmentUploadQueue";
import type { ComposerFileAttachment, ComposerImageAttachment } from "../../composerDraftStore";
import { ComposerAttachmentMediaRow } from "./ComposerAttachmentStrip";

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

it.each(["image", "video"] as const)(
  "keeps keyboard focus in the %s attachment after starting a retry",
  async (kind) => {
    const environmentId = EnvironmentId.make("media-retry-fixture");
    const mediaId = ChatAttachmentId.make(`media-retry-${kind}`);
    const name = kind === "image" ? "diagram.svg" : "walkthrough.mp4";
    const image: ComposerImageAttachment = {
      type: "image",
      id: mediaId,
      name,
      mimeType: "image/svg+xml",
      sizeBytes: 64,
      file: new File(['<svg xmlns="http://www.w3.org/2000/svg"/>'], name, {
        type: "image/svg+xml",
      }),
      previewUrl: "data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22/%3E",
    };
    const video: ComposerFileAttachment = {
      type: "file",
      id: mediaId,
      name,
      mimeType: "video/mp4",
      sizeBytes: 64,
      file: null,
      uploadedAttachmentId: mediaId,
    };
    useAttachmentUploadStore.setState({
      uploadsByImageId: {
        [mediaId]: { status: "failed", environmentId, reason: "Synthetic retry" },
      },
    });
    using _uploads = {
      [Symbol.dispose]: () => useAttachmentUploadStore.setState({ uploadsByImageId: {} }),
    };
    const remove = vi.fn();
    const preview = vi.fn();
    const open = vi.fn();
    await using screen = await render(
      <ComposerAttachmentMediaRow
        images={kind === "image" ? [image] : []}
        expandedImages={kind === "image" ? [image] : []}
        preparingImages={[]}
        videos={kind === "video" ? [video] : []}
        pendingSnapShotAnimations={[]}
        pendingSnapShotIds={[]}
        uncommittedSnapShotIds={[]}
        nonPersistedImageIds={[]}
        snapShotAnimations={false}
        supportsAttachmentUploads
        maxFileAttachmentBytes={1_000_000}
        environmentId={environmentId}
        attachmentDraftTarget={{ environmentId, threadId: ThreadId.make("fixture") }}
        canOperateThread
        onCopySnapshot={async () => {}}
        onSaveImageEdit={async () => null}
        onExpandImage={preview}
        onFileOpen={open}
        onRemoveImage={remove}
        onRemoveFile={remove}
      />,
    );
    const retry = screen.getByRole("button", { name: `Retry upload for ${name}` });
    await expect.element(retry).toBeVisible();
    (retry.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(retry).not.toBeInTheDocument();
    expect(document.activeElement).toBe(
      screen.container.querySelector("[data-media-upload-state]"),
    );
    const status = screen.container.querySelector("[data-media-upload-state]");
    await expect.poll(() => status?.textContent).toContain("0%");
    useAttachmentUploadStore.setState({ uploadsByImageId: {} });
    await expect.poll(() => status?.textContent).not.toContain("0%");
    expect(document.activeElement).toBe(
      screen.container.querySelector("[data-media-upload-state]"),
    );
    await userEvent.keyboard("{Enter}");
    expect(remove).not.toHaveBeenCalled();
    expect(preview).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
    await userEvent.tab();
    await expect.element(screen.getByRole("button", { name: `Remove ${name}` })).toHaveFocus();
  },
);
