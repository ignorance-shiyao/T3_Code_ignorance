import { useSyncExternalStore } from "react";

export type ReviewItemKind = "code_diff" | "design_annotation" | "acceptance_check";
export type ReviewItemStatus =
  | "pending"
  | "in_progress"
  | "needs_reverify"
  | "resolved"
  | "reopened";

export interface ReviewItem {
  readonly id: string;
  readonly kind: ReviewItemKind;
  readonly status: ReviewItemStatus;
  readonly title: string;
  readonly detail: string;
  readonly targetRef?: string;
  readonly viewport?: string;
  readonly projectKey?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

const STORAGE_KEY = "t3code:review-center:v1";
const CHANGE_EVENT = "t3-review-center-change";
const EMPTY_ITEMS: readonly ReviewItem[] = [];

const VALID_KINDS = new Set<ReviewItemKind>(["code_diff", "design_annotation", "acceptance_check"]);
const VALID_STATUSES = new Set<ReviewItemStatus>([
  "pending",
  "in_progress",
  "needs_reverify",
  "resolved",
  "reopened",
]);

function parseItems(raw: string | null): readonly ReviewItem[] {
  if (!raw) return EMPTY_ITEMS;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return EMPTY_ITEMS;
    return parsed
      .filter((entry): entry is Record<string, unknown> =>
        Boolean(entry && typeof entry === "object"),
      )
      .map((entry) => {
        const kind = VALID_KINDS.has(entry.kind as ReviewItemKind)
          ? (entry.kind as ReviewItemKind)
          : "code_diff";
        const status = VALID_STATUSES.has(entry.status as ReviewItemStatus)
          ? (entry.status as ReviewItemStatus)
          : "pending";
        return {
          id: typeof entry.id === "string" ? entry.id : "",
          kind,
          status,
          title: typeof entry.title === "string" ? entry.title : "",
          detail: typeof entry.detail === "string" ? entry.detail : "",
          ...(typeof entry.targetRef === "string" && entry.targetRef.trim()
            ? { targetRef: entry.targetRef.trim() }
            : {}),
          ...(typeof entry.viewport === "string" && entry.viewport.trim()
            ? { viewport: entry.viewport.trim() }
            : {}),
          ...(typeof entry.projectKey === "string" && entry.projectKey.trim()
            ? { projectKey: entry.projectKey.trim() }
            : {}),
          createdAt: typeof entry.createdAt === "string" ? entry.createdAt : "",
          updatedAt: typeof entry.updatedAt === "string" ? entry.updatedAt : "",
        };
      })
      .filter((item) => item.id.length > 0 && item.title.length > 0);
  } catch {
    return EMPTY_ITEMS;
  }
}

let cachedRaw: string | null | undefined;
let cachedItems: readonly ReviewItem[] = EMPTY_ITEMS;

function getSnapshot(): readonly ReviewItem[] {
  if (typeof localStorage === "undefined") return EMPTY_ITEMS;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return EMPTY_ITEMS;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedItems = parseItems(raw);
  }
  return cachedItems;
}

function writeItems(items: readonly ReviewItem[]): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(items.slice(0, 200)));
  } catch {
    // Ignore storage quota errors.
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }
}

export function addReviewItem(input: {
  readonly kind: ReviewItemKind;
  readonly title: string;
  readonly detail: string;
  readonly targetRef?: string;
  readonly viewport?: string;
  readonly projectKey?: string;
}): ReviewItem | null {
  const title = input.title.trim();
  if (!title) return null;
  const now = new Date().toISOString();
  const item: ReviewItem = {
    id: `rev-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    kind: input.kind,
    status: "pending",
    title: title.slice(0, 160),
    detail: input.detail.trim().slice(0, 1000),
    ...(input.targetRef?.trim() ? { targetRef: input.targetRef.trim().slice(0, 240) } : {}),
    ...(input.viewport?.trim() ? { viewport: input.viewport.trim().slice(0, 60) } : {}),
    ...(input.projectKey?.trim() ? { projectKey: input.projectKey.trim() } : {}),
    createdAt: now,
    updatedAt: now,
  };
  writeItems([item, ...getSnapshot()]);
  return item;
}

export function transitionReviewItem(id: string, nextStatus: ReviewItemStatus): void {
  const now = new Date().toISOString();
  const next = getSnapshot().map((item) =>
    item.id === id ? { ...item, status: nextStatus, updatedAt: now } : item,
  );
  writeItems(next);
}

export function removeReviewItem(id: string): void {
  writeItems(getSnapshot().filter((item) => item.id !== id));
}

export function buildStructuredFeedbackPrompt(items: readonly ReviewItem[]): string {
  const actionable = items.filter((item) => item.status !== "resolved");
  if (actionable.length === 0) return "";
  const lines = [
    "Please address the following review & design feedback items and report verification evidence for each:",
    "",
  ];
  for (const [index, item] of actionable.entries()) {
    const kindLabel =
      item.kind === "design_annotation"
        ? "Design"
        : item.kind === "acceptance_check"
          ? "Acceptance"
          : "Code";
    const metaParts = [
      item.targetRef ? `target: ${item.targetRef}` : null,
      item.viewport ? `viewport: ${item.viewport}` : null,
      `status: ${item.status}`,
    ].filter(Boolean);
    lines.push(`${index + 1}. [${kindLabel}] ${item.title} (${metaParts.join(", ")})`);
    if (item.detail) {
      lines.push(`   - ${item.detail}`);
    }
  }
  return lines.join("\n");
}

export function mergeComposerFeedbackDraft(
  existingPrompt: string,
  feedbackPrompt: string,
  mode: "append" | "replace",
): string {
  const existing = existingPrompt.trim();
  const feedback = feedbackPrompt.trim();
  if (!feedback) return existingPrompt;
  if (mode === "replace" || !existing) return feedback;
  return `${existing}\n\n${feedback}`;
}

function subscribe(notify: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) notify();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGE_EVENT, notify);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGE_EVENT, notify);
  };
}

export function useReviewCenterItems(): readonly ReviewItem[] {
  return useSyncExternalStore(subscribe, getSnapshot, () => EMPTY_ITEMS);
}
