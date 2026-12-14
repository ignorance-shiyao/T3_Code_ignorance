import { AsyncResult, Atom } from "effect/reactivity";
import * as Cause from "effect/Cause";
import {
  EnvironmentId,
  WorkflowRequestError,
  type WorkflowQuestion,
  type WorkflowRun,
} from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { page as browserPage, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { act, render } from "../../../test/render";
import { getThemeSnapshot, setAppearanceMode } from "../../hooks/useTheme";
import { readUiStylePreferences, updateUiStylePreferences } from "../../workspace/uiStyleStore";
import { WorkflowInbox } from "./WorkflowInbox";

const environmentId = EnvironmentId.make("laptop");
const at = (minute: number) => new Date(Date.UTC(2026, 10, 1, 0, minute)).toISOString();
const run = (runId: string, title: string): WorkflowRun => ({
  runId,
  workflow: "issue-triage",
  version: 1,
  title,
  status: "waiting",
  detail: null,
  result: null,
  pauses: 0,
  retired: false,
  resumesAt: null,
  parentRunId: null,
  parentStep: null,
  startedAt: at(0),
  updatedAt: at(0),
  endedAt: null,
});
const question = (runId: string, minute: number): WorkflowQuestion => ({
  runId,
  name: "triage",
  request: { title: `${runId}: bug or intended?`, choices: ["Bug", "Intended"] },
  askedAt: at(minute),
  thread: null,
});

const state = vi.hoisted(() => ({
  live: { query: "live" },
  snapshot: { workflows: [], runs: [], questions: [] } as {
    workflows: ReadonlyArray<unknown>;
    runs: ReadonlyArray<unknown>;
    questions: ReadonlyArray<unknown>;
  },
  /** Runs the list leaves out, as the server reads one on its own. */
  unlisted: {} as Record<string, { run: unknown; questions: ReadonlyArray<unknown> }>,
  /** Set when reading a run on its own fails other than with the server's answer. */
  lookupError: null as string | null,
  commands: [] as Array<unknown>,
  fail: null as string | null,
  references: {} as Record<string, ReadonlyArray<unknown>>,
  // What the live subscription says once an answer lands.
  onAnswer: null as (() => void) | null,
  // Holds the answer's reply until it settles, as on a slow connection.
  reply: null as Promise<void> | null,
}));
const canOperate = Atom.make(true);

vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      workflowsLive: (() => state.live) as never,
      workflowRun: ((target: { readonly input: { readonly runId: string } }) =>
        target.input) as never,
      answerWorkflowQuestion: {
        ...actual.serverEnvironment.answerWorkflowQuestion,
        permissionAtom: () => canOperate,
      },
    },
  };
});
vi.mock(import("../../state/query"), async (original) => ({
  ...(await original()),
  useEnvironmentQuery: ((request: unknown) => {
    const answered = (data: unknown) => ({ data, error: null, isPending: false, refresh: vi.fn() });
    if (request === null) return answered(null);
    if (request === state.live) return answered(state.snapshot);
    const runId = (request as { runId?: string }).runId ?? "";
    if (state.snapshot.runs.some((listed) => (listed as { runId?: string }).runId === runId)) {
      return answered({ run: null, steps: [], references: state.references[runId] ?? [] });
    }
    // A run the list leaves out is read on its own; the server has no run a stale link names.
    const unlisted = state.unlisted[runId];
    if (unlisted !== undefined) {
      return answered({ ...unlisted, steps: [], references: state.references[runId] ?? [] });
    }
    const message = `Workflow run ${runId} was not found.`;
    return {
      data: null,
      error: state.lookupError ?? message,
      failure:
        state.lookupError === null ? new WorkflowRequestError({ message }) : new Error("offline"),
      isPending: false,
      refresh: vi.fn(),
    };
  }) as never,
}));
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (() => (value: { readonly input: unknown }) => {
    state.commands.push(value.input);
    if (state.fail === null) state.onAnswer?.();
    const result =
      state.fail === null
        ? AsyncResult.success(undefined)
        : AsyncResult.failure(Cause.fail({ problem: state.fail }));
    return (state.reply ?? Promise.resolve()).then(() => result);
  }) as never,
}));
// Doubles for the Issues and Pull requests pages' own views: no tracker is read or written.
vi.mock("../issue/IssueDetailPanel", () => ({
  IssueDetailPanel: ({ reference }: { readonly reference: { scope: string; key: string } }) => (
    <div>
      <p>{`Issue view ${reference.scope}#${reference.key}`}</p>
      <button type="button">Close issue</button>
    </div>
  ),
}));
vi.mock("../pullRequest/PullRequestDetailPanel", () => ({
  PullRequestDetailPanel: ({
    reference,
  }: {
    readonly reference: { repository: string; number: number };
  }) => (
    <div>
      <p>{`Pull request view ${reference.repository}#${reference.number}`}</p>
      {/* The real view keeps its composer mounted as a non-modal popup. */}
      <div role="dialog" aria-label="Pull request composer" />
    </div>
  ),
}));
vi.mock("./WorkflowThreadPane", () => ({
  default: () => null,
  WorkflowThreadTabLabel: () => "Agent",
  useOpenThreadPage: () => vi.fn(),
}));
vi.mock(import("../../state/peerLinks"), async (original) => ({
  ...(await original()),
  useLinkedEnvironments: (() => new Map()) as never,
}));
vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  useEnvironment: ((id: EnvironmentId | null) =>
    id === environmentId ? { environmentId, label: "Laptop" } : null) as never,
}));
// The run detail is the Runs view's own; here only where it shows and how it comes back matters.
vi.mock(import("./WorkflowRunFeed"), async (original) => ({
  ...(await original()),
  WorkflowRunFeed: (({
    node,
    onDecide,
    context,
    referencesAfter,
  }: {
    readonly node: { readonly run: { readonly title: string } };
    readonly onDecide?: () => void;
    readonly context?: React.ReactNode;
    readonly referencesAfter?: React.ReactNode;
  }) => (
    <div>
      {context}
      <p>{`Run detail ${node.run.title}`}</p>
      {referencesAfter}
      <button type="button" onClick={() => onDecide?.()}>
        Go to decision
      </button>
    </div>
  )) as never,
}));
vi.mock("../ChatMarkdown", () => ({
  default: ({ text }: { readonly text: string }) => <div>{text}</div>,
}));

async function desktop() {
  const width = window.innerWidth;
  const height = window.innerHeight;
  await browserPage.viewport(1280, 800);
  return { [Symbol.asyncDispose]: () => browserPage.viewport(width, height) };
}

const selectedRow = () => document.querySelector("[role=option][aria-selected=true]")?.textContent;

/** Fresh mock state for each test, before it sets its own. */
function setup() {
  state.unlisted = {};
  state.lookupError = null;
  state.commands = [];
  state.fail = null;
  state.references = {};
  state.onAnswer = null;
  state.reply = null;
}

describe("WorkflowInbox", () => {
  it.each(["flat", "liquid-glass"])(
    "uses a full-row selection without a side stripe in %s",
    async (style) => {
      setup();
      await using _ = await desktop();
      state.snapshot = {
        workflows: [],
        runs: [run("a", "Synthetic task A"), run("b", "Synthetic task B")],
        questions: [question("a", 1), question("b", 2)],
      };
      const root = document.documentElement;
      const previousStyle = root.getAttribute("data-ui-style");
      root.setAttribute("data-ui-style", style);
      try {
        await using screen = await render(
          <WorkflowInbox
            environmentId={environmentId}
            scope="needs-you"
            selectedRunId="a"
            runOpen={false}
            onOpenRunDetail={vi.fn()}
            onCloseRunDetail={vi.fn()}
            onOpenRun={vi.fn()}
            shownTab={null}
            onOpenReference={vi.fn()}
            onCloseLinked={vi.fn()}
            onOpenThread={vi.fn()}
            onOpenDefinitions={vi.fn()}
          />,
        );
        const active = screen.getByRole("option", { name: /Synthetic task A/ });
        const inactive = screen.getByRole("option", { name: /Synthetic task B/ });
        await expect.element(active).toHaveAttribute("aria-selected", "true");
        await expect.element(inactive).toHaveAttribute("aria-selected", "false");
        const selectedStyle = getComputedStyle(active.element());
        const otherStyle = getComputedStyle(inactive.element());
        expect(selectedStyle.backgroundColor).not.toBe(otherStyle.backgroundColor);
        expect(selectedStyle.borderInlineStartWidth).toBe("0px");
        expect(otherStyle.borderInlineStartWidth).toBe("0px");
      } finally {
        if (previousStyle === null) root.removeAttribute("data-ui-style");
        else root.setAttribute("data-ui-style", previousStyle);
      }
    },
  );

  it("keeps a long workflow identifier inside the detail header at mobile width", async () => {
    setup();
    await browserPage.viewport(320, 720);
    const long = "reviewwithoneverylongworkflowidentifierwhosecharacterscannotnormallywrap";
    state.snapshot = {
      workflows: [],
      runs: [{ ...run("a", "Synthetic review"), workflow: long }],
      questions: [question("a", 1)],
    };
    await using screen = await render(
      <main
        data-testid="workflow-shell"
        className="bg-background text-foreground flex h-dvh min-w-0 flex-col"
      >
        <WorkflowInbox
          environmentId={environmentId}
          scope="needs-you"
          selectedRunId="a"
          runOpen={false}
          onOpenRunDetail={vi.fn()}
          onCloseRunDetail={vi.fn()}
          onOpenRun={vi.fn()}
          shownTab={null}
          onOpenReference={vi.fn()}
          onCloseLinked={vi.fn()}
          onOpenThread={vi.fn()}
          onOpenDefinitions={vi.fn()}
        />
      </main>,
    );
    const header = screen.getByText(long, { exact: true });
    await expect.element(header).toBeVisible();
    const shell = screen.getByTestId("workflow-shell").element().getBoundingClientRect();
    const label = header.element().getBoundingClientRect();
    expect(label.right).toBeLessThanOrEqual(shell.right + 1);
    await expect.element(screen.getByRole("button", { name: /Open run/ })).toBeVisible();
  });

  it("keeps composing keys in the workflow filter and does not move queued selection", async () => {
    setup();
    await using _ = await desktop();
    state.snapshot = {
      workflows: [],
      runs: [run("a", "Review A"), run("b", "Review B")],
      questions: [question("a", 1), question("b", 2)],
    };
    await using screen = await render(
      <WorkflowInbox
        environmentId={environmentId}
        scope="needs-you"
        selectedRunId={null}
        runOpen={false}
        onOpenRunDetail={vi.fn()}
        onCloseRunDetail={vi.fn()}
        onOpenRun={vi.fn()}
        shownTab={null}
        onOpenReference={vi.fn()}
        onCloseLinked={vi.fn()}
        onOpenThread={vi.fn()}
        onOpenDefinitions={vi.fn()}
      />,
    );
    const filter = screen.getByRole("searchbox", { name: "Filter questions" });
    await filter.click();
    const composingEnter = new KeyboardEvent("keydown", {
      key: "Enter",
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    filter.element().dispatchEvent(composingEnter);
    expect(composingEnter.defaultPrevented).toBe(false);
    await expect.element(filter).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    const list = screen.getByRole("listbox", { name: "Questions" });
    await expect.element(list).toHaveFocus();
    const first = selectedRow();
    const composingNext = new KeyboardEvent("keydown", {
      key: "j",
      keyCode: 229,
      bubbles: true,
      cancelable: true,
    });
    list.element().dispatchEvent(composingNext);
    expect(composingNext.defaultPrevented).toBe(false);
    expect(selectedRow()).toBe(first);
    expect(state.commands).toEqual([]);

    await userEvent.keyboard("1");
    await expect.element(screen.getByText("Answer Bug? Press", { exact: false })).toBeVisible();
    const composingConfirm = new KeyboardEvent("keydown", {
      key: "Enter",
      isComposing: true,
      bubbles: true,
      cancelable: true,
    });
    list.element().dispatchEvent(composingConfirm);
    expect(composingConfirm.defaultPrevented).toBe(false);
    expect(state.commands).toEqual([]);
    expect(selectedRow()).toBe(first);
  });

  it("answers only on confirm, stays put on failure, advances on success, and ends clear", async () => {
    setup();
    await using _ = await desktop();
    state.snapshot = {
      workflows: [],
      runs: [run("a", "#1 Crash"), run("b", "#2 Slow")],
      questions: [question("a", 1), question("b", 2)],
    };
    state.commands = [];
    state.fail = "This question is no longer open";
    await using screen = await render(
      <WorkflowInbox
        environmentId={environmentId}
        scope="needs-you"
        selectedRunId={null}
        runOpen={false}
        onOpenRunDetail={vi.fn()}
        onCloseRunDetail={vi.fn()}
        onOpenRun={vi.fn()}
        shownTab={null}
        onOpenReference={vi.fn()}
        onCloseLinked={vi.fn()}
        onOpenThread={vi.fn()}
        onOpenDefinitions={vi.fn()}
      />,
    );
    await expect.element(screen.getByText("a: bug or intended?")).toBeVisible();

    // A number arms the choice; nothing is sent until Enter.
    await userEvent.keyboard("1");
    expect(state.commands).toEqual([]);
    await expect.element(screen.getByText("Answer Bug? Press", { exact: false })).toBeVisible();

    await userEvent.keyboard("{Enter}");
    await expect
      .element(screen.getByText("This question is no longer open", { exact: false }))
      .toBeVisible();
    expect(selectedRow()).toContain("#1 Crash");

    state.fail = null;
    await userEvent.keyboard("1");
    await userEvent.keyboard("{Enter}");
    await expect.element(screen.getByText("b: bug or intended?")).toBeVisible();
    // The answered row keeps its place, showing what was said.
    expect(document.querySelector("[role=option]")?.textContent).toContain("Bug");

    await screen.getByRole("button", { name: /Intended/ }).click();
    await expect.element(screen.getByText("Queue clear.")).toBeVisible();
    expect(state.commands).toEqual([
      { runId: "a", name: "triage", choice: "Bug" },
      { runId: "a", name: "triage", choice: "Bug" },
      { runId: "b", name: "triage", choice: "Intended" },
    ]);
  });
});

it.each([
  ["dark", "liquid-glass", false, "needs-you", 390],
  ["light", "liquid-glass", false, "all", 1024],
  ["dark", "liquid-glass", true, "all", 390],
  ["light", "flat", false, "needs-you", 510],
] as const)(
  "uses a clear workflow filter focus in %s %s (reduce transparency %s, scope %s)",
  async (appearance, style, reducedTransparency, scope, width) => {
    setup();
    const previousStyle = readUiStylePreferences();
    const previousAppearance = getThemeSnapshot().appearanceMode;
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const sample = document.createElement("span");
    state.snapshot = {
      workflows: [],
      runs: [run("a", "Review source"), run("b", "Inspect preview")],
      questions: [question("a", 1), question("b", 2)],
    };
    try {
      await browserPage.viewport(width, 820);
      await act(() => {
        setAppearanceMode(appearance);
        updateUiStylePreferences({ uiStyle: style, reducedTransparency, reducedMotion: true });
      });
      await using screen = await render(
        <WorkflowInbox
          environmentId={environmentId}
          scope={scope}
          selectedRunId={null}
          runOpen={false}
          onOpenRunDetail={vi.fn()}
          onCloseRunDetail={vi.fn()}
          onOpenRun={vi.fn()}
          shownTab={null}
          onOpenReference={vi.fn()}
          onCloseLinked={vi.fn()}
          onOpenThread={vi.fn()}
          onOpenDefinitions={vi.fn()}
        />,
      );
      const filter = screen.getByRole("searchbox", {
        name: scope === "all" ? "Filter runs" : "Filter questions",
      });
      await expect.element(filter).toBeVisible();
      const input = filter.element() as HTMLInputElement;
      const field = input.closest<HTMLElement>('[data-slot="input-control"]')!;
      field.after(sample);
      sample.style.backgroundColor =
        style === "flat" ? "var(--background)" : "var(--lg-surface-standard)";
      await userEvent.keyboard("{Tab}");
      input.focus();
      await expect.element(filter).toHaveFocus();
      const background = getComputedStyle(sample).backgroundColor;
      expect(background).not.toBe("rgba(0, 0, 0, 0)");
      await expect.poll(() => getComputedStyle(field).backgroundColor).toBe(background);
      if (style === "liquid-glass") {
        await expect.poll(() => getComputedStyle(field).outlineWidth).toBe("2px");
        expect(getComputedStyle(field).outlineStyle).toBe("solid");
      } else {
        expect(getComputedStyle(field).outlineStyle).toBe("none");
      }
      expect(getComputedStyle(field).backdropFilter).toBe("none");
      await userEvent.keyboard("{Enter}");
      await expect.element(screen.getByRole("listbox")).toHaveFocus();
    } finally {
      sample.remove();
      await act(() => {
        setAppearanceMode(previousAppearance);
        updateUiStylePreferences(previousStyle);
      });
      await browserPage.viewport(viewport.width, viewport.height);
    }
  },
);

it("clears just the workflow search and keeps the selected order", async () => {
  setup();
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  await browserPage.viewport(390, 820);
  await using _viewport = {
    [Symbol.asyncDispose]: () => browserPage.viewport(viewport.width, viewport.height),
  };
  state.snapshot = {
    workflows: [],
    runs: [run("a", "Review source"), run("b", "Inspect preview")],
    questions: [question("a", 1), question("b", 2)],
  };
  await using screen = await render(
    <WorkflowInbox
      environmentId={environmentId}
      scope="needs-you"
      selectedRunId={null}
      runOpen={false}
      onOpenRunDetail={vi.fn()}
      onCloseRunDetail={vi.fn()}
      onOpenRun={vi.fn()}
      shownTab={null}
      onOpenReference={vi.fn()}
      onCloseLinked={vi.fn()}
      onOpenThread={vi.fn()}
      onOpenDefinitions={vi.fn()}
    />,
  );
  const order = screen.getByRole("combobox", { name: "Order" });
  await order.click();
  await browserPage.getByRole("option", { name: "Newest first" }).click();
  const search = screen.getByRole("searchbox", { name: "Filter questions" });
  const clear = screen.getByRole("button", { name: "Clear search", exact: true });
  await expect.element(clear).not.toBeInTheDocument();
  await userEvent.fill(search, "Review source");
  await expect.element(screen.getByRole("option", { name: /Review source/ })).toBeVisible();
  await expect
    .element(screen.getByRole("option", { name: /Inspect preview/ }))
    .not.toBeInTheDocument();
  await userEvent.keyboard("{Tab}");
  await expect.element(clear).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(search).toHaveValue("");
  await expect.element(search).toHaveFocus();
  await expect.element(clear).not.toBeInTheDocument();
  await expect.element(order).toHaveTextContent("Newest first");
  await expect.element(screen.getByRole("option", { name: /Inspect preview/ })).toBeVisible();
  expect(state.commands).toEqual([]);
});

it.each([
  ["dark", "liquid-glass", false, 390],
  ["light", "liquid-glass", false, 1100],
  ["dark", "liquid-glass", true, 390],
  ["light", "flat", false, 1100],
] as const)(
  "keeps the linked workflow body solid and styles the toolbar in %s %s (reduce %s)",
  async (appearance, style, reducedTransparency, width) => {
    setup();
    const previousAppearance = getThemeSnapshot().appearanceMode;
    const previousStyle = readUiStylePreferences();
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const sample = document.createElement("span");
    const reference = {
      kind: "issue",
      key: "fixture#17",
      address: { provider: "github", scope: "fixture", key: "17" },
      title: "Synthetic issue",
      url: null,
      state: null,
      steps: [],
      origin: "step",
    };
    state.snapshot = {
      workflows: [],
      runs: [{ ...run("a", "Review source"), subject: reference }],
      questions: [question("a", 1)],
    };
    state.references.a = [reference];
    const onCloseLinked = vi.fn();
    try {
      await browserPage.viewport(width, 820);
      await act(() => {
        setAppearanceMode(appearance);
        updateUiStylePreferences({ uiStyle: style, reducedTransparency, reducedMotion: true });
      });
      await using screen = await render(
        <WorkflowInbox
          environmentId={environmentId}
          scope="needs-you"
          selectedRunId="a"
          runOpen={true}
          onOpenRunDetail={vi.fn()}
          onCloseRunDetail={vi.fn()}
          onOpenRun={vi.fn()}
          shownTab={{ kind: "issue", key: "fixture#17" }}
          onOpenReference={vi.fn()}
          onCloseLinked={onCloseLinked}
          onOpenThread={vi.fn()}
          onOpenDefinitions={vi.fn()}
        />,
      );
      const body = screen.getByRole("region", { name: "Linked item" });
      await expect.element(body).toBeVisible();
      const back = screen.getByRole("button", { name: /Back to run/ });
      const toolbar = back.element().parentElement!;
      toolbar.after(sample);
      sample.style.backgroundColor = "var(--background)";
      expect(getComputedStyle(body.element().parentElement!).backgroundColor).toBe(
        getComputedStyle(sample).backgroundColor,
      );
      expect(getComputedStyle(body.element()).backdropFilter).toBe("none");
      if (style === "liquid-glass") {
        sample.remove();
        sample.style.backgroundColor = "var(--lg-surface-standard)";
        toolbar.after(sample);
        const surface = getComputedStyle(sample).backgroundColor;
        expect(surface).not.toBe("rgba(0, 0, 0, 0)");
        await expect.poll(() => getComputedStyle(toolbar).backgroundColor).toBe(surface);
      } else {
        expect(getComputedStyle(toolbar).backgroundColor).toBe("rgba(0, 0, 0, 0)");
      }
      expect(getComputedStyle(toolbar).backdropFilter).toBe("none");
      await back.click();
      expect(onCloseLinked).toHaveBeenCalledOnce();
      expect(state.commands).toEqual([]);
    } finally {
      sample.remove();
      await act(() => {
        setAppearanceMode(previousAppearance);
        updateUiStylePreferences(previousStyle);
      });
      await browserPage.viewport(viewport.width, viewport.height);
    }
  },
);
