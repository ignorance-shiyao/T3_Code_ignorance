import { createMemoryHistory } from "@tanstack/react-router";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { WS_METHODS } from "@t3tools/contracts";
import { COMPOSER_CONTEXT_CLIPBOARD_MIME } from "@t3tools/shared/composerContextClipboard";
import { DEFAULT_CLIENT_SETTINGS } from "@t3tools/contracts/settings";
import type * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import { expect, it, vi } from "vite-plus/test";
import { cdp, page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import "~/components/ChatView";
import { AppRoot } from "~/AppRoot";
import { readUiStylePreferences, updateUiStylePreferences } from "~/workspace/uiStyleStore";
import { getThemeSnapshot, setAppearanceMode } from "~/hooks/useTheme";
import { readComposerDraftPrompt, useComposerDraftStore } from "~/composerDraftStore";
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
import { readPastedComposerClipboard } from "./composerInlineTokenPaste";
import { act, render } from "../../test/render";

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

// Use the existing synthetic connection driver rather than a live backend.
vi.mock("../../../../packages/client-runtime/src/connection/driver.ts", async (importOriginal) => {
  const [actual, { fakeDriver }, Layer] = await Promise.all([
    importOriginal<{ readonly ConnectionDriver: Context.Key<unknown, FakeDriver> }>(),
    import("../../test/fakeEnvironment"),
    import("effect/Layer"),
  ]);
  return { ...actual, layer: Layer.succeed(actual.ConnectionDriver, fakeDriver) };
});

vi.mock(import("~/rpc/requestLatencyState"), async (original) => ({
  ...(await original()),
  trackRpcRequestSent: () => {},
}));

const message = "Review the cooling model before sign-off.";
const fileName = "synthetic-cooling-diagram.svg";
const svg =
  '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#4078af"/></svg>';

it.each([
  { width: 390, style: "liquid-glass", middle: false },
  { width: 1390, style: "flat", middle: true },
] as const)(
  "keeps actual Composer Copy→Paste text and one file across threads ($width)",
  async ({ width, style, middle }) => {
    const source = threadWithHistory(`native-copy-source-${width}`, 1);
    const dest = threadWithHistory(`native-copy-destination-${width}`, 1);
    const sourceRef = scopeThreadRef(ENVIRONMENT_ID, source.id);
    const destRef = scopeThreadRef(ENVIRONMENT_ID, dest.id);
    using _environment = installFakeEnvironment([source, dest], { acceptCommands: true });
    using _uploads = acceptAttachmentUploads();
    __setClientSettingsForTests({
      ...DEFAULT_CLIENT_SETTINGS,
      onboardingCompletedAt: "2026-01-01T00:00:00.000Z",
    });
    const prefs = readUiStylePreferences();
    const appearance = getThemeSnapshot().appearanceMode;
    try {
      await page.viewport(width, 844);
      setAppearanceMode(style === "flat" ? "light" : "dark");
      updateUiStylePreferences({ uiStyle: style, reducedMotion: true, reducedTransparency: false });
      const router = getRouter(
        createMemoryHistory({ initialEntries: [`/${ENVIRONMENT_ID}/${source.id}`] }),
      );
      await router.load();
      await using _app = await render(<AppRoot router={router} />, { router: false, locale: "en" });
      const editor = page.getByTestId("composer-editor");
      const expand = page.getByRole("button", { name: "Expand composer", exact: true });
      if (width < 640) await expand.click();
      await expect.element(editor).toBeVisible();
      await expect.element(page.getByText("render", { exact: true }).first()).toBeVisible();
      await editor.click();
      const fileClipboard = new DataTransfer();
      fileClipboard.items.add(new File([svg], fileName, { type: "image/svg+xml" }));
      await act(() => {
        editor
          .element()
          .dispatchEvent(
            new ClipboardEvent("paste", {
              clipboardData: fileClipboard,
              bubbles: true,
              cancelable: true,
            }),
          );
      });
      await expect
        .poll(() => useComposerDraftStore.getState().getComposerDraft(sourceRef)?.files.length)
        .toBe(1);
      await editor.click();
      const mod = /Mac/i.test(navigator.platform) ? "Meta" : "Control";
      await userEvent.keyboard(
        mod === "Meta" ? "{Meta>}{ArrowUp}{/Meta}" : "{Control>}{Home}{/Control}",
      );
      await cdp().send("Input.insertText", { text: `${message} ` });
      await expect.poll(() => editor.element().textContent).toContain(message);
      const sourcePrompt = readComposerDraftPrompt(sourceRef);
      expect(sourcePrompt).toContain(message);
      expect(sourcePrompt).toContain(fileName);

      const actualClipboard = new DataTransfer();
      await userEvent.keyboard(`{${mod}>}a{/${mod}}`);
      await act(() => {
        editor
          .element()
          .dispatchEvent(
            new ClipboardEvent("copy", {
              clipboardData: actualClipboard,
              bubbles: true,
              cancelable: true,
            }),
          );
      });
      expect(actualClipboard.getData("text/plain")).toContain(message);
      expect(actualClipboard.getData(COMPOSER_CONTEXT_CLIPBOARD_MIME)).toContain(fileName);
      expect(actualClipboard.files).toHaveLength(0);
      expect(readPastedComposerClipboard(actualClipboard).context?.records).toHaveLength(1);

      await act(() =>
        router.navigate({
          to: "/$environmentId/$threadId",
          params: { environmentId: ENVIRONMENT_ID, threadId: dest.id },
        }),
      );
      await expect.element(page.getByText(`Answer 0 for ${dest.id}.`)).toBeVisible();
      if (width < 640 && expand.elements().length) await expand.click();
      await editor.click();
      if (middle) {
        await cdp().send("Input.insertText", { text: "Before REMOVE after" });
        await expect.element(editor).toHaveTextContent("Before REMOVE after");
        await userEvent.keyboard(
          "{Home}" + "{ArrowRight}".repeat(7) + "{Shift>}" + "{ArrowRight}".repeat(6) + "{/Shift}",
        );
        expect(editor.element().ownerDocument.getSelection()?.toString()).toBe("REMOVE");
      }
      await act(() => {
        editor
          .element()
          .dispatchEvent(
            new ClipboardEvent("paste", {
              clipboardData: actualClipboard,
              bubbles: true,
              cancelable: true,
            }),
          );
      });
      await expect
        .poll(() => useComposerDraftStore.getState().getComposerDraft(destRef)?.files.length)
        .toBe(1);
      expect(
        await useComposerDraftStore.getState().getComposerDraft(destRef)?.files[0]?.file?.text(),
      ).toBe(svg);
      expect(readComposerDraftPrompt(sourceRef)).toBe(sourcePrompt);
      expect(dispatchedCommands().filter((command) => command.type === "message.dispatch")).toEqual(
        [],
      );
      // R256_FIXED_PHOTO
      await expect.poll(() => readComposerDraftPrompt(destRef)).toContain(message);
      const destinationPrompt = readComposerDraftPrompt(destRef);
      expect(destinationPrompt?.split(fileName)).toHaveLength(2);
      await expect.poll(() => editor.element().textContent).toContain(message);
      expect(destinationPrompt?.split(message)).toHaveLength(2);
      if (middle) {
        expect(destinationPrompt).toMatch(
          /Before .*Review the cooling model before sign-off\.[\s\S]* after/,
        );
        expect(destinationPrompt).not.toContain("REMOVE");
      }
    } finally {
      updateUiStylePreferences(prefs);
      setAppearanceMode(appearance);
    }
  },
  20000,
);
