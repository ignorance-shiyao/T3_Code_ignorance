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

const message="Unsent synthetic draft";
const fileName="synthetic-checklist.txt";
const fileText="Synthetic only: check the fan before inspection.";

it.each([
  {width:390,style:"liquid-glass",close:"Escape"},
  {width:390,style:"liquid-glass",close:"Remove"},
  {width:390,style:"liquid-glass",close:"Pointer"},
  {width:1390,style:"flat",close:"Escape"},
  {width:1390,style:"flat",close:"Remove"},
  {width:1390,style:"flat",close:"Moved"},
] as const)("returns keyboard focus after closing the real draft file preview at $width with $close", async({width,style,close})=>{
  const removes=close!=="Escape";
  const hasNeighbor=width===1390&&removes;
  const thread=threadWithHistory(`draft-file-focus-${width}-${close}`,1);
  const ref=scopeThreadRef(ENVIRONMENT_ID,thread.id);
  using _environment=installFakeEnvironment([thread],{acceptCommands:true});
  using _uploads=acceptAttachmentUploads();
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
    if (width<640) await page.getByRole("button",{name:"Expand composer",exact:true}).click();
    await expect.element(editor).toBeVisible();
    await expect.element(page.getByText("render",{exact:true}).first()).toBeVisible();
    await editor.click();
    await cdp().send("Input.insertText",{text:message});
    await expect.element(editor).toHaveTextContent(message);
    const files=new DataTransfer();
    files.items.add(new File([fileText],fileName,{type:"text/plain"}));
    if(hasNeighbor) files.items.add(new File(["Synthetic retained neighbor"],"another-checklist.txt",{type:"text/plain"}));
    await act(()=>{editor.element().dispatchEvent(new ClipboardEvent("paste",{clipboardData:files,bubbles:true,cancelable:true}));});
    const chip=page.getByRole("button",{name:/^File attachment, synthetic-checklist\.txt/});
    await expect.element(chip).toBeVisible();
    const opener=chip.element() as HTMLElement;
    opener.focus();
    await expect.element(chip).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    const dialog=page.getByRole("dialog",{name:fileName,exact:true});
    await expect.element(dialog).toBeVisible();
    await expect.element(dialog.getByText(fileText,{exact:true})).toBeVisible();
    const closeButton=dialog.getByRole("button",{name:removes?"Remove from draft":"Close",exact:true});
    (closeButton.element() as HTMLElement).focus();
    await expect.element(closeButton).toHaveFocus();
    if (close==="Moved") {
      closeButton.element().addEventListener("click",()=>{
        window.requestAnimationFrame(()=>(editor.element() as HTMLElement).focus());
      },{once:true});
    }
    if (close==="Pointer") await closeButton.click();
    else await userEvent.keyboard(close==="Escape"?"{Escape}":"{Enter}");
    await expect.element(dialog).not.toBeInTheDocument();
    // R257_FIXED_PHOTO
    const draft=readComposerDraftPrompt(ref);
    expect(draft).toContain(message);
    if (removes) {
      expect(draft).not.toContain(fileName);
      const retained=useComposerDraftStore.getState().getComposerDraft(ref)?.files;
      expect(retained?.map((file)=>file.name)).toEqual(hasNeighbor?["another-checklist.txt"]:[]);
      if (hasNeighbor) expect(await retained?.[0]?.file?.text()).toBe("Synthetic retained neighbor");
      expect(opener.isConnected).toBe(false);
      const surface=editor.element().closest("[data-chat-composer-surface]");
      if (!surface) throw new Error("No composer surface");
      if (close==="Moved") {
        await expect.element(editor).toHaveFocus();
      } else if (close==="Pointer") {
        expect(document.activeElement).not.toBe(surface);
      } else {
        await expect.poll(()=>document.activeElement).toBe(surface);
        await userEvent.keyboard("{Enter}");
        expect(useComposerDraftStore.getState().getComposerDraft(ref)?.files.map((file)=>file.name))
          .toEqual(hasNeighbor?["another-checklist.txt"]:[]);
        await expect.element(dialog).not.toBeInTheDocument();
      }
    } else {
      expect(draft?.split(fileName)).toHaveLength(2);
      expect(await useComposerDraftStore.getState().getComposerDraft(ref)?.files[0]?.file?.text()).toBe(fileText);
      await expect.poll(()=>document.activeElement===opener).toBe(true);
    }
    expect(dispatchedCommands().filter((command)=>command.type==="message.dispatch")).toEqual([]);
  } finally {
    updateUiStylePreferences(prefs);
    setAppearanceMode(appearance);
  }
},20000);
