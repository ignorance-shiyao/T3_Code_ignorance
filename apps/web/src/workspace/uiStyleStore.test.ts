import { describe, expect, it, vi } from "vite-plus/test";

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

it("retains the current style and accessibility settings after a storage write is denied", () => {
  const previous = readUiStylePreferences();
  const values = new Map([
    ["t3code:ui-style:v1", JSON.stringify({ ...previous, uiStyle: "flat" })],
  ]);
  let denyWrite = true;
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      if (denyWrite) throw new DOMException("Storage is full", "QuotaExceededError");
      values.set(key, value);
    },
  });
  try {
    updateUiStylePreferences({ uiStyle: "liquid-glass" });
    expect(readUiStylePreferences().uiStyle).toBe("liquid-glass");

    updateUiStylePreferences({ reducedMotion: true, chatBubbleTheme: "imessage" });
    expect(readUiStylePreferences()).toMatchObject({
      uiStyle: "liquid-glass",
      reducedMotion: true,
      chatBubbleTheme: "imessage",
    });

    denyWrite = false;
    updateUiStylePreferences({ uiStyle: "flat", reducedTransparency: true });
    expect(readUiStylePreferences()).toMatchObject({
      uiStyle: "flat",
      reducedTransparency: true,
      reducedMotion: true,
      chatBubbleTheme: "imessage",
    });
    expect([...values.values()]).toEqual([JSON.stringify(readUiStylePreferences())]);
  } finally {
    denyWrite = false;
    updateUiStylePreferences(previous);
    vi.unstubAllGlobals();
  }
});

it("keeps appearance usable when accessing localStorage itself throws", () => {
  const previous = readUiStylePreferences();
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    configurable: true,
    get() {
      throw new DOMException("Storage access denied", "SecurityError");
    },
  });
  try {
    updateUiStylePreferences({ uiStyle: "liquid-glass", reducedTransparency: true });
    expect(readUiStylePreferences()).toMatchObject({
      uiStyle: "liquid-glass",
      reducedTransparency: true,
    });
  } finally {
    if (descriptor) {
      Object.defineProperty(globalThis, "localStorage", descriptor);
    } else {
      Reflect.deleteProperty(globalThis, "localStorage");
    }
    updateUiStylePreferences(previous);
  }
});

it("skips the WebGL2 probe when the system requests reduced transparency", () => {
  const dataset: Record<string, string> = {};
  const matches = { matches: true };
  const createElement = vi.fn(() => ({ getContext: () => null }));
  vi.stubGlobal("document", { documentElement: { dataset }, createElement });
  vi.stubGlobal("window", { matchMedia: () => matches });
  try {
    const prefs = {
      ...readUiStylePreferences(),
      uiStyle: "liquid-glass" as const,
      reducedTransparency: false,
    };
    applyUiStyleToDocument(prefs);
    expect(dataset.reducedTransparency).toBe("true");
    expect(dataset.opticalGlass).toBeUndefined();
    expect(createElement).not.toHaveBeenCalled();

    matches.matches = false;
    applyUiStyleToDocument(prefs);
    expect(dataset.reducedTransparency).toBeUndefined();
    expect(dataset.opticalGlass).toBe("fallback");
  } finally {
    vi.unstubAllGlobals();
  }
});
