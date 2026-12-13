import {
  DEFAULT_EXTENSION_FLAGS,
  readExtensionFlags,
  type WorkspaceExtensionFlags,
} from "./extensionRegistry";
import { exportHarnessJson, importHarnessJson, parseHarnessState } from "./harnessStore";
import {
  readUiStylePreferences,
  type UiStylePreferences,
  updateUiStylePreferences,
} from "./uiStyleStore";

export interface WorkspaceConfigSnapshot {
  readonly schemaVersion: 1;
  readonly exportedAt: string;
  readonly uiStyle: UiStylePreferences;
  readonly extensions: WorkspaceExtensionFlags;
  readonly harness: ReturnType<typeof parseHarnessState>;
}

const EXT_STORAGE_KEY = "t3code:workspace-extensions:v1";

/**
 * Exports only non-sensitive workspace preferences (UI style, extension flags, Agent Harness).
 * Never includes credentials, tokens, threads, messages, or file paths.
 */
export function exportWorkspaceConfigJson(): string {
  const snapshot: WorkspaceConfigSnapshot = {
    schemaVersion: 1,
    exportedAt: new Date().toISOString(),
    uiStyle: readUiStylePreferences(),
    extensions: readExtensionFlags(),
    harness: parseHarnessState(exportHarnessJson()),
  };
  return JSON.stringify(snapshot, null, 2);
}

export function importWorkspaceConfigJson(raw: string): {
  readonly ok: boolean;
  readonly errorCode?: "invalid_json" | "invalid_schema";
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, errorCode: "invalid_json" };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, errorCode: "invalid_schema" };
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.schemaVersion !== 1) {
    return { ok: false, errorCode: "invalid_schema" };
  }

  if (obj.uiStyle && typeof obj.uiStyle === "object" && !Array.isArray(obj.uiStyle)) {
    const ui = obj.uiStyle as Record<string, unknown>;
    updateUiStylePreferences({
      uiStyle: ui.uiStyle === "liquid-glass" ? "liquid-glass" : "flat",
      reducedTransparency: ui.reducedTransparency === true,
      reducedMotion: ui.reducedMotion === true,
      chatBubbleTheme: ui.chatBubbleTheme === "imessage" ? "imessage" : "default",
    });
  }

  if (obj.extensions && typeof obj.extensions === "object" && !Array.isArray(obj.extensions)) {
    const ext = obj.extensions as Record<string, unknown>;
    const sanitized: Record<string, boolean> = { ...DEFAULT_EXTENSION_FLAGS };
    for (const key of Object.keys(DEFAULT_EXTENSION_FLAGS)) {
      if (typeof ext[key] === "boolean") {
        sanitized[key] = ext[key];
      }
    }
    if (typeof localStorage !== "undefined") {
      try {
        localStorage.setItem(EXT_STORAGE_KEY, JSON.stringify(sanitized));
        if (typeof window !== "undefined") {
          window.dispatchEvent(new Event("t3-workspace-extensions-change"));
        }
      } catch {
        // Ignore storage quota errors.
      }
    }
  }

  if (obj.harness && typeof obj.harness === "object") {
    importHarnessJson(JSON.stringify(obj.harness));
  }

  return { ok: true };
}
