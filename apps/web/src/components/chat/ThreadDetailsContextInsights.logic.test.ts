import { describe, expect, it } from "vite-plus/test";

import {
  buildThreadContextInsights,
  formatDurationCompact,
} from "./ThreadDetailsContextInsights.logic";

describe("formatDurationCompact", () => {
  it("formats seconds, minutes, and hours cleanly", () => {
    expect(formatDurationCompact(0)).toBe("0s");
    expect(formatDurationCompact(3_600)).toBe("3.6s");
    expect(formatDurationCompact(45_000)).toBe("45s");
    expect(formatDurationCompact(795_000)).toBe("13m15s");
    expect(formatDurationCompact(3_660_000)).toBe("1h1m");
  });
});

describe("buildThreadContextInsights", () => {
  it("builds token, timing, current context, and empty trend cleanly without projection", () => {
    const model = buildThreadContextInsights(
      {
        usedTokens: 115_100,
        totalProcessedTokens: null,
        maxTokens: 131_100,
        remainingTokens: 16_000,
        usedPercentage: 87.8,
        remainingPercentage: 12.2,
        inputTokens: 110_000,
        cachedInputTokens: 105_215,
        outputTokens: 5_100,
        reasoningOutputTokens: 1_200,
        lastUsedTokens: null,
        lastInputTokens: null,
        lastCachedInputTokens: null,
        lastOutputTokens: null,
        lastReasoningOutputTokens: null,
        toolUses: null,
        durationMs: null,
        compactsAutomatically: true,
        autoCompactThreshold: null,
        cost: null,
        updatedAt: "2026-12-04T00:00:00.000Z",
      },
      null,
    );

    expect(model.currentUsedTokens).toBe(115_100);
    expect(model.currentMaxTokens).toBe(131_100);
    expect(model.currentUsedPercent).toBe(87.8);
    expect(model.cacheHitPercent).toBe(95.65);
    expect(model.hasVisibleContent).toBe(false);
    expect(model.currentSlices).toEqual([
      { key: "system", tokens: 115_100, sharePercent: 100, estimated: true },
    ]);
    expect(model.trendPoints).toEqual([]);
    expect(model.averageOutputTokensPerSecond).toBeNull();
  });

  it("excludes waiting from average output speed and over-window billing totals from the context trend", () => {
    const model = buildThreadContextInsights(
      {
        usedTokens: 120_000,
        totalProcessedTokens: null,
        maxTokens: 1_000_000,
        remainingTokens: 880_000,
        usedPercentage: 12,
        remainingPercentage: 88,
        inputTokens: 115_000,
        cachedInputTokens: 90_000,
        outputTokens: 5_000,
        reasoningOutputTokens: 1_000,
        lastUsedTokens: null,
        lastInputTokens: null,
        lastCachedInputTokens: null,
        lastOutputTokens: null,
        lastReasoningOutputTokens: null,
        toolUses: null,
        durationMs: null,
        compactsAutomatically: true,
        autoCompactThreshold: null,
        cost: null,
        updatedAt: "2026-12-04T00:00:00.000Z",
      },
      {
        providerTurns: [
          {
            id: "turn-1",
            ordinal: 1,
            startedAt: "2026-12-04T00:00:00.000Z",
            completedAt: "2026-12-04T00:00:10.000Z",
            tokenUsage: null,
            turnTokenUsage: {
              usageStatus: "complete",
              inputTokens: 39_000_000,
              cachedInputTokens: 35_000_000,
              outputTokens: 10_000,
            },
          } as never,
          {
            id: "turn-2",
            ordinal: 2,
            startedAt: "2026-12-04T00:01:00.000Z",
            completedAt: "2026-12-04T00:01:15.000Z",
            tokenUsage: { usedTokens: 120_000, maxTokens: 1_000_000 },
            turnTokenUsage: null,
          } as never,
        ],
        turnItems: [
          {
            id: "item-1",
            providerTurnId: "turn-1",
            type: "user_message",
            text: "hello world ".repeat(100),
            startedAt: "2026-12-04T00:00:00.000Z",
            completedAt: null,
            updatedAt: "2026-12-04T05:00:00.000Z",
          } as never,
          {
            id: "tool",
            providerTurnId: "turn-1",
            type: "command_execution",
            startedAt: "2026-12-04T00:00:01.000Z",
            completedAt: "2026-12-04T00:00:06.000Z",
          } as never,
          {
            id: "reasoning",
            providerTurnId: "turn-1",
            type: "reasoning",
            text: "Thinking.",
            startedAt: "2026-12-04T00:00:06.000Z",
            completedAt: "2026-12-04T00:00:07.000Z",
          } as never,
          {
            id: "reply",
            providerTurnId: "turn-1",
            type: "assistant_message",
            text: "Done.",
            startedAt: "2026-12-04T00:00:08.000Z",
            completedAt: "2026-12-04T00:00:10.000Z",
          } as never,
        ],
      },
    );

    expect(model.hasVisibleContent).toBe(true);
    expect(model.trendPoints.every((point) => point.usedTokens <= 1_000_000)).toBe(true);
    expect(model.totalActiveMs).toBe(25_000);
    expect(model.averageOutputTokensPerSecond).toBe(1_250);
  });

  it("counts file diffs and search results toward tool tokens", () => {
    const usage = {
      usedTokens: 50_000,
      totalProcessedTokens: null,
      maxTokens: 200_000,
      remainingTokens: 150_000,
      usedPercentage: 25,
      remainingPercentage: 75,
      inputTokens: null,
      cachedInputTokens: null,
      outputTokens: null,
      reasoningOutputTokens: null,
      lastUsedTokens: null,
      lastInputTokens: null,
      lastCachedInputTokens: null,
      lastOutputTokens: null,
      lastReasoningOutputTokens: null,
      toolUses: null,
      durationMs: null,
      compactsAutomatically: true,
      autoCompactThreshold: null,
      cost: null,
      updatedAt: "2026-12-04T00:00:00.000Z",
    };
    const base = {
      providerTurnId: "turn-1",
      startedAt: "2026-12-04T00:00:00.000Z",
      completedAt: null,
      updatedAt: "2026-12-04T00:00:00.000Z",
    };
    const model = buildThreadContextInsights(usage, {
      providerTurns: [
        {
          id: "turn-1",
          ordinal: 1,
          startedAt: "2026-12-04T00:00:00.000Z",
          completedAt: "2026-12-04T00:00:10.000Z",
          tokenUsage: null,
          turnTokenUsage: null,
        } as never,
      ],
      turnItems: [
        {
          ...base,
          id: "a",
          type: "file_change",
          fileName: "a.ts",
          diffStr: "x".repeat(4_000),
        } as never,
        {
          ...base,
          id: "b",
          type: "file_search",
          pattern: "foo",
          results: [{ path: "y".repeat(4_000) }],
        } as never,
      ],
    });

    const tools = model.currentSlices.find((slice) => slice.key === "tools")?.tokens ?? 0;
    expect(tools).toBeGreaterThan(1_500);
  });
});
