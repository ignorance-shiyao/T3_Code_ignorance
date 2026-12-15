import { describe, expect, it } from "@effect/vitest";
import { makeWorkspaceFileDropHandlers, splitTransferredFiles } from "./workspaceFileDrop";

describe("splitTransferredFiles", () => {
  it("separates copied folders from files before attachment validation", () => {
    const folder = new File([], "photos.png");
    const emptyFile = new File([], "empty.txt");
    const image = new File(["image"], "photo.png", { type: "image/png" });

    expect(
      splitTransferredFiles({
        files: [folder, emptyFile, image],
        items: [
          {
            kind: "string",
            getAsFile: () => null,
            webkitGetAsEntry: () => null,
          },
          {
            kind: "file",
            getAsFile: () => folder,
            webkitGetAsEntry: () => ({ isDirectory: true }),
          },
          {
            kind: "file",
            getAsFile: () => emptyFile,
            webkitGetAsEntry: () => ({ isDirectory: false }),
          },
          {
            kind: "file",
            getAsFile: () => image,
            webkitGetAsEntry: () => null,
          },
        ],
      }),
    ).toEqual({ files: [emptyFile, image], folders: [folder], unreadyImages: 0 });
  });
});

describe("transfer adapters", () => {
  const file = new File(["example"], "report.txt");

  it("uses FileList when a drop supplies only text items", () => {
    const received: File[] = [];
    const handlers = makeWorkspaceFileDropHandlers({
      setDragActive() {},
      addFiles(files) {
        received.push(...files);
      },
      addFolders() {
        throw new Error("unexpected folder");
      },
    });
    handlers.onDrop({
      dataTransfer: {
        types: ["Files", "text/plain"],
        files: [file],
        items: [{ kind: "string", getAsFile: () => null }],
        dropEffect: "none",
      },
      relatedTarget: null,
      currentTarget: { contains: () => false },
      preventDefault() {},
    });
    expect(received).toEqual([file]);
  });

  it("accepts files without the vendor-specific entry method", () => {
    expect(
      splitTransferredFiles({
        files: [file],
        items: [{ kind: "file", getAsFile: () => file }],
      }),
    ).toEqual({ files: [file], folders: [], unreadyImages: 0 });
  });

  it("does not fall back to FileList when an image item is not ready", () => {
    expect(
      splitTransferredFiles({
        files: [file],
        items: [{ kind: "file", type: "image/png", getAsFile: () => null }],
      }),
    ).toEqual({ files: [], folders: [], unreadyImages: 1 });
  });
});
