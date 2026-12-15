import "~/index.css";
import { expect, it } from "vite-plus/test";
import { render } from "../../../test/render";
import { ZoomIndicator } from "./ZoomIndicator";

it("keeps the zoom notice solid in Flat and reduced transparency, but glass in Liquid Glass",async()=>{
  const html=document.documentElement;
  const original=[html.getAttribute("data-ui-style"),html.getAttribute("data-reduced-transparency")];
  try {
    html.dataset.uiStyle="flat";
    html.dataset.reducedTransparency="false";
    await using screen=await render(<div className="relative h-52 bg-card"><ZoomIndicator zoomFactor={1}/></div>);
    await screen.rerender(<div className="relative h-52 bg-card"><ZoomIndicator zoomFactor={1.1}/></div>);
    const notice=screen.getByText("110%",{exact:true});
    await expect.element(notice).toHaveAttribute("aria-hidden","false");
    expect(getComputedStyle(notice.element()).backdropFilter).toBe("none");
    const flat=getComputedStyle(notice.element()).backgroundColor;
    html.dataset.uiStyle="liquid-glass";
    await expect.poll(() => getComputedStyle(notice.element()).backgroundColor).not.toBe(flat);
    expect(getComputedStyle(notice.element()).backdropFilter).toContain("blur");
    html.dataset.reducedTransparency="true";
    expect(getComputedStyle(notice.element()).backdropFilter).toBe("none");
    await expect.element(notice).toHaveAttribute("aria-hidden","false");
  } finally {
    for(const [i,k] of ["data-ui-style","data-reduced-transparency"].entries()){
      const value=original[i];
      if(value==null)html.removeAttribute(k);else html.setAttribute(k,value);
    }
  }
});
