import { createMemoryHistory } from "@tanstack/react-router";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { WS_METHODS } from "@t3tools/contracts";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import "~/components/ChatView";
import { AppRoot } from "~/AppRoot";
import { readComposerDraftPrompt } from "~/composerDraftStore";
import { __setClientSettingsForTests } from "~/hooks/useSettings";
import { getRouter } from "~/router";
import {
  ENVIRONMENT_ID,
  answerRpc,
  dispatchedCommands,
  installFakeEnvironment,
  threadWithHistory,
  type FakeDriver,
} from "../../test/fakeEnvironment";
import { act, render } from "../../test/render";

const PNG = Uint8Array.from(
  atob(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
  ),
  (char) => char.charCodeAt(0),
);

/** Accepts every attachment upload without sending its bytes, until disposed. */
function acceptAttachmentUploads(): Disposable {
  const mint = answerRpc(WS_METHODS.attachmentsCreateUploadUrl, () =>
    Effect.succeed({ attachmentId: "upload-1", relativeUrl: "/upload", expiresAt: 0 }),
  );
  // Sending verifies each ready upload still exists on the server.
  const verify = answerRpc(WS_METHODS.assetsCreateUrl, () =>
    Effect.succeed({ relativeUrl: "/upload-1", expiresAt: 0 }),
  );
  const status = vi.spyOn(XMLHttpRequest.prototype, "status", "get").mockReturnValue(200);
  const send = vi.spyOn(XMLHttpRequest.prototype, "send").mockImplementation(function (
    this: XMLHttpRequest,
  ) {
    queueMicrotask(() => this.dispatchEvent(new ProgressEvent("load")));
  });
  return {
    [Symbol.dispose]: () => {
      send.mockRestore();
      status.mockRestore();
      mint[Symbol.dispose]();
      verify[Symbol.dispose]();
    },
  };
}

// One input event, where typing a key at a time takes seconds on a loaded CI runner.
const insertText = (text: string) => cdp().send("Input.insertText", { text });

// Use the existing synthetic connection driver rather than a live backend.
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

// Null runs the real compression; a test sets it to hold an image in preparation.
const compression = vi.hoisted(() => ({ gate: null as Promise<void> | null }));
vi.mock(import("~/lib/imageCompression"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    prepareImageForAttachment: async (...args) => {
      await compression.gate;
      return actual.prepareImageForAttachment(...args);
    },
  };
});

vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));

const HELD_IME_DRAFT = "合成中文草稿";
type HeldImePath = "editor command" | "form fallback";

async function withHeldImeEscape(
  path: HeldImePath,
  afterLegacyEscape: (state: {
    focusTarget: HTMLElement;
    legacyEscape: KeyboardEvent;
    formSawLegacy: boolean;
    hasHeldSend: boolean;
  }) => void | Promise<void>,
) {
  const thread = threadWithHistory(`held-ime-${path === "editor command" ? "editor" : "form"}`, 1);
  const threadRef = scopeThreadRef(ENVIRONMENT_ID, thread.id);
  using _environment = installFakeEnvironment([thread], { acceptCommands: true });
  __setClientSettingsForTests({
    ...DEFAULT_CLIENT_SETTINGS,
    onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
  });
  const router = getRouter(
    createMemoryHistory({
      initialEntries: [`/${ENVIRONMENT_ID}/${thread.id}`],
    }),
  );
  await router.load();
  await using _app = await render(<AppRoot router={router} />, { router: false, locale: "en" });
  const compressed = Promise.withResolvers<void>();
  compression.gate = compressed.promise;
  using _compression = { [Symbol.dispose]: () => (compression.gate = null) };
  using _uploads = acceptAttachmentUploads();
  const editor = page.getByTestId("composer-editor");
  const held = page.getByText("Sending once image is ready", { exact: true });
  const sendCount = () =>
    dispatchedCommands().filter(
      (command) => command.type === "message.dispatch" && command.threadId === thread.id,
    ).length;

  try {
    await expect.element(editor).toBeVisible();
    await expect.element(page.getByText("render", { exact: true }).first()).toBeVisible();
    await editor.click();
    const clipboardData = new DataTransfer();
    clipboardData.items.add(new File([PNG], "held-ime.png", { type: "image/png" }));
    await act(() => {
      editor
        .element()
        .dispatchEvent(
          new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }),
        );
    });
    await insertText(HELD_IME_DRAFT);
    await expect.element(editor).toHaveTextContent(HELD_IME_DRAFT);
    await userEvent.keyboard("{Enter}");
    await expect.element(held).toBeVisible();

    const editorElement = editor.element();
    const form = editorElement.closest("form");
    if (!form) throw new Error("Missing composer form");
    const banner = held.element().closest("[data-slot=composer-banner]");
    const cancelButton = banner?.querySelector<HTMLButtonElement>("button");
    if (!cancelButton || !form.contains(cancelButton))
      throw new Error("Missing held send cancel button");
    const focusTarget = (path === "editor command" ? editorElement : cancelButton) as HTMLElement;

    if (path === "form fallback") focusTarget.focus();
    await expect.element(page.elementLocator(focusTarget)).toHaveFocus();
    const legacyEscape = new KeyboardEvent("keydown", {
      key: "Escape",
      code: "Escape",
      bubbles: true,
      cancelable: true,
      isComposing: false,
    });
    Object.defineProperty(legacyEscape, "keyCode", { value: 229 });
    let formSawLegacy = false;
    const observeForm = (event: KeyboardEvent) => {
      if (event === legacyEscape) formSawLegacy = true;
    };
    form.addEventListener("keydown", observeForm);
    try {
      await act(() => {
        focusTarget.dispatchEvent(legacyEscape);
      });
    } finally {
      form.removeEventListener("keydown", observeForm);
    }
    const hasHeldSend = Boolean(held.query());
    console.info(
      `R209 ${path}: isComposing=${legacyEscape.isComposing} code=${legacyEscape.keyCode} formReached=${formSawLegacy} prevented=${legacyEscape.defaultPrevented} held=${hasHeldSend} dispatch=${sendCount()}`,
    );
    await afterLegacyEscape({ focusTarget, legacyEscape, formSawLegacy, hasHeldSend });
    expect(readComposerDraftPrompt(threadRef)).toBe(HELD_IME_DRAFT);
    expect(sendCount()).toBe(0);

    if (hasHeldSend) {
      await userEvent.keyboard("{Escape}");
      await expect.element(held).not.toBeInTheDocument();
    }
    compressed.resolve();
    await expect.element(page.getByRole("img", { name: "held-ime.png" })).toBeVisible();
    expect(readComposerDraftPrompt(threadRef)).toBe(HELD_IME_DRAFT);
    expect(sendCount()).toBe(0);
  } finally {
    // Failures must not release an armed send. Cancel through the real banner before lifting the local gate.
    if (held.query()) {
      const banner = held.element().closest("[data-slot=composer-banner]");
      if (banner)
        await page
          .elementLocator(banner)
          .getByRole("button", { name: "Cancel", exact: true })
          .click();
    }
    compressed.resolve();
  }
}

it.each(["editor command", "form fallback"] as const)(
  "does not cancel a held image send on a legacy IME Escape in the %s",
  async (path) => {
    const previous = { width: window.innerWidth, height: window.innerHeight };
    try {
      await page.viewport(1100, 760);
      await withHeldImeEscape(
        path,
        async ({ focusTarget, legacyEscape, formSawLegacy, hasHeldSend }) => {
          expect(legacyEscape.isComposing).toBe(false);
          expect(legacyEscape.keyCode).toBe(229);
          expect(hasHeldSend, "legacy IME Escape must leave the image send on hold").toBe(true);
          expect(formSawLegacy).toBe(true);
          expect(legacyEscape.defaultPrevented).toBe(false);
          await expect.element(page.elementLocator(focusTarget)).toHaveFocus();
        },
      );
    } finally {
      await page.viewport(previous.width, previous.height);
    }
  },
);
