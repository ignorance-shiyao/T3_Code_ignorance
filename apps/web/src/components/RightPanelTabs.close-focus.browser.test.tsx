import "~/index.css";

import { EnvironmentId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { InputGroup, InputGroupAddon, InputGroupInput } from "~/components/ui/input-group";
import type { RightPanelSurface } from "~/rightPanelStore";
import { render } from "../../test/render";
import { RightPanelTabs, type RightPanelTabsProps } from "./RightPanelTabs";

const navigateHistory = vi.hoisted(() => vi.fn());
const showContextMenu = vi.hoisted(() => vi.fn());
vi.mock("../navigationHistory", () => ({ canNavigateHistory: () => true, navigateHistory }));
vi.mock(import("../localApi"), async (original) => ({
  ...(await original()),
  readLocalApi: () => ({ contextMenu: { show: showContextMenu } }) as never,
}));

const BROWSER_SURFACE: RightPanelSurface = {
  id: "browser:tab-1",
  kind: "preview",
  resourceId: "tab-1",
};
const DIFF_SURFACE: RightPanelSurface = { id: "diff", kind: "diff" };

function panel(activeSurface: RightPanelSurface, overrides: Partial<RightPanelTabsProps> = {}) {
  const noop = () => {};
  const props: RightPanelTabsProps = {
    mode: "inline",
    keybindings: [],
    getShortcutContext: () => ({
      terminalFocus: false,
      terminalOpen: false,
      previewFocus: false,
      previewOpen: true,
      isWeb: true,
      isDesktop: false,
    }),
    surfaces: [BROWSER_SURFACE, DIFF_SURFACE],
    environmentId: EnvironmentId.make("environment-local"),
    activeSurfaceId: activeSurface.id,
    pendingSurfaceIds: new Set(),
    previewSessions: {},
    desktopByTabId: {},
    terminalLabelsById: new Map(),
    onActivate: noop,
    onCloseSurface: noop,
    onCloseSelectedSurfaces: noop,
    onCloseOtherSurfaces: noop,
    onCloseSurfacesToRight: noop,
    onCloseAllSurfaces: noop,
    onCopyFilePath: noop,
    onAddBrowser: noop,
    onAddBrowserInProfile: noop,
    onAddTerminal: noop,
    onAddDiff: noop,
    onAddFiles: noop,
    onAddPullRequest: noop,
    onAddPullRequests: noop,
    onAddDevice: noop,
    browserAvailable: true,
    terminalAvailable: true,
    diffAvailable: true,
    filesAvailable: true,
    pullRequestAvailable: true,
    pullRequestsAvailable: true,
    deviceAvailable: true,
    children: (
      <div data-testid="surface-content">
        {/* Stands in for ServerBrowserSurface, whose page canvas handles thumb buttons itself. */}
        <canvas data-testid="page-canvas" onMouseUp={(event) => event.preventDefault()} />
        <InputGroup>
          <InputGroupInput aria-label="Address" />
          <InputGroupAddon data-testid="address-addon" align="inline-end" />
        </InputGroup>
      </div>
    ),
  };
  return <RightPanelTabs {...props} {...overrides} />;
}

const FILES_SURFACE: RightPanelSurface = { id: "files", kind: "files" };
it.each([320, 1390])("restores the surviving panel title after keyboard tab close at %i px", async (width) => {
  await page.viewport(width, 844);
  const close = vi.fn();
  const activate = vi.fn();
  const opts = { onCloseSurface: close, onActivate: activate };
  await using screen = await render(panel(DIFF_SURFACE, { ...opts, surfaces: [DIFF_SURFACE, FILES_SURFACE] }));
  const closeDiff = screen.getByRole("button", { name: "Close Diff", exact: true });
  (closeDiff.element() as HTMLElement).focus();
  await expect.element(closeDiff).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  expect(close).toHaveBeenCalledExactlyOnceWith(DIFF_SURFACE);
  await screen.rerender(panel(FILES_SURFACE, { ...opts, surfaces: [FILES_SURFACE] }));
  const title = screen.getByRole("button", { name: "Files", exact: true });
  const nextClose = screen.getByRole("button", { name: "Close Files", exact: true });
  await expect.element(title).toBeVisible();
  await expect.element(title).toHaveAttribute("aria-pressed", "true");
  console.log("R263 active element after close", width, title.element().ownerDocument.activeElement?.tagName);
  expect(title.element().ownerDocument.activeElement, "keyboard close should focus the surviving active tab title").toBe(title.element());
  await expect.element(nextClose).not.toHaveFocus();
  await userEvent.keyboard("{Enter}");
  expect(close).toHaveBeenCalledTimes(1);
  expect(activate).toHaveBeenCalledExactlyOnceWith(FILES_SURFACE);
});

it.each(["mouse", "moved-focus", "single", "terminal"] as const)("preserves the existing close behavior for %s", async (mode) => {
  await page.viewport(1390, 844);
  const close = vi.fn();
  const terminal: RightPanelSurface = {
    id: "terminal:fixture", kind: "terminal", resourceId: "fixture",
    terminalIds: ["fixture"], activeTerminalId: "fixture",
  };
  const next = mode === "terminal" ? terminal : FILES_SURFACE;
  const names = new Map([["fixture", "Synthetic terminal"]]);
  const opts = { onCloseSurface: close, terminalLabelsById: names };
  const initial = mode === "single" ? [DIFF_SURFACE] : [DIFF_SURFACE, next];
  await using screen = await render(panel(DIFF_SURFACE, { ...opts, surfaces: initial }));
  const closeDiff = screen.getByRole("button", { name: "Close Diff", exact: true });
  if (mode === "mouse") await closeDiff.click();
  else {
    (closeDiff.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
  }
  expect(close).toHaveBeenCalledExactlyOnceWith(DIFF_SURFACE);
  const address = screen.getByRole("textbox", { name: "Address" });
  if (mode === "moved-focus") (address.element() as HTMLElement).focus();
  await screen.rerender(panel(next, {
    ...opts,
    ...(mode === "single" ? { open: false, activeSurfaceId: null, surfaces: [] } : { surfaces: [next] }),
  }));
  if (mode === "moved-focus") await expect.element(address).toHaveFocus();
  else if (mode === "terminal") {
    const title = screen.getByRole("button", { name: "Synthetic terminal", exact: true });
    await expect.element(title).toBeVisible();
    await expect.element(title).not.toHaveFocus();
  } else if (mode === "mouse") await expect.element(screen.getByRole("button", { name: "Files", exact: true })).not.toHaveFocus();
  else await expect.element(screen.getByRole("button", { name: "Close Diff", exact: true })).not.toBeInTheDocument();
  expect(close).toHaveBeenCalledTimes(1);
});
