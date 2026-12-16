import { RegistryContext } from "@effect/atom-react";
import type { EnvironmentThreadState } from "@t3tools/client-runtime/state/threads";
import { RunId } from "@t3tools/contracts";
import * as Option from "effect/Option";
import * as DateTime from "effect/DateTime";
import { AsyncResult, type Atom, AtomRegistry } from "effect/reactivity";
import { type ComponentProps } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

const state = vi.hoisted(() => ({
  threadState: null as unknown as Atom.Writable<AsyncResult.AsyncResult<EnvironmentThreadState>>,
  workflow: null as unknown,
  commandResult: undefined as unknown,
  commandCalls: 0,
}));

vi.mock(import("@t3tools/client-runtime/state/thread-workflows"), async (importOriginal) => ({
  ...(await importOriginal()),
  deriveThreadQueueWorkflowState: (() => state.workflow) as never,
}));

vi.mock(import("../../state/entities"), async (importOriginal) => ({
  ...(await importOriginal()),
  // The linked environment is connected, but its thread is not in the loaded shell.
  useQuietThreadShell: ((target: { readonly environmentId: string } | null) =>
    target === null || target.environmentId === "environment:linked"
      ? null
      : { title: "Release lead" }) as never,
}));

vi.mock(import("../../state/environments"), async (importOriginal) => ({
  ...(await importOriginal()),
  useEnvironment: ((environmentId: string | null) =>
    environmentId === "environment:linked" ? { environmentId } : null) as never,
}));

vi.mock(import("../../state/query"), async (importOriginal) => ({
  ...(await importOriginal()),
  useEnvironmentQuery: (() => ({
    data: { tasks: [{ id: "task:webhook", title: "PR dispatcher" }] },
  })) as never,
}));

// The thread detail atoms are real, fed by one state atom the test writes.
vi.mock(import("../../state/threads"), async (importOriginal) => {
  const { createEnvironmentThreadDetailAtoms, EMPTY_ENVIRONMENT_THREAD_STATE } =
    await import("@t3tools/client-runtime/state/threads");
  const { AsyncResult, Atom } = await import("effect/reactivity");
  const Option = await import("effect/Option");
  const { makeThreadProjectionFixture } = await import("../../test-fixtures");
  state.threadState = Atom.make<AsyncResult.AsyncResult<EnvironmentThreadState>>(
    AsyncResult.success({
      ...EMPTY_ENVIRONMENT_THREAD_STATE,
      data: Option.some(makeThreadProjectionFixture()),
    }),
  ).pipe(Atom.keepAlive);
  return {
    ...(await importOriginal()),
    environmentThreadDetails: createEnvironmentThreadDetailAtoms(() => state.threadState),
  };
});

vi.mock(import("../../state/use-atom-command"), async (importOriginal) => ({
  ...(await importOriginal()),
  useAtomCommand: (() => async () => {
    state.commandCalls += 1;
    return state.commandResult;
  }) as never,
}));

vi.mock(import("../../assets/assetUrls"), async (importOriginal) => ({
  ...(await importOriginal()),
  useAssetUrls: ((_environmentId: never, resources: ReadonlyArray<{ attachmentId: string }>) =>
    resources.map((resource) => `https://assets.test/${resource.attachmentId}`)) as never,
}));

import "~/index.css";
import { EMPTY_ENVIRONMENT_THREAD_STATE } from "@t3tools/client-runtime/state/threads";

import { render as renderUi } from "../../../test/render";
import { makeThreadProjectionFixture } from "../../test-fixtures";
import { QueuedRunsControl } from "./QueuedRunsControl";

function setup() {
  state.workflow = null;
  state.commandResult = undefined;
  state.commandCalls = 0;
}

const baseProps = {
  environmentId: "environment:test" as never,
  optimisticMessages: [],
  threadId: "thread:test" as never,
  editingRunId: null,
  editBlockedReason: null,
  onEditQueuedRun: () => undefined,
  onCancelEdit: () => undefined,
  timestampFormat: "locale",
  onOpenThread: () => undefined,
  onImageExpand: () => undefined,
} satisfies ComponentProps<typeof QueuedRunsControl>;

it.each([320, 390, 1390])("keeps attributed queued message actions independently reachable at %i px", async (width) => {
  setup();
  await page.viewport(width, 844);
  const registry = AtomRegistry.make();
  await using stack = new AsyncDisposableStack();
  stack.defer(() => registry.dispose());
  registry.set(state.threadState, AsyncResult.success<EnvironmentThreadState>({
    ...EMPTY_ENVIRONMENT_THREAD_STATE,
    data: Option.some(makeThreadProjectionFixture()),
  }));
  const text = "Synthetic automated verification queued while the current turn is busy.";
  const runId = RunId.make("run:queued-for-layout");
  const onEditQueuedRun = vi.fn();
  state.workflow = {
    activeRun: { id: "run:active" },
    canPromoteToSteer: true,
    queuedRuns: [{
      run: { id: runId, userMessageId: "message:queued" },
      message: {
        role: "user", createdBy: "agent", scheduledTaskId: "task:webhook",
        text, createdAt: DateTime.makeUnsafe("2026-01-01T16:23:00Z"),
      },
      text, attachments: [],
    }],
  };
  await using screen = await renderUi(
    <div className="h-dvh w-full overflow-hidden bg-background text-foreground">
      <div className="chat-content-lane">
        <RegistryContext.Provider value={registry}>
          <QueuedRunsControl
            {...baseProps}
            timestampFormat="12-hour"
            steerShortcut={{ key: "enter", modKey: true, shiftKey: true, altKey: false, ctrlKey: false, metaKey: false }}
            onEditQueuedRun={onEditQueuedRun}
          />
        </RegistryContext.Provider>
      </div>
    </div>,
  );
  const queue = screen.getByRole("region", { name: /^1 queued message$/ });
  const source = queue.getByRole("link", { name: "Open automation", exact: true });
  const send = queue.getByRole("button", { name: /^Send now/ });
  const edit = queue.getByRole("button", { name: "Edit queued message" });
  const remove = queue.getByRole("button", { name: "Remove queued message" });
  await expect.element(source).toBeVisible();
  const node = source.element() as HTMLElement;
  node.focus();
  await expect.element(source).toHaveFocus();
  const lane = queue.element().getBoundingClientRect();
  for (const target of [source, send, edit, remove]) {
    const element = target.element();
    const rect = element.getBoundingClientRect();
    const center = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    const leftOverflow = Number(Math.max(0, lane.left - rect.left).toFixed(1));
    const rightOverflow = Number(Math.max(0, rect.right - lane.right).toFixed(1));
    console.log("queue bound", width, element.textContent, element.getAttribute("aria-label"),
      lane.width, rect.width, leftOverflow, rightOverflow, !!center && element.contains(center));
    expect(!!center && element.contains(center), "each control center is independently hittable").toBe(true);
    expect(leftOverflow + rightOverflow, "control stays inside the real timeline lane").toBeLessThan(1);
  }
  await userEvent.keyboard("{Tab}");
  await expect.element(send).toHaveFocus();
  await userEvent.keyboard("{Tab}");
  await expect.element(edit).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  expect(onEditQueuedRun).toHaveBeenCalledExactlyOnceWith({
    runId, messageId: "message:queued", text, attachments: [],
  });
  await userEvent.keyboard("{Tab}");
  await expect.element(remove).toHaveFocus();
  expect(state.commandCalls).toBe(0);
});
