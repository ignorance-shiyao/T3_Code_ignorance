import { describe, expect, it } from "vite-plus/test";

import {
  addReviewItem,
  buildStructuredFeedbackPrompt,
  mergeComposerFeedbackDraft,
  removeReviewItem,
  transitionReviewItem,
} from "./reviewCenterStore";

describe("reviewCenterStore", () => {
  it("tracks review lifecycle and builds structured agent feedback excluding resolved items", () => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", {
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
        removeItem: (key: string) => store.delete(key),
      },
      configurable: true,
    });

    const designItem = addReviewItem({
      kind: "design_annotation",
      title: "Increase header contrast in dark mode",
      detail: "Top toolbar border blends into dark background.",
      targetRef: "http://localhost:5733/home :: header.ade-glass-bar",
      viewport: "1280x800",
    });
    const codeItem = addReviewItem({
      kind: "code_diff",
      title: "Guard empty response",
      detail: "Return early when request payload is missing.",
      targetRef: "apps/web/src/workspace/HomePage.tsx:112",
    });

    expect(designItem).not.toBeNull();
    expect(codeItem).not.toBeNull();

    transitionReviewItem(codeItem!.id, "resolved");
    transitionReviewItem(designItem!.id, "needs_reverify");

    const parsed = JSON.parse(store.get("t3code:review-center:v1") ?? "[]");
    const prompt = buildStructuredFeedbackPrompt(parsed);

    expect(prompt).toContain("[Design] Increase header contrast in dark mode");
    expect(prompt).toContain("viewport: 1280x800");
    expect(prompt).toContain("status: needs_reverify");
    expect(prompt).not.toContain("Guard empty response");

    expect(mergeComposerFeedbackDraft("Existing draft", prompt, "append")).toBe(
      `Existing draft\n\n${prompt}`,
    );
    expect(mergeComposerFeedbackDraft("Existing draft", prompt, "replace")).toBe(prompt);
    expect(mergeComposerFeedbackDraft("   ", prompt, "append")).toBe(prompt);

    removeReviewItem(designItem!.id);
    removeReviewItem(codeItem!.id);
    expect(JSON.parse(store.get("t3code:review-center:v1") ?? "[]")).toHaveLength(0);
  });
});
