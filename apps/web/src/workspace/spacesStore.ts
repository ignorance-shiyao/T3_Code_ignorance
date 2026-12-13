import { useSyncExternalStore } from "react";

export interface SpaceDecisionNote {
  readonly id: string;
  readonly text: string;
  readonly source: "manual" | "handoff";
  readonly createdAt: string;
}

export interface SpaceRecord {
  readonly leadThreadId?: string;
  readonly decisions: readonly SpaceDecisionNote[];
  readonly updatedAt: string;
}

export type SpacesRecordMap = Readonly<Record<string, SpaceRecord>>;

const STORAGE_KEY = "t3code:spaces:v1";
const CHANGE_EVENT = "t3-spaces-change";
const EMPTY_MAP: SpacesRecordMap = {};

function parseRecordMap(raw: string | null): SpacesRecordMap {
  if (!raw) return EMPTY_MAP;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return EMPTY_MAP;
    const out: Record<string, SpaceRecord> = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== "object") continue;
      const obj = value as Record<string, unknown>;
      const rawDecisions = Array.isArray(obj.decisions) ? obj.decisions : [];
      const decisions: SpaceDecisionNote[] = rawDecisions
        .filter((entry): entry is Record<string, unknown> =>
          Boolean(entry && typeof entry === "object"),
        )
        .map((entry) => ({
          id: typeof entry.id === "string" ? entry.id : "",
          text: typeof entry.text === "string" ? entry.text : "",
          source: entry.source === "handoff" ? ("handoff" as const) : ("manual" as const),
          createdAt: typeof entry.createdAt === "string" ? entry.createdAt : "",
        }))
        .filter((entry) => entry.id.length > 0 && entry.text.length > 0);
      out[key] = {
        ...(typeof obj.leadThreadId === "string" && obj.leadThreadId.length > 0
          ? { leadThreadId: obj.leadThreadId }
          : {}),
        decisions,
        updatedAt: typeof obj.updatedAt === "string" ? obj.updatedAt : "",
      };
    }
    return out;
  } catch {
    return EMPTY_MAP;
  }
}

let cachedRaw: string | null | undefined;
let cachedMap: SpacesRecordMap = EMPTY_MAP;

function getSnapshot(): SpacesRecordMap {
  if (typeof localStorage === "undefined") return EMPTY_MAP;
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    return EMPTY_MAP;
  }
  if (raw !== cachedRaw) {
    cachedRaw = raw;
    cachedMap = parseRecordMap(raw);
  }
  return cachedMap;
}

function writeRecordMap(next: SpacesRecordMap): void {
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

export function setSpaceLeadThread(spaceKey: string, leadThreadId: string | undefined): void {
  const current = getSnapshot();
  const existing = current[spaceKey] ?? { decisions: [], updatedAt: "" };
  const nextRecord: SpaceRecord = {
    decisions: existing.decisions,
    updatedAt: new Date().toISOString(),
    ...(leadThreadId ? { leadThreadId } : {}),
  };
  writeRecordMap({ ...current, [spaceKey]: nextRecord });
}

export function addSpaceDecision(
  spaceKey: string,
  text: string,
  source: "manual" | "handoff" = "manual",
): void {
  const trimmed = text.trim();
  if (!trimmed) return;
  const current = getSnapshot();
  const existing = current[spaceKey] ?? { decisions: [], updatedAt: "" };
  const now = new Date().toISOString();
  const note: SpaceDecisionNote = {
    id: `dec-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    text: trimmed.slice(0, 400),
    source,
    createdAt: now,
  };
  const nextRecord: SpaceRecord = {
    ...(existing.leadThreadId ? { leadThreadId: existing.leadThreadId } : {}),
    decisions: [note, ...existing.decisions].slice(0, 50),
    updatedAt: now,
  };
  writeRecordMap({ ...current, [spaceKey]: nextRecord });
}

export function removeSpaceDecision(spaceKey: string, decisionId: string): void {
  const current = getSnapshot();
  const existing = current[spaceKey];
  if (!existing) return;
  const nextRecord: SpaceRecord = {
    ...(existing.leadThreadId ? { leadThreadId: existing.leadThreadId } : {}),
    decisions: existing.decisions.filter((entry) => entry.id !== decisionId),
    updatedAt: new Date().toISOString(),
  };
  writeRecordMap({ ...current, [spaceKey]: nextRecord });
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

export function useSpacesMetadata(): SpacesRecordMap {
  return useSyncExternalStore(subscribe, getSnapshot, () => EMPTY_MAP);
}
