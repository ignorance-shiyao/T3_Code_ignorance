import type { ReactNode } from "react";
import type { ProviderDriverKind, ProviderInstanceId } from "@t3tools/contracts";
import * as Schema from "effect/Schema";

export const MODEL_PICKER_VIEW_KEY = "t3code:model-picker:view";
export const ModelPickerViewSchema = Schema.Literals(["grid", "list"]);

export type ModelPickerTab = ProviderInstanceId | "all" | "favorites";

const VENDOR_WORDS = new Set(["gpt", "claude", "gemini", "grok", "o"]);

// "GPT-6.2-Sol" -> { version: "6.2", family: "Sol" }; names without a number keep only a family.
export function modelTileParts(name: string): { version: string | null; family: string } {
  const version = name.match(/\d+(?:\.\d+)*/)?.[0] ?? null;
  const words = name.match(/\p{L}[\p{L}']*/gu) ?? [];
  const family = words.filter((word) => !VENDOR_WORDS.has(word.toLowerCase())).join(" ") || name;
  return { version, family };
}

export function modelTileTone(driver: ProviderDriverKind | undefined): string {
  switch (driver) {
    case "codex":
      return "text-success-foreground";
    case "claudeAgent":
      return "text-warning-foreground";
    default:
      return "text-primary";
  }
}

// Provider accent for a tile: tinted wash, ring and glow, all from one theme token.
export function modelTileAccent(driver: ProviderDriverKind | undefined): string {
  switch (driver) {
    case "codex":
      return "[--tile:var(--color-success)]";
    case "claudeAgent":
      return "[--tile:var(--color-warning)]";
    default:
      return "[--tile:var(--color-primary)]";
  }
}

export type ModelPickerTileRow = {
  keys: string[];
  index: number;
  heading?: { label: string; icon: ReactNode };
  section?: true;
};

export function modelPickerTileRows(
  keys: ReadonlyArray<string>,
  describe: (key: string) => { group: string; label: string; icon: ReactNode } | null,
): ModelPickerTileRow[] {
  const rows: ModelPickerTileRow[] = [];
  let previousGroup: string | undefined;
  for (const [index, key] of keys.entries()) {
    const model = describe(key);
    if (!model) {
      rows.push({ keys: [key], index, section: true });
      continue;
    }
    const startsGroup = previousGroup !== model.group;
    const previous = rows.at(-1);
    if (previous && !previous.section && previous.keys.length < 4 && !startsGroup) {
      previous.keys.push(key);
    } else {
      rows.push({
        keys: [key],
        index,
        ...(startsGroup && model.label
          ? { heading: { label: model.label, icon: model.icon } }
          : {}),
      });
    }
    previousGroup = model.group;
  }
  return rows;
}
