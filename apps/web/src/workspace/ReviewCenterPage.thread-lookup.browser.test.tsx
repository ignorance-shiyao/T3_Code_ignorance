import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import * as Atom from "effect/reactivity/Atom";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../test/render";
import { useComposerDraftStore } from "../composerDraftStore";
import { ReviewCenterPage } from "./ReviewCenterPage";
import { readUiStylePreferences, updateUiStylePreferences } from "./uiStyleStore";

const fixture = vi.hoisted(() => ({
  navigate: vi.fn(async () => {}),
  environmentId: "review-target-fixture",
  olderTitle: "Synthetic thread 21",
}));

vi.mock(import("@tanstack/react-router"), async (original) => ({
  ...(await original()),
  useNavigate: (() => fixture.navigate) as never,
}));
vi.mock(import("../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() => []) as never,
}));
vi.mock(import("../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironmentIdentities: (() => []) as never,
}));
vi.mock("../state/threads", () => ({
  environmentThreadShells: {
    threadShellsAtom: Atom.make([]),
    quietThreadShellsAtom: Atom.make([]),
  },
}));
vi.mock(import("@effect/atom-react"), async (original) => {
  const actual = await original();
  const { environmentThreadShells } = await import("../state/threads");
  return {
    ...actual,
    useAtomValue: ((atom: Parameters<typeof actual.useAtomValue>[0]) =>
      atom === environmentThreadShells.threadShellsAtom
        ? Array.from({ length: 21 }, (_, index) => ({
            environmentId: fixture.environmentId,
            id: `thread-${index + 1}`,
            title: index === 20 ? fixture.olderTitle : `Synthetic thread ${index + 1}`,
            updatedAt: `2026-01-${String(21 - index).padStart(2, "0")}`,
          }))
        : actual.useAtomValue(atom)) as typeof actual.useAtomValue,
  };
});
vi.mock(import("./reviewCenterStore"), async (original) => ({
  ...(await original()),
  useReviewCenterItems: () => [
    {
      id: "review-item",
      kind: "code_diff",
      status: "pending",
      title: "Check synthetic feedback",
      detail: "",
      createdAt: "",
      updatedAt: "",
    },
  ],
}));

it.each([
  { width: 320, locale: "zh", uiStyle: "liquid-glass" },
  { width: 390, locale: "en", uiStyle: "liquid-glass" },
  { width: 1390, locale: "en", uiStyle: "flat" },
] as const)(
  "can discover an older eligible feedback destination at $width px ($locale)",
  async ({ width, locale, uiStyle }) => {
    fixture.navigate.mockClear();
    fixture.olderTitle = locale === "zh" ? "合成会话验收二十一" : "Synthetic thread 21";
    const prior = readUiStylePreferences();
    await page.viewport(width, 844);
    const target = {
      environmentId: EnvironmentId.make(fixture.environmentId),
      threadId: ThreadId.make("thread-21"),
    };
    const latest = { ...target, threadId: ThreadId.make("thread-1") };
    const store = () => useComposerDraftStore.getState();
    store().setPrompt(target, "");
    store().setPrompt(latest, "");
    const labels =
      locale === "zh"
        ? { picker: "反馈目标会话", lookup: "搜索会话", send: /^填入会话输入框/ }
        : {
            picker: "Target thread for feedback",
            lookup: "Search threads",
            send: /^Send to composer/,
          };
    try {
      updateUiStylePreferences({ uiStyle, reducedMotion: true, reducedTransparency: false });
      await using screen = await render(
        <div className="h-dvh w-full">
          <ReviewCenterPage />
        </div>,
        { locale },
      );
      const picker = screen.getByRole("combobox", { name: labels.picker });
      const latestKey = `${latest.environmentId}:${latest.threadId}`;
      const targetKey = `${target.environmentId}:${target.threadId}`;
      await expect.element(picker).toHaveValue(latestKey);
      expect((picker.element() as HTMLSelectElement).options.length).toBe(20);
      expect(
        Array.from((picker.element() as HTMLSelectElement).options).some(
          (option) => option.value === targetKey,
        ),
      ).toBe(false);
      // PHOTO BEFORE
      const lookup = screen.getByRole("searchbox", { name: labels.lookup, exact: true });
      expect(lookup.query(), `Missing localized target lookup: ${labels.lookup}`).not.toBeNull();
      const send = screen.getByRole("button", { name: labels.send });
      for (const control of [lookup, picker, send]) {
        const box = control.element().getBoundingClientRect();
        expect(box.left).toBeGreaterThanOrEqual(0);
        expect(box.right).toBeLessThanOrEqual(width + 1);
      }
      await lookup.fill("not a cached title");
      expect(screen.getByRole("status").element().textContent).toMatch(
        /No threads found|未找到会话/,
      );
      await expect.element(send).toBeDisabled();
      await lookup.fill(fixture.olderTitle);
      await expect.element(picker).toHaveValue(latestKey);
      await expect.element(send).toBeDisabled();
      await userEvent.keyboard("{Tab}");
      await expect.element(picker).toHaveFocus();
      await picker.selectOptions(targetKey);
      await expect.element(picker).toHaveValue(targetKey);
      await expect.element(send).toBeEnabled();
      // PHOTO AFTER
      await lookup.fill("");
      await expect.element(picker).toHaveValue(targetKey);
      expect((picker.element() as HTMLSelectElement).options.length).toBe(20);
      (picker.element() as HTMLSelectElement).focus();
      await userEvent.keyboard("{Tab}");
      await expect.element(send).toHaveFocus();
      await userEvent.keyboard("{Enter}");
      expect(store().getComposerDraft(target)?.prompt).toContain("Check synthetic feedback");
      expect(store().getComposerDraft(latest)?.prompt ?? "").toBe("");
      expect(fixture.navigate).toHaveBeenCalledExactlyOnceWith({
        to: "/$environmentId/$threadId",
        params: target,
      });
    } finally {
      updateUiStylePreferences(prior);
      store().setPrompt(target, "");
      store().setPrompt(latest, "");
    }
  },
);
