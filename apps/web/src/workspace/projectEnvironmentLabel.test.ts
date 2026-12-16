import { EnvironmentId } from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";
import { projectEnvironmentLabels } from "./projectEnvironmentLabel";

const local = EnvironmentId.make("opaque-local");
const remote = EnvironmentId.make("opaque-remote");
const left = { environmentId: local, title: "Shared Project" };
const right = { environmentId: remote, title: " shared PROJECT " };
const unique = { environmentId: local, title: "Unrelated title" };

describe("public project environment labels", () => {
  it("disambiguates existing public names only when project titles collide across scopes", () => {
    const label = projectEnvironmentLabels(
      [left, right, unique],
      [
        { environmentId: local, label: " Local Desk " },
        { environmentId: remote, label: "Remote Workstation" },
      ],
    );
    expect(label(left)).toBe("Local Desk");
    expect(label(right)).toBe("Remote Workstation");
    expect(label(unique)).toBe("");
  });

  it.each([
    "opaque-remote",
    "/synthetic/private",
    "C:\\synthetic\\private",
    "https://synthetic.invalid",
    "",
  ])("never publishes a raw, absent or private-looking fallback name (%s)", (label) => {
    const resolved = projectEnvironmentLabels([left, right], [{ environmentId: remote, label }]);
    expect(resolved(left)).toBe("");
    expect(resolved(right)).toBe("");
  });

  it("does not repeat identical display names as a false distinction", () => {
    const resolved = projectEnvironmentLabels(
      [left, right],
      [
        { environmentId: local, label: "Workstation" },
        { environmentId: remote, label: "workstation" },
      ],
    );
    expect(resolved(left)).toBe("");
    expect(resolved(right)).toBe("");
  });
});
