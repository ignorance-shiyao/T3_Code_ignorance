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

const fileName = "synthetic-checklist.txt";
const fileText = "Synthetic only: check the fan before inspection.";

it.each([
  {width:390,style:"liquid-glass"},
  {width:1390,style:"flat"},
] as const)("does not reopen a transient attachment preview when returning to its draft ($width)", async({width,style})=>{
  const prior=threadWithHistory(`prior-context-${width}`,1);
  const chosen=threadWithHistory(`preview-context-${width}`,1);
  const priorRef=scopeThreadRef(ENVIRONMENT_ID,prior.id);
  const chosenRef=scopeThreadRef(ENVIRONMENT_ID,chosen.id);
  using _environment=installFakeEnvironment([prior,chosen],{acceptCommands:true});
  using _uploads=acceptAttachmentUploads();
  __setClientSettingsForTests({...DEFAULT_CLIENT_SETTINGS,onboardingCompletedAt:"2026-01-01T00:00:00.000Z"});
  const prefs=readUiStylePreferences();
  const appearance=getThemeSnapshot().appearanceMode;
  try {
    await page.viewport(width,844);
    setAppearanceMode(style==="flat"?"light":"dark");
    updateUiStylePreferences({uiStyle:style,reducedMotion:true,reducedTransparency:false});
    const router=getRouter(createMemoryHistory({initialEntries:[`/${ENVIRONMENT_ID}/${prior.id}`]}));
    await router.load();
    await using _app=await render(<AppRoot router={router}/>,{router:false,locale:"en"});
    const editor=page.getByTestId("composer-editor");
    const expand=page.getByRole("button",{name:"Expand composer",exact:true});
    const typeDraft=async (text:string)=>{
      if(width<640&&expand.elements().length) await expand.click();
      await expect.element(editor).toBeVisible();
      await editor.click();
      await cdp().send("Input.insertText",{text});
      await expect.element(editor).toHaveTextContent(text);
    };
    await typeDraft("Unsent first draft");
    await act(()=>router.navigate({to:"/$environmentId/$threadId",params:{environmentId:ENVIRONMENT_ID,threadId:chosen.id}}));
    await expect.element(page.getByText(`Answer 0 for ${chosen.id}.`)).toBeVisible();
    await typeDraft("Unsent second draft");
    const files=new DataTransfer();
    files.items.add(new File([fileText],fileName,{type:"text/plain"}));
    await act(()=>{editor.element().dispatchEvent(new ClipboardEvent("paste",{clipboardData:files,bubbles:true,cancelable:true}));});
    const chip=page.getByRole("button",{name:/^File attachment, synthetic-checklist\.txt/});
    await expect.element(chip).toBeVisible();
    (chip.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    const dialog=page.getByRole("dialog",{name:fileName,exact:true});
    await expect.element(dialog).toBeVisible();
    await expect.element(dialog.getByText(fileText,{exact:true})).toBeVisible();
    await page.viewport(width,820);
    await _app.rerender(<AppRoot router={router}/>);
    await expect.element(dialog).toBeVisible();
    await page.viewport(width,844);
    await expect.element(dialog).toBeVisible();
    const originPrompt=readComposerDraftPrompt(chosenRef);
    expect(router.history.length).toBe(2);
    await act(()=>router.history.back());
    await expect.element(page.getByText(`Answer 0 for ${prior.id}.`)).toBeVisible();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(readComposerDraftPrompt(priorRef)).toBe("Unsent first draft");
    await act(()=>router.history.forward());
    await expect.element(page.getByText(`Answer 0 for ${chosen.id}.`)).toBeVisible();
    expect(readComposerDraftPrompt(chosenRef)).toBe(originPrompt);
    expect(await useComposerDraftStore.getState().getComposerDraft(chosenRef)?.files[0]?.file?.text()).toBe(fileText);
    expect(dispatchedCommands().filter((command)=>command.type==="message.dispatch")).toEqual([]);
    expect(router.history.length).toBe(2);
    // R258_FIXED_PHOTO
    expect(dialog.elements().length,"Browser history should not reopen a stale modal over the returned draft").toBe(0);
    if(width<640&&expand.elements().length) await expand.click();
    await expect.element(editor).toBeVisible();
    // Click visible prose, not the center of an editor that can overlap an attachment chip.
    const prose = editor.element().querySelector("p")?.firstChild;
    if (!(prose instanceof Text) || !prose.data.startsWith("Unsent second draft")) {
      throw new Error("Cannot locate the returned draft's editable prose");
    }
    const range=prose.ownerDocument.createRange();
    range.setStart(prose,0); range.setEnd(prose,2);
    const bounds=range.getBoundingClientRect();
    let x=bounds.left+bounds.width/2;
    let y=bounds.top+bounds.height/2;
    for (let view=window; view.frameElement; view=view.parent as Window & typeof globalThis) {
      const frame=view.frameElement.getBoundingClientRect();
      x+=frame.left+view.frameElement.clientLeft;
      y+=frame.top+view.frameElement.clientTop;
    }
    await cdp().send("Input.dispatchMouseEvent",{type:"mousePressed",x,y,button:"left",clickCount:1});
    await cdp().send("Input.dispatchMouseEvent",{type:"mouseReleased",x,y,button:"left",clickCount:1});
    await expect.element(editor).toHaveFocus();
    await userEvent.keyboard("{Home}");
    expect(editor.element().ownerDocument.getSelection()?.isCollapsed).toBe(true);
    await cdp().send("Input.insertText",{text:"Kept typing. "});
    await expect.poll(()=>readComposerDraftPrompt(chosenRef)).toBe(`Kept typing. ${originPrompt}`);
    expect(await useComposerDraftStore.getState().getComposerDraft(chosenRef)?.files[0]?.file?.text()).toBe(fileText);
    expect(readComposerDraftPrompt(priorRef)).toBe("Unsent first draft");
    await expect.element(chip).toBeVisible();
    (chip.element() as HTMLElement).focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(dialog).toBeVisible();
    await expect.element(dialog.getByText(fileText,{exact:true})).toBeVisible();
    await userEvent.keyboard("{Escape}");
    await expect.element(dialog).not.toBeInTheDocument();
    await expect.element(chip).toHaveFocus();
    expect(dispatchedCommands().filter((command)=>command.type==="message.dispatch")).toEqual([]);
  } finally {
    updateUiStylePreferences(prefs);
    setAppearanceMode(appearance);
  }
},20000);
