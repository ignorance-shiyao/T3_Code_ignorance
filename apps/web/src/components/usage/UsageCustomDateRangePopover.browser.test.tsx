import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import { Button } from "../ui/button";
import { UsageCustomDateRangePopover } from "./UsageCustomDateRangePopover";

it("keeps keyboard focus on Next at the current month without entering a future month", async () => {
  vi.setSystemTime(new Date(2026, 2, 8, 12));
  using _clock = { [Symbol.dispose]: () => vi.useRealTimers() };
  const apply = vi.fn();
  function Fixture() {
    const [open, setOpen] = useState(false);
    return (
      <UsageCustomDateRangePopover
        open={open}
        onOpenChange={setOpen}
        sinceDay="2026-02-12"
        untilDay="2026-02-13"
        onApply={apply}
        trigger={<Button>Custom range</Button>}
      />
    );
  }
  await using screen = await render(<Fixture />);
  await screen.getByRole("button", { name: "Custom range" }).click();
  await expect.element(page.getByText("Feb 2026", { exact: true })).toBeVisible();
  const next = page.getByRole("button", { name: "Next month" });
  (next.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByText("Mar 2026", { exact: true })).toBeVisible();
  await expect.element(next).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(page.getByText("Mar 2026", { exact: true })).toBeVisible();
  await expect.element(next).toHaveAttribute("aria-disabled", "true");
  expect(apply).not.toHaveBeenCalled();
  await page.getByRole("button", { name: "Previous month" }).click();
  await expect.element(page.getByText("Feb 2026", { exact: true })).toBeVisible();
  await expect.element(next).not.toHaveAttribute("aria-disabled", "true");
  await page.getByRole("button", { name: "12", exact: true }).click();
  await next.click();
  await page.getByRole("button", { name: "8", exact: true }).click();
  await expect.element(page.getByRole("button", { name: "9", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  expect(apply).toHaveBeenCalledExactlyOnceWith("2026-02-12", "2026-03-08");
});

it("refreshes local calendar shortcuts after closing and reopening across midnight", async () => {
  vi.setSystemTime(new Date(2026, 1, 28, 23, 59));
  using _clock = { [Symbol.dispose]: () => vi.useRealTimers() };
  const report = vi.fn();
  function Fixture() {
    const [open, setOpen] = useState(false);
    return (
      <UsageCustomDateRangePopover
        open={open}
        onOpenChange={setOpen}
        sinceDay="2026-02-12"
        untilDay="2026-02-13"
        onApply={report}
        trigger={<Button>Custom range</Button>}
      />
    );
  }
  await using screen = await render(<Fixture />);
  const trigger = screen.getByRole("button", { name: "Custom range" });
  await trigger.click();
  await page.getByRole("button", { name: "This month", exact: true }).click();
  await expect.element(page.getByText("2026-02-01", { exact: true })).toBeVisible();
  await expect.element(page.getByText("2026-02-28", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(report).not.toHaveBeenCalled();

  vi.setSystemTime(new Date(2026, 2, 1, 0, 1));
  await trigger.click();
  await page.getByRole("button", { name: "This month", exact: true }).click();
  const firstDay = page.getByRole("button", { name: "1", exact: true });
  await expect.element(firstDay).toBeEnabled();
  await expect.element(page.getByRole("button", { name: "2", exact: true })).toBeDisabled();
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  expect(report).toHaveBeenCalledExactlyOnceWith("2026-03-01", "2026-03-01");
});

it("moves day focus across month boundaries without moving a range endpoint until activation", async () => {
  vi.setSystemTime(new Date(2026, 2, 8, 12));
  using _clock = { [Symbol.dispose]: () => vi.useRealTimers() };
  const apply = vi.fn();
  function Fixture() {
    const [open, setOpen] = useState(false);
    return <UsageCustomDateRangePopover open={open} onOpenChange={setOpen}
      sinceDay="2026-03-03" untilDay="2026-03-04" onApply={apply} trigger={<Button>Custom range</Button>} />;
  }
  await page.viewport(390,580);
  await using screen = await render(<Fixture />);
  await screen.getByRole("button", { name:"Custom range" }).click();
  const day = (name:string) => page.getByRole("button", { name, exact:true });
  (day("1").element() as HTMLElement).focus();
  await userEvent.keyboard("{ArrowLeft}");
  await expect.element(page.getByText("Feb 2026",{exact:true})).toBeVisible();
  await expect.element(day("28")).toHaveFocus();
  await userEvent.keyboard("{ArrowDown}");
  await expect.element(page.getByText("Mar 2026",{exact:true})).toBeVisible();
  await expect.element(day("7")).toHaveFocus();
  await userEvent.keyboard("{ArrowRight}{ArrowRight}");
  await expect.element(day("8")).toHaveFocus();
  await expect.element(day("9")).toBeDisabled();
  expect(apply).not.toHaveBeenCalled();
  await page.getByRole("button",{name:"Apply",exact:true}).click();
  expect(apply).toHaveBeenCalledExactlyOnceWith("2026-03-03","2026-03-04");
});
