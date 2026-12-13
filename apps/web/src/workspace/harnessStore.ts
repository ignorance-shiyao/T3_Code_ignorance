import { useSyncExternalStore } from "react";

export type HarnessScope = "global" | "project" | "task";

export interface HarnessProfile {
  readonly rulesMarkdown?: string;
  readonly acceptanceChecklist?: readonly string[];
  readonly preferredModelHint?: string;
  readonly fallbackModelHint?: string;
  readonly maxAttemptsPerTask?: number;
  readonly requireHumanReview?: boolean;
}

export interface EffectiveHarness {
  readonly rulesMarkdown: string;
  readonly acceptanceChecklist: readonly string[];
  readonly preferredModelHint: string;
  readonly fallbackModelHint: string;
  readonly maxAttemptsPerTask: number;
  readonly requireHumanReview: boolean;
  readonly sources: {
    readonly rulesMarkdown: HarnessScope;
    readonly acceptanceChecklist: HarnessScope;
    readonly preferredModelHint: HarnessScope;
    readonly fallbackModelHint: HarnessScope;
    readonly maxAttemptsPerTask: HarnessScope;
    readonly requireHumanReview: HarnessScope;
  };
}

export interface HarnessStoreState {
  readonly version: 1;
  readonly global: HarnessProfile;
  readonly byProjectKey: Readonly<Record<string, HarnessProfile>>;
  readonly byTaskId: Readonly<Record<string, HarnessProfile>>;
}

const STORAGE_KEY = "t3code:agent-harness:v1";
const CHANGE_EVENT = "t3-agent-harness-change";

const DEFAULT_GLOBAL_HARNESS: Required<HarnessProfile> = {
  rulesMarkdown: "",
  acceptanceChecklist: [
    "Run relevant unit/integration tests and record actual outputs",
    "Verify lint, typecheck, and build without regressions",
  ],
  preferredModelHint: "",
  fallbackModelHint: "",
  maxAttemptsPerTask: 6,
  requireHumanReview: true,
};

const EMPTY_STATE: HarnessStoreState = {
  version: 1,
  global: {},
  byProjectKey: {},
  byTaskId: {},
};

function sanitizeProfile(raw: unknown): HarnessProfile {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const obj = raw as Record<string, unknown>;
  const out: {
    rulesMarkdown?: string;
    acceptanceChecklist?: readonly string[];
    preferredModelHint?: string;
    fallbackModelHint?: string;
    maxAttemptsPerTask?: number;
    requireHumanReview?: boolean;
  } = {};
  if (typeof obj.rulesMarkdown === "string") {
    out.rulesMarkdown = obj.rulesMarkdown.slice(0, 4000);
  }
  if (Array.isArray(obj.acceptanceChecklist)) {
    out.acceptanceChecklist = obj.acceptanceChecklist
      .filter((entry): entry is string => typeof entry === "string" && entry.trim().length > 0)
      .map((entry) => entry.trim().slice(0, 240))
      .slice(0, 20);
  }
  if (typeof obj.preferredModelHint === "string") {
    out.preferredModelHint = obj.preferredModelHint.trim().slice(0, 120);
  }
  if (typeof obj.fallbackModelHint === "string") {
    out.fallbackModelHint = obj.fallbackModelHint.trim().slice(0, 120);
  }
  if (
    typeof obj.maxAttemptsPerTask === "number" &&
    Number.isInteger(obj.maxAttemptsPerTask) &&
    obj.maxAttemptsPerTask >= 1 &&
    obj.maxAttemptsPerTask <= 20
  ) {
    out.maxAttemptsPerTask = obj.maxAttemptsPerTask;
  }
  if (typeof obj.requireHumanReview === "boolean") {
    out.requireHumanReview = obj.requireHumanReview;
  }
  return out;
}

function sanitizeRecordMap(raw: unknown): Readonly<Record<string, HarnessProfile>> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, HarnessProfile> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (k.trim().length > 0) {
      out[k] = sanitizeProfile(v);
    }
  }
  return out;
}

export function parseHarnessState(raw: string | null): HarnessStoreState {
  if (!raw) return EMPTY_STATE;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return EMPTY_STATE;
    const obj = parsed as Record<string, unknown>;
    return {
      version: 1,
      global: sanitizeProfile(obj.global),
      byProjectKey: sanitizeRecordMap(obj.byProjectKey),
      byTaskId: sanitizeRecordMap(obj.byTaskId),
    };
  } catch {
    return EMPTY_STATE;
  }
}

export function resolveEffectiveHarness(
  state: HarnessStoreState,
  options?: { readonly projectKey?: string | null; readonly taskId?: string | null },
): EffectiveHarness {
  const project = options?.projectKey ? state.byProjectKey[options.projectKey] : undefined;
  const task = options?.taskId ? state.byTaskId[options.taskId] : undefined;

  const pick = <K extends keyof HarnessProfile>(
    key: K,
    fallback: NonNullable<HarnessProfile[K]>,
  ): { readonly value: NonNullable<HarnessProfile[K]>; readonly source: HarnessScope } => {
    if (task?.[key] !== undefined) {
      return { value: task[key] as NonNullable<HarnessProfile[K]>, source: "task" };
    }
    if (project?.[key] !== undefined) {
      return { value: project[key] as NonNullable<HarnessProfile[K]>, source: "project" };
    }
    if (state.global[key] !== undefined) {
      return { value: state.global[key] as NonNullable<HarnessProfile[K]>, source: "global" };
    }
    return { value: fallback, source: "global" };
  };

  const rules = pick("rulesMarkdown", DEFAULT_GLOBAL_HARNESS.rulesMarkdown);
  const checklist = pick("acceptanceChecklist", DEFAULT_GLOBAL_HARNESS.acceptanceChecklist);
  const preferred = pick("preferredModelHint", DEFAULT_GLOBAL_HARNESS.preferredModelHint);
  const fallback = pick("fallbackModelHint", DEFAULT_GLOBAL_HARNESS.fallbackModelHint);
  const maxAttempts = pick("maxAttemptsPerTask", DEFAULT_GLOBAL_HARNESS.maxAttemptsPerTask);
  const review = pick("requireHumanReview", DEFAULT_GLOBAL_HARNESS.requireHumanReview);

  return {
    rulesMarkdown: rules.value,
    acceptanceChecklist: checklist.value,
    preferredModelHint: preferred.value,
    fallbackModelHint: fallback.value,
    maxAttemptsPerTask: maxAttempts.value,
    requireHumanReview: review.value,
    sources: {
      rulesMarkdown: rules.source,
      acceptanceChecklist: checklist.source,
      preferredModelHint: preferred.source,
      fallbackModelHint: fallback.source,
      maxAttemptsPerTask: maxAttempts.source,
      requireHumanReview: review.source,
    },
  };
}

let cachedRaw: string | null | undefined;
let cachedState: HarnessStoreState = EMPTY_STATE;

function getSnapshot(): HarnessStoreState {
  if (typeof localStorage === "undefined") return EMPTY_STATE;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return EMPTY_STATE;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedState = parseHarnessState(raw);
  }
  return cachedState;
}

function writeState(next: HarnessStoreState): void {
  if (typeof localStorage === "undefined") return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors.
  }
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }
}

export function updateProjectHarness(projectKey: string, patch: HarnessProfile): void {
  const current = getSnapshot();
  const nextProfile = sanitizeProfile({
    ...current.byProjectKey[projectKey],
    ...patch,
  });
  writeState({
    ...current,
    byProjectKey: {
      ...current.byProjectKey,
      [projectKey]: nextProfile,
    },
  });
}

export function exportHarnessJson(): string {
  return JSON.stringify(getSnapshot(), null, 2);
}

export function importHarnessJson(raw: string): { readonly ok: boolean; readonly error?: string } {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { ok: false, error: "invalid_root" };
    }
    const sanitized = parseHarnessState(raw);
    writeState(sanitized);
    return { ok: true };
  } catch {
    return { ok: false, error: "invalid_json" };
  }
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

export function useHarnessStore(): HarnessStoreState {
  return useSyncExternalStore(subscribe, getSnapshot, () => EMPTY_STATE);
}
