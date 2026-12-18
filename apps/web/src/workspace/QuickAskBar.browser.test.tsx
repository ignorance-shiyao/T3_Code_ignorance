import type { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { render } from "../../test/render";

import type { DraftId } from "../composerDraftStore";
import { QuickAskBar, resetQuickAskDraftStoreForTests } from "./QuickAskBar";

const openNewThreadMock = vi.fn();

vi.mock("../hooks/useHandleNewThread", () => ({
  useNewThreadHandler: () => openNewThreadMock,
}));

const envA = "env-a" as EnvironmentId;
const envB = "env-b" as EnvironmentId;
const projA = "proj-a" as ProjectId;
const projB = "proj-b" as ProjectId;

function useCleanQuickAskStore() {
  openNewThreadMock.mockReset();
  resetQuickAskDraftStoreForTests();
  return {
    [Symbol.dispose]() {
      resetQuickAskDraftStoreForTests();
      openNewThreadMock.mockReset();
    },
  };
}

describe("QuickAskBar", () => {
  it("isolates drafts per project and preserves input when draft creation fails or existing draft has content", async () => {
    using _store = useCleanQuickAskStore();
    const projects = [
      { environmentId: envA, id: projA, title: "Alpha", disambiguator: "Local" },
      { environmentId: envB, id: projB, title: "Alpha", disambiguator: "Remote" },
    ] as const;

    await using screen = await render(
      <QuickAskBar scope="home" dataAttr="home" projects={projects} />,
    );

    const select = screen.getByRole("combobox", { name: "Target project" });
    await select.selectOptions(`${envA}:${projA}`);

    const input = screen.getByRole("textbox");
    await input.fill("Check env A\nline 2");

    await select.selectOptions(`${envB}:${projB}`);
    await expect.element(input).toHaveValue("");
    await input.fill("Check env B");

    // Switching back restores env A's multiline draft intact.
    await select.selectOptions(`${envA}:${projA}`);
    await expect.element(input).toHaveValue("Check env A\nline 2");

    // 1. Existing draft preserved -> source text must NOT be cleared.
    openNewThreadMock.mockImplementationOnce(async (_ref, opts) => {
      opts?.onPromptSeedResult?.({
        status: "preserved_existing",
        draftId: "draft-1" as DraftId,
      });
      return { draftId: "draft-1" as DraftId, threadId: "t-1" as ThreadId };
    });

    const submit = screen.getByRole("button", { name: "Start thread" });
    await submit.click();
    await expect.element(input).toHaveValue("Check env A\nline 2");
    await expect.element(screen.getByRole("status")).toBeVisible();

    // 2. Returning null -> source text must NOT be cleared.
    openNewThreadMock.mockResolvedValueOnce(null);
    await submit.click();
    await expect.element(input).toHaveValue("Check env A\nline 2");

    // 3. Seeded successfully -> clears only env A's draft while keeping env B's draft intact.
    openNewThreadMock.mockImplementationOnce(async (_ref, opts) => {
      opts?.onPromptSeedResult?.({
        status: "seeded",
        draftId: "draft-2" as DraftId,
      });
      return { draftId: "draft-2" as DraftId, threadId: "t-2" as ThreadId };
    });

    await submit.click();
    await expect.element(input).toHaveValue("");
    expect(openNewThreadMock).toHaveBeenLastCalledWith(
      { environmentId: envA, projectId: projA },
      expect.objectContaining({ prompt: "Check env A\nline 2" }),
    );

    await select.selectOptions(`${envB}:${projB}`);
    await expect.element(input).toHaveValue("Check env B");
  });

  it("ignores Enter while IME composition is active", async () => {
    using _store = useCleanQuickAskStore();
    const projects = [{ environmentId: envA, id: projA, title: "Solo" }] as const;
    await using screen = await render(
      <QuickAskBar scope="space" dataAttr="space" lockProject projects={projects} />,
    );

    const textarea = screen.getByRole("textbox");
    await textarea.fill("中文输入");

    const el = textarea.element() as HTMLTextAreaElement;
    el.dispatchEvent(
      new KeyboardEvent("keydown", {
        key: "Enter",
        bubbles: true,
        cancelable: true,
        isComposing: true,
      }),
    );

    expect(openNewThreadMock).not.toHaveBeenCalled();
  });

  it("migrates text typed before picking a project and prunes drafts of removed environments", async () => {
    using _store = useCleanQuickAskStore();
    const initialProjects = [
      { environmentId: envA, id: projA, title: "Alpha", disambiguator: "Local" },
      { environmentId: envB, id: projB, title: "Beta", disambiguator: "Remote" },
    ] as const;

    await using screen = await render(
      <QuickAskBar scope="home" dataAttr="home" projects={initialProjects} />,
    );

    const input = screen.getByRole("textbox");
    await input.fill("Typed before choosing project");

    const select = screen.getByRole("combobox", { name: "Target project" });
    await select.selectOptions(`${envB}:${projB}`);
    await expect.element(input).toHaveValue("Typed before choosing project");

    // Removing envB from projects prunes envB's draft automatically.
    await screen.rerender(
      <QuickAskBar scope="home" dataAttr="home" projects={[initialProjects[0]]} />,
    );
    await expect.element(input).toHaveValue("");
  });
});
