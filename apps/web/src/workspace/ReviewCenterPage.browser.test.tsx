import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import * as Atom from "effect/reactivity/Atom";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { act, render } from "../../test/render";
import { useComposerDraftStore } from "../composerDraftStore";
import { ReviewCenterPage } from "./ReviewCenterPage";

const fixture = vi.hoisted(() => ({
  navigate: vi.fn(async () => {}),
  addReviewItem: vi.fn(),
  withAlternateFeedback: false,
  environmentId: "review-fixture-environment",
}));
vi.mock(import("@tanstack/react-router"), async (original) => ({
  ...(await original()),
  useNavigate: (() => fixture.navigate) as never,
}));
vi.mock(import("../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() => []) as never,
}));
vi.mock("../state/threads", () => ({
  environmentThreadShells: {
    threadShellsAtom: Atom.make([
      {
        environmentId: fixture.environmentId,
        id: "a",
        title: "Alpha thread",
        updatedAt: "2026-01-02",
      },
      {
        environmentId: fixture.environmentId,
        id: "b",
        title: "Beta thread",
        updatedAt: "2026-01-01",
      },
    ]),
    quietThreadShellsAtom: Atom.make([]),
  },
}));
vi.mock(import("./reviewCenterStore"), async (original) => ({
  ...(await original()),
  addReviewItem: fixture.addReviewItem,
  useReviewCenterItems: () => [
    {
      id: "review-item",
      kind: "code_diff",
      status: "pending",
      title: "Check the result",
      detail: "Verify the rendered state",
      createdAt: "",
      updatedAt: "",
    },
    ...(fixture.withAlternateFeedback
      ? [
          {
            id: "alternate-review-item",
            kind: "code_diff" as const,
            status: "in_progress" as const,
            title: "Check only the current synthetic feedback",
            detail: "Keep this in scope",
            createdAt: "",
            updatedAt: "",
          },
        ]
      : []),
  ],
}));

const a = {
  environmentId: EnvironmentId.make(fixture.environmentId),
  threadId: ThreadId.make("a"),
};
const b = {
  environmentId: EnvironmentId.make(fixture.environmentId),
  threadId: ThreadId.make("b"),
};
const store = () => useComposerDraftStore.getState();

it("cancels a replacement confirmation when the destination thread changes", async () => {
  fixture.navigate.mockClear();
  store().setPrompt(a, "Alpha unsent draft");
  store().setPrompt(b, "Beta unsent draft");
  try {
    await using screen = await render(<ReviewCenterPage />);
    const send = screen.getByRole("button", { name: /^Send to composer/ });
    const replace = screen.getByRole("button", { name: "Replace draft" });
    const thread = screen.getByRole("combobox", { name: "Target thread for feedback" });
    await send.click();
    await expect.element(screen.getByText("Alpha unsent draft")).toBeVisible();
    await thread.selectOptions(`${fixture.environmentId}:b`);
    await expect.element(replace).not.toBeInTheDocument();
    expect(store().getComposerDraft(a)?.prompt).toBe("Alpha unsent draft");
    expect(store().getComposerDraft(b)?.prompt).toBe("Beta unsent draft");
    expect(fixture.navigate).not.toHaveBeenCalled();

    await send.click();
    await expect.element(screen.getByText("Beta unsent draft")).toBeVisible();
    await replace.click();
    expect(store().getComposerDraft(a)?.prompt).toBe("Alpha unsent draft");
    expect(store().getComposerDraft(b)?.prompt).toContain("Check the result");
    expect(fixture.navigate).toHaveBeenCalledExactlyOnceWith({
      to: "/$environmentId/$threadId",
      params: { environmentId: fixture.environmentId, threadId: b.threadId },
    });
  } finally {
    store().setPrompt(a, "");
    store().setPrompt(b, "");
  }
});

it("does not replace a draft that changed after its old content was shown", async () => {
  fixture.navigate.mockClear();
  store().setPrompt(a, "Alpha initial draft");
  try {
    await using screen = await render(<ReviewCenterPage />);
    await screen.getByRole("button", { name: /^Send to composer/ }).click();
    await expect.element(screen.getByText("Alpha initial draft")).toBeVisible();
    await act(() => store().setPrompt(a, "Alpha edited in another view"));
    await screen.getByRole("button", { name: "Replace draft" }).click();
    expect(store().getComposerDraft(a)?.prompt).toBe("Alpha edited in another view");
    expect(fixture.navigate).not.toHaveBeenCalled();
    await expect.element(screen.getByText("Alpha edited in another view")).toBeVisible();
    await screen.getByRole("button", { name: "Append to draft" }).click();
    expect(store().getComposerDraft(a)?.prompt).toMatch(
      /^Alpha edited in another view\n\nPlease address/,
    );
  } finally {
    store().setPrompt(a, "");
  }
});

it("changes the visible review category with radio-group arrow keys", async () => {
  await using screen = await render(<ReviewCenterPage />);
  const group = screen.getByRole("radiogroup", { name: "Review category" });
  const all = group.getByRole("radio", { name: "All", exact: true });
  const design = group.getByRole("radio", { name: "Design", exact: true });
  await all.click();
  await userEvent.keyboard("{ArrowRight}");
  await expect.element(design).toHaveFocus();
  await expect.element(design).toHaveAttribute("aria-checked", "true");
  await expect.element(screen.getByText("Check the result")).not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: "Copy prompt" })).toBeDisabled();
  await userEvent.keyboard("{ArrowLeft}");
  await expect.element(all).toHaveFocus();
  await expect.element(screen.getByText("Check the result")).toBeVisible();
});

it("keeps the review title and details labels visible while composing an annotation", async () => {
  await using screen = await render(<ReviewCenterPage />);
  const title = screen.getByRole("textbox", { name: "Title", exact: true });
  const details = screen.getByRole("textbox", { name: "Details", exact: true });
  const add = screen.getByRole("button", { name: "Add item" });
  await expect.element(add).toBeDisabled();
  await title.fill("Synthetic annotation");
  await details.fill("Check the rendered spacing.");
  await expect.element(screen.getByText("Title", { exact: true })).toBeVisible();
  await expect.element(screen.getByText("Details", { exact: true })).toBeVisible();
  await expect.element(title).toHaveValue("Synthetic annotation");
  await expect.element(details).toHaveValue("Check the rendered spacing.");
  await expect.element(add).toBeEnabled();
  await screen.getByRole("combobox", { name: "Feedback type" }).selectOptions("code_diff");
  await expect.element(title).toHaveValue("Synthetic annotation");
  await expect.element(details).toHaveValue("Check the rendered spacing.");
});

it("keeps page selectors separate from file locations when switching review types", async () => {
  await using screen = await render(<ReviewCenterPage />);
  const type = screen.getByRole("combobox", { name: "Feedback type" });
  const pageTarget = screen.getByPlaceholder(/^Page URL/);
  const fileTarget = screen.getByPlaceholder(/^File path/);
  const title = screen.getByRole("textbox", { name: "Title", exact: true });
  await title.fill("Synthetic annotation");
  await pageTarget.fill("/preview :: article");
  await type.selectOptions("code_diff");
  await expect.element(fileTarget).toHaveValue("");
  await fileTarget.fill("Fixture.tsx:25");
  await type.selectOptions("design_annotation");
  await expect.element(pageTarget).toHaveValue("/preview :: article");
  await type.selectOptions("code_diff");
  await expect.element(fileTarget).toHaveValue("Fixture.tsx:25");
  await expect.element(title).toHaveValue("Synthetic annotation");

  fixture.addReviewItem.mockClear();
  await screen.getByRole("button", { name: "Add item" }).click();
  expect(fixture.addReviewItem).toHaveBeenCalledWith(
    expect.objectContaining({ kind: "code_diff", targetRef: "Fixture.tsx:25" }),
  );
  await expect.element(fileTarget).toHaveValue("");
  await type.selectOptions("design_annotation");
  await expect.element(pageTarget).toHaveValue("/preview :: article");
});

it("keeps the Review Center title and details on the same dark field surface", async () => {
  const { getThemeSnapshot, setAppearanceMode } = await import("../hooks/useTheme");
  const { readUiStylePreferences, updateUiStylePreferences } = await import("./uiStyleStore");
  const settings = readUiStylePreferences();
  const appearance = getThemeSnapshot().appearanceMode;
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const pixel = canvas.getContext("2d")!;
  const surface = (element: Element) => {
    let current: Element | null = element;
    while (current) {
      pixel.clearRect(0, 0, 1, 1);
      pixel.fillStyle = getComputedStyle(current).backgroundColor;
      pixel.fillRect(0, 0, 1, 1);
      const value = Array.from(pixel.getImageData(0, 0, 1, 1).data);
      if ((value[3] ?? 0) > 0) return value;
      current = current.parentElement;
    }
    return [];
  };
  try {
    await using screen = await render(<ReviewCenterPage />);
    const title = screen.getByRole("textbox", { name: "Title", exact: true });
    const details = screen.getByRole("textbox", { name: "Details", exact: true });
    await details.fill("Synthetic review details");
    for (const [uiStyle, reducedTransparency] of [
      ["flat", false],
      ["liquid-glass", false],
      ["liquid-glass", true],
    ] as const) {
      await act(() => {
        setAppearanceMode("dark");
        updateUiStylePreferences({ uiStyle, reducedTransparency, reducedMotion: true });
      });
      await expect.poll(() => surface(details.element())).toEqual(surface(title.element()));
      await expect.element(details).toHaveValue("Synthetic review details");
    }
  } finally {
    await act(() => {
      setAppearanceMode(appearance);
      updateUiStylePreferences(settings);
    });
  }
});

it("keeps Review Center's native select controls consistent across glass modes", async () => {
  const { applyUiStyleToDocument, readUiStylePreferences } = await import("./uiStyleStore");
  const settings = readUiStylePreferences();
  const root = document.documentElement;
  const wasDark = root.classList.contains("dark");
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const pixel = canvas.getContext("2d")!;
  const rgba = (css: string) => {
    pixel.clearRect(0, 0, 1, 1);
    pixel.fillStyle = "transparent";
    pixel.fillStyle = css;
    pixel.fillRect(0, 0, 1, 1);
    return Array.from(pixel.getImageData(0, 0, 1, 1).data);
  };
  try {
    await using screen = await render(<ReviewCenterPage />);
    const status = screen.getByRole("combobox", { name: "Filter by status" });
    const type = screen.getByRole("combobox", { name: "Feedback type" });
    const controls = [
      screen.getByRole("combobox", { name: "Target thread for feedback" }),
      type,
      screen.getByRole("combobox", { name: "Project", exact: true }),
      status,
    ];
    await status.selectOptions("pending");
    await type.selectOptions("code_diff");
    for (const [mode, uiStyle, reducedTransparency] of [
      ["light", "flat", false],
      ["light", "liquid-glass", false],
      ["dark", "liquid-glass", false],
      ["dark", "liquid-glass", true],
    ] as const) {
      // Exercise the real document styling without writing preferences shared by
      // the other browser suites on the same origin.
      root.classList.toggle("dark", mode === "dark");
      applyUiStyleToDocument({ ...settings, uiStyle, reducedTransparency, reducedMotion: true });
      const token = uiStyle === "flat" ? "--background" : "--lg-surface-standard";
      const css = getComputedStyle(document.documentElement).getPropertyValue(token).trim();
      expect(css).not.toBe("");
      const expected = rgba(css);
      expect(expected[3]).toBeGreaterThan(0);
      for (const control of controls) {
        const element = control.element();
        expect(element.tagName).toBe("SELECT");
        const cssOnControl = getComputedStyle(element);
        expect(cssOnControl.transitionProperty).toBe("none");
        expect(rgba(cssOnControl.backgroundColor)).toEqual(expected);
        expect(getComputedStyle(element).backdropFilter).toBe("none");
        if (uiStyle === "liquid-glass")
          expect(getComputedStyle(element).borderLeftWidth).toBe(
            getComputedStyle(element).borderRightWidth,
          );
      }
      await expect.element(status).toHaveValue("pending");
      await expect.element(type).toHaveValue("code_diff");
    }
  } finally {
    root.classList.toggle("dark", wasDark);
    applyUiStyleToDocument(settings);
  }
});

it("withdraws feedback confirmation when the status filter leaves nothing actionable", async () => {
  fixture.navigate.mockClear();
  store().setPrompt(a, "Original synthetic draft");
  try {
    await using screen = await render(<ReviewCenterPage />, { locale: "en" });
    const send = screen.getByRole("button", { name: /^Send to composer/ });
    const replace = screen.getByRole("button", { name: "Replace draft" });
    const status = screen.getByRole("combobox", { name: "Filter by status" });
    await send.click();
    await expect.element(replace).toBeVisible();

    await status.selectOptions("resolved");
    await expect.element(send).toBeDisabled();
    await expect
      .element(screen.getByText("No review items match the current filter"))
      .toBeVisible();
    await expect.element(replace, { timeout: 1_000 }).not.toBeInTheDocument();
    await expect
      .element(screen.getByRole("button", { name: "Append to draft" }))
      .not.toBeInTheDocument();
    expect(store().getComposerDraft(a)?.prompt).toBe("Original synthetic draft");
    expect(fixture.navigate).not.toHaveBeenCalled();

    await status.selectOptions("pending");
    await expect.element(send).toBeEnabled();
    await expect.element(replace).not.toBeInTheDocument();
  } finally {
    store().setPrompt(a, "");
  }
});

it("requires fresh confirmation when a different feedback item keeps the same count", async () => {
  fixture.withAlternateFeedback = true;
  fixture.navigate.mockClear();
  store().setPrompt(a, "Keep the earlier synthetic draft");
  try {
    await using screen = await render(<ReviewCenterPage />, { locale: "en" });
    const send = screen.getByRole("button", { name: "Send to composer (1)", exact: true });
    const replace = screen.getByRole("button", { name: "Replace draft" });
    const status = screen.getByRole("combobox", { name: "Filter by status" });
    await status.selectOptions("pending");
    await send.click();
    await expect.element(replace).toBeVisible();

    await status.selectOptions("in_progress");
    await expect.element(send).toBeEnabled();
    await expect
      .element(screen.getByText("Check only the current synthetic feedback"))
      .toBeVisible();
    await expect.element(replace, { timeout: 1_000 }).not.toBeInTheDocument();
    expect(store().getComposerDraft(a)?.prompt).toBe("Keep the earlier synthetic draft");
    expect(fixture.navigate).not.toHaveBeenCalled();

    await send.click();
    await expect.element(replace).toBeVisible();
    await screen.getByRole("button", { name: "Append to draft" }).click();
    const draft = store().getComposerDraft(a)?.prompt;
    expect(draft).toMatch(/^Keep the earlier synthetic draft\n\nPlease address/);
    expect(draft).toContain("Check only the current synthetic feedback");
    expect(draft).not.toContain("Check the result");
    expect(fixture.navigate).toHaveBeenCalledExactlyOnceWith({
      to: "/$environmentId/$threadId",
      params: a,
    });
  } finally {
    fixture.withAlternateFeedback = false;
    store().setPrompt(a, "");
  }
});
