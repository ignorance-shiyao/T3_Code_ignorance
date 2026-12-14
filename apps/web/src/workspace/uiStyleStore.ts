import { useSyncExternalStore } from "react";
import { detectWebGL2Support } from "./liquid-glass-ui/webGL2Support";
import { resolveOpticalGlassEngineMode } from "./opticalGlassEngine";

export type UiStyle = "flat" | "liquid-glass";
export type ChatBubbleTheme = "default" | "imessage";

export interface UiStylePreferences {
  readonly uiStyle: UiStyle;
  readonly reducedTransparency: boolean;
  readonly reducedMotion: boolean;
  readonly chatBubbleTheme: ChatBubbleTheme;
}

const STORAGE_KEY = "t3code:ui-style:v1";
const CHANGE_EVENT = "t3-ui-style-change";
const REDUCED_TRANSPARENCY = "(prefers-reduced-transparency: reduce)";
const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

function getSystemTransparencyQuery(): MediaQueryList | undefined {
  return typeof window === "undefined" ? undefined : window.matchMedia?.(REDUCED_TRANSPARENCY);
}

function shouldReduceTransparency(prefs: UiStylePreferences): boolean {
  return prefs.reducedTransparency || getSystemTransparencyQuery()?.matches === true;
}

function getSystemMotionQuery(): MediaQueryList | undefined {
  return typeof window === "undefined" ? undefined : window.matchMedia?.(REDUCED_MOTION);
}

function shouldReduceMotion(prefs: UiStylePreferences): boolean {
  return prefs.reducedMotion || getSystemMotionQuery()?.matches === true;
}

const DEFAULT_PREFS: UiStylePreferences = {
  uiStyle: "flat",
  reducedTransparency: false,
  reducedMotion: false,
  chatBubbleTheme: "default",
};

function parsePreferences(raw: string | null): UiStylePreferences {
  if (!raw) return DEFAULT_PREFS;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return DEFAULT_PREFS;
    const record = parsed as Record<string, unknown>;
    const uiStyle: UiStyle = record.uiStyle === "liquid-glass" ? "liquid-glass" : "flat";
    const reducedTransparency = record.reducedTransparency === true;
    const reducedMotion = record.reducedMotion === true;
    const chatBubbleTheme: ChatBubbleTheme =
      record.chatBubbleTheme === "imessage" ? "imessage" : "default";
    return { uiStyle, reducedTransparency, reducedMotion, chatBubbleTheme };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function readUiStylePreferences(): UiStylePreferences {
  return getSnapshot();
}

export function applyUiStyleToDocument(prefs: UiStylePreferences): void {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  const reducedTransparency = shouldReduceTransparency(prefs);
  const reducedMotion = shouldReduceMotion(prefs);
  root.dataset.uiStyle = prefs.uiStyle;
  if (reducedTransparency) {
    root.dataset.reducedTransparency = "true";
  } else {
    delete root.dataset.reducedTransparency;
  }
  if (reducedMotion) {
    root.dataset.reducedMotion = "true";
  } else {
    delete root.dataset.reducedMotion;
  }
  if (prefs.chatBubbleTheme === "imessage") {
    root.dataset.chatBubbleTheme = "imessage";
  } else {
    delete root.dataset.chatBubbleTheme;
  }
  if (prefs.uiStyle === "liquid-glass" && !reducedTransparency && !reducedMotion) {
    if (detectWebGL2Support()) {
      root.dataset.opticalGlass = "webgl2";
    } else {
      const opticalMode = resolveOpticalGlassEngineMode(prefs.uiStyle, reducedTransparency);
      root.dataset.opticalGlass = opticalMode === "svg-optical" ? "svg" : "fallback";
    }
  } else {
    delete root.dataset.opticalGlass;
  }
}

export function updateUiStylePreferences(patch: Partial<UiStylePreferences>): UiStylePreferences {
  const next: UiStylePreferences = {
    ...readUiStylePreferences(),
    ...patch,
  };
  sessionPrefs = next;
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
      sessionPrefs = undefined;
    }
  } catch {
    // Keep the active document and React surfaces in sync when persistence is unavailable.
  }
  applyUiStyleToDocument(next);
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }
  return next;
}

let cachedRaw: string | null | undefined;
let cachedPrefs: UiStylePreferences = DEFAULT_PREFS;
let sessionPrefs: UiStylePreferences | undefined;

function getSnapshot(): UiStylePreferences {
  if (sessionPrefs) return sessionPrefs;
  let raw: string | null = null;
  try {
    if (typeof localStorage !== "undefined") raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return DEFAULT_PREFS;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedPrefs = parsePreferences(raw);
  }
  return cachedPrefs;
}

function subscribe(notify: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const onStorage = (event: StorageEvent) => {
    if (event.key === STORAGE_KEY || event.key === null) {
      applyUiStyleToDocument(getSnapshot());
      notify();
    }
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGE_EVENT, notify);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGE_EVENT, notify);
  };
}

// Optical surfaces share listeners for the two system media preferences. Changes affect the active
// renderer without writing the application's own switch back to localStorage.
const opticalSubscribers = new Set<() => void>();
let observedSystemTransparency: MediaQueryList | undefined;
let observedSystemMotion: MediaQueryList | undefined;

function onSystemOpticalPreferenceChange(): void {
  applyUiStyleToDocument(getSnapshot());
  for (const notify of opticalSubscribers) notify();
}

function subscribeToOpticalPreference(notify: () => void): () => void {
  if (opticalSubscribers.size === 0) {
    observedSystemTransparency = getSystemTransparencyQuery();
    observedSystemTransparency?.addEventListener("change", onSystemOpticalPreferenceChange);
    observedSystemMotion = getSystemMotionQuery();
    observedSystemMotion?.addEventListener("change", onSystemOpticalPreferenceChange);
  }
  opticalSubscribers.add(notify);
  const unsubscribe = subscribe(notify);
  return () => {
    unsubscribe();
    opticalSubscribers.delete(notify);
    if (opticalSubscribers.size === 0) {
      observedSystemTransparency?.removeEventListener("change", onSystemOpticalPreferenceChange);
      observedSystemTransparency = undefined;
      observedSystemMotion?.removeEventListener("change", onSystemOpticalPreferenceChange);
      observedSystemMotion = undefined;
    }
  };
}

export function useReducedTransparency(): boolean {
  return useSyncExternalStore(
    subscribeToOpticalPreference,
    () => shouldReduceTransparency(getSnapshot()),
    () => false,
  );
}

export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeToOpticalPreference,
    () => shouldReduceMotion(getSnapshot()),
    () => false,
  );
}

// Apply persisted style immediately on module load to avoid FOUC.
if (typeof document !== "undefined") {
  applyUiStyleToDocument(readUiStylePreferences());
}

export function useUiStyle(): {
  readonly uiStyle: UiStyle;
  readonly reducedTransparency: boolean;
  readonly reducedMotion: boolean;
  readonly chatBubbleTheme: ChatBubbleTheme;
  readonly setUiStyle: (style: UiStyle) => void;
  readonly setReducedTransparency: (reduced: boolean) => void;
  readonly setReducedMotion: (reduced: boolean) => void;
  readonly setChatBubbleTheme: (theme: ChatBubbleTheme) => void;
} {
  const prefs = useSyncExternalStore(subscribe, getSnapshot, () => DEFAULT_PREFS);
  return {
    uiStyle: prefs.uiStyle,
    reducedTransparency: prefs.reducedTransparency,
    reducedMotion: prefs.reducedMotion,
    chatBubbleTheme: prefs.chatBubbleTheme,
    setUiStyle: (uiStyle) => {
      updateUiStylePreferences({ uiStyle });
    },
    setReducedTransparency: (reducedTransparency) => {
      updateUiStylePreferences({ reducedTransparency });
    },
    setReducedMotion: (reducedMotion) => {
      updateUiStylePreferences({ reducedMotion });
    },
    setChatBubbleTheme: (chatBubbleTheme) => {
      updateUiStylePreferences({ chatBubbleTheme });
    },
  };
}
