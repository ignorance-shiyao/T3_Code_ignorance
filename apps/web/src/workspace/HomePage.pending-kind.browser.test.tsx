import { RegistryContext } from "@effect/atom-react";
import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import type { ThreadStructure } from "@t3tools/client-runtime/state/models";
import {
  EnvironmentId,
  NodeId,
  ProjectId,
  ProviderSessionId,
  RuntimeRequestId,
  ThreadId,
  TurnItemId,
} from "@t3tools/contracts";
import * as DateTime from "effect/DateTime";
import { Atom, AtomRegistry } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { act, render } from "../../test/render";
import type { ActivityThreadInput } from "../components/activity/activityCenter.logic";
import { HomePage } from "./HomePage";

const fixture = vi.hoisted(() => ({
  liveAtom: undefined as Atom.Writable<readonly ActivityThreadInput[]> | undefined,
  projectionAtom: undefined as Atom.Writable<Pick<ThreadStructure, "runtimeRequests" | "turnItems"> | undefined> | undefined,
  writable: false,
  approve: vi.fn(async () => ({ _tag: "Success" })),
  answer: vi.fn(async () => ({ _tag: "Success" })),
  approvalToken: Symbol(),
  inputToken: Symbol(),
}));
vi.mock("../state/threads", async (original) => {
  const actual = await original<typeof import("../state/threads")>();
  const { Atom } = await import("effect/reactivity");
  const live = Atom.make<readonly ActivityThreadInput[]>([]);
  fixture.liveAtom = live;
  return {
    ...actual,
    environmentThreadShells: {
      ...actual.environmentThreadShells,
      threadShellsAtom: live,
      quietThreadShellsAtom: Atom.make([]),
    },
    threadEnvironment: {
      ...actual.threadEnvironment,
      respondToApproval: fixture.approvalToken,
      respondToUserInput: fixture.inputToken,
    },
  };
});
vi.mock("../state/entities", async (original) => {
  const { Atom } = await import("effect/reactivity");
  const { useAtomValue } = await import("@effect/atom-react");
  const projectionAtom = Atom.make<Pick<ThreadStructure, "runtimeRequests" | "turnItems"> | undefined>(undefined);
  fixture.projectionAtom = projectionAtom;
  return {
    ...(await original<typeof import("../state/entities")>()),
    useProjects: () => [],
    useThreadProjection: (ref: { environmentId: EnvironmentId; threadId: ThreadId }) => {
      const projection = useAtomValue(projectionAtom);
      return ref.environmentId === environmentId && ref.threadId === threadId && projection
        ? { projection }
        : undefined;
    },
  };
});
vi.mock("../state/session", async (original) => ({
  ...(await original<typeof import("../state/session")>()),
  readEnvironmentScope: () => fixture.writable,
}));
vi.mock("../state/use-orchestration-command", () => ({
  useOrchestrationCommand: (token: symbol) => {
    if (token === fixture.approvalToken) return fixture.approve;
    if (token === fixture.inputToken) return fixture.answer;
    throw new Error("Unexpected mock command");
  },
}));

const environmentId = EnvironmentId.make("home-fixture-env");
const threadId = ThreadId.make("home-pending-thread");
const projectId = ProjectId.make("home-pending-project");
const nodeId = NodeId.make("home-fixture-node");
const now = DateTime.makeUnsafe("2026-06-20T00:00:00Z");
const approvalId = RuntimeRequestId.make("fixture-approval");
const questionId = RuntimeRequestId.make("fixture-question");
const title = "Synthetic request thread";
const prompt = "Synthetic approval payload";
const question = "Which synthetic sample should continue?";
const requestBase = {
  nodeId,
  providerTurnId: null,
  nativeRequestRef: null,
  createdAt: now,
  resolvedAt: null,
  status: "pending",
} as const;
const live = {
  type: "live",
  providerSessionId: ProviderSessionId.make("home-fixture-provider"),
} as const;
const approval = {
  ...requestBase,
  id: approvalId,
  kind: "command",
  responseCapability: live,
} as const;
const input = {
  ...requestBase,
  id: questionId,
  kind: "user_input",
  responseCapability: live,
} as const;
const turnBase = {
  threadId,
  runId: null,
  nodeId,
  providerThreadId: null,
  providerTurnId: null,
  nativeItemRef: null,
  parentItemId: null,
  status: "completed",
  title: null,
  startedAt: now,
  completedAt: now,
  updatedAt: now,
} as const;
const turnItems = [
  {
    ...turnBase,
    ordinal: 0,
    id: TurnItemId.make("test-approval-item"),
    type: "approval_request",
    requestId: approvalId,
    requestKind: "command",
    prompt,
  },
  {
    ...turnBase,
    ordinal: 1,
    id: TurnItemId.make("test-question-item"),
    type: "user_input_request",
    requestId: questionId,
    responseMode: "message",
    questions: [
      {
        id: "sample",
        header: "Select sample",
        question,
        required: true,
        allowCustomAnswer: true,
        options: [{ label: "Sample A", value: "Sample A", description: "" }],
      },
    ],
  },
] satisfies ThreadStructure["turnItems"];

async function mountQueue({
  hasApproval,
  hasInput,
  requests,
  writable,
}: {
  hasApproval: boolean;
  hasInput: boolean;
  requests: ThreadStructure["runtimeRequests"];
  writable: boolean;
}) {
  const previous = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(840, 700);
  fixture.approve.mockClear();
  fixture.answer.mockClear();
  fixture.writable = writable;
  const registry = AtomRegistry.make();
  const projectionAtom = fixture.projectionAtom;
  if (!fixture.liveAtom || !projectionAtom) throw new Error("Missing local shell or projection fixture");
  registry.set(projectionAtom, { runtimeRequests: requests, turnItems });
  registry.set(fixture.liveAtom, [{
    environmentId, id: threadId, projectId, title,
    hasPendingApprovals: hasApproval, hasPendingUserInput: hasInput,
    updatedAt: DateTime.formatIso(now),
  }]);
  const root = createRootRoute({ component: Outlet });
  const home = createRoute({ getParentRoute: () => root, path: "/", component: HomePage });
  const destination = createRoute({
    getParentRoute: () => root,
    path: "/$environmentId/$threadId",
    component: () => <p>Opened synthetic thread</p>,
  });
  const router = createRouter({
    routeTree: root.addChildren([home, destination]),
    history: createMemoryHistory({ initialEntries: ["/"] }),
    disableGlobalCatchBoundary: true,
  });
  const container = document.createElement("div");
  Object.assign(container.style, { width: "820px", height: "680px" });
  const screen = await render(
    <RegistryContext.Provider value={registry}>
      <RouterProvider router={router} />
    </RegistryContext.Provider>,
    { router: false, container },
  );
  const heading = screen.getByRole("heading", { name: title, exact: true });
  await expect.element(heading).toBeVisible();
  const article = heading.element().closest("article");
  if (!article) throw new Error("Missing actual Home request article");
  return {
    screen, router, card: page.elementLocator(article),
    updateRequests: (runtimeRequests: ThreadStructure["runtimeRequests"]) =>
      act(() => registry.set(projectionAtom, { runtimeRequests, turnItems })),
    async [Symbol.asyncDispose]() {
      try {
        await screen[Symbol.asyncDispose]();
      } finally {
        registry.dispose();
        fixture.writable = false;
        await page.viewport(previous.width, previous.height);
      }
    },
  };
}

it("matches a Question card to the real input rather than the newer approval", async () => {
  await using env = await mountQueue({
    hasApproval: false,
    hasInput: true,
    requests: [approval, input],
    writable: true,
  });
  await expect.element(env.card.getByText("Input needed", { exact: true })).toBeVisible();
  expect(
    env.card.element().textContent,
    "the Question card must not expose a different request's approval payload",
  ).not.toContain(prompt);
  await expect.element(env.card.getByText(question, { exact: true })).toBeVisible();
  await expect
    .element(env.card.getByRole("button", { name: "Approve", exact: true }))
    .not.toBeInTheDocument();
  await env.card.getByRole("button", { name: "Sample A", exact: true }).click();
  expect(fixture.answer).toHaveBeenCalledExactlyOnceWith({
    environmentId,
    input: { threadId, requestId: questionId, answers: { sample: "Sample A" } },
  });
  expect(fixture.approve).not.toHaveBeenCalled();
  const open = env.card.getByRole("button", { name: "Open thread", exact: true });
  (open.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect
    .element(env.screen.getByText("Opened synthetic thread", { exact: true }))
    .toBeVisible();
  expect(env.router.state.location.pathname).toBe(`/${environmentId}/${threadId}`);
});

it("keeps a lagging Approval card non-operative after its matching request disappears", async () => {
  await using env = await mountQueue({
    hasApproval: true,
    hasInput: false,
    requests: [input],
    writable: true,
  });
  await expect.element(env.card.getByText("Approval required", { exact: true })).toBeVisible();
  expect(
    env.card.element().textContent,
    "an Approval card without a matching request must not expose another request's question",
  ).not.toContain(question);
  await expect
    .element(env.card.getByText("Open the thread to review the latest state.", { exact: true }))
    .toBeVisible();
  await expect
    .element(env.card.getByRole("button", { name: "Open thread", exact: true }))
    .toBeEnabled();
  expect(fixture.approve).not.toHaveBeenCalled();
  expect(fixture.answer).not.toHaveBeenCalled();
});

it("retains one Approval-first card for both shell flags and keeps read-only controls inert", async () => {
  await using env = await mountQueue({
    hasApproval: true,
    hasInput: true,
    requests: [approval, input],
    writable: false,
  });
  await expect.element(env.card.getByText(prompt, { exact: true })).toBeVisible();
  await expect.element(env.screen.getByRole("heading", { name: title, exact: true })).toBeVisible();
  await expect
    .element(env.screen.getByText("Input needed", { exact: true }))
    .not.toBeInTheDocument();
  const approve = env.card.getByRole("button", { name: "Approve", exact: true });
  await expect.element(approve).toBeDisabled();
  (approve.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  expect(fixture.approve).not.toHaveBeenCalled();
  expect(fixture.answer).not.toHaveBeenCalled();
});

it("forwards a live Approval to its exact original environment, thread, and request", async () => {
  await using env = await mountQueue({
    hasApproval: true,
    hasInput: true,
    requests: [input, approval],
    writable: true,
  });
  await expect.element(env.card.getByText(prompt, { exact: true })).toBeVisible();
  await env.card.getByRole("button", { name: "Approve", exact: true }).click();
  expect(fixture.approve).toHaveBeenCalledExactlyOnceWith({
    environmentId,
    input: { threadId, requestId: approvalId, decision: "accept" },
  });
  expect(fixture.answer).not.toHaveBeenCalled();
});

it("keeps read-only Question options and the custom reply disabled", async () => {
  await using env = await mountQueue({
    hasApproval: false,
    hasInput: true,
    requests: [input],
    writable: false,
  });
  await expect.element(env.card.getByText(question, { exact: true })).toBeVisible();
  await expect
    .element(env.card.getByRole("button", { name: "Sample A", exact: true }))
    .toBeDisabled();
  await expect.element(env.card.getByRole("textbox")).toBeDisabled();
  await expect.element(env.card.getByRole("button", { name: "Reply", exact: true })).toBeDisabled();
  expect(fixture.approve).not.toHaveBeenCalled();
  expect(fixture.answer).not.toHaveBeenCalled();
});

const unavailableInput = {
  ...input,
  responseCapability: { type: "not_resumable", reason: "Synthetic provider request ended" },
} as const;

it("does not send a custom answer for an unavailable request", async () => {
  await using env = await mountQueue({
    hasApproval: false, hasInput: true, requests: [unavailableInput], writable: true,
  });
  await expect.element(env.card.getByText(question, { exact: true })).toBeVisible();
  await expect.element(env.card.getByRole("button", { name: "Sample A", exact: true })).toBeDisabled();
  const field = env.card.getByRole("textbox");
  if (!(field.element() as HTMLInputElement).disabled) {
    await field.fill("Synthetic answer");
    await userEvent.keyboard("{Enter}");
  }
  expect(fixture.answer, "the ended native request must not reach the reply RPC").not.toHaveBeenCalled();
  await expect.element(field).toBeDisabled();
  await expect.element(env.card.getByRole("button", { name: "Reply", exact: true })).toBeDisabled();
  await expect.element(env.card.getByRole("button", { name: "Open thread", exact: true })).toBeEnabled();
  expect(fixture.approve).not.toHaveBeenCalled();
});

it("blocks form submission of an existing draft if the request becomes unavailable", async () => {
  await using env = await mountQueue({
    hasApproval: false, hasInput: true, requests: [input], writable: true,
  });
  const field = env.card.getByRole("textbox");
  await field.fill("Synthetic draft retained");
  await expect.element(env.card.getByRole("button", { name: "Reply", exact: true })).toBeEnabled();
  await env.updateRequests([unavailableInput]);
  await expect.element(env.card.getByRole("button", { name: "Sample A", exact: true })).toBeDisabled();
  await expect.element(field).toHaveValue("Synthetic draft retained");
  const form = (field.element() as HTMLInputElement).form;
  if (!form) throw new Error("Missing real quick-reply form");
  await act(() => form.requestSubmit());
  expect(fixture.answer, "a queued or programmatic submit must respect the latest native capability").not.toHaveBeenCalled();
  await expect.element(field).toBeDisabled();
});

it.each([live, { type: "message" }] as const)("sends permitted custom replies for $type requests", async (responseCapability) => {
  await using env = await mountQueue({
    hasApproval: false, hasInput: true, requests: [{ ...input, responseCapability }], writable: true,
  });
  const field = env.card.getByRole("textbox");
  await field.fill(" Synthetic permitted answer ");
  await userEvent.keyboard("{Enter}");
  expect(fixture.answer).toHaveBeenCalledExactlyOnceWith({
    environmentId, input: { threadId, requestId: questionId, answers: { sample: "Synthetic permitted answer" } },
  });
  expect(fixture.approve).not.toHaveBeenCalled();
});
