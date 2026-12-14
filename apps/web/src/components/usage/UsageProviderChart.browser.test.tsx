import type { UsageProviderKind } from "@t3tools/contracts";
import type { DailyTotals } from "@t3tools/shared/usageMerge";
import { expect, it } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { UsageProviderChart } from "./UsageProviderChart";

it("plots a single reporting day once instead of drawing an empty trend", async () => {
  const day = "2026-11-01";
  const total = { costUsd: 0.2, totalTokens: 1000 };
  const daily: DailyTotals[] = [
    { day, ...total, byProvider: new Map<UsageProviderKind, typeof total>([["codex", total]]) },
  ];
  await using screen = await render(
    <UsageProviderChart
      providers={["codex"]}
      days={[day]}
      daily={daily}
      hours={[]}
      hourly={[]}
      metric="tokens"
      referenceTime={undefined}
      resolution="day"
      timeZone="America/New_York"
      hour12={false}
    />,
  );
  const point = screen.container.querySelector("svg circle");
  expect(point?.getAttribute("cx")).toBe("480");
  expect(point?.getAttribute("cy")).toBe("8");
  const visibleDateLabels = [
    ...screen.container.querySelectorAll('div[aria-hidden="true"] span'),
  ].filter((span) => /^Nov 1$/i.test(span.textContent ?? ""));
  expect(visibleDateLabels).toHaveLength(1);
  await expect.element(screen.getByText("Daily processed tokens by provider")).toBeInTheDocument();
});

it("lets keyboard users move between usage periods without a pointer", async () => {
  const days = ["2026-11-01", "2026-11-02"];
  const daily: DailyTotals[] = days.map((day, index) => {
    const total = { costUsd: 0, totalTokens: index === 0 ? 1100 : 2700 };
    return {
      day,
      ...total,
      byProvider: new Map<UsageProviderKind, typeof total>([["codex", total]]),
    };
  });
  await using screen = await render(
    <UsageProviderChart
      providers={["codex"]}
      days={days}
      daily={daily}
      hours={[]}
      hourly={[]}
      metric="tokens"
      referenceTime={undefined}
      resolution="day"
      timeZone="America/New_York"
      hour12={false}
    />,
  );
  const plot = screen.getByRole("group", { name: "Daily processed tokens by provider" });
  (plot.element() as HTMLElement).focus();
  await expect.element(plot).toHaveFocus();
  await userEvent.keyboard("{Home}");
  const tooltip = screen.getByRole("tooltip");
  await expect.poll(() => tooltip.element().textContent).toContain("1.10K");
  await userEvent.keyboard("{ArrowRight}");
  await expect.poll(() => tooltip.element().textContent).toContain("2.70K");
  await userEvent.keyboard("{ArrowLeft}");
  await expect.poll(() => tooltip.element().textContent).toContain("1.10K");
  await userEvent.keyboard("{End}");
  await expect.poll(() => tooltip.element().textContent).toContain("2.70K");
  await userEvent.keyboard("{Escape}");
  await expect.element(tooltip).not.toBeInTheDocument();
  await expect.element(plot).toHaveFocus();
});

it("shows a total in the tooltip only when it adds information", async () => {
  const days = ["2026-11-01"];
  const view = (providers: UsageProviderKind[], reported = providers) => {
    const byProvider = new Map(
      reported.map((provider, index) => [
        provider,
        { costUsd: 0, totalTokens: 1100 * (index + 1) },
      ]),
    );
    const totalTokens = [...byProvider.values()].reduce((sum, row) => sum + row.totalTokens, 0);
    const daily: DailyTotals[] = [{ day: days[0]!, totalTokens, costUsd: 0, byProvider }];
    return (
      <UsageProviderChart
        providers={providers}
        days={days}
        daily={daily}
        hours={[]}
        hourly={[]}
        metric="tokens"
        referenceTime={undefined}
        resolution="day"
        timeZone="America/New_York"
        hour12={false}
      />
    );
  };
  await using screen = await render(view(["codex"]));
  const plot = screen.getByRole("group", { name: "Daily processed tokens by provider" });
  (plot.element() as HTMLElement).focus();
  await userEvent.keyboard("{Home}");
  const tooltip = screen.getByRole("tooltip");
  await expect.element(tooltip).toBeVisible();
  await expect.element(tooltip.getByText("Codex", { exact: true })).toBeVisible();
  await expect.element(tooltip.getByText("Total", { exact: true })).not.toBeInTheDocument();
  await screen.rerender(view(["codex", "claude"]));
  await expect.element(tooltip.getByText("Total", { exact: true })).toBeVisible();
  await expect.poll(() => tooltip.element().textContent).toContain("3.30K");
  await screen.rerender(view(["codex"], ["codex", "claude"]));
  await expect.element(tooltip.getByText("Total", { exact: true })).toBeVisible();
  await expect.poll(() => tooltip.element().textContent).toContain("3.30K");
});
