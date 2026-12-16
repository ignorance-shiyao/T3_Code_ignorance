import { createMemoryHistory } from "@tanstack/react-router";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import { ComposerContextId, WS_METHODS } from "@t3tools/contracts";
import { COMPOSER_CONTEXT_CLIPBOARD_MIME, encodeComposerContextClipboardHtml, encodeComposerContextFragment } from "@t3tools/shared/composerContextClipboard";
import { formatComposerContextReference } from "@t3tools/shared/composerContextReferences";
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
import { rememberCopiedComposerAttachments } from "~/lib/copiedComposerAttachments";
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
const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#4078af"/></svg>';

it.each([
  {width:390,style:"liquid-glass",kind:"mixed",middle:false},
  {width:1390,style:"flat",kind:"mixed",middle:true},
  {width:1390,style:"flat",kind:"file",middle:false},
  {width:1390,style:"flat",kind:"text",middle:false},
  {width:1390,style:"flat",kind:"serialized",middle:false},
  {width:1390,style:"flat",kind:"large",middle:false},
] as const)("keeps a mixed SVG message in the composer at $width ($kind)", async ({width,style,kind,middle}) => {
  const mixed = kind === "mixed";
  const thread = threadWithHistory(`svg-paste-${width}-${kind}`,1);
  const threadRef = scopeThreadRef(ENVIRONMENT_ID,thread.id);
  using _environment = installFakeEnvironment([thread],{acceptCommands:true});
  using _uploads = acceptAttachmentUploads();
  __setClientSettingsForTests({...DEFAULT_CLIENT_SETTINGS,onboardingCompletedAt:"2026-01-01T00:00:00.000Z"});
  const prefs=readUiStylePreferences();
  const appearance=getThemeSnapshot().appearanceMode;
  try {
    await page.viewport(width,844);
    setAppearanceMode(style==="flat"?"light":"dark");
    updateUiStylePreferences({uiStyle:style,reducedMotion:true,reducedTransparency:false});
    const router=getRouter(createMemoryHistory({initialEntries:[`/${ENVIRONMENT_ID}/${thread.id}`]}));
    await router.load();
    await using _app=await render(<AppRoot router={router}/>,{router:false,locale:"en"});
    const editor=page.getByTestId("composer-editor");
    if (width < 640) await page.getByRole("button",{name:"Expand composer",exact:true}).click();
    await expect.element(editor).toBeVisible();
    await expect.element(page.getByText("render",{exact:true}).first()).toBeVisible();
    await editor.click();
    if (middle) {
      await cdp().send("Input.insertText",{text:"Before REMOVE after"});
      await expect.element(editor).toHaveTextContent("Before REMOVE after");
      await userEvent.keyboard("{Home}" + "{ArrowRight}".repeat(7) + "{Shift>}" + "{ArrowRight}".repeat(6) + "{/Shift}");
      expect(editor.element().ownerDocument.getSelection()?.toString()).toBe("REMOVE");
    }
    const longText = message.repeat(1000);
    const clipboardData=new DataTransfer();
    clipboardData.setData("text/plain",kind==="file"?fileName:kind === "large"?longText:message);
    if (kind!=="file") clipboardData.setData("text/html",`<p>${message}</p><p><img alt="" src="data:image/svg+xml,${encodeURIComponent(svg)}"></p>`);
    const asset = new File([svg],fileName,{type:"image/svg+xml"});
    const serializedBytes = svg.replace("#4078af","#5f805e");
    if (kind!=="text") clipboardData.items.add(asset);
    if (kind === "serialized") {
      const id = "r255-copied-file";
      const contextId = ComposerContextId.make("r255-svg-context");
      const reference = formatComposerContextReference({kind:"file",contextId,label:fileName});
      rememberCopiedComposerAttachments(ENVIRONMENT_ID,new Map([[id,new File([serializedBytes],fileName,{type:"image/svg+xml"})]]));
      clipboardData.setData("text/plain", `${message} ${reference}`);
      const fragment = encodeComposerContextFragment({
        version:1, source:{environmentId:ENVIRONMENT_ID},
        records:[{version:1,kind:"file",contextId,label:fileName,attachmentId:id,name:fileName,mimeType:asset.type,sizeBytes:asset.size}],
      });
      if (!fragment) throw new Error("Missing synthetic serialized attachment");
      clipboardData.setData(COMPOSER_CONTEXT_CLIPBOARD_MIME,fragment);
      clipboardData.setData("text/html",encodeComposerContextClipboardHtml(
        clipboardData.getData("text/plain"),fragment,clipboardData.getData("text/html"),
      ));
      expect(readPastedComposerClipboard(clipboardData).context?.records).toHaveLength(1);
    }
    await act(() => { editor.element().dispatchEvent(new ClipboardEvent("paste",{clipboardData,bubbles:true,cancelable:true})); });
    if (kind!=="text") await expect.poll(() => page.getByText(fileName,{exact:true}).elements().length).toBeGreaterThan(0);
    if (kind === "large") {
      const files = useComposerDraftStore.getState().getComposerDraft(threadRef)?.files;
      const folded = files?.find((file) => file.name === "pasted-text.txt");
      expect(await folded?.file?.text(), "The same mixed paste must still fold large prose into a text attachment").toBe(longText);
      expect(files).toHaveLength(2);
    }
    expect(dispatchedCommands().filter((command)=>command.type==="message.dispatch"&&command.threadId===thread.id)).toEqual([]);
    // R255_FIXED_PHOTO
    const prompt=readComposerDraftPrompt(threadRef);
    if (mixed) expect(prompt,"Pasting an SVG with meaningful rich message text must not silently drop the text").toContain(message);
    else if (kind === "file") expect(prompt).not.toContain(message);
    else if (kind === "text") expect(prompt).toContain(message);
    if (middle) {
      expect(prompt).toMatch(/Before .*Review the cooling model before sign-off\.[\s\S]* after/);
      expect(prompt).not.toContain("REMOVE");
    }
    if (kind!=="text" && kind!=="large") {
      expect(prompt?.split(fileName)).toHaveLength(2);
      const files = useComposerDraftStore.getState().getComposerDraft(threadRef)?.files;
      expect(files).toHaveLength(1);
      if (kind === "serialized") {
        // The existing importer must use the cached bytes, never stage the duplicate raw File.
        expect(await files?.[0]?.file?.text()).toBe(serializedBytes);
      }
    }
    else if (kind === "text") expect(prompt).not.toContain(fileName);
    else expect(prompt).not.toContain(longText);
  } finally {
    if (kind === "serialized") rememberCopiedComposerAttachments(ENVIRONMENT_ID,new Map());
    updateUiStylePreferences(prefs);
    setAppearanceMode(appearance);
  }
},20000);
