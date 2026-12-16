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
import { cdp, page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { act, render } from "../../test/render";
import type { ActivityThreadInput } from "../components/activity/activityCenter.logic";
import { getThemeSnapshot, setAppearanceMode } from "../hooks/useTheme";
import { HomePage } from "./HomePage";
import { readUiStylePreferences, updateUiStylePreferences } from "./uiStyleStore";

const fixture = vi.hoisted(() => ({
  liveAtom: undefined as Atom.Writable<readonly ActivityThreadInput[]> | undefined,
  projectionAtom: undefined as
    | Atom.Writable<Pick<ThreadStructure, "runtimeRequests" | "turnItems"> | undefined>
    | undefined,
  writable: false,
  projects: [] as { environmentId: EnvironmentId; id: ProjectId; title: string }[],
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
  const projectionAtom = Atom.make<
    Pick<ThreadStructure, "runtimeRequests" | "turnItems"> | undefined
  >(undefined);
  fixture.projectionAtom = projectionAtom;
  return {
    ...(await original<typeof import("../state/entities")>()),
    useProjects: () =>
      fixture.projects.map((project) => ({
        ...project,
        workspaceRoot: "/synthetic/home-project",
        defaultModelSelection: null,
        scripts: [],
        createdAt: "2026-06-20T00:00:00Z",
        updatedAt: "2026-06-20T00:00:00Z",
      })),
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
  width = 840,
  height = 700,
  locale = "en",
  threadTitle = title,
  extraThreads = [],
}: {
  hasApproval: boolean;
  hasInput: boolean;
  requests: ThreadStructure["runtimeRequests"];
  writable: boolean;
  width?: number;
  height?: number;
  locale?: "en" | "zh";
  threadTitle?: string;
  extraThreads?: readonly ActivityThreadInput[];
}) {
  const previous = { width: window.innerWidth, height: window.innerHeight };
  await page.viewport(width, height);
  fixture.approve.mockClear();
  fixture.answer.mockClear();
  fixture.writable = writable;
  const registry = AtomRegistry.make();
  const projectionAtom = fixture.projectionAtom;
  if (!fixture.liveAtom || !projectionAtom)
    throw new Error("Missing local shell or projection fixture");
  // Keep the synthetic values alive while GT lazily loads a non-default locale.
  registry.mount(fixture.liveAtom);
  registry.mount(projectionAtom);
  registry.set(projectionAtom, { runtimeRequests: requests, turnItems });
  registry.set(fixture.liveAtom, [
    {
      environmentId,
      id: threadId,
      projectId,
      title: threadTitle,
      hasPendingApprovals: hasApproval,
      hasPendingUserInput: hasInput,
      updatedAt: DateTime.formatIso(now),
    },
    ...extraThreads,
  ]);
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
  Object.assign(container.style, { width: `${width - 20}px`, height: `${height - 20}px` });
  const screen = await render(
    <RegistryContext.Provider value={registry}>
      <RouterProvider router={router} />
    </RegistryContext.Provider>,
    { router: false, container, locale },
  );
  if (locale === "zh") {
    console.info(
      "R235 zh actual DOM:",
      [...container.querySelectorAll("h1,h2,h3")].map((node) => node.textContent),
      container.textContent?.slice(0, 350),
    );
  }
  const heading = screen.getByRole("heading", { name: threadTitle, exact: true });
  await expect.element(heading).toBeVisible();
  const article = heading.element().closest("article");
  if (!article) throw new Error("Missing actual Home request article");
  return {
    screen,
    router,
    card: page.elementLocator(article),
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
    hasApproval: false,
    hasInput: true,
    requests: [unavailableInput],
    writable: true,
  });
  await expect.element(env.card.getByText(question, { exact: true })).toBeVisible();
  await expect
    .element(env.card.getByRole("button", { name: "Sample A", exact: true }))
    .toBeDisabled();
  const field = env.card.getByRole("textbox");
  if (!(field.element() as HTMLInputElement).disabled) {
    await field.fill("Synthetic answer");
    await userEvent.keyboard("{Enter}");
  }
  expect(
    fixture.answer,
    "the ended native request must not reach the reply RPC",
  ).not.toHaveBeenCalled();
  await expect.element(field).toBeDisabled();
  await expect.element(env.card.getByRole("button", { name: "Reply", exact: true })).toBeDisabled();
  await expect
    .element(env.card.getByRole("button", { name: "Open thread", exact: true }))
    .toBeEnabled();
  expect(fixture.approve).not.toHaveBeenCalled();
});

it("blocks form submission of an existing draft if the request becomes unavailable", async () => {
  await using env = await mountQueue({
    hasApproval: false,
    hasInput: true,
    requests: [input],
    writable: true,
  });
  const field = env.card.getByRole("textbox");
  await field.fill("Synthetic draft retained");
  await expect.element(env.card.getByRole("button", { name: "Reply", exact: true })).toBeEnabled();
  await env.updateRequests([unavailableInput]);
  await expect
    .element(env.card.getByRole("button", { name: "Sample A", exact: true }))
    .toBeDisabled();
  await expect.element(field).toHaveValue("Synthetic draft retained");
  const form = (field.element() as HTMLInputElement).form;
  if (!form) throw new Error("Missing real quick-reply form");
  await act(() => form.requestSubmit());
  expect(
    fixture.answer,
    "a queued or programmatic submit must respect the latest native capability",
  ).not.toHaveBeenCalled();
  await expect.element(field).toBeDisabled();
});

it.each([live, { type: "message" }] as const)(
  "sends permitted custom replies for $type requests",
  async (responseCapability) => {
    await using env = await mountQueue({
      hasApproval: false,
      hasInput: true,
      requests: [{ ...input, responseCapability }],
      writable: true,
    });
    const field = env.card.getByRole("textbox");
    await field.fill(" Synthetic permitted answer ");
    await userEvent.keyboard("{Enter}");
    expect(fixture.answer).toHaveBeenCalledExactlyOnceWith({
      environmentId,
      input: { threadId, requestId: questionId, answers: { sample: "Synthetic permitted answer" } },
    });
    expect(fixture.approve).not.toHaveBeenCalled();
  },
);

const headerViews = [
  {
    width: 320,
    height: 760,
    locale: "en",
    uiStyle: "flat",
    coarse: true,
    threadTitle: "WorkspaceAccessValidationAndProductionPreviewRouting",
    openLabel: "Open thread",
    status: "Input needed",
    ignoreLabel: "Ignore",
  },
  {
    width: 390,
    height: 760,
    locale: "zh",
    uiStyle: "liquid-glass",
    coarse: false,
    threadTitle: "华东数据中心资产盘点与工单关联验证批次三",
    openLabel: "打开会话",
    status: "需要输入",
    ignoreLabel: "忽略",
  },
  {
    width: 1390,
    height: 850,
    locale: "en",
    uiStyle: "flat",
    coarse: false,
    threadTitle: "Production preview review for the synthetic workspace",
    openLabel: "Open thread",
    status: "Input needed",
    ignoreLabel: "Ignore",
  },
] as const;

async function tapThreadEntry(node: Element) {
  const bounds = node.getBoundingClientRect();
  let x = bounds.left + bounds.width / 2;
  let y = bounds.top + bounds.height / 2;
  for (
    let current = window;
    current.frameElement;
    current = current.parent as Window & typeof globalThis
  ) {
    const frame = current.frameElement.getBoundingClientRect();
    x += frame.left + current.frameElement.clientLeft;
    y += frame.top + current.frameElement.clientTop;
  }
  await cdp().send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await cdp().send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

it.each(headerViews)(
  "keeps the full thread title and original entry available at $width px",
  async ({
    width,
    height,
    locale,
    uiStyle,
    coarse,
    threadTitle,
    openLabel,
    status,
    ignoreLabel,
  }) => {
    const preferences = readUiStylePreferences();
    const appearance = getThemeSnapshot().appearanceMode;
    try {
      if (coarse) {
        await cdp().send("Emulation.setTouchEmulationEnabled", {
          enabled: true,
          maxTouchPoints: 1,
        });
        await expect.poll(() => matchMedia("(pointer: coarse)").matches).toBe(true);
      }
      await act(() => {
        setAppearanceMode(uiStyle === "flat" ? "light" : "dark");
        updateUiStylePreferences({ uiStyle, reducedMotion: true, reducedTransparency: false });
      });
      await using env = await mountQueue({
        width,
        height,
        locale,
        threadTitle,
        hasApproval: false,
        hasInput: true,
        requests: [input],
        writable: false,
      });
      await expect.element(env.card.getByText(status, { exact: true })).toBeVisible();
      await expect.element(env.card.getByText(question, { exact: true })).toBeVisible();
      const heading = env.card
        .getByRole("heading", { name: threadTitle, exact: true })
        .element() as HTMLElement;
      const open = env.card
        .getByRole("button", { name: openLabel, exact: true })
        .element() as HTMLButtonElement;
      const ignore = env.card
        .getByRole("button", { name: ignoreLabel, exact: true })
        .element() as HTMLButtonElement;
      const rc = env.card.element();
      const h = heading.getBoundingClientRect();
      const b = open.getBoundingClientRect();
      const cardStyle = getComputedStyle(rc);
      const headlineWidth =
        rc.clientWidth - parseFloat(cardStyle.paddingLeft) - parseFloat(cardStyle.paddingRight);
      console.info("R235 actual decision header", {
        width,
        locale,
        style: uiStyle,
        heading: h.width,
        available: headlineWidth,
        renderedText: heading.scrollWidth,
        actionHeight: b.height,
      });
      if (width < 600) {
        expect(
          h.width / headlineWidth,
          "a narrow decision card must reserve its content width for the thread heading",
        ).toBeGreaterThan(0.94);
        expect(heading.scrollWidth).toBeLessThanOrEqual(heading.clientWidth + 1);
        expect(b.top).toBeGreaterThanOrEqual(h.bottom - 1);
        expect(b.right).toBeLessThanOrEqual(rc.getBoundingClientRect().right);
      } else {
        expect(h.right).toBeLessThanOrEqual(b.left);
        expect(b.top).toBeLessThan(h.top);
      }
      if (coarse) {
        for (const el of [open, ignore]) {
          const rect = el.getBoundingClientRect();
          expect(rect.width).toBeGreaterThanOrEqual(44);
          expect(rect.height).toBeGreaterThanOrEqual(44);
          expect(
            el.contains(
              document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2),
            ),
          ).toBe(true);
        }
        expect(open.getBoundingClientRect().right).toBeLessThanOrEqual(
          ignore.getBoundingClientRect().left,
        );
        await tapThreadEntry(open);
      } else {
        open.focus();
        await userEvent.keyboard("{Tab}");
        expect(document.activeElement).toBe(ignore);
        await userEvent.keyboard("{Shift>}{Tab}{/Shift}{Enter}");
      }
      await expect
        .element(env.screen.getByText("Opened synthetic thread", { exact: true }))
        .toBeVisible();
      expect(env.router.state.location.pathname).toBe(`/${environmentId}/${threadId}`);
      expect(fixture.answer).not.toHaveBeenCalled();
      expect(fixture.approve).not.toHaveBeenCalled();
    } finally {
      if (coarse) await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: false });
      await act(() => {
        setAppearanceMode(appearance);
        updateUiStylePreferences(preferences);
      });
    }
  },
);

const remoteScope = EnvironmentId.make("home-remote-fixture");
const remoteQueueTitle = "Remote fixture question";
const emptyProjectId = ProjectId.make("home-empty-project");
const scopeViews = [
  { width: 390, skin: "liquid-glass" },
  { width: 1390, skin: "flat" },
] as const;

it.each(scopeViews)(
  "does not show an empty foreign request category over a local pending decision at $width px",
  async ({ width, skin }) => {
    const previousPrefs = readUiStylePreferences();
    const appearance = getThemeSnapshot().appearanceMode;
    fixture.projects = [
      { environmentId, id: projectId, title: "Local queue project" },
      { environmentId: remoteScope, id: projectId, title: "Remote queue project" },
      { environmentId, id: emptyProjectId, title: "Empty queue project" },
    ];
    try {
      updateUiStylePreferences({ uiStyle: skin, reducedMotion: true, reducedTransparency: false });
      setAppearanceMode(skin === "flat" ? "light" : "dark");
      await using env = await mountQueue({
        width,
        height: 844,
        hasApproval: true,
        hasInput: false,
        requests: [approval],
        writable: false,
        extraThreads: [
          {
            environmentId: remoteScope,
            id: threadId,
            projectId,
            title: remoteQueueTitle,
            hasPendingUserInput: true,
          },
        ],
      });
      const project = env.screen.getByRole("combobox", { name: "Filter by project", exact: true });
      const filters = env.screen.getByRole("radiogroup", { name: "Needs You filter", exact: true });
      const all = filters.getByRole("radio", { name: /^All/ });
      const questions = filters.getByRole("radio", { name: /^Questions/ });
      const approvals = filters.getByRole("radio", { name: /^Approvals/ });
      expect(all.element().textContent).toMatch(/^All\s*2$/);
      await questions.click();
      await expect
        .element(env.screen.getByRole("heading", { name: remoteQueueTitle, exact: true }), {
          timeout: 1800,
        })
        .toBeVisible();
      await project.selectOptions(`${environmentId}:${projectId}`);
      expect(
        questions.elements().length,
        "A local project must not expose only another project's pending category",
      ).toBe(0);
      expect(all.element().textContent).toMatch(/^All\s*1$/);
      const heading = env.screen.getByRole("heading", { name: "Needs You", exact: true }).element();
      expect(heading.nextElementSibling?.textContent).toBe("1");

      await expect.element(all).toHaveAttribute("aria-checked", "true");
      expect(approvals.element().textContent).toMatch(/^Approvals\s*1$/);
      await expect
        .element(env.screen.getByRole("heading", { name: title, exact: true }))
        .toBeVisible();
      await expect
        .element(env.screen.getByText("No pending decisions", { exact: true }))
        .not.toBeInTheDocument();

      (project.element() as HTMLElement).focus();
      await project.selectOptions(`${environmentId}:${emptyProjectId}`);
      expect(all.element().textContent).toMatch(/^All\s*0$/);
      expect(heading.nextElementSibling?.textContent).toBe("0");

      await expect.element(all).toHaveAttribute("aria-checked", "true");
      await expect.element(project).toHaveFocus();
      await expect
        .element(env.screen.getByText("No pending decisions", { exact: true }))
        .toBeVisible();
      await expect.element(approvals).not.toBeInTheDocument();
      await expect.element(questions).not.toBeInTheDocument();

      await project.selectOptions("all");
      expect(heading.nextElementSibling?.textContent).toBe("2");

      expect(all.element().textContent).toMatch(/^All\s*2$/);
      expect(approvals.element().textContent).toMatch(/^Approvals\s*1$/);
      expect(questions.element().textContent).toMatch(/^Questions\s*1$/);
      await all.click();

      await project.selectOptions(`${remoteScope}:${projectId}`);
      await expect.element(approvals).not.toBeInTheDocument();
      expect(questions.element().textContent).toMatch(/^Questions\s*1$/);
      const remote = env.screen
        .getByRole("heading", { name: remoteQueueTitle, exact: true })
        .element()
        .closest("article")!;
      const open = page
        .elementLocator(remote)
        .getByRole("button", { name: "Open thread", exact: true });
      (open.element() as HTMLElement).focus();
      await userEvent.keyboard("{Enter}");
      await expect
        .poll(() => env.router.state.location.pathname)
        .toBe("/" + remoteScope + "/" + threadId);
      await expect
        .element(env.screen.getByText("Opened synthetic thread", { exact: true }))
        .toBeVisible();
      expect(fixture.approve).not.toHaveBeenCalled();
      expect(fixture.answer).not.toHaveBeenCalled();
    } finally {
      fixture.projects = [];
      setAppearanceMode(appearance);
      updateUiStylePreferences(previousPrefs);
    }
  },
);
