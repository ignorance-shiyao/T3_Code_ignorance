import { useSyncExternalStore } from "react";

export type WorkspaceExtensionId =
  | "home"
  | "spaces"
  | "reviewCenter"
  | "projectPulse"
  | "liquidGlass"
  | "navRail";

export type WorkspaceExtensionFlags = Readonly<Record<WorkspaceExtensionId, boolean>>;

const STORAGE_KEY = "t3code:workspace-extensions:v1";
const CHANGE_EVENT = "t3-workspace-extensions-change";

export const DEFAULT_EXTENSION_FLAGS: WorkspaceExtensionFlags = {
  home: true,
  spaces: true,
  reviewCenter: true,
  projectPulse: true,
  liquidGlass: true,
  navRail: true,
};

const EXTENSION_IDS: readonly WorkspaceExtensionId[] = [
  "home",
  "spaces",
  "reviewCenter",
  "projectPulse",
  "liquidGlass",
  "navRail",
];

function parseFlags(raw: string | null): WorkspaceExtensionFlags {
  if (!raw) return DEFAULT_EXTENSION_FLAGS;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return DEFAULT_EXTENSION_FLAGS;
    }
    const record = parsed as Record<string, unknown>;
    const next: Record<WorkspaceExtensionId, boolean> = { ...DEFAULT_EXTENSION_FLAGS };
    for (const id of EXTENSION_IDS) {
      if (typeof record[id] === "boolean") {
        next[id] = record[id];
      }
    }
    return next;
  } catch {
    return DEFAULT_EXTENSION_FLAGS;
  }
}

let cachedRaw: string | null | undefined;
let cachedFlags: WorkspaceExtensionFlags = DEFAULT_EXTENSION_FLAGS;

export function readExtensionFlags(): WorkspaceExtensionFlags {
  if (typeof localStorage === "undefined") return DEFAULT_EXTENSION_FLAGS;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return DEFAULT_EXTENSION_FLAGS;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedFlags = parseFlags(raw);
  }
  return cachedFlags;
}

export function setExtensionEnabled(
  id: WorkspaceExtensionId,
  enabled: boolean,
): WorkspaceExtensionFlags {
  const next: WorkspaceExtensionFlags = {
    ...readExtensionFlags(),
    [id]: enabled,
  };
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore storage quota errors.
    }
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }
  return next;
}

export function resetExtensionFlags(): WorkspaceExtensionFlags {
  if (typeof localStorage !== "undefined") {
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage quota errors.
    }
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }
  return DEFAULT_EXTENSION_FLAGS;
}

function subscribe(notify: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) notify();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGE_EVENT, notify);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGE_EVENT, notify);
  };
}

export function useExtensionFlags(): WorkspaceExtensionFlags {
  return useSyncExternalStore(subscribe, readExtensionFlags, () => DEFAULT_EXTENSION_FLAGS);
}
