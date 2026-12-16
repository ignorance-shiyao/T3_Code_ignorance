import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { act, render } from "../../../test/render";
import { SidebarFooterQuotaPill } from "./SidebarFooterQuotaPill";

const usageFixture = vi.hoisted(() => ({
  navigate: vi.fn(),
  providers: [{ driver: "codex" }, { driver: "antigravity" }],
}));
vi.mock(import("@tanstack/react-router"), async (original) => ({
  ...(await original()),
  useNavigate: () => usageFixture.navigate,
}));
vi.mock(import("@t3tools/shared/usageLimits"), async (original) => ({
  ...(await original()),
  collectLimitPools: (() => usageFixture.providers) as never,
  displayLimitWindows: ((pool: { driver: string }) => [
    { label: "5h", remainingPercent: pool.driver === "codex" ? 67 : 82, resets: [] },
    { label: "7d", remainingPercent: 42, resets: [] },
  ]) as never,
}));

async function renderRail() {
  return render(
    <div
      className="fixed inset-0 p-5"
      style={{ display: "flex", alignItems: "center", gap: "3rem" }}
    >
      <div className="rounded-lg bg-background p-2">
        <SidebarFooterQuotaPill layout="vertical" />
      </div>
      <button type="button">Next control</button>
    </div>,
  );
}

it("keeps keyboard focus on the quota rail, then closes once without grabbing focus back", async () => {
  await using screen = await renderRail();
  const trigger = screen.getByRole("button", { name: "Open usage details" });
  const next = screen.getByRole("button", { name: "Next control" });
  const card = page.getByText("Quota details", { exact: true });
  (trigger.element() as HTMLElement).focus();
  await expect.element(card).toBeVisible();
  await expect.element(trigger).toHaveFocus();
  await userEvent.keyboard("{Tab}");
  await expect.element(next).toHaveFocus();
  await expect.element(card).not.toBeInTheDocument();
  await expect.element(next).toHaveFocus();
});

it("keeps hover preview non-modal and closes with Escape or navigation", async () => {
  usageFixture.navigate.mockClear();
  await using screen = await renderRail();
  const trigger = screen.getByRole("button", { name: "Open usage details" });
  const card = page.getByText("Quota details", { exact: true });
  await trigger.hover();
  await expect.element(card).toBeVisible();
  await expect.element(trigger).not.toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(card).not.toBeInTheDocument();
  await screen.getByRole("button", { name: "Next control" }).hover();
  await trigger.hover();
  await expect.element(card).toBeVisible();
  await trigger.click();
  expect(usageFixture.navigate).toHaveBeenCalledExactlyOnceWith({ to: "/usage" });
  await expect.element(card).not.toBeInTheDocument();
});

it("dismisses a visible preview when the window blurs and ignores restored trigger focus", async () => {
  await using screen = await renderRail();
  const trigger = screen.getByRole("button", { name: "Open usage details" });
  const triggerElement = trigger.element() as HTMLElement;
  const card = page.getByText("Quota details", { exact: true });
  await trigger.hover();
  await expect.element(card).toBeVisible();
  window.dispatchEvent(new FocusEvent("blur"));
  await expect.element(card).not.toBeInTheDocument();

  await act(() => {
    window.dispatchEvent(new FocusEvent("focus"));
    triggerElement.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
  });
  await expect.element(card).not.toBeInTheDocument();

  await screen.getByRole("button", { name: "Next control" }).hover();
  await trigger.hover();
  await expect.element(card).toBeVisible();
});

it("dismisses a quota preview when the document is hidden without a window blur", async () => {
  usageFixture.navigate.mockClear();
  await page.viewport(844,540);
  await using screen=await renderRail();
  const trigger=screen.getByRole("button",{name:"Open usage details"});
  const next=screen.getByRole("button",{name:"Next control"});
  const card=page.getByText("Quota details",{exact:true});
  const hidden=vi.spyOn(document,"visibilityState","get");
  try {
    (next.element() as HTMLElement).focus();
    await trigger.hover();
    await expect.element(card).toBeVisible();
    await act(()=>{
      hidden.mockReturnValue("hidden");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect.element(card).not.toBeInTheDocument();
    await next.hover();
    await trigger.hover();
    await expect.element(card).not.toBeInTheDocument();
    await act(()=>{
      hidden.mockReturnValue("visible");
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await expect.element(card).not.toBeInTheDocument();
    await expect.element(next).toHaveFocus();
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    await expect.element(trigger).toHaveFocus();
    await expect.element(card).toBeVisible();
    await userEvent.keyboard("{Tab}");
    await expect.element(next).toHaveFocus();
    await expect.element(card).not.toBeInTheDocument();
    await next.hover();
    await trigger.hover();
    await expect.element(card).toBeVisible();
    expect(usageFixture.navigate).not.toHaveBeenCalled();
  } finally {
    hidden.mockRestore();
  }
});
