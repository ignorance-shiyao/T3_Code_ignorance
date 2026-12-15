import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import * as Atom from "effect/reactivity/Atom";
import { expect, it, vi } from "vite-plus/test";
import "~/index.css";
import { render } from "../../test/render";
import { useComposerDraftStore } from "../composerDraftStore";
import { ReviewCenterPage } from "./ReviewCenterPage";

const fixture = vi.hoisted(() => ({
  navigate: vi.fn(async () => {}),
  bumped: false,
  omitSelected: false,
  alternateScope: false,
  environmentId: "review-target-fixture",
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
            environmentId: fixture.alternateScope ? "other-review-fixture" : fixture.environmentId,
            id: `thread-${index + 1}`,
            title: `Synthetic thread ${index + 1}`,
            updatedAt:
              index === 20 && fixture.bumped
                ? "2026-02-01"
                : `2026-01-${String(21 - index).padStart(2, "0")}`,
          })).filter((thread) => !fixture.omitSelected || thread.id !== "thread-20")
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

it("keeps the selected feedback target visible when new activity moves it below the option limit", async () => {
  fixture.bumped = false;
  fixture.navigate.mockClear();
  const target = {
    environmentId: EnvironmentId.make(fixture.environmentId),
    threadId: ThreadId.make("thread-20"),
  };
  const key = `${target.environmentId}:${target.threadId}`;
  const store = () => useComposerDraftStore.getState();
  store().setPrompt(target, "");
  try {
    await using screen = await render(<ReviewCenterPage />);
    const picker = screen.getByRole("combobox", { name: "Target thread for feedback" });
    await picker.selectOptions(key);
    await expect.element(picker).toHaveValue(key);
    fixture.bumped = true;
    await screen.rerender(<ReviewCenterPage />);
    await expect.element(picker).toHaveValue(key);
    expect((picker.element() as HTMLSelectElement).options.length).toBe(20);
    await screen.getByRole("button", { name: /^Send to composer/ }).click();
    expect(store().getComposerDraft(target)?.prompt).toContain("Check synthetic feedback");
    expect(fixture.navigate).toHaveBeenCalledExactlyOnceWith({
      to: "/$environmentId/$threadId",
      params: target,
    });
  } finally {
    store().setPrompt(target, "");
  }
});

it.each(["delete", "new scope"] as const)(
  "never retains an unavailable destination after %s",
  async (change) => {
    fixture.bumped = false;
    fixture.omitSelected = false;
    fixture.alternateScope = false;
    fixture.navigate.mockClear();
    const ref = (environment: string, thread: string) => ({
      environmentId: EnvironmentId.make(environment),
      threadId: ThreadId.make(thread),
    });
    const old = ref(fixture.environmentId, "thread-20");
    const fallback = ref(
      change === "delete" ? fixture.environmentId : "other-review-fixture",
      "thread-1",
    );
    const store = () => useComposerDraftStore.getState();
    store().setPrompt(old, "");
    store().setPrompt(fallback, "");
    try {
      await using screen = await render(<ReviewCenterPage />);
      const picker = screen.getByRole("combobox", { name: "Target thread for feedback" });
      const oldKey = `${old.environmentId}:${old.threadId}`;
      await expect.element(picker).toHaveValue(`${fixture.environmentId}:thread-1`);
      await picker.selectOptions(oldKey);
      fixture.omitSelected = change === "delete";
      fixture.alternateScope = change === "new scope";
      await screen.rerender(<ReviewCenterPage />);
      await expect.element(picker).toHaveValue(`${fallback.environmentId}:${fallback.threadId}`);
      const options = Array.from((picker.element() as HTMLSelectElement).options);
      expect(options).toHaveLength(20);
      expect(options[0]?.value).toBe(`${fallback.environmentId}:thread-1`);
      expect(options[1]?.value).toBe(`${fallback.environmentId}:thread-2`);
      expect(options.some((option) => option.value === oldKey)).toBe(false);
      await screen.getByRole("button", { name: /^Send to composer/ }).click();
      expect(store().getComposerDraft(old)?.prompt ?? "").toBe("");
      expect(store().getComposerDraft(fallback)?.prompt).toContain("Check synthetic feedback");
      expect(fixture.navigate).toHaveBeenCalledExactlyOnceWith({
        to: "/$environmentId/$threadId",
        params: fallback,
      });
    } finally {
      fixture.omitSelected = false;
      fixture.alternateScope = false;
      store().setPrompt(old, "");
      store().setPrompt(fallback, "");
    }
  },
);
