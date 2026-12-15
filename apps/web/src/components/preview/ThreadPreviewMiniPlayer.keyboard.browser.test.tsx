import { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { ChatCanvasContext } from "../chat/ChatCanvasContext";
import { resolveChatCanvasLayout } from "../chat/chatCanvasLayout";
import { render } from "../../../test/render";
import { browserMiniPlayerSource, usePreviewMiniPlayerStore } from "~/previewMiniPlayerStore";
import { MiniPlayerShell } from "./ThreadPreviewMiniPlayer";

const thread={environmentId:EnvironmentId.make("keyboard-preview-fixture"),threadId:ThreadId.make("floating-frame")};
const source=browserMiniPlayerSource("keyboard-frame");
const key="browser:keyboard-frame";
const sourceSize={width:960,height:540};
const container={width:960,height:530};

function Fixture(){
  const player=usePreviewMiniPlayerStore(s=>s.byThreadKey[scopedThreadKey(thread)]);
  if(!player)return null;
  const layout=resolveChatCanvasLayout({
    container,
    preview:{key,width:player.width,position:player.position,source:sourceSize},
  });
  return <div className="relative border border-border" style={container}>
    <ChatCanvasContext.Provider value={{
      container,layout,previewKey:key,lane:{padding:48,minChatWidth:640},detailsCardTopInset:0,
      measureDetailsCard:()=>{},preferredDetailsCard:null,detailsCardPlacement:null,
    }}>
      <MiniPlayerShell threadRef={thread} miniPlayer={player} sourceSize={sourceSize}
        label="Floating preview fixture" onOpenInPanel={()=>{}}>
        {frame=><output className="absolute inset-0 bg-muted p-4" data-frame-width={frame.width}
          data-frame-height={frame.height}>{Math.round(frame.width)} × {Math.round(frame.height)}</output>}
      </MiniPlayerShell>
    </ChatCanvasContext.Provider>
  </div>;
}

it("resizes the floating preview with the keyboard without losing focus or aspect ratio",async()=>{
  const store=usePreviewMiniPlayerStore.getState();
  store.open(thread,source);
  store.resize(thread,key,286,{x:570,y:75});
  try{
    await using screen=await render(<Fixture/>,{router:false});
    const knob=screen.getByRole("slider",{name:"Resize floating preview"});
    const bounds=()=>screen.getByRole("status").element() as HTMLOutputElement;
    const start=Number(bounds().dataset.frameWidth);
    knob.element().focus();
    await userEvent.keyboard("{ArrowRight}");
    await expect.poll(()=>Number(bounds().dataset.frameWidth)).toBeGreaterThan(start);
    await expect.element(knob).toHaveFocus();
    await userEvent.keyboard("{Home}");
    const low=Number(bounds().dataset.frameWidth);
    expect(low).toBeLessThan(start);
    await userEvent.keyboard("{End}");
    const high=Number(bounds().dataset.frameWidth);
    expect(high).toBeGreaterThan(start);
    expect(high).toBeLessThanOrEqual(container.width);
    expect(high/Number(bounds().dataset.frameHeight)).toBeCloseTo(960/540,2);
    await expect.element(knob).toHaveAttribute("aria-valuenow",String(Math.round(high)));
  }finally{
    store.close(thread);
  }
},18000);

it("releases a resize when the document becomes hidden without a window blur",async()=>{
  const store=usePreviewMiniPlayerStore.getState();
  store.open(thread,source);
  store.resize(thread,key,286,{x:570,y:75});
  const original=Object.getOwnPropertyDescriptor(document,"visibilityState");
  let visibility:DocumentVisibilityState="visible";
  Object.defineProperty(document,"visibilityState",{configurable:true,get:()=>visibility});
  try{
    await using screen=await render(<Fixture/>,{router:false});
    const knob=screen.getByRole("slider",{name:"Resize floating preview"}).element() as HTMLElement;
    const status=screen.getByRole("status").element() as HTMLOutputElement;
    const width=()=>Number(status.dataset.frameWidth);
    let captured=false;
    knob.setPointerCapture=()=>{captured=true;};
    knob.hasPointerCapture=()=>captured;
    knob.releasePointerCapture=()=>{captured=false;};
    const pointer=(type:string,clientX:number)=>knob.dispatchEvent(new PointerEvent(type,{
      bubbles:true,pointerId:17,pointerType:"mouse",button:0,buttons:1,clientX,clientY:200,
    }));
    const initial=width();
    pointer("pointerdown",500);
    document.dispatchEvent(new Event("visibilitychange"));
    pointer("pointermove",545);
    await expect.poll(width).toBeGreaterThan(initial);
    const committed=width();
    visibility="hidden";
    document.dispatchEvent(new Event("visibilitychange"));
    expect(captured).toBe(false);
    visibility="visible";
    document.dispatchEvent(new Event("visibilitychange"));
    pointer("pointermove",590);
    await expect.element(screen.getByRole("status")).toHaveAttribute("data-frame-width",String(committed));
  }finally{
    if(original)Object.defineProperty(document,"visibilityState",original);
    else Reflect.deleteProperty(document,"visibilityState");
    store.close(thread);
  }
},15000);
