import * as Atom from "effect/reactivity/Atom";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../test/render";
import { getThemeSnapshot, setAppearanceMode } from "../hooks/useTheme";
import { environmentSummaries } from "../state/presentation";
import { SpacesPage } from "./SpacesPage";

vi.mock("../state/presentation", async (original) => {
  const actual = await original<typeof import("../state/presentation")>();
  return {
    ...actual,
    environmentSummaries: { ...actual.environmentSummaries, identitiesAtom: Atom.make([]) },
  };
});
import { readUiStylePreferences, updateUiStylePreferences } from "./uiStyleStore";

const navigate = vi.hoisted(() => vi.fn(async () => {}));
const fixture = vi.hoisted(() => ({
  count: 16,
  second: false,
  repeated: false,
  projectTitle: undefined as string | undefined,
}));
vi.mock(import("@tanstack/react-router"), async (original) => ({
  ...(await original()),
  useNavigate: (() => navigate) as never,
}));
vi.mock(import("../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() => [
    {
      environmentId: "spaces-visual-fixture",
      id: "project-a",
      title: fixture.repeated ? "Shared operations" : (fixture.projectTitle ?? "Sample operations"),
    },
    ...(fixture.second || fixture.repeated
      ? [
          {
            environmentId: "spaces-visual-other",
            id: "project-a",
            title: fixture.repeated ? "Shared operations" : "Second project space",
          },
        ]
      : []),
    ...(fixture.repeated
      ? [{ environmentId: "fixture-raw", id: "unique-project", title: "Unrelated unique project" }]
      : []),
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
      atom === environmentSummaries.identitiesAtom && fixture.repeated
        ? [
            { environmentId: "spaces-visual-fixture", label: "Desk workstation" },
            { environmentId: "spaces-visual-other", label: "Lab workstation" },
            { environmentId: "fixture-raw", label: "/synthetic/HiddenIdentity" },
          ]
        : atom === environmentThreadShells.threadShellsAtom
          ? [
              ...Array.from({ length: fixture.repeated ? 1 : fixture.count }, (_, i) => ({
                environmentId: "spaces-visual-fixture",
                projectId: "project-a",
                id: fixture.repeated ? "session-16" : `session-${i + 1}`,
                title: `Linked fixture ${String(i + 1).padStart(2, "0")}`,
                updatedAt: `2026-01-${String(28 - i).padStart(2, "0")}`,
              })),
              ...(fixture.second || fixture.repeated
                ? [
                    {
                      environmentId: "spaces-visual-other",
                      projectId: "project-a",
                      id: "session-16",
                      title: "Secondary independent session",
                      updatedAt: "2026-02-10",
                    },
                    {
                      environmentId: "spaces-visual-other",
                      projectId: "project-a",
                      id: "archived-session",
                      title: "Archived synthetic thread",
                      archivedAt: "2026-02-11",
                      updatedAt: "2026-02-10",
                    },
                  ]
                : []),
            ]
          : actual.useAtomValue(atom)) as typeof actual.useAtomValue,
  };
});

it("reveals linked conversations beyond the first batch with the keyboard", async () => {
  await page.viewport(390, 844);
  await using screen = await render(
    <div style={{ width: "100%", height: "100dvh" }}>
      <SpacesPage />
    </div>,
  );
  const last = screen.getByRole("link", { name: /Linked fixture 16/ });
  await expect.element(last).not.toBeInTheDocument();
  const more = screen.getByRole("button", { name: "Show more", exact: true });
  (more.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(last).toBeVisible();
  await expect.element(screen.getByRole("link", { name: /Linked fixture 13/ })).toHaveFocus();
  const fewer = screen.getByRole("button", { name: "Show fewer", exact: true });
  (fewer.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(last).not.toBeInTheDocument();
  await expect.element(more).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(last).toBeVisible();
  await last.click();
  expect(navigate).toHaveBeenCalledExactlyOnceWith({
    to: "/$environmentId/$threadId",
    params: { environmentId: "spaces-visual-fixture", threadId: "session-16" },
  });
});

it("keeps keyboard focus when collapsing after the expanded thread list shrinks", async () => {
  fixture.count = 16;
  const layout = () => (
    <div style={{ width: "100%", height: "100dvh" }}>
      <SpacesPage />
    </div>
  );
  await page.viewport(390, 844);
  try {
    await using screen = await render(layout());
    const more = screen.getByRole("button", { name: "Show more", exact: true });
    const fewer = screen.getByRole("button", { name: "Show fewer", exact: true });
    const first = screen.getByRole("link", { name: /Linked fixture 01/ });
    const search = screen.getByRole("searchbox", { name: "Filter spaces..." });
    await more.click();
    fixture.count = 12;
    await screen.rerender(layout());
    await expect.element(more).not.toBeInTheDocument();
    (fewer.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(fewer).not.toBeInTheDocument();
    await expect.element(first).toHaveFocus();

    (search.element() as HTMLElement).focus();
    fixture.count = 13;
    await screen.rerender(layout());
    await expect.element(more).toBeVisible();
    await expect.element(search).toHaveFocus();
  } finally {
    fixture.count = 16;
  }
});

// uses local shell rows only; no remote search or a real conversation.
it("finds a linked conversation beyond the default batch within its project", async () => {
  await page.viewport(390, 844);
  navigate.mockClear();
  await using screen = await render(
    <div style={{ width: "100%", height: "100dvh" }}>
      <SpacesPage />
    </div>,
  );
  const beyondBatch = screen.getByRole("link", { name: "Linked fixture 16", exact: true });
  await expect.element(beyondBatch).not.toBeInTheDocument();
  await expect
    .element(screen.getByRole("button", { name: "Show more", exact: true }))
    .toBeVisible();
  const filter = screen.getByRole("searchbox", { name: "Search threads", exact: true });
  expect(
    screen.container.querySelector('input[type="search"][aria-label="Search threads"]'),
    "the active project needs a local way to locate a cached thread beyond its initial batch",
  ).not.toBeNull();
  await filter.fill(" fixture 16 ");
  await expect.element(beyondBatch).toBeVisible();
  await expect
    .element(screen.getByRole("link", { name: /Linked fixture 01/ }))
    .not.toBeInTheDocument();
  await expect.element(screen.getByRole("button", { name: /Sample operations/ })).toBeVisible();
  await expect.element(screen.getByRole("searchbox", { name: "Filter spaces..." })).toHaveValue("");
  await userEvent.keyboard("{Escape}");
  await expect.element(filter).toHaveValue("");
  await expect.element(filter).toHaveFocus();
  await expect.element(beyondBatch).not.toBeInTheDocument();
  await filter.fill("16");
  await userEvent.tab();
  await expect
    .element(screen.getByRole("button", { name: "Clear search", exact: true }))
    .toHaveFocus();
  await userEvent.tab();
  await expect.element(beyondBatch).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  expect(navigate).toHaveBeenCalledExactlyOnceWith({
    to: "/$environmentId/$threadId",
    params: { environmentId: "spaces-visual-fixture", threadId: "session-16" },
  });
});

it("isolates a linked search from another environment with the same project and thread IDs", async () => {
  fixture.second = true;
  navigate.mockClear();
  await page.viewport(390, 844);
  try {
    await using screen = await render(
      <div style={{ width: "100%", height: "100dvh" }}>
        <SpacesPage />
      </div>,
    );
    const filter = screen.getByRole("searchbox", { name: "Search threads", exact: true });
    const second = screen.getByRole("link", {
      name: "Secondary independent session Lead",
      exact: true,
    });
    await filter.fill("Secondary independent");
    await expect.element(screen.getByText("No threads found", { exact: true })).toBeVisible();
    await expect.element(second).not.toBeInTheDocument();
    await screen.getByRole("button", { name: /Second project space/ }).click();
    await expect.element(filter).toHaveValue("");
    await expect.element(second).toBeVisible();
    await filter.fill("Archived synthetic");
    await expect.element(screen.getByText("No threads found", { exact: true })).toBeVisible();
    await filter.fill("独立会话");
    const imeEscape = new KeyboardEvent("keydown", {
      key: "Escape",
      bubbles: true,
      cancelable: true,
      isComposing: true,
    });
    filter.element().dispatchEvent(imeEscape);
    await expect.element(filter).toHaveValue("独立会话");
    await filter.fill("Secondary independent");
    await second.click();
    expect(navigate).toHaveBeenCalledExactlyOnceWith({
      to: "/$environmentId/$threadId",
      params: { environmentId: "spaces-visual-other", threadId: "session-16" },
    });
  } finally {
    fixture.second = false;
  }
});

const headerViews = [
  {
    width: 320,
    title: "SyntheticWorkspaceInventoryAndDeploymentValidationNorthAmerica",
    uiStyle: "flat",
    locale: "en",
    createLabel: "New thread",
    leadLabel: "Open lead thread",
  },
  {
    width: 390,
    title: "华东数据中心资产盘点与工单联动系统交付验证项目第二阶段",
    uiStyle: "liquid-glass",
    locale: "zh",
    createLabel: "新建会话",
    leadLabel: "进入主会话",
  },
  {
    width: 1390,
    title: "Synthetic operations space legal project title",
    uiStyle: "flat",
    locale: "en",
    createLabel: "New thread",
    leadLabel: "Open lead thread",
  },
] as const;

it.each(headerViews)(
  "gives the selected Space title and its real actions room at $width px",
  async ({ width, title, uiStyle, locale, createLabel, leadLabel }) => {
    const appearance = getThemeSnapshot().appearanceMode;
    const preferences = readUiStylePreferences();
    fixture.projectTitle = title;
    navigate.mockClear();
    try {
      setAppearanceMode(uiStyle === "flat" ? "light" : "dark");
      updateUiStylePreferences({ uiStyle, reducedMotion: true, reducedTransparency: false });
      await page.viewport(width, 844);
      await using screen = await render(
        <div style={{ width: "100%", height: "100dvh" }}>
          <SpacesPage />
        </div>,
        { locale },
      );
      const heading = screen.getByRole("heading", { name: title, exact: true });
      const create = screen.getByRole("button", { name: createLabel, exact: true });
      const lead = screen.getByRole("button", { name: leadLabel, exact: true });
      await expect.element(heading).toBeVisible();
      await expect.element(create).toBeVisible();
      await expect.element(lead).toBeVisible();
      const headline = heading.element();
      const titleColumn = headline.parentElement;
      const row = titleColumn?.parentElement;
      if (!row) throw new Error("Missing Space title row");
      const headingBounds = headline.getBoundingClientRect();
      const rowBounds = row.getBoundingClientRect();
      const leadBounds = lead.element().getBoundingClientRect();
      const createBounds = create.element().getBoundingClientRect();
      const createHit = document.elementFromPoint(
        createBounds.x + createBounds.width / 2,
        createBounds.y + createBounds.height / 2,
      );
      expect(
        create.element().contains(createHit),
        "the existing new-thread action must retain a reachable center",
      ).toBe(true);
      const hit = document.elementFromPoint(
        leadBounds.x + leadBounds.width / 2,
        leadBounds.y + leadBounds.height / 2,
      );
      console.info("R238 actual active Space heading", {
        width,
        titleWidth: headingBounds.width,
        available: rowBounds.width,
        textWidth: headline.scrollWidth,
        leadWidth: leadBounds.width,
        leadHit: lead.element().contains(hit),
      });
      expect(
        lead.element().contains(hit),
        "the existing lead action must be visible and the center hit must reach it",
      ).toBe(true);
      if (width < 600) {
        expect(
          headingBounds.width,
          "the narrow project title must not surrender its row to two actions",
        ).toBeGreaterThanOrEqual(rowBounds.width - 1);
        expect(
          headline.scrollWidth,
          "the long project title needs to wrap inside the header",
        ).toBeLessThanOrEqual(Math.ceil(headingBounds.width) + 1);
      } else {
        expect(headingBounds.y, "the wide header keeps its single-row control layout").toBeLessThan(
          leadBounds.bottom,
        );
      }
      (create.element() as HTMLElement).focus();
      await userEvent.tab();
      await expect.element(lead).toHaveFocus();
      await userEvent.keyboard("{Enter}");
      expect(navigate).toHaveBeenCalledExactlyOnceWith({
        to: "/$environmentId/$threadId",
        params: { environmentId: "spaces-visual-fixture", threadId: "session-1" },
      });
    } finally {
      fixture.projectTitle = undefined;
      setAppearanceMode(appearance);
      updateUiStylePreferences(preferences);
    }
  },
);

it("distinguishes identical local project titles without changing local selection semantics", async () => {
  fixture.repeated = true;
  navigate.mockClear();
  await page.viewport(390, 844);
  try {
    await using screen = await render(
      <div style={{ width: "100%", height: "100dvh" }}>
        <SpacesPage />
      </div>,
    );
    const nav = screen.getByRole("complementary").element();
    const rows = [...nav.querySelectorAll("button")].filter((row) =>
      row.textContent?.includes("Shared operations"),
    );
    expect(rows).toHaveLength(2);
    const spaceFilter = screen.getByRole("searchbox", { name: "Filter spaces..." });
    await expect
      .element(
        screen.getByRole("main").getByRole("heading", { name: "Shared operations", exact: true }),
      )
      .toBeVisible();
    expect(
      new Set(rows.map((row) => row.textContent)).size,
      "two projects with identical name and counts need a visible distinguishing label",
    ).toBe(2);
    const alpha = screen.getByRole("button", { name: /Shared operations.*Desk workstation/ });
    const beta = screen.getByRole("button", { name: /Shared operations.*Lab workstation/ });
    await expect.element(alpha).toHaveAttribute("aria-current", "true");
    await expect
      .element(screen.getByRole("main").getByText("Desk workstation", { exact: true }))
      .toBeVisible();
    await screen.getByRole("button", { name: "Open lead thread", exact: true }).click();
    expect(navigate).toHaveBeenCalledExactlyOnceWith({
      to: "/$environmentId/$threadId",
      params: { environmentId: "spaces-visual-fixture", threadId: "session-16" },
    });
    navigate.mockClear();
    await beta.click();
    await expect.element(beta).toHaveAttribute("aria-current", "true");
    await expect
      .element(screen.getByRole("main").getByText("Lab workstation", { exact: true }))
      .toBeVisible();
    await spaceFilter.fill("Unrelated");
    await expect
      .element(screen.getByRole("main").getByRole("heading", { name: "Unrelated unique project" }))
      .toBeVisible();
    expect(
      screen.getByRole("button", { name: /Unrelated unique project/ }).element().textContent,
    ).not.toMatch(/fixture-raw|HiddenIdentity|\/synthetic/);
    await userEvent.keyboard("{Escape}");
    await expect.element(spaceFilter).toHaveValue("");
    await expect.element(beta).toHaveAttribute("aria-current", "true");
    await expect
      .element(screen.getByRole("main").getByText("Lab workstation", { exact: true }))
      .toBeVisible();
    (
      screen.getByRole("button", { name: "Open lead thread", exact: true }).element() as HTMLElement
    ).focus();
    await userEvent.keyboard("{Enter}");
    expect(navigate).toHaveBeenCalledExactlyOnceWith({
      to: "/$environmentId/$threadId",
      params: { environmentId: "spaces-visual-other", threadId: "session-16" },
    });
  } finally {
    fixture.repeated = false;
    navigate.mockClear();
  }
});
