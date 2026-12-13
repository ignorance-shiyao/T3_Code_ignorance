import { describe, expect, it } from "vite-plus/test";

import { readExtensionFlags, setExtensionEnabled } from "./extensionRegistry";
import { readUiStylePreferences, updateUiStylePreferences } from "./uiStyleStore";
import { exportWorkspaceConfigJson, importWorkspaceConfigJson } from "./workspaceBackup";

describe("workspaceBackup", () => {
  it("exports and imports non-sensitive workspace preferences safely and rejects malformed schemas", () => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", {
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
        removeItem: (key: string) => store.delete(key),
      },
      configurable: true,
    });

    updateUiStylePreferences({ uiStyle: "liquid-glass", chatBubbleTheme: "imessage" });
    setExtensionEnabled("projectPulse", false);

    const exported = exportWorkspaceConfigJson();
    expect(exported).toContain('"schemaVersion": 1');

    // Reset storage and re-import.
    store.clear();
    expect(readUiStylePreferences().uiStyle).toBe("flat");

    const res = importWorkspaceConfigJson(exported);
    expect(res).toEqual({ ok: true });
    expect(readUiStylePreferences().uiStyle).toBe("liquid-glass");
    expect(readUiStylePreferences().chatBubbleTheme).toBe("imessage");
    expect(readExtensionFlags().projectPulse).toBe(false);

    expect(importWorkspaceConfigJson("{broken")).toEqual({
      ok: false,
      errorCode: "invalid_json",
    });
    expect(importWorkspaceConfigJson(JSON.stringify({ schemaVersion: 99 }))).toEqual({
      ok: false,
      errorCode: "invalid_schema",
    });
  });
});
