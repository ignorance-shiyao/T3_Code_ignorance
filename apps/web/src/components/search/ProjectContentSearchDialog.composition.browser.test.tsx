import "~/index.css";

import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { act, render } from "../../../test/render";
import { useRightPanelStore } from "../../rightPanelStore";
import { ProjectContentSearchDialog } from "./ProjectContentSearchDialog";

const threadRef = {
  environmentId: EnvironmentId.make("local"),
  threadId: ThreadId.make("thread"),
};

const { search, literalFixture, fallbackMatches, noFallbackMatches } = vi.hoisted(() => ({
  fallbackMatches: [
    {
      path: "src/literal-first.ts",
      lineNumber: 41,
      lineContent: "literal [ bracket",
      matchRanges: [],
    },
    {
      path: "src/literal-second.ts",
      lineNumber: 78,
      lineContent: "literal [ marker",
      matchRanges: [],
    },
  ],
  noFallbackMatches: [],
  literalFixture: { current: null as null | "matches" | "empty" },
  search: {
    canReadFiles: true,
    isCheckingAccess: false,
    hasQuery: true,
    isPending: false,
    error: null,
    invalidRegex: false,
    truncated: false,
    matches: [
      { path: "a.ts", lineNumber: 1, lineContent: "計画", matchRanges: [] },
      { path: "b.ts", lineNumber: 2, lineContent: "計画", matchRanges: [] },
      { path: "c.ts", lineNumber: 3, lineContent: "計画", matchRanges: [] },
    ],
  },
}));

vi.mock("~/hooks/useActiveProjectTarget", () => ({
  useActiveProjectTarget: () => ({
    environmentId: threadRef.environmentId,
    cwd: "/workspace",
    projectName: "workspace",
    threadRef,
  }),
}));
vi.mock("~/hooks/useTheme", () => ({
  useRenderedAppearance: () => "light",
  useTheme: () => ({ theme: "t3-chat", resolvedTheme: "light", appearanceMode: "light" }),
}));
vi.mock("~/state/session", async (original) => ({
  ...(await original<typeof import("~/state/session")>()),
  readEnvironmentScope: () => true,
}));
vi.mock("~/state/queries", async (original) => ({
  ...(await original<typeof import("~/state/queries")>()),
  useProjectContentSearch: (target: { useRegex: boolean; query: string }) =>
    literalFixture.current !== null && target.useRegex && target.query === "["
      ? {
          ...search,
          invalidRegex: true,
          matches: literalFixture.current === "matches" ? fallbackMatches : noFallbackMatches,
        }
      : search,
}));

it("ignores composing keys in the search", async () => {
  using openFile = vi.spyOn(useRightPanelStore.getState(), "openFile").mockImplementation(() => {});
  const onOpenChange = vi.fn();
  await using _screen = await render(<ProjectContentSearchDialog onOpenChange={onOpenChange} />);
  const input = page.getByRole("combobox");
  await input.fill("計画");

  for (const composition of [
    { key: "ArrowDown", isComposing: true, keyCode: 40 },
    { key: "ArrowDown", isComposing: false, keyCode: 229 },
    { key: "Enter", isComposing: true, keyCode: 13 },
    { key: "Enter", isComposing: false, keyCode: 229 },
  ]) {
    const event = new KeyboardEvent("keydown", { ...composition, bubbles: true, cancelable: true });
    await act(() => input.element().dispatchEvent(event));
  }
  expect(onOpenChange).not.toHaveBeenCalled();
  expect(openFile).not.toHaveBeenCalled();

  await userEvent.keyboard("{Enter}");
  expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
  expect(openFile).toHaveBeenCalledExactlyOnceWith(threadRef, "a.ts", 1);
});

it("counts every match of a file, not only the rendered ones", async () => {
  const matches = search.matches;
  search.matches = Array.from({ length: 150 }, (_, index) => ({
    path: "big.ts",
    lineNumber: index + 1,
    lineContent: "計画",
    matchRanges: [],
  }));
  try {
    await using _screen = await render(<ProjectContentSearchDialog onOpenChange={vi.fn()} />);
    await page.getByRole("combobox").fill("計画");
    await expect.element(page.getByText("150", { exact: true })).toBeVisible();
  } finally {
    search.matches = matches;
  }
});

// The matching opaque popover fixture gives a known backing color. It is not a
// claim about text over arbitrary imagery, translucent overlays, or custom themes.
function lineNumberContrast(label: Element): number {
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const ctx = canvas.getContext("2d")!;
  const chain: Element[] = [];
  for (let node: Element | null = label; node; node = node.parentElement) {
    chain.unshift(node);
    if (node.hasAttribute("data-contrast-backing")) break;
  }
  for (const element of chain) {
    ctx.fillStyle = getComputedStyle(element).backgroundColor;
    ctx.fillRect(0, 0, 1, 1);
  }
  const background = ctx.getImageData(0, 0, 1, 1).data;
  expect(background[3]).toBe(255);
  ctx.fillStyle = getComputedStyle(label).color;
  ctx.fillRect(0, 0, 1, 1);
  const paintedText = ctx.getImageData(0, 0, 1, 1).data;
  const luminance = (color: Uint8ClampedArray) => {
    const linear = (value: number) => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * linear(color[0]!) + 0.7152 * linear(color[1]!) + 0.0722 * linear(color[2]!);
  };
  const colors = [luminance(background), luminance(paintedText)];
  return (Math.max(...colors) + 0.05) / (Math.min(...colors) + 0.05);
}

it.each([
  { dark: false, style: "flat" },
  { dark: false, style: "liquid-glass" },
  { dark: true, style: "liquid-glass" },
])("keeps search result line numbers readable ($style, dark=$dark)", async ({ dark, style }) => {
  const root = document.documentElement;
  const oldStyle = root.getAttribute("data-ui-style");
  const oldDark = root.classList.contains("dark");
  const matches = search.matches;
  root.classList.toggle("dark", dark);
  root.setAttribute("data-ui-style", style);
  search.matches = matches.map((match, i) => ({ ...match, lineNumber: 301 + i }));
  try {
    await using _screen = await render(
      <div className="bg-popover text-popover-foreground" data-contrast-backing>
        <ProjectContentSearchDialog onOpenChange={vi.fn()} />
      </div>,
    );
    const input = page.getByRole("combobox");
    await input.fill("計画");
    const numbers = [301, 302].map((number) => page.getByText(String(number), { exact: true }));
    for (const locator of numbers) await expect.element(locator).toBeVisible();
    const rowElements = numbers.map((locator) => locator.element().closest("button"));
    const [first, second] = rowElements;
    if (!first || !second) throw new Error("Expected two result rows");
    const rows = [first, second] as const;
    expect(rows[0].classList.contains("bg-accent")).toBe(true);
    expect(rows[1].classList.contains("bg-accent")).toBe(false);
    const assertContrastToken = () => {
      for (const [i, row] of rows.entries()) {
        const locator = numbers[i]!;
        const ratio = lineNumberContrast(locator.element());
        expect(ratio, `line ${301 + i} on ${style} (dark=${dark})`).toBeGreaterThanOrEqual(4.5);
        expect(getComputedStyle(locator.element()).color).toBe(getComputedStyle(row).color);
      }
    };
    assertContrastToken();
    await userEvent.keyboard("{ArrowDown}");
    await expect.poll(() => rows[1].classList.contains("bg-accent")).toBe(true);
    expect(rows[0].classList.contains("bg-accent")).toBe(false);
    assertContrastToken();
  } finally {
    search.matches = matches;
    root.classList.toggle("dark", oldDark);
    if (oldStyle === null) root.removeAttribute("data-ui-style");
    else root.setAttribute("data-ui-style", oldStyle);
  }
});

const regexFallbackCases = [
  {
    width: 320,
    locale: "en",
    mode: "liquid-glass",
    regex: "Use regular expression",
    invalid: "Invalid regular expression",
    explanation: "Invalid regular expression. Showing literal matches.",
  },
  {
    width: 390,
    locale: "zh",
    mode: "flat",
    regex: "使用正则表达式",
    invalid: "正则表达式无效",
    explanation: "正则表达式无效。正在显示按原文匹配的结果。",
  },
] as const;

it.each(regexFallbackCases)(
  "explains literal search fallback at $width px without changing the selected file",
  async ({ width, locale, mode, regex, explanation }) => {
    const root = document.documentElement;
    const oldMode = root.getAttribute("data-ui-style");
    const previous = { width: window.innerWidth, height: window.innerHeight };
    literalFixture.current = "matches";
    using openFile = vi
      .spyOn(useRightPanelStore.getState(), "openFile")
      .mockImplementation(() => {});
    const onOpenChange = vi.fn();
    try {
      await page.viewport(width, 680);
      root.setAttribute("data-ui-style", mode);
      await using screen = await render(
        <div className="flex h-80 min-w-0 flex-col bg-popover text-popover-foreground">
          <ProjectContentSearchDialog onOpenChange={onOpenChange} />
        </div>,
        { locale },
      );
      const input = page.getByRole("combobox");
      await page.getByRole("button", { name: regex, exact: true }).click();
      await input.fill("[");
      await expect.element(page.getByText("literal-first.ts", { exact: true })).toBeVisible();
      await expect.element(page.getByText("literal-second.ts", { exact: true })).toBeVisible();
      expect(
        screen.container.textContent,
        "visible search status must identify literal results",
      ).toContain(explanation);
      const announced = page.getByRole("status");
      await expect.element(announced).toHaveTextContent(explanation);
      expect(announced.elements()).toHaveLength(1);
      expect(announced.element().getAttribute("aria-atomic")).toBe("true");
      const statusRect = announced.element().getBoundingClientRect();
      expect(statusRect.width).toBeGreaterThan(100);
      expect(statusRect.right).toBeLessThanOrEqual(width + 1);
      expect(announced.element().scrollHeight).toBeLessThanOrEqual(
        announced.element().clientHeight + 1,
      );
      expect(announced.element().scrollWidth).toBeLessThanOrEqual(
        announced.element().clientWidth + 1,
      );
      expect(openFile).not.toHaveBeenCalled();
      await userEvent.keyboard("{ArrowDown}{Enter}");
      expect(openFile).toHaveBeenCalledExactlyOnceWith(threadRef, "src/literal-second.ts", 78);
      expect(onOpenChange).toHaveBeenCalledExactlyOnceWith(false);
    } finally {
      literalFixture.current = null;
      if (oldMode === null) root.removeAttribute("data-ui-style");
      else root.setAttribute("data-ui-style", oldMode);
      await page.viewport(previous.width, previous.height);
    }
  },
);

it("keeps the invalid-regex no-hit message and valid search behavior separate", async () => {
  literalFixture.current = "empty";
  using openFile = vi.spyOn(useRightPanelStore.getState(), "openFile").mockImplementation(() => {});
  const onOpenChange = vi.fn();
  try {
    await using _screen = await render(<ProjectContentSearchDialog onOpenChange={onOpenChange} />);
    const input = page.getByRole("combobox");
    await page.getByRole("button", { name: "Use regular expression", exact: true }).click();
    await input.fill("[");
    await expect
      .element(page.getByText("Invalid regular expression", { exact: true }))
      .toBeVisible();
    await expect.element(page.getByText("No results found.", { exact: true })).toBeVisible();
    expect(page.getByText(/Showing literal matches/).query()).toBeNull();
    await userEvent.keyboard("{Enter}");
    expect(openFile).not.toHaveBeenCalled();
    expect(onOpenChange).not.toHaveBeenCalled();
    await input.fill("[a]");
    await expect
      .element(page.getByText("Invalid regular expression", { exact: true }))
      .not.toBeInTheDocument();
    await userEvent.keyboard("{Enter}");
    expect(openFile).toHaveBeenCalledExactlyOnceWith(threadRef, "a.ts", 1);
  } finally {
    literalFixture.current = null;
  }
});
