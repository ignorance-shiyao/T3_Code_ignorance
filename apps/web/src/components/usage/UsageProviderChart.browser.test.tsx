import type { UsageProviderKind } from "@t3tools/contracts";
import type { DailyTotals } from "@t3tools/shared/usageMerge";
import { expect, it } from "vite-plus/test";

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
