import {
  BUILT_IN_BROWSER_PROFILES,
  DEFAULT_BROWSER_PROFILE_ID,
  DEFAULT_PREVIEW_APPEARANCE,
  DEFAULT_PREVIEW_ZOOM_FACTOR,
  EnvironmentId,
  FILL_PREVIEW_VIEWPORT,
  ThreadId,
  type PreviewAnnotationSubmissionResult,
} from "@t3tools/contracts";
import { type ComponentProps } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { act, render } from "../../../test/render";
import {
  closeServerPictureInPicture,
  openServerPictureInPicture,
  useServerPictureInPictureKey,
} from "~/browser/serverPictureInPicture";

import type { PreviewableServer } from "./useDiscoveredLocalServers";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(async (_tabId: string, _url: string): Promise<void> => undefined),
  rememberPreviewUrl: vi.fn(),
  readPreparedConnection: vi.fn(() => ({ httpBaseUrl: "http://172.25.85.75:3773" })),
  readEnvironmentScope: vi.fn((_environmentId?: unknown, _scope?: unknown) => true),
  setAnnotationSendEnabled: vi.fn(async (_tabId: string, _enabled: boolean): Promise<void> => {}),
  cancelPickElement: vi.fn(async (_tabId: string) => undefined),
  openPictureInPicture: vi.fn(async (_tabId: string): Promise<void> => undefined),
  closePictureInPicture: vi.fn(async (_tabId: string): Promise<void> => undefined),
  pickElement: vi.fn(),
  readComposerImageBytes: vi.fn<(file: File) => Promise<void>>(),
  addPreviewAnnotation: vi.fn(),
  addImage: vi.fn(),
  pictureInPicture: false,
  showEmptyState: false,
  idleServerTab: false,
  idleDesktopTab: false,
  idleDesktopOverlay: false,
  loading: false,
  nativeServerTab: false,
  streamedServerTab: false,
  serverEpoch: null as string | null,
  servers: [] as PreviewableServer[],
  recordingTabIds: new Set<string>(),
  recordingRuntimeTabId: null as string | null,
  recordVisitForThread: vi.fn(),
  captureScreenshot: vi.fn(),
  stopBrowserRecording: vi.fn(),
  readArtifact: vi.fn(async (_path: string) => new Uint8Array([1, 2, 3])),
}));

const STUB_BROWSER_DEFAULTS = {
  viewport: FILL_PREVIEW_VIEWPORT,
  zoomFactor: DEFAULT_PREVIEW_ZOOM_FACTOR,
  appearance: DEFAULT_PREVIEW_APPEARANCE,
  autoShowFloatingPreview: true,
  profiles: BUILT_IN_BROWSER_PROFILES,
  profileId: DEFAULT_BROWSER_PROFILE_ID,
};

// The desktop bridge only exists inside Electron; the view reads it once at import.
vi.mock(import("./previewBridge"), async (original) => ({
  ...(await original()),
  previewBridge: {
    navigate: mocks.navigate,
    pickElement: mocks.pickElement,
    captureScreenshot: mocks.captureScreenshot,
    readArtifact: mocks.readArtifact,
    revealArtifact: vi.fn(async () => undefined),
    annotationVoice: { onEvent: () => () => {}, update: async () => {} },
    setAnnotationSendEnabled: mocks.setAnnotationSendEnabled,
    cancelPickElement: mocks.cancelPickElement,
    refresh: vi.fn(async () => undefined),
    goBack: vi.fn(async () => undefined),
    goForward: vi.fn(async () => undefined),
    hardReload: vi.fn(async () => undefined),
    openDevTools: vi.fn(async () => undefined),
    setColorScheme: vi.fn(async () => undefined),
    zoomIn: vi.fn(async () => undefined),
    zoomOut: vi.fn(async () => undefined),
    resetZoom: vi.fn(async () => undefined),
    clearCookies: vi.fn(async () => undefined),
    clearCache: vi.fn(async () => undefined),
    pictureInPicture: {
      open: mocks.openPictureInPicture,
      close: mocks.closePictureInPicture,
    },
    findInPage: vi.fn(async () => undefined),
    stopFindInPage: vi.fn(async () => undefined),
    onFindResult: vi.fn(() => () => undefined),
  } as never,
}));
vi.mock(import("~/browserHistoryStore"), async (original) => ({
  ...(await original()),
  recordVisitForThread: mocks.recordVisitForThread,
}));
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  readPreparedConnection: mocks.readPreparedConnection as never,
  readEnvironmentScope: mocks.readEnvironmentScope,
  useEnvironmentScope: mocks.readEnvironmentScope,
}));
vi.mock(import("~/browser/browserDefaults"), async (original) => ({
  ...(await original()),
  useBrowserDefaults: () => STUB_BROWSER_DEFAULTS,
  getBrowserDefaults: () => STUB_BROWSER_DEFAULTS,
}));
vi.mock(import("~/previewStateStore"), async (original) => ({
  ...(await original()),
  rememberPreviewUrl: mocks.rememberPreviewUrl,
  useThreadPreviewState: (() => ({
    activeTabId: "tab-1",
    serverEpoch: mocks.serverEpoch,
    desktopByTabId: {
      "tab-1": {
        hasWebContents: true,
        navStatus: mocks.idleDesktopOverlay
          ? { _tag: "Idle" }
          : { _tag: "Success", url: "http://example.com/", title: "Example" },
        canGoBack: false,
        canGoForward: false,
        loading: mocks.loading,
        zoomFactor: 1,
        pictureInPicture: mocks.pictureInPicture,
        colorScheme: "system",
        audioMuted: false,
        audible: false,
        controller: "none",
      },
    },
    recentlySeenUrls: [],
    sessions: mocks.showEmptyState
      ? {}
      : mocks.idleServerTab || mocks.idleDesktopTab
        ? {
            "tab-1": {
              threadId: "thread-1",
              tabId: "tab-1",
              runtime: mocks.idleDesktopTab ? "desktop" : "server",
              navStatus: { _tag: "Idle" },
              canGoBack: false,
              canGoForward: false,
              updatedAt: "2026-07-13T00:00:00.000Z",
            },
          }
        : {
            "tab-1": {
              threadId: "thread-1",
              tabId: "tab-1",
              runtime: mocks.nativeServerTab || mocks.streamedServerTab ? "server" : "desktop",
              navStatus: { _tag: "Success", url: "http://example.com/", title: "Example" },
              canGoBack: false,
              canGoForward: false,
              updatedAt: "2026-07-13T00:00:00.000Z",
            },
          },
  })) as never,
}));
vi.mock(import("~/state/environments"), async (original) => ({
  ...(await original()),
  useEnvironment: (() => ({ label: "WSL" })) as never,
  useEnvironmentHttpBaseUrl: () => "http://172.25.85.75:3773",
  usePrimaryEnvironmentId: () => null,
}));
vi.mock(import("~/browser/browserRecording"), async (original) => ({
  ...(await original()),
  findActiveBrowserRecordingRuntimeTabId: () => mocks.recordingRuntimeTabId,
  useActiveBrowserRecordingTabIds: () => mocks.recordingTabIds,
  stopBrowserRecording: mocks.stopBrowserRecording,
}));
vi.mock(import("./useDiscoveredLocalServers"), async (original) => ({
  ...(await original()),
  useDiscoveredLocalServers: () => mocks.servers,
}));
vi.mock(import("./usePreviewSession"), async (original) => ({
  ...(await original()),
  usePreviewSession: () => {},
}));

// Capture toasts belong to the capture's thread and only render while it is open.
vi.mock(import("~/hooks/useThreadRouteTarget"), async (original) => ({
  ...(await original()),
  useThreadRouteTarget: () => ({
    kind: "server" as const,
    threadRef: { environmentId: "environment-1", threadId: "thread-1" } as never,
  }),
}));

vi.mock(import("~/browser/previewRuntime"), async (original) => ({
  ...(await original()),
  useRendersServerTabNatively: () => mocks.nativeServerTab,
}));

vi.mock(import("~/browser/browserViewportActions"), { spy: true });
vi.mock(import("../chat/composerAttachmentFiles"), async (original) => ({
  ...(await original()),
  readComposerImageBytes: mocks.readComposerImageBytes,
}));
// The real surface opens a preview stream to the server; only its box matters here.
vi.mock(import("~/browser/ServerBrowserSurface"), async (original) => ({
  ...(await original()),
  ServerBrowserSurface: ((props: { className?: string }) => (
    <div data-testid="server-browser-surface" className={props.className} />
  )) as never,
}));

import { useComposerDraftStore } from "~/composerDraftStore";
import { useBrowserPointerStore } from "~/browser/browserPointerStore";
import { previewRuntimeTabId } from "~/browser/previewRuntimeTabId";
import { usePreviewMiniPlayerStore } from "~/previewMiniPlayerStore";
import { PreviewView } from "./PreviewView";
import { ToastProvider } from "~/components/ui/toast";
import { ComposerHandleContext } from "~/composerHandleContext";
import type { ChatComposerHandle } from "../chat/ChatComposer";

const TEST_THREAD_REF = {
  environmentId: EnvironmentId.make("environment-1"),
  threadId: ThreadId.make("thread-1"),
} as const;
const TEST_RUNTIME_TAB_ID = previewRuntimeTabId(TEST_THREAD_REF, null, "tab-1");

function view(onSendAnnotation?: ComponentProps<typeof PreviewView>["onSendAnnotation"]) {
  return (
    <PreviewView
      threadRef={TEST_THREAD_REF}
      tabId="tab-1"
      visible
      {...(onSendAnnotation ? { onSendAnnotation } : {})}
    />
  );
}

// The mocked modules and stores are shared by the whole file, so every test starts by
// resetting them.
function setup() {
  vi.clearAllMocks();
  mocks.readEnvironmentScope.mockReset().mockReturnValue(true);
  mocks.setAnnotationSendEnabled.mockReset().mockResolvedValue(undefined);
  mocks.pickElement.mockReset();
  mocks.readComposerImageBytes.mockReset().mockResolvedValue(undefined);
  mocks.pictureInPicture = false;
  mocks.showEmptyState = false;
  mocks.idleServerTab = false;
  mocks.idleDesktopTab = false;
  mocks.idleDesktopOverlay = false;
  mocks.loading = false;
  mocks.nativeServerTab = false;
  mocks.streamedServerTab = false;
  mocks.serverEpoch = null;
  mocks.servers = [];
  mocks.recordingTabIds = new Set();
  mocks.recordingRuntimeTabId = null;
  useComposerDraftStore.setState({
    addPreviewAnnotation: mocks.addPreviewAnnotation,
    addImage: mocks.addImage,
  });
  usePreviewMiniPlayerStore.setState({ byThreadKey: {} });
  useBrowserPointerStore.setState({ byTabId: {} });
}

describe("PreviewView", () => {
  it("offers to pop out and then return the same preview from the toolbar", async () => {
    setup();
    await using screen = await render(view());
    await userEvent.click(screen.getByRole("button", { name: "Pop preview into separate window" }));
    expect(mocks.openPictureInPicture).toHaveBeenCalledWith(TEST_RUNTIME_TAB_ID);

    mocks.pictureInPicture = true;
    await screen.rerender(view());
    await expect.element(screen.getByText("Preview is in a separate window")).toBeVisible();
    await userEvent.click(screen.getByRole("button", { name: "Return preview" }));
    expect(mocks.closePictureInPicture).toHaveBeenCalledWith(TEST_RUNTIME_TAB_ID);

    mocks.pictureInPicture = false;
    await screen.rerender(view());
    await expect
      .element(screen.getByText("Preview is in a separate window"))
      .not.toBeInTheDocument();
  });

  it("keeps the source available while the browser decides whether to open picture-in-picture", async () => {
    function Status() {
      return <output>{useServerPictureInPictureKey() ? "Popped out" : "In app"}</output>;
    }

    const request = Promise.withResolvers<PictureInPictureWindow>();
    const requested = Promise.withResolvers<void>();
    using _enabled = vi
      .spyOn(Document.prototype, "pictureInPictureEnabled", "get")
      .mockReturnValue(true);
    using _ready = vi.spyOn(HTMLMediaElement.prototype, "readyState", "get").mockReturnValue(1);
    using _play = vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue(undefined);
    using _request = vi
      .spyOn(HTMLVideoElement.prototype, "requestPictureInPicture")
      .mockImplementation(() => {
        requested.resolve();
        return request.promise;
      });
    await using screen = await render(<Status />);
    const open = openServerPictureInPicture({ ...TEST_THREAD_REF, tabId: "tab-1", seed: null });
    const rejected = expect(open).rejects.toThrow("Picture-in-picture denied");
    await requested.promise;
    try {
      await expect.element(screen.getByText("In app")).toBeVisible();
    } finally {
      request.reject(new Error("Picture-in-picture denied"));
      await rejected;
      closeServerPictureInPicture();
    }
    await expect.element(screen.getByText("In app")).toBeVisible();
  });

  const savedCapture = (kind: "screenshot" | "recording", sizeBytes = 3) => {
    const artifact =
      kind === "screenshot"
        ? { id: "shot", path: "/artifacts/shot.png", mimeType: "image/png", sizeBytes }
        : { id: "clip", path: "/artifacts/clip.webm", mimeType: "video/webm", sizeBytes };
    if (kind === "recording") {
      mocks.recordingRuntimeTabId = TEST_RUNTIME_TAB_ID;
      mocks.stopBrowserRecording.mockResolvedValue(artifact);
    } else {
      mocks.captureScreenshot.mockResolvedValue(artifact);
    }
    return artifact;
  };

  const renderWithComposer = (handle: Partial<ChatComposerHandle>) =>
    render(
      <ComposerHandleContext value={{ current: handle as ChatComposerHandle }}>
        <ToastProvider timeout={0}>{view()}</ToastProvider>
      </ComposerHandleContext>,
    );

  it.each([
    { kind: "screenshot", capture: "Capture screenshot", saved: "Screenshot saved" },
  ] as const)("stages a saved $kind in its chat from Attach to chat", async (capture) => {
    setup();
    const artifact = savedCapture(capture.kind);
    const attachFilesToThread = vi.fn(async (_threadRef: unknown, _files: File[]) => true);
    const attachmentLimitFor = vi.fn(() => ({ maxBytes: 1024 }));
    await using _screen = await renderWithComposer({ attachFilesToThread, attachmentLimitFor });
    await userEvent.click(page.getByRole("button", { name: capture.capture }));
    await expect.element(page.getByText(capture.saved)).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Copy path" })).toBeVisible();
    await expect.element(page.getByRole("button", { name: "Copy image" })).not.toBeInTheDocument();
    await userEvent.click(page.getByRole("button", { name: "Attach to chat" }));

    await vi.waitFor(() => expect(attachFilesToThread).toHaveBeenCalledOnce());
    expect(attachmentLimitFor).toHaveBeenCalledWith(TEST_THREAD_REF, {
      name: artifact.path.slice(11),
      type: artifact.mimeType,
    });
    expect(mocks.readArtifact).toHaveBeenCalledWith(artifact.id, 1024);
    const [threadRef, [file]] = attachFilesToThread.mock.calls[0]!;
    expect(threadRef).toBe(TEST_THREAD_REF);
    expect(file).toMatchObject({ name: artifact.path.slice(11), type: artifact.mimeType, size: 3 });

    attachmentLimitFor.mockReturnValue(null as never);
    await userEvent.click(page.getByRole("button", { name: "Attach to chat" }));
    await expect
      .element(page.getByText("Open the chat this capture came from and try again."))
      .toBeVisible();
    expect(mocks.readArtifact).toHaveBeenCalledOnce();
  });
});

function deferredPick<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((finish) => {
    resolve = finish;
  });
  return { promise, resolve };
}

const samplePreviewPick: PreviewAnnotationSubmissionResult = {
  annotation: {
    id: "fixture-selection",
    pageUrl: "http://example.com/",
    pageTitle: "Synthetic preview",
    comment: "Reference selection",
    elements: [],
    regions: [{ id: "fixture-region", rect: { x: 2, y: 4, width: 24, height: 28 } }],
    strokes: [],
    styleChanges: [],
    screenshot: null,
    createdAt: "2026-12-15T08:00:00Z",
  },
  submission: "attach",
};

function previewFocusFixture() {
  return (
    <section className="mx-auto flex w-full max-w-4xl flex-col gap-2">
      {view()}
      <label>
        Workspace draft
        <textarea className="block w-full rounded border border-border p-2 focus-visible:outline-2 focus-visible:outline-ring" />
      </label>
      <button
        type="button"
        className="rounded border border-border p-2 focus-visible:outline-2 focus-visible:outline-ring"
      >
        Workspace action
      </button>
    </section>
  );
}

it.each([
  { width: 390, target: "draft", accepts: false },
  { width: 1390, target: "action", accepts: true },
] as const)(
  "does not reclaim user focus after a delayed preview pick at $width px",
  async ({ width, target, accepts }) => {
    setup();
    const previous = { width: window.innerWidth, height: window.innerHeight };
    const pick = deferredPick<PreviewAnnotationSubmissionResult | null>();
    mocks.pickElement.mockReturnValueOnce(pick.promise);
    try {
      await page.viewport(width, 760);
      await using screen = await render(previewFocusFixture());
      const annotate = screen.getByRole("button", { name: "Annotate preview", exact: true });
      (annotate.element() as HTMLElement).focus();
      await userEvent.keyboard("{Enter}");
      await expect.poll(() => mocks.pickElement.mock.calls.length).toBe(1);
      const focus =
        target === "draft"
          ? screen.getByRole("textbox", { name: "Workspace draft" })
          : screen.getByRole("button", { name: "Workspace action" });
      await focus.click();
      if (target === "draft") await userEvent.type(focus, "Synthetic note");
      await expect.element(focus).toHaveFocus();
      await act(async () => {
        pick.resolve(accepts ? samplePreviewPick : null);
      });
      await expect.element(annotate).toHaveAttribute("aria-pressed", "false");
      expect(document.activeElement, "annotation completion cannot take newer focus").toBe(
        focus.element(),
      );
      if (target === "draft") {
        await userEvent.keyboard(" stays");
        await expect.element(focus).toHaveValue("Synthetic note stays");
      }
      if (accepts) {
        expect(mocks.addPreviewAnnotation).toHaveBeenCalledExactlyOnceWith(
          TEST_THREAD_REF,
          samplePreviewPick.annotation,
        );
      } else {
        expect(mocks.addPreviewAnnotation).not.toHaveBeenCalled();
      }
      expect(mocks.addImage).not.toHaveBeenCalled();
    } finally {
      await page.viewport(previous.width, previous.height);
    }
  },
);

it("restores the origin if cancellation completes with no separate focus target", async () => {
  setup();
  const pick = deferredPick<PreviewAnnotationSubmissionResult | null>();
  mocks.pickElement.mockReturnValueOnce(pick.promise);
  await using screen = await render(previewFocusFixture());
  const annotate = screen.getByRole("button", { name: "Annotate preview", exact: true });
  (annotate.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => mocks.pickElement.mock.calls.length).toBe(1);
  const cancel = screen.getByRole("button", { name: "Cancel annotation", exact: true });
  await expect.element(cancel).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  expect(mocks.cancelPickElement).toHaveBeenCalledExactlyOnceWith(TEST_RUNTIME_TAB_ID);
  (cancel.element() as HTMLElement).blur();
  expect(document.activeElement).toBe(document.body);
  await act(async () => {
    pick.resolve(null);
  });
  await expect.element(annotate).toHaveFocus();
  expect(mocks.addPreviewAnnotation).not.toHaveBeenCalled();
});

it("keeps a newer preview pick active while the previous accepted pick finishes", async () => {
  setup();
  const olderPick = deferredPick<PreviewAnnotationSubmissionResult>();
  const newerPick = deferredPick<PreviewAnnotationSubmissionResult | null>();
  const olderScreenshot = deferredPick<void>();
  mocks.pickElement.mockReturnValueOnce(olderPick.promise).mockReturnValueOnce(newerPick.promise);
  mocks.readComposerImageBytes.mockReturnValueOnce(olderScreenshot.promise);
  const screenshot = {
    dataUrl:
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=",
    width: 1,
    height: 1,
    cropRect: { x: 0, y: 0, width: 1, height: 1 },
  };
  const submitted: PreviewAnnotationSubmissionResult = {
    ...samplePreviewPick,
    annotation: { ...samplePreviewPick.annotation, screenshot },
  };
  await using screen = await render(previewFocusFixture());
  const annotate = screen.getByRole("button", { name: "Annotate preview", exact: true });
  (annotate.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => mocks.pickElement.mock.calls.length).toBe(1);
  await act(async () => {
    olderPick.resolve(submitted);
  });
  await expect.poll(() => mocks.readComposerImageBytes.mock.calls.length).toBe(1);
  await expect.element(annotate).toBeVisible();
  (annotate.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.poll(() => mocks.pickElement.mock.calls.length).toBe(2);
  const secondCancel = screen.getByRole("button", { name: "Cancel annotation", exact: true });
  (secondCancel.element() as HTMLElement).blur();
  expect(document.activeElement).toBe(document.body);
  await act(async () => {
    olderScreenshot.resolve(undefined);
  });
  expect(mocks.addPreviewAnnotation).toHaveBeenCalledExactlyOnceWith(
    TEST_THREAD_REF,
    submitted.annotation,
  );
  expect(mocks.addImage).toHaveBeenCalledTimes(1);
  await expect.element(secondCancel).toHaveAttribute("aria-pressed", "true");
  expect(document.activeElement, "the older completion cannot take focus from a newer pick").toBe(
    document.body,
  );
  await act(async () => {
    newerPick.resolve(null);
  });
  await expect.element(annotate).toHaveFocus();
});
