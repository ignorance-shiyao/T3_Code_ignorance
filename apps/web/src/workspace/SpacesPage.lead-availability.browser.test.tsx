import { RegistryContext } from "@effect/atom-react";
import { AtomRegistry } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";
import "~/index.css";

import { act, render } from "../../test/render";
import { SpacesPage } from "./SpacesPage";

const { navigate, threadsAtom } = await vi.hoisted(async () => {
  const { Atom } = await import("effect/reactivity");
  return {
    navigate: vi.fn(),
    threadsAtom: Atom.make(
      [] as Array<{
        environmentId: string;
        projectId: string;
        id: string;
        title: string;
        updatedAt: string;
        archivedAt: string | null;
      }>,
    ),
  };
});
const mainEnvironment = "lead-availability-main";
const otherEnvironment = "lead-availability-other";
const sharedProject = "shared-project";
const makeThread = (environmentId: string, id: string, title: string, updatedAt: string) => ({
  environmentId,
  projectId: sharedProject,
  id,
  title,
  updatedAt,
  archivedAt: null as string | null,
});
const ordinary = makeThread(mainEnvironment, "default-thread", "Alpha handoff", "2026-12-15");
const chosen = makeThread(mainEnvironment, "same-thread-id", "Alpha selected lead", "2026-12-14");
const remote = makeThread(otherEnvironment, "same-thread-id", "Beta separate lead", "2026-12-15");

vi.mock(import("@tanstack/react-router"), async (original) => ({
  ...(await original()),
  useNavigate: (() => navigate) as never,
}));
vi.mock(import("../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() => [
    { environmentId: mainEnvironment, id: sharedProject, title: "Alpha operations" },
    { environmentId: otherEnvironment, id: sharedProject, title: "Beta operations" },
  ]) as never,
}));
vi.mock("../state/threads", async () => {
  const { Atom } = await import("effect/reactivity");
  return {
    environmentThreadShells: {
      threadShellsAtom: threadsAtom,
      quietThreadShellsAtom: Atom.make([]),
    },
  };
});

const storageKey = "t3code:spaces:v1";
function resetFixtureStorage() {
  const previous = localStorage.getItem(storageKey);
  localStorage.removeItem(storageKey);
  navigate.mockReset();
  return {
    [Symbol.dispose]() {
      if (previous === null) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, previous);
    },
  };
}

async function renderLeadFixture(locale = "en") {
  const registry = AtomRegistry.make({
    initialValues: [[threadsAtom, [ordinary, chosen, remote]]],
  });
  const setThreads = async (rows: (typeof ordinary)[]) => {
    await act(() => registry.set(threadsAtom, rows));
  };
  const screen = await render(
    <RegistryContext.Provider value={registry}>
      <div
        className="bg-background text-foreground"
        style={{ width: 960, height: 720 }}
        data-r219-capture=""
      >
        <SpacesPage />
      </div>
    </RegistryContext.Provider>,
    { locale },
  );
  return { screen, setThreads };
}

it("does not open another conversation when an explicitly chosen lead is unavailable", async () => {
  using _storage = resetFixtureStorage();
  await page.viewport(960, 820);
  const fixture = await renderLeadFixture();
  await using screen = fixture.screen;
  const select = screen.getByRole("combobox", { name: "Lead agent thread" });
  const openLead = screen.getByRole("button", { name: "Open lead thread", exact: true });
  await expect.element(select).toHaveValue(ordinary.id);
  await select.selectOptions(chosen.id);
  await expect.element(select).toHaveValue(chosen.id);
  const explicitChoice = localStorage.getItem(storageKey);

  await fixture.setThreads([ordinary, { ...chosen, archivedAt: "2026-12-16" }, remote]);
  await expect.element(screen.getByRole("button", { name: /^Alpha handoff/ })).toBeVisible();
  expect(localStorage.getItem(storageKey)).toBe(explicitChoice);
  expect(
    openLead.query(),
    "unavailable configured lead must not offer a different lead destination",
  ).toBeNull();
  await expect.element(select).toHaveValue("");
  await expect
    .element(screen.getByRole("option", { name: "Thread unavailable" }))
    .toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: /^Alpha handoff/ }).element().textContent,
  ).not.toContain("Lead");
  await screen.getByRole("button", { name: /^Alpha handoff/ }).click();
  expect(navigate).toHaveBeenCalledExactlyOnceWith({
    to: "/$environmentId/$threadId",
    params: { environmentId: mainEnvironment, threadId: ordinary.id },
  });
  navigate.mockClear();

  // The same raw project and thread IDs in another environment are not the saved Alpha lead.
  await screen.getByRole("button", { name: /^Beta operations/ }).click();
  await expect.element(select).toHaveValue(remote.id);
  await openLead.click();
  expect(navigate).toHaveBeenCalledExactlyOnceWith({
    to: "/$environmentId/$threadId",
    params: { environmentId: otherEnvironment, threadId: remote.id },
  });
  navigate.mockClear();
  await screen.getByRole("button", { name: /^Alpha operations/ }).click();
  await expect.element(openLead).not.toBeInTheDocument();
  expect(localStorage.getItem(storageKey)).toBe(explicitChoice);

  await fixture.setThreads([ordinary, chosen, remote]);
  await expect.element(select).toHaveValue(chosen.id);
  await openLead.click();
  expect(navigate).toHaveBeenCalledExactlyOnceWith({
    to: "/$environmentId/$threadId",
    params: { environmentId: mainEnvironment, threadId: chosen.id },
  });
  navigate.mockClear();
  expect(localStorage.getItem(storageKey)).toBe(explicitChoice);

  await fixture.setThreads([ordinary, remote]);
  await expect.element(openLead).not.toBeInTheDocument();
  await select.selectOptions(ordinary.id);
  await expect.element(select).toHaveValue(ordinary.id);
  await openLead.click();
  expect(navigate).toHaveBeenCalledExactlyOnceWith({
    to: "/$environmentId/$threadId",
    params: { environmentId: mainEnvironment, threadId: ordinary.id },
  });
  expect(
    JSON.parse(localStorage.getItem(storageKey) ?? "{}")[`${mainEnvironment}:${sharedProject}`]
      ?.leadThreadId,
  ).toBe(ordinary.id);
});

it("shows the existing Chinese availability text for an absent project lead", async () => {
  using _storage = resetFixtureStorage();
  localStorage.setItem(
    storageKey,
    JSON.stringify({
      [`${mainEnvironment}:${sharedProject}`]: {
        leadThreadId: "temporarily-absent",
        decisions: [],
        updatedAt: "2026-12-15",
      },
    }),
  );
  await page.viewport(960, 820);
  const fixture = await renderLeadFixture("zh");
  await using screen = fixture.screen;
  await fixture.setThreads([]);
  await expect.element(screen.getByText("会话不可用", { exact: true })).toBeVisible();
  await fixture.setThreads([ordinary, remote]);
  const select = screen.getByRole("combobox", { name: "主智能体会话" });
  await expect.element(select).toHaveValue("");
  await expect
    .element(screen.getByRole("option", { name: "会话不可用", exact: true }))
    .toBeInTheDocument();
  expect(navigate).not.toHaveBeenCalled();
});
