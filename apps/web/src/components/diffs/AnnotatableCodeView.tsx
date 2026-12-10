import type {
  AnnotationSide,
  CodeViewDiffItem,
  CodeViewItem,
  DiffLineAnnotation,
  FileDiffMetadata,
  SelectedLineRange,
} from "@pierre/diffs";
import type { CodeViewHandle, CodeViewProps } from "@pierre/diffs/react";
import type { EnvironmentId, ProjectId, ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode, type Ref } from "react";

import { type DraftId, useComposerDraftStore } from "~/composerDraftStore";
import { fnv1a32, resolveFileDiffPath, resolveFileDiffPreviousPath } from "~/lib/diffRendering";
import {
  buildDiffReviewComment,
  relocateDiffReviewComment,
  restoreDiffReviewCommentRange,
  type ReviewCommentContext,
} from "~/reviewCommentContext";

import { nextFileCommentId } from "../files/fileCommentAnnotations";
import { DiffCommentAnnotation } from "./DiffCommentAnnotation";
import { StyledDiffCodeView, type StyledDiffCodeViewOptions } from "./StyledDiffCodeView";

interface DiffCommentAnnotationEntry {
  id: string;
  kind: "draft" | "comment";
  range: SelectedLineRange;
  rangeLabel: string;
  text: string;
}

interface DiffCommentAnnotationGroup {
  entries: DiffCommentAnnotationEntry[];
  imagePath?: string;
}

type DiffCommentLineAnnotation = DiffLineAnnotation<DiffCommentAnnotationGroup>;
export type AnnotatableCodeViewHandle = CodeViewHandle<DiffCommentAnnotationGroup, undefined>;
const EMPTY_REVIEW_COMMENTS: ReadonlyArray<ReviewCommentContext> = [];

function annotationSide(range: SelectedLineRange): AnnotationSide {
  return (range.endSide ?? range.side) === "deletions" ? "deletions" : "additions";
}

function draftAnnotation(comment: ReviewCommentContext): DiffCommentLineAnnotation | null {
  const range = comment.selection;
  if (!range) return null;
  return {
    side: annotationSide(range),
    lineNumber: range.end,
    metadata: {
      entries: [{ id: comment.id, kind: "draft", range, rangeLabel: comment.rangeLabel, text: "" }],
    },
  };
}

function appendAnnotationEntry(
  annotations: ReadonlyArray<DiffCommentLineAnnotation>,
  range: SelectedLineRange,
  entry: DiffCommentAnnotationEntry,
): DiffCommentLineAnnotation[] {
  const side = annotationSide(range);
  const annotationIndex = annotations.findIndex(
    (annotation) => annotation.side === side && annotation.lineNumber === range.end,
  );
  if (annotationIndex < 0) {
    return [
      ...annotations,
      {
        side,
        lineNumber: range.end,
        metadata: { entries: [entry] },
      },
    ];
  }
  return annotations.map((annotation, index) =>
    index === annotationIndex
      ? {
          ...annotation,
          metadata: { entries: [...annotation.metadata.entries, entry] },
        }
      : annotation,
  );
}

interface AnnotatableCodeViewProps {
  environmentId?: EnvironmentId | undefined;
  projectId?: ProjectId | null | undefined;
  codeViewKey: string;
  files: ReadonlyArray<{
    fileDiff: FileDiffMetadata;
    filePath: string;
    fileKey: string;
    fileVersion: number;
    collapsed: boolean;
  }>;
  pendingFiles: ReadonlyArray<FileDiffMetadata>;
  sectionId: string;
  sectionTitle: string;
  composerDraftTarget: ScopedThreadRef | DraftId;
  options: StyledDiffCodeViewOptions<DiffCommentAnnotationGroup>;
  viewerRef?: Ref<AnnotatableCodeViewHandle>;
  onScroll?: CodeViewProps<DiffCommentAnnotationGroup, undefined>["onScroll"];
  className?: string;
  renderCodeViewFooter?: () => ReactNode;
  unsafeCSSExtra?: string;
  renderHeaderMetadata?: (fileDiff: FileDiffMetadata) => ReactNode;
  renderHeaderFilenameSuffix: (fileDiff: FileDiffMetadata) => ReactNode;
  renderHeaderPrefix: (
    fileDiff: FileDiffMetadata,
    fileKey: string,
    collapsed: boolean,
  ) => ReactNode;
  onFileCollapsedChange: (fileKey: string, collapsed: boolean) => void;
  /** Git sends no patch for an image, so its row can show the file at this path instead. */
  imagePreviewPath?: (fileDiff: FileDiffMetadata) => string | null;
  renderImagePreview?: (path: string) => ReactNode;
}

interface DiffSelectionContext {
  item: CodeViewItem<DiffCommentAnnotationGroup>;
}

function assignViewerRef(
  ref: Ref<AnnotatableCodeViewHandle> | undefined,
  handle: AnnotatableCodeViewHandle | null,
) {
  if (typeof ref === "function") return ref(handle);
  if (ref) ref.current = handle;
}

type DiffLineSelection = { id: string; range: SelectedLineRange };

function moveDiffLine(
  items: readonly CodeViewDiffItem<DiffCommentAnnotationGroup>[],
  selection: DiffLineSelection | null,
  direction: -1 | 1,
): DiffLineSelection | null {
  const runs = items.flatMap(({ id, fileDiff, collapsed }) =>
    collapsed
      ? []
      : fileDiff.hunks.flatMap((hunk) => {
          let addition = hunk.additionStart;
          let deletion = hunk.deletionStart;
          return hunk.hunkContent.flatMap((block) => {
            const adds = block.type === "context" ? block.lines : block.additions;
            const deletes = block.type === "context" ? block.lines : block.deletions;
            const result = [];
            if (deletes && block.type === "change") {
              result.push({
                id,
                side: "deletions" as const,
                start: deletion,
                end: deletion + deletes - 1,
              });
            }
            if (adds) {
              result.push({
                id,
                side: "additions" as const,
                start: addition,
                end: addition + adds - 1,
              });
            }
            addition += adds;
            deletion += deletes;
            return result;
          });
        }),
  );
  if (runs.length === 0) return null;
  const line = selection?.range.end ?? 0;
  const current = runs.findIndex(
    (run) =>
      run.id === selection?.id &&
      run.side === annotationSide(selection.range) &&
      line >= run.start &&
      line <= run.end,
  );
  const currentRun = runs[current];
  const stepped = line + direction;
  if (currentRun && stepped >= currentRun.start && stepped <= currentRun.end) {
    return { id: currentRun.id, range: { start: stepped, end: stepped, side: currentRun.side } };
  }
  const next =
    current < 0 ? runs[direction === 1 ? 0 : runs.length - 1] : runs[current + direction];
  if (!next) return null;
  const target = direction === 1 ? next.start : next.end;
  return { id: next.id, range: { start: target, end: target, side: next.side } };
}

export function AnnotatableCodeView({
  environmentId,
  projectId,
  codeViewKey,
  files,
  pendingFiles,
  sectionId,
  sectionTitle,
  composerDraftTarget,
  options,
  viewerRef,
  onScroll,
  className,
  renderCodeViewFooter,
  unsafeCSSExtra,
  renderHeaderMetadata,
  renderHeaderFilenameSuffix,
  renderHeaderPrefix,
  onFileCollapsedChange,
  imagePreviewPath,
  renderImagePreview,
}: AnnotatableCodeViewProps) {
  const addReviewComment = useComposerDraftStore((store) => store.addReviewComment);
  const removeReviewComment = useComposerDraftStore((store) => store.removeReviewComment);
  const gt = useGT();
  const keyboardRegionRef = useRef<HTMLDivElement>(null);
  const codeViewRef = useRef<AnnotatableCodeViewHandle | null>(null);
  const setReviewComments = useComposerDraftStore((store) => store.setReviewComments);
  const reviewComments = useComposerDraftStore(
    (store) => store.getComposerDraft(composerDraftTarget)?.reviewComments ?? EMPTY_REVIEW_COMMENTS,
  );
  const [selectedLines, setSelectedLines] = useState<DiffLineSelection | null>(null);
  const [draft, setDraft] = useState<{
    fileKey: string;
    filePath: string;
    previousFilePath: string;
    fileVersion: number;
    comment: ReviewCommentContext;
  } | null>(null);
  const [draftText, setDraftText] = useState("");

  const filesByKey = new Map(files.map((file) => [file.fileKey, file]));
  if (
    draft !== null &&
    !filesByKey.has(draft.fileKey) &&
    // Lazy placeholders have provisional change types, so match both paths instead.
    !pendingFiles.some(
      (file) =>
        resolveFileDiffPath(file) === draft.filePath &&
        resolveFileDiffPreviousPath(file) === draft.previousFilePath,
    )
  ) {
    setDraft(null);
    setDraftText("");
    setSelectedLines(null);
  }
  const draftFile = draft ? filesByKey.get(draft.fileKey) : undefined;
  if (draft && draftFile && draftFile.fileVersion !== draft.fileVersion) {
    // A refresh can move the quoted lines; keep the draft on them, not on their old line numbers.
    const moved = relocateDiffReviewComment(draftFile.fileDiff, draft.comment);
    setDraft({ ...draft, fileVersion: draftFile.fileVersion, comment: moved ?? draft.comment });
    if (moved?.selection && selectedLines?.id === draft.fileKey) {
      setSelectedLines({ id: draft.fileKey, range: moved.selection });
    }
  }
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- queued comments live in the composer draft store; a refreshed diff moves the lines they quote, so their label and excerpt follow
  useEffect(() => {
    let moved = false;
    const next = reviewComments.map((comment) => {
      const file = files.find((candidate) => candidate.filePath === comment.filePath);
      if (
        !file ||
        comment.sectionId !== sectionId ||
        (comment.fenceLanguage ?? "diff") !== "diff"
      ) {
        return comment;
      }
      const relocated = relocateDiffReviewComment(file.fileDiff, comment);
      if (!relocated || relocated.diff === comment.diff) return comment;
      moved = true;
      return { ...comment, ...relocated };
    });
    if (moved) setReviewComments(composerDraftTarget, next);
  }, [composerDraftTarget, files, reviewComments, sectionId, setReviewComments]);

  const draftEntry = draft ? draftAnnotation(draft.comment) : null;
  const items: CodeViewDiffItem<DiffCommentAnnotationGroup>[] = files.map(
    ({ fileDiff, filePath, fileKey, fileVersion, collapsed }) => {
      const persisted = reviewComments
        .filter(
          (comment) =>
            comment.sectionId === sectionId &&
            comment.filePath === filePath &&
            (comment.fenceLanguage ?? "diff") === "diff",
        )
        .reduce<DiffCommentLineAnnotation[]>((annotations, comment) => {
          const range = restoreDiffReviewCommentRange(fileDiff, comment);
          if (!range) return annotations;
          return appendAnnotationEntry(annotations, range, {
            id: comment.id,
            kind: "comment",
            range,
            rangeLabel: comment.rangeLabel,
            text: comment.text,
          });
        }, []);
      const imagePath = imagePreviewPath?.(fileDiff) ?? null;
      const annotations = [
        ...persisted,
        ...(draftEntry && draft?.fileKey === fileKey ? [draftEntry] : []),
        ...(imagePath === null
          ? []
          : [{ side: "additions" as const, lineNumber: 0, metadata: { entries: [], imagePath } }]),
      ];
      return {
        id: fileKey,
        type: "diff",
        fileDiff,
        annotations,
        collapsed,
        version: fnv1a32(
          `${fileVersion}:${collapsed ? "1" : "0"}:${imagePath ?? ""}:${annotations
            .flatMap((annotation) =>
              annotation.metadata.entries.map(
                (entry) => `${entry.id}:${entry.rangeLabel}:${entry.text}`,
              ),
            )
            .join(":")}`,
        ),
      };
    },
  );

  const removeEntry = (entryId: string) => {
    setSelectedLines(null);
    if (draft?.comment.id === entryId) {
      setDraft(null);
      setDraftText("");
      keyboardRegionRef.current?.focus({ preventScroll: true });
    } else {
      removeReviewComment(composerDraftTarget, entryId);
    }
  };

  const submitEntry = (entryId: string, text: string) => {
    if (draft?.comment.id !== entryId) return;
    addReviewComment(composerDraftTarget, { ...draft.comment, text: text.trim() });
    setSelectedLines(null);
    setDraft(null);
    setDraftText("");
    keyboardRegionRef.current?.focus({ preventScroll: true });
  };

  const beginComment = (range: SelectedLineRange | null, context: DiffSelectionContext) => {
    if (!range) return;
    const item = context.item;
    const file = filesByKey.get(item.id);
    if (item.type !== "diff" || !file) return;
    const id = nextFileCommentId();
    const filePath = resolveFileDiffPath(item.fileDiff);
    const comment = buildDiffReviewComment({
      id,
      sectionId,
      sectionTitle,
      filePath,
      fileDiff: item.fileDiff,
      range,
      text: "",
    });
    if (!comment) return;
    setDraftText("");
    setDraft({
      fileKey: item.id,
      filePath,
      previousFilePath: resolveFileDiffPreviousPath(item.fileDiff),
      fileVersion: file.fileVersion,
      comment,
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (
      event.target !== event.currentTarget ||
      draft ||
      event.nativeEvent.isComposing ||
      event.keyCode === 229 ||
      event.altKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.shiftKey
    )
      return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const next = moveDiffLine(items, selectedLines, event.key === "ArrowDown" ? 1 : -1);
      if (!next) return;
      event.preventDefault();
      event.stopPropagation();
      setSelectedLines(next);
      codeViewRef.current?.scrollTo({ type: "range", ...next, align: "nearest" });
    } else if (event.key.toLowerCase() === "c" && !event.repeat && selectedLines) {
      const item = items.find((item) => item.id === selectedLines.id && !item.collapsed);
      if (!item) return;
      event.preventDefault();
      event.stopPropagation();
      beginComment(selectedLines.range, { item });
    }
  };

  return (
    <div
      ref={keyboardRegionRef}
      role="region"
      aria-label={gt`Diff lines`}
      aria-keyshortcuts="ArrowUp ArrowDown C"
      tabIndex={0}
      className="h-full min-h-0 outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
      onKeyDown={onKeyDown}
    >
      <StyledDiffCodeView<DiffCommentAnnotationGroup>
        key={codeViewKey}
        viewerRef={(handle) => {
          codeViewRef.current = handle;
          return assignViewerRef(viewerRef, handle);
        }}
        {...(onScroll ? { onScroll } : {})}
        {...(className ? { className } : {})}
        {...(unsafeCSSExtra ? { unsafeCSSExtra } : {})}
        {...(renderHeaderMetadata
          ? {
              renderHeaderMetadata: (item: CodeViewItem<DiffCommentAnnotationGroup>) =>
                item.type === "diff" ? renderHeaderMetadata(item.fileDiff) : null,
            }
          : {})}
        {...(renderCodeViewFooter ? { renderCodeViewFooter } : {})}
        items={items}
        selectedLines={selectedLines}
        onSelectedLinesChange={setSelectedLines}
        options={{
          ...options,
          enableGutterUtility: draft === null,
          enableLineSelection: draft === null,
          onGutterUtilityClick: beginComment,
          onLineClick: (line, { item }) => {
            if (
              draft ||
              line.type !== "diff-line" ||
              keyboardRegionRef.current?.ownerDocument.getSelection()?.toString()
            )
              return;
            setSelectedLines({
              id: item.id,
              range: {
                start: line.lineNumber,
                end: line.lineNumber,
                side: line.annotationSide,
              },
            });
            keyboardRegionRef.current?.focus({ preventScroll: true });
          },
          onLineNumberClick: () => {
            if (!draft) keyboardRegionRef.current?.focus({ preventScroll: true });
          },
          onItemCollapsedChange: (_item, nextItem) =>
            onFileCollapsedChange(nextItem.id, nextItem.collapsed === true),
        }}
        renderHeaderFilenameSuffix={(item) =>
          item.type === "diff" ? renderHeaderFilenameSuffix(item.fileDiff) : null
        }
        renderHeaderPrefix={(item) =>
          item.type === "diff"
            ? renderHeaderPrefix(item.fileDiff, item.id, item.collapsed === true)
            : null
        }
        renderAnnotation={(...[annotation]) => {
          if (annotation.metadata.imagePath !== undefined) {
            return renderImagePreview?.(annotation.metadata.imagePath) ?? null;
          }
          const hasDraft = annotation.metadata.entries.some((entry) => entry.kind === "draft");
          return (
            <div
              className={hasDraft ? "py-1" : "divide-y divide-border/30 border-y border-border/30"}
            >
              {annotation.metadata.entries.map((entry) => (
                <DiffCommentAnnotation
                  key={entry.id}
                  environmentId={environmentId}
                  projectId={projectId}
                  ownerKey={JSON.stringify([
                    environmentId,
                    composerDraftTarget,
                    codeViewKey,
                    entry.id,
                  ])}
                  kind={entry.kind}
                  rangeLabel={entry.rangeLabel}
                  text={entry.kind === "draft" ? draftText : entry.text}
                  onTextChange={setDraftText}
                  onCancel={() => removeEntry(entry.id)}
                  onComment={(text) => submitEntry(entry.id, text)}
                  onDelete={() => removeEntry(entry.id)}
                />
              ))}
            </div>
          );
        }}
      />
    </div>
  );
}
