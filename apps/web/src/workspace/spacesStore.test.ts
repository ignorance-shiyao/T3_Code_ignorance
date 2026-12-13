import { describe, expect, it } from "vite-plus/test";

import { addSpaceDecision, removeSpaceDecision, setSpaceLeadThread } from "./spacesStore";

describe("spacesStore", () => {
  it("preserves decisions when switching lead thread", () => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", {
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
        removeItem: (key: string) => store.delete(key),
      },
      configurable: true,
    });

    const spaceKey = "env-1:proj-1";
    setSpaceLeadThread(spaceKey, "thread-a");
    addSpaceDecision(spaceKey, "Use Replay provider for E2E verification");

    // Switch lead agent to a new thread — decisions must survive.
    setSpaceLeadThread(spaceKey, "thread-b");
    const raw = JSON.parse(store.get("t3code:spaces:v1") ?? "{}") as Record<
      string,
      { leadThreadId?: string; decisions: Array<{ id: string; text: string }> }
    >;

    expect(raw[spaceKey]?.leadThreadId).toBe("thread-b");
    expect(raw[spaceKey]?.decisions).toHaveLength(1);
    expect(raw[spaceKey]?.decisions[0]?.text).toBe("Use Replay provider for E2E verification");

    const decisionId = raw[spaceKey]!.decisions[0]!.id;
    removeSpaceDecision(spaceKey, decisionId);
    const afterRemove = JSON.parse(store.get("t3code:spaces:v1") ?? "{}") as Record<
      string,
      { leadThreadId?: string; decisions: Array<{ id: string; text: string }> }
    >;
    expect(afterRemove[spaceKey]?.decisions).toHaveLength(0);
    expect(afterRemove[spaceKey]?.leadThreadId).toBe("thread-b");
  });
});
