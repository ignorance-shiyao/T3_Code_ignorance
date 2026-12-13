import { describe, expect, it } from "vite-plus/test";

import {
  applyUiStyleToDocument,
  readUiStylePreferences,
  updateUiStylePreferences,
} from "./uiStyleStore";

describe("uiStyleStore", () => {
  it("defaults to flat and persists liquid-glass, accessibility, and bubble theme safely", () => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", {
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
        removeItem: (key: string) => store.delete(key),
      },
      configurable: true,
    });

    expect(readUiStylePreferences()).toEqual({
      uiStyle: "flat",
      reducedTransparency: false,
      reducedMotion: false,
      chatBubbleTheme: "default",
    });

    const next = updateUiStylePreferences({
      uiStyle: "liquid-glass",
      reducedTransparency: true,
      reducedMotion: true,
      chatBubbleTheme: "imessage",
    });
    expect(next).toEqual({
      uiStyle: "liquid-glass",
      reducedTransparency: true,
      reducedMotion: true,
      chatBubbleTheme: "imessage",
    });
    expect(readUiStylePreferences()).toEqual(next);

    // Malformed payloads fall back cleanly to flat.
    store.set("t3code:ui-style:v1", "{bad-json");
    expect(readUiStylePreferences().uiStyle).toBe("flat");

    // Calling applyUiStyleToDocument in node without document is a safe no-op.
    applyUiStyleToDocument(next);
  });
});
