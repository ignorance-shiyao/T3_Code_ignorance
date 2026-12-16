import { EnvironmentId, ProjectId, ThreadId } from "@t3tools/contracts";
import * as Atom from "effect/reactivity/Atom";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../test/render";
import { useComposerDraftStore } from "../composerDraftStore";
import { ReviewCenterPage } from "./ReviewCenterPage";

const fixture = vi.hoisted(() => ({
  navigate: vi.fn(async () => {}),
  mode: "environments" as "environments" | "projects",
}));

vi.mock(import("@tanstack/react-router"), async (original) => ({
  ...(await original()),
  useNavigate: (() => fixture.navigate) as never,
}));
vi.mock(import("../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() => [
    { environmentId: localId, id: projectId, title: "Operations", workspaceRoot: "/private/alpha" },
    { environmentId: remoteId, id: projectId, title: "Operations", workspaceRoot: "/private/beta" },
    {
      environmentId: localId,
      id: otherProjectId,
      title: "Network",
      workspaceRoot: "/private/gamma",
    },
  ]) as never,
}));
vi.mock(import("../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironmentIdentities: (() => [
    { environmentId: localId, label: "Local desk" },
    { environmentId: remoteId, label: "QA server" },
  ]) as never,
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
        ? searchThreads()
        : actual.useAtomValue(atom)) as typeof actual.useAtomValue,
  };
});
vi.mock(import("./reviewCenterStore"), async (original) => ({
  ...(await original()),
  useReviewCenterItems: () => [
    {
      id: "review-fixture",
      kind: "code_diff",
      status: "pending",
      title: "Check the synthetic report",
      detail: "",
      createdAt: "",
      updatedAt: "",
    },
  ],
}));

const localId = EnvironmentId.make("review-synthetic-local");
const remoteId = EnvironmentId.make("review-synthetic-remote");
const projectId = ProjectId.make("review-synthetic-project");
const otherProjectId = ProjectId.make("review-synthetic-alternative");
const sharedThreadId = ThreadId.make("review-synthetic-shared");
const alternateThreadId = ThreadId.make("review-synthetic-alt");
const uniqueThreadId = ThreadId.make("review-synthetic-unique");
const first = { environmentId: localId, threadId: sharedThreadId };
const second = () =>
  fixture.mode === "environments"
    ? { environmentId: remoteId, threadId: sharedThreadId }
    : { environmentId: localId, threadId: alternateThreadId };

function searchThreads() {
  const target = second();
  return [
    {
      environmentId: localId,
      projectId,
      id: sharedThreadId,
      title: "Review",
      updatedAt: "2026-02-03",
    },
    {
      environmentId: target.environmentId,
      projectId: fixture.mode === "environments" ? projectId : otherProjectId,
      id: target.threadId,
      title: "Review",
      updatedAt: "2026-02-02",
    },
    {
      environmentId: localId,
      projectId,
      id: uniqueThreadId,
      title: "Notes",
      updatedAt: "2026-02-01",
    },
  ];
}

it.each([
  { mode: "environments", labels: ["Review · Local desk", "Review · QA server", "Notes"] },
  { mode: "projects", labels: ["Review · Operations", "Review · Network", "Notes"] },
] as const)(
  "makes same-name review destinations distinguishable across $mode",
  async ({ mode, labels }) => {
    fixture.mode = mode;
    fixture.navigate.mockClear();
    const target = second();
    const drafts = () => useComposerDraftStore.getState();
    drafts().setPrompt(first, "Original synthetic first draft");
    drafts().setPrompt(target, "");
    try {
      await page.viewport(960, 720);
      await using screen = await render(<ReviewCenterPage />);
      const picker = screen.getByRole("combobox", { name: "Target thread for feedback" });
      const select = picker.element() as HTMLSelectElement;
      const options = Array.from(select.options);
      const key = (thread: typeof first) => `${thread.environmentId}:${thread.threadId}`;
      expect(options.map((option) => option.value)).toEqual([
        key(first),
        key(target),
        key({ environmentId: localId, threadId: uniqueThreadId }),
      ]);
      expect(
        options.map((option) => option.text),
        "visible native labels must distinguish destinations",
      ).toEqual(labels);
      await expect.element(picker).toHaveValue(key(first));
      await picker.click();
      await userEvent.keyboard("{ArrowDown}{Enter}");
      await expect.element(picker).toHaveValue(key(target));
      await screen.getByRole("button", { name: /^Send to composer/ }).click();
      expect(drafts().getComposerDraft(first)?.prompt).toBe("Original synthetic first draft");
      expect(drafts().getComposerDraft(target)?.prompt).toContain("Check the synthetic report");
      expect(fixture.navigate).toHaveBeenCalledExactlyOnceWith({
        to: "/$environmentId/$threadId",
        params: target,
      });
    } finally {
      drafts().setPrompt(first, "");
      drafts().setPrompt(target, "");
    }
  },
);
