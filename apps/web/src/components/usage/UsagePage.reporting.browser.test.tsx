import { RegistryContext } from "@effect/atom-react";
import { EnvironmentId, UsageDay, USAGE_CONTRACT_VERSION, type UsageSummary, type UsageSummaryInput } from "@t3tools/contracts";
import { useState } from "react";
import { afterEach, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { readUiStylePreferences, updateUiStylePreferences } from "../../workspace/uiStyleStore";
import { render } from "../../../test/render";
import { UsagePage } from "./UsagePage";
import { saveUsagePagePreferences } from "./usagePagePreferences";

type Phase = "ready" | "failed" | "recovered" | "partial" | "kept";
const fixture = vi.hoisted(() => ({
  phase: "ready" as Phase,
  observed: "ready" as Phase,
  firstDay: null as UsageDay | null,
  observedCost: 0,
  send: vi.fn<(input?: UsageSummaryInput) => void>(),
  advance: null as null | ((phase: Phase) => void),
  previousWindow: null as UsageSummaryInput | null,
}));

const failure = "This environment could not report usage.";
const partialLabel="Some environments could not report usage";
const primary = EnvironmentId.make("synthetic-pulse-01");
const secondary = EnvironmentId.make("synthetic-pulse-02");

function sampleSummary(input: UsageSummaryInput, charged: boolean): UsageSummary {
  return {
    contractVersion: USAGE_CONTRACT_VERSION,
    readAt: "2026-03-08T14:30:00Z",
    timeZone: input.timeZone,
    sinceDay: input.sinceDay,
    untilDay: input.untilDay,
    buckets: charged ? [{
      day: fixture.firstDay ?? input.sinceDay,
      provider: "claude",
      model: "synthetic-fixture",
      totals: {uncachedInputTokens:100,cachedInputTokens:0,cacheCreationTokens:0,outputTokens:10,reasoningTokens:0},
      costUsd: 2.5, cacheSavingsUsd: 0, costSource:"modelPriced",
      records:1, unpricedRecords:0, sessions:1,
    }] : [],
    sources: [{
      fingerprint:{hostId:"synthetic-pulse-source",provider:"claude",resolvedHomePath:"/synthetic/pulse",volumeId:"synthetic"},
      status:"ok",scannedFiles:charged?1:0,skippedFiles:0,malformedRecords:0,
      distinctSessions:charged?1:0,message:null,
    }],
    pricing: {status:"fresh",source:"litellm",fetchedAt:null,knownModels:1},
    scanDurationMs:1,
  };
}

vi.mock(import("../../state/usage"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    useUsage: (window, ids) => {
      const [phase, setPhase] = useState(fixture.phase);
      const main = window.sinceDay === "2026-02-12";
      if (main) {
        fixture.advance = setPhase;
        fixture.observed = phase;
      }
      const sampleWindow = phase === "kept" && main && fixture.previousWindow ? fixture.previousWindow : window;
      const offline = phase === "failed";
      const partial = phase === "partial";
      const pending = phase === "kept";
      const environments = [
        { environmentId:primary,label:"Synthetic workstation" },
        ...(partial ? [{environmentId:secondary,label:"Synthetic backup"}] : []),
      ].map((environment) => ({
        ...environment, pinned:false, accessRequests:[], isConnected:true,
        canReadDiagnostics:true, isPending:pending,
        error: offline || (partial && environment.environmentId===secondary) ? failure : null,
        summary: offline || pending || (partial && environment.environmentId===secondary)
          ? null : sampleSummary(window, phase==="recovered" || partial),
      }));
      const selectedEnvironments = ids == null ? environments : environments.filter((entry) => ids.has(entry.environmentId));
      const merged = actual.mergeAnsweredUsage(selectedEnvironments);
      if (main) fixture.observedCost = merged.costUsd;
      const retainedEnvironments = pending ? selectedEnvironments.map((entry) => ({...entry, summary:sampleSummary(sampleWindow,true)})) : selectedEnvironments;
      return {
        environments, selectedEnvironments, merged, isPending:pending, isPartial:false,
        shown: {window:sampleWindow, merged:pending ? actual.mergeAnsweredUsage(retainedEnvironments) : merged, environments:retainedEnvironments},
        refresh: async (nextInput) => { if (main) fixture.send(nextInput); },
      };
    },
  };
});
vi.mock(import("./UsageLimits"), () => ({ UsageLimitsSection: () => <p>Limits fixture</p> }));

afterEach(() => {
  fixture.phase = "ready";
  fixture.firstDay = null;
  fixture.send.mockReset();
  fixture.advance = null;
  fixture.previousWindow = null;
  vi.useRealTimers();
  document.documentElement.classList.remove("dark");
  localStorage.removeItem("t3code:usage-page-preferences:v1");
});

function mountUsage() {
  vi.setSystemTime(new Date(2026, 3, 1, 12));
  saveUsagePagePreferences({metric:"cost",windowMode:"custom",windowDays:30,customSinceDay:"2026-02-12",customUntilDay:"2026-03-08"});
  return render(<RegistryContext.Provider value={appAtomRegistry}><UsagePage /></RegistryContext.Provider>, {router:"/usage"});
}

it("does not report zero usage when the selected environments could not report after refresh", async () => {
  const previous = readUiStylePreferences();
  try {
    await page.viewport(390,844);
    document.documentElement.classList.add("dark");
    updateUiStylePreferences({uiStyle:"liquid-glass",reducedMotion:true,reducedTransparency:false});
    fixture.send.mockImplementationOnce(() => fixture.advance?.("failed"))
      .mockImplementationOnce(() => fixture.advance?.("recovered"));
    await using screen = await mountUsage();
    const refresh = screen.getByRole("button",{name:"Refresh usage",exact:true});
    const total = screen.getByText("Total cost",{exact:true}).first();
    const error = screen.getByText(failure,{exact:true});
    await expect.element(total).toBeVisible();
    await expect.element(screen.getByText("$0.00",{exact:true}).first()).toBeVisible();
    await refresh.click();
    expect(fixture.send).toHaveBeenCalledTimes(1);
    await expect.poll(() => fixture.observed).toBe("failed");
    await expect.element(refresh).toBeEnabled();
    expect(screen.container.innerText.includes(failure),
      "terminal reporting failure must be visible without opening the environments menu").toBe(true);
    await expect.element(error).toBeVisible();
    await expect.element(total).not.toBeInTheDocument();
    await expect.element(screen.getByRole("status").filter({hasText:failure})).toBeVisible();
    await expect.element(screen.getByRole("status").filter({hasText:partialLabel})).not.toBeInTheDocument();
    await refresh.click();
    expect(fixture.send.mock.calls).toEqual([
      [expect.objectContaining({sinceDay:"2026-02-12",untilDay:"2026-03-08"})],
      [expect.objectContaining({sinceDay:"2026-02-12",untilDay:"2026-03-08"})],
    ]);
    await expect.element(total).toBeVisible();
    await expect.element(screen.getByText("$2.50",{exact:true}).first()).toBeVisible();
    await expect.element(error).not.toBeInTheDocument();
  } finally {
    updateUiStylePreferences(previous);
  }
});

it("keeps genuine partial totals and the previously answered scope while reporting", async () => {
  await page.viewport(320,844);
  fixture.phase = "partial";
  await using partial = await mountUsage();
  await expect.element(partial.getByText("Total cost",{exact:true}).first()).toBeVisible();
  expect(fixture.observedCost).toBe(2.5);
  await expect.element(partial.getByText("$2.50",{exact:true}).first()).toBeVisible();
  await partial.unmount();
  fixture.phase = "kept";
  fixture.previousWindow = {sinceDay:UsageDay.make("2026-02-05"),untilDay:UsageDay.make("2026-02-08"),timeZone:"UTC",resolution:"day"};
  await using kept = await mountUsage();
  await expect.element(kept.getByText("Total cost",{exact:true}).first()).toBeVisible();
  await expect.element(kept.getByText("Feb 5 to Feb 8",{exact:true})).toBeVisible();
  await expect.element(kept.getByRole("status").filter({hasText:partialLabel})).not.toBeInTheDocument();
});


it.each([{width:320,skin:"liquid-glass"},{width:1390,skin:"flat"}] as const)(
  "exposes incomplete reporting next to the real partial total at $width px", async ({width,skin}) => {
    const previous=readUiStylePreferences();
    try {
      await page.viewport(width,844);
      document.documentElement.classList.toggle("dark",skin==="liquid-glass");
      updateUiStylePreferences({uiStyle:skin,reducedMotion:true,reducedTransparency:false});
      fixture.phase="partial";
      await using screen=await mountUsage();
      const refresh=screen.getByRole("button",{name:"Refresh usage",exact:true});
      const total=screen.getByText("Total cost",{exact:true}).first();
      const status=screen.getByRole("status").filter({hasText:partialLabel});
      const all=screen.getByRole("button",{name:/^All environments/});
      await expect.element(total).toBeVisible();
      await expect.element(screen.getByText("$2.50",{exact:true}).first()).toBeVisible();
      expect(all.element().getAttribute("aria-expanded")).toBe("false");
      expect(status.elements().length,"The partial total must have a visible reporting status without opening the environment menu").toBe(1);
      await expect.element(status).toBeVisible();
      const rect=status.element().getBoundingClientRect();
      expect(rect.left).toBeGreaterThanOrEqual(0);
      expect(rect.right).toBeLessThanOrEqual(width);

      await all.click();
      await page.getByRole("menuitemcheckbox",{name:/Synthetic backup/}).click();
      await expect.element(page.getByRole("menuitemcheckbox",{name:/Synthetic backup/})).not.toBeChecked();
      await userEvent.keyboard("{Escape}");
      await expect.element(status).not.toBeInTheDocument();
      await expect.element(screen.getByText("$2.50",{exact:true}).first()).toBeVisible();
      await screen.getByRole("button",{name:/^Synthetic workstation/}).click();
      await page.getByRole("menuitemcheckbox",{name:/All environments/}).click();
      await userEvent.keyboard("{Escape}");
      await expect.element(status).toBeVisible();

      fixture.send.mockImplementationOnce(()=>fixture.advance?.("ready"));
      await refresh.click();
      await expect.poll(()=>fixture.observed).toBe("ready");
      await expect.element(total).toBeVisible();
      await expect.element(screen.getByText("$0.00",{exact:true}).first()).toBeVisible();
      await expect.element(status).not.toBeInTheDocument();
      expect(fixture.send.mock.calls).toEqual([[expect.objectContaining({sinceDay:"2026-02-12",untilDay:"2026-03-08"})]]);
    } finally {
      updateUiStylePreferences(previous);
    }
  },
);

it.each([
  { firstDay: "2026-01-01", count: 105 },
  { firstDay: "2026-04-15", count: 1 },
  { firstDay: "2025-01-01", count: 470 },
])("shows all $count days from the first reported usage without collapsing cells", async ({ firstDay, count }) => {
  fixture.firstDay = UsageDay.make(firstDay);
  await page.viewport(1320, 900);
  vi.setSystemTime(new Date(2026, 3, 15, 12));
  fixture.phase = "recovered";
  saveUsagePagePreferences({ metric: "cost", windowMode: "all", windowDays: 30 });
  await using screen = await render(
    <RegistryContext.Provider value={appAtomRegistry}><UsagePage /></RegistryContext.Provider>,
    { router: "/usage" },
  );
  const chart = screen.getByText("Activity heatmap").element().closest("section")!;
  const cells = chart.querySelectorAll("button[aria-label]");
  expect(cells.length).toBe(count);
  expect(cells[0]!.getBoundingClientRect().width).toBeGreaterThanOrEqual(8);
  expect(cells[0]!.getBoundingClientRect().height).toBeLessThanOrEqual(18);
  if (count > 1) {
    expect(getComputedStyle(cells[0]!).backgroundColor).not.toBe(
      getComputedStyle(cells[1]!).backgroundColor,
    );
  }
  expect(chart.scrollWidth).toBeLessThanOrEqual(chart.clientWidth);
});
