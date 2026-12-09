import { describe, expect, it } from "vite-plus/test";

import { buildContextUsageBreakdown } from "./ThreadDetailsContext.logic";

describe("buildContextUsageBreakdown", () => {
  it("returns empty rows when only totals are reported (or after compaction)", () => {
    expect(
      buildContextUsageBreakdown({
        inputTokens: null,
        cachedInputTokens: null,
        outputTokens: null,
        reasoningOutputTokens: null,
      }),
    ).toEqual({
      rows: [],
      cacheHitPercent: null,
      cachedInputTokens: null,
      uncachedInputTokens: null,
    });
  });

  it("splits input into cached vs uncached with exact cache hit rate and nests reasoning under output", () => {
    expect(
      buildContextUsageBreakdown({
        inputTokens: 120_000,
        cachedInputTokens: 96_000,
        outputTokens: 4_000,
        reasoningOutputTokens: 1_000,
      }),
    ).toEqual({
      cacheHitPercent: 80,
      cachedInputTokens: 96_000,
      uncachedInputTokens: 24_000,
      rows: [
        { kind: "cachedInput", tokens: 96_000, sharePercent: 80, indented: false },
        { kind: "uncachedInput", tokens: 24_000, sharePercent: 20, indented: false },
        { kind: "output", tokens: 4_000, sharePercent: null, indented: false },
        { kind: "reasoningOutput", tokens: 1_000, sharePercent: 25, indented: true },
      ],
    });
  });

  it("keeps plain input and output when cached and reasoning sub-counters are zero", () => {
    expect(
      buildContextUsageBreakdown({
        inputTokens: 80_000,
        cachedInputTokens: 0,
        outputTokens: 1_500,
        reasoningOutputTokens: 0,
      }),
    ).toEqual({
      cacheHitPercent: null,
      cachedInputTokens: null,
      uncachedInputTokens: null,
      rows: [
        { kind: "input", tokens: 80_000, sharePercent: null, indented: false },
        { kind: "output", tokens: 1_500, sharePercent: null, indented: false },
      ],
    });
  });

  it("never invents missing input when only output is reported", () => {
    expect(
      buildContextUsageBreakdown({
        inputTokens: null,
        cachedInputTokens: null,
        outputTokens: 2_000,
        reasoningOutputTokens: null,
      }),
    ).toEqual({
      cacheHitPercent: null,
      cachedInputTokens: null,
      uncachedInputTokens: null,
      rows: [{ kind: "output", tokens: 2_000, sharePercent: null, indented: false }],
    });
  });

  it("clamps subset counters to their parent when a provider reports an inconsistent subset", () => {
    expect(
      buildContextUsageBreakdown({
        inputTokens: 10_000,
        cachedInputTokens: 12_000,
        outputTokens: 500,
        reasoningOutputTokens: 900,
      }),
    ).toEqual({
      cacheHitPercent: 100,
      cachedInputTokens: 10_000,
      uncachedInputTokens: 0,
      rows: [
        { kind: "cachedInput", tokens: 10_000, sharePercent: 100, indented: false },
        { kind: "output", tokens: 500, sharePercent: null, indented: false },
        { kind: "reasoningOutput", tokens: 500, sharePercent: 100, indented: true },
      ],
    });
  });
});
