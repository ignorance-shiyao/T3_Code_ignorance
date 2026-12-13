import { describe, expect, it } from "vite-plus/test";

import {
  exportHarnessJson,
  importHarnessJson,
  parseHarnessState,
  resolveEffectiveHarness,
  updateProjectHarness,
} from "./harnessStore";

describe("harnessStore", () => {
  it("resolves global -> project -> task precedence and strips unknown/secret fields on import", () => {
    const store = new Map<string, string>();
    Object.defineProperty(globalThis, "localStorage", {
      value: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => store.set(key, value),
        removeItem: (key: string) => store.delete(key),
      },
      configurable: true,
    });

    const imported = importHarnessJson(
      JSON.stringify({
        version: 1,
        global: {
          rulesMarkdown: "Always write tests",
          maxAttemptsPerTask: 5,
          apiKey: "should-be-stripped",
        },
        byProjectKey: {
          "env-1:proj-1": {
            preferredModelHint: "Replay (dev)",
            maxAttemptsPerTask: 8,
          },
        },
        byTaskId: {
          "task-1": {
            requireHumanReview: false,
          },
        },
      }),
    );
    expect(imported.ok).toBe(true);

    const exported = exportHarnessJson();
    expect(exported).not.toContain("should-be-stripped");

    const parsed = parseHarnessState(exported);
    const effective = resolveEffectiveHarness(parsed, {
      projectKey: "env-1:proj-1",
      taskId: "task-1",
    });

    expect(effective.rulesMarkdown).toBe("Always write tests");
    expect(effective.sources.rulesMarkdown).toBe("global");
    expect(effective.preferredModelHint).toBe("Replay (dev)");
    expect(effective.sources.preferredModelHint).toBe("project");
    expect(effective.maxAttemptsPerTask).toBe(8);
    expect(effective.sources.maxAttemptsPerTask).toBe("project");
    expect(effective.requireHumanReview).toBe(false);
    expect(effective.sources.requireHumanReview).toBe("task");

    updateProjectHarness("env-1:proj-1", { fallbackModelHint: "Claude Haiku" });
    const afterUpdate = parseHarnessState(store.get("t3code:agent-harness:v1") ?? null);
    expect(afterUpdate.byProjectKey["env-1:proj-1"]?.fallbackModelHint).toBe("Claude Haiku");
  });
});
