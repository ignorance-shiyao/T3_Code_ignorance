import { createMemoryHistory } from "@tanstack/react-router";
import { MessageId } from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";

import { AppRoot } from "~/AppRoot";
import { CLOSED_THREAD_FIND, useThreadFindStore } from "~/components/chat/threadFindStore";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import * as primaryAuth from "~/environments/primary/auth";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  PROJECT_ID,
  dispatchedCommands,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { render } from "../../test/render";

vi.mock("~/environments/primary/auth", { spy: true });
vi.mock("~/components/ThreadRouteView", () => ({ ThreadRouteView: () => null }));

vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

async function renderRefiningThreadSearch() {
  const current = threadWithHistory("current-thread", 1);
  const broad = threadWithHistory("unrelated-alpha", 1);
  const exact = threadWithHistory("unrelated-beta", 1);
  const title = { ...threadWithHistory("title-match", 1), title: "deploy screens" };
  const broadMessageId = MessageId.make("synthetic-broad-hit");
  const exactMessageId = MessageId.make("synthetic-exact-hit");
  const pendingRefinement = Promise.withResolvers<void>();
  const requestedQueries: Array<string> = [];
  const environment = installFakeEnvironment([current, broad, exact, title], {
    searchThreads: (input) =>
      Effect.sync(() => requestedQueries.push(input.query)).pipe(
        Effect.flatMap(() => {
          if (input.query === "deploy") {
            return Effect.succeed({
              matches: [
                {
                  threadId: broad.id,
                  projectId: PROJECT_ID,
                  source: "assistant" as const,
                  snippet: "We deploy a sample service.",
                  messageCreatedAt: null,
                  messageId: broadMessageId,
                },
              ],
            });
          }
          if (input.query === "deploy tracer") {
            return Effect.promise(() => pendingRefinement.promise).pipe(
              Effect.as({
                matches: [
                  {
                    threadId: exact.id,
                    projectId: PROJECT_ID,
                    source: "assistant" as const,
                    snippet: "We deploy tracer to the sample service.",
                    messageCreatedAt: null,
                    messageId: exactMessageId,
                  },
                ],
              }),
            );
          }
          return Effect.never;
        }),
      ),
  });
  const auth = vi
    .spyOn(primaryAuth, "resolveInitialServerAuthGateState")
    .mockResolvedValue({ status: "authenticated" });
  const cleanup = () => {
    pendingRefinement.resolve();
    useThreadFindStore.setState(CLOSED_THREAD_FIND);
    auth.mockRestore();
    environment[Symbol.dispose]();
  };
  try {
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    });
    useThreadFindStore.setState(CLOSED_THREAD_FIND);
    await page.viewport(1120, 720);
    const path = (id: typeof current.id) => `/${ENVIRONMENT_ID}/${id}`;
    const history = createMemoryHistory({ initialEntries: [path(current.id)] });
    const router = getRouter(history);
    await router.load();
    const screen = await render(<AppRoot router={router} />, { router: false });
    return {
      screen,
      router,
      history,
      path,
      current,
      broad,
      exact,
      title,
      broadMessageId,
      exactMessageId,
      requestedQueries,
      pendingRefinement,
      cleanup,
    };
  } catch (error) {
    cleanup();
    throw error;
  }
}

it("does not open an old message match when Enter confirms a refined thread query", async () => {
  const fixture = await renderRefiningThreadSearch();
  using _cleanup = { [Symbol.dispose]: fixture.cleanup };
  await using screen = fixture.screen;
  const search = screen.getByRole("combobox", { name: "Search threads" });
  const results = screen.getByRole("listbox", { name: "Thread search results" });
  await userEvent.fill(search, "deploy");
  const oldResult = results.getByRole("option", { name: new RegExp(fixture.broad.title) });
  await expect.element(oldResult).toBeVisible();
  await userEvent.fill(search, "deploy tracer");
  await vi.waitFor(() => expect(fixture.requestedQueries).toContain("deploy tracer"));
  await expect.element(oldResult).toHaveAttribute("aria-selected", "true");
  await expect.element(search).toHaveFocus();

  await userEvent.keyboard("{Enter}");

  expect(
    useThreadFindStore.getState().threadKey,
    "Enter must not open find on the old hit",
  ).toBeNull();
  expect(fixture.history.location.pathname).toBe(fixture.path(fixture.current.id));
  expect(dispatchedCommands()).toEqual([]);
  await expect.element(search).toHaveValue("deploy tracer");
  await expect.element(search).toHaveFocus();

  fixture.pendingRefinement.resolve();
  const newResult = results.getByRole("option", { name: new RegExp(fixture.exact.title) });
  await expect.element(newResult).toHaveAttribute("aria-selected", "true");
  await expect.element(oldResult).not.toBeInTheDocument();
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(fixture.router.state.location.pathname).toBe(fixture.path(fixture.exact.id)),
  );
  expect(useThreadFindStore.getState()).toMatchObject({
    query: "deploy tracer",
    start: { entryId: fixture.exactMessageId },
  });
  expect(dispatchedCommands()).toEqual([]);
});

it("keeps immediate title confirmation and explicit visible message clicking", async () => {
  const fixture = await renderRefiningThreadSearch();
  using _cleanup = { [Symbol.dispose]: fixture.cleanup };
  await using screen = fixture.screen;
  const search = screen.getByRole("combobox", { name: "Search threads" });
  const results = screen.getByRole("listbox", { name: "Thread search results" });
  await userEvent.fill(search, "deploy");
  const oldResult = results.getByRole("option", { name: new RegExp(fixture.broad.title) });
  await expect.element(oldResult).toBeVisible();

  await userEvent.fill(search, "deploy screens");
  const titleResult = results.getByRole("option", { name: /deploy screens/ });
  await expect.element(titleResult).toHaveAttribute("aria-selected", "true");
  await userEvent.keyboard("{Enter}");
  await vi.waitFor(() =>
    expect(fixture.router.state.location.pathname).toBe(fixture.path(fixture.title.id)),
  );
  expect(useThreadFindStore.getState().threadKey).toBeNull();

  await userEvent.fill(search, "deploy tracer");
  await vi.waitFor(() => expect(fixture.requestedQueries).toContain("deploy tracer"));
  await oldResult.click();
  await vi.waitFor(() =>
    expect(fixture.router.state.location.pathname).toBe(fixture.path(fixture.broad.id)),
  );
  expect(useThreadFindStore.getState()).toMatchObject({
    query: "deploy",
    start: { entryId: fixture.broadMessageId },
  });
  expect(dispatchedCommands()).toEqual([]);
});
