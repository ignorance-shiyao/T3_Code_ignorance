import { EnvironmentId, ThreadId, type ThreadPullRequestLink } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import { getThemeSnapshot, setAppearanceMode } from "../../hooks/useTheme";
import { readUiStylePreferences, updateUiStylePreferences } from "../../workspace/uiStyleStore";
import { ThreadPullRequestsPanel } from "./ThreadPullRequestsPanel";

const { open, mutate } = vi.hoisted(() => ({ open: vi.fn(), mutate: vi.fn() }));
const environmentId = EnvironmentId.make("synthetic-linked-panel");
const threadId = ThreadId.make("synthetic-linked-thread");
const link: ThreadPullRequestLink = {
  host: "github",
  repository: "synthetic-archive/ui-fixture-release-review-checklist-with-long-title",
  number: 42,
  url: "https://example.invalid/synthetic-archive/ui-fixture-release-review-checklist-with-long-title/pull/42",
  source: "manual",
  linkedAt: "2026-01-01T00:00:00Z",
  snapshot: null,
  stack: null,
};

vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() => []) as never,
  useServerConfigs: (() => new Map([[environmentId, { environment: { capabilities: {} } }]])) as never,
  useThreadShell: (() => ({
    pullRequests: [link], issues: [], archivedAt: null, settledAt: null, lineage: {},
  })) as never,
}));
vi.mock(import("../../state/pullRequests"), async (original) => ({
  ...(await original()),
  linkedThreadPullRequestReference: () => null,
  useSharedPullRequestSummary: () => null,
}));
vi.mock(import("../../lib/openPullRequestLink"), async (original) => ({
  ...(await original()),
  useOpenPrLink: () => (event, url) => {
    event.preventDefault();
    open(url);
    return true;
  },
}));
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (() => mutate) as never,
}));
vi.mock(import("../../hooks/useSettings"), async (original) => ({
  ...(await original()),
  useClientSettings: (() => false) as never,
}));

async function tap(node: Element) {
  const rect = node.getBoundingClientRect();
  let x = rect.left + rect.width / 2;
  let y = rect.top + rect.height / 2;
  for (let current = window; current.frameElement; current = current.parent as Window & typeof globalThis) {
    const frame = current.frameElement.getBoundingClientRect();
    x += frame.left + current.frameElement.clientLeft;
    y += frame.top + current.frameElement.clientTop;
  }
  await cdp().send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
  await cdp().send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
}

function hitAtCenter(node: Element) {
  const rect = node.getBoundingClientRect();
  const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
  return hit != null && node.contains(hit);
}

it("retains desktop hover, keyboard menu focus and Escape on the linked pull-request row", async () => {
  const previous = readUiStylePreferences();
  const mode = getThemeSnapshot().appearanceMode;
  open.mockClear();
  mutate.mockClear();
  try {
    await page.viewport(1390, 844);
    expect(matchMedia("(pointer: fine)").matches && matchMedia("(hover: hover)").matches).toBe(true);
    setAppearanceMode("light");
    updateUiStylePreferences({ uiStyle: "liquid-glass", reducedTransparency: true, reducedMotion: true });
    await using screen = await render(
      <section className="h-72 w-full max-w-md bg-background text-foreground" aria-label="Synthetic linked items">
        <ThreadPullRequestsPanel threadRef={{ environmentId, threadId }} />
      </section>,
    );
    const title = screen.getByRole("link", { name: /synthetic-archive\/ui-fixture/ });
    const action = screen.getByRole("button", { name: "Actions for #42", exact: true });
    await expect.element(title).toBeVisible();
    const button = action.element();
    const wrapper = button.closest("span.pointer-events-none");
    if (!(wrapper instanceof HTMLElement)) throw new Error("Missing action wrapper");
    expect(getComputedStyle(wrapper).opacity).toBe("0");
    await title.hover();
    await expect.poll(() => getComputedStyle(wrapper).opacity).toBe("1");
    expect(hitAtCenter(button)).toBe(true);
    (title.element() as HTMLElement).focus();
    await userEvent.keyboard("{Tab}");
    await expect.element(action).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(page.getByRole("menuitem", { name: "Copy link", exact: true })).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(action).toHaveFocus();
    expect(open).not.toHaveBeenCalled();
    expect(mutate).not.toHaveBeenCalled();
  } finally {
    setAppearanceMode(mode);
    updateUiStylePreferences(previous);
  }
});

it.each([
  { width: 320, uiStyle: "flat" },
  { width: 390, uiStyle: "liquid-glass" },
] as const)("distinguishes the linked pull-request menu from the title on first direct touch at $width px", async ({
  width, uiStyle,
}) => {
  const previous = readUiStylePreferences();
  const mode = getThemeSnapshot().appearanceMode;
  open.mockClear();
  mutate.mockClear();
  try {
    await page.viewport(width, 844);
    await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
    await expect.poll(() => matchMedia("(pointer: coarse)").matches && !matchMedia("(hover: hover)").matches).toBe(true);
    setAppearanceMode(uiStyle === "flat" ? "light" : "dark");
    updateUiStylePreferences({ uiStyle, reducedTransparency: uiStyle === "flat", reducedMotion: true });
    await using screen = await render(
      <section className="h-72 w-full bg-background text-foreground" aria-label="Synthetic linked items">
        <ThreadPullRequestsPanel threadRef={{ environmentId, threadId }} />
      </section>,
    );
    const title = screen.getByRole("link", { name: /synthetic-archive\/ui-fixture/ });
    const action = screen.getByRole("button", { name: "Actions for #42", exact: true });
    await expect.element(title).toBeVisible();
    const button = action.element();
    const anchor = title.element();
    await expect.element(action).not.toHaveFocus();
    const initialActionHit = hitAtCenter(button);
    expect(hitAtCenter(anchor), "title still has a visible independent tap target").toBe(true);
    // PHOTO
    const events: string[] = [];
    document.addEventListener("pointerdown", (event) => events.push(event.pointerType), { capture: true, once: true });
    await tap(button);
    expect(events).toEqual(["touch"]);
    expect(initialActionHit, "first direct touch must be able to hit the PR Actions button").toBe(true);
    await expect.element(page.getByRole("menuitem", { name: "Copy link", exact: true })).toBeVisible();
    expect(open).not.toHaveBeenCalled();
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByRole("menuitem", { name: "Copy link", exact: true })).not.toBeInTheDocument();
    await tap(anchor);
    expect(open).toHaveBeenCalledExactlyOnceWith(link.url);
    expect(mutate).not.toHaveBeenCalled();
  } finally {
    await cdp().send("Emulation.setTouchEmulationEnabled", { enabled: false });
    setAppearanceMode(mode);
    updateUiStylePreferences(previous);
  }
});
