import { describe, expect, it } from "vite-plus/test";

import {
  DEFAULT_EXTENSION_FLAGS,
  readExtensionFlags,
  resetExtensionFlags,
  setExtensionEnabled,
} from "./extensionRegistry";

describe("extensionRegistry", () => {
  it("toggles workspace extensions independently without touching business data", () => {
    const store = new Map<string, string>();
    store.set(
      "t3code:spaces:v1",
      JSON.stringify({ "env:p": { decisions: [{ id: "1", text: "keep" }] } }),
    );
    Object.defineProperty(globalThis, "localStorage", {
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
        removeItem: (key: string) => store.delete(key),
      },
      configurable: true,
    });

    expect(readExtensionFlags()).toEqual(DEFAULT_EXTENSION_FLAGS);

    const afterDisable = setExtensionEnabled("spaces", false);
    expect(afterDisable.spaces).toBe(false);
    expect(afterDisable.home).toBe(true);
    // Business data remains intact when extension is disabled.
    expect(store.get("t3code:spaces:v1")).toContain("keep");

    expect(resetExtensionFlags()).toEqual(DEFAULT_EXTENSION_FLAGS);
  });
});
