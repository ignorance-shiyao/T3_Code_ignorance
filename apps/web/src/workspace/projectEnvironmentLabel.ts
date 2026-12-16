import type { EnvironmentId } from "@t3tools/contracts";

interface ProjectIdentity {
  readonly title: string;
  readonly environmentId: EnvironmentId;
}

interface EnvironmentIdentity {
  readonly environmentId: EnvironmentId;
  readonly label: string;
}

export function projectEnvironmentLabels(
  projects: readonly ProjectIdentity[],
  environmentIdentities: readonly EnvironmentIdentity[],
): (project: ProjectIdentity) => string {
  // Labels distinguish only same-named spaces across connections. Never use a raw
  // identity, URL or filesystem path as substitute display text.
  const environmentLabels = new Map(
    environmentIdentities.flatMap(({ environmentId, label }) => {
      const name = label.trim();
      const opaque =
        !name ||
        name.toLowerCase() === environmentId.toLowerCase() ||
        name.includes("://") ||
        /^(?:[~/\\]|[a-z]:[\\/])/i.test(name);
      return opaque ? [] : [[environmentId, name] as const];
    }),
  );
  const scopesByTitle = new Map<string, Set<EnvironmentId>>();
  for (const project of projects) {
    const name = project.title.trim().toLowerCase();
    const scopes = scopesByTitle.get(name) ?? new Set<EnvironmentId>();
    scopes.add(project.environmentId);
    scopesByTitle.set(name, scopes);
  }
  return (project: ProjectIdentity): string => {
    const scopes = scopesByTitle.get(project.title.trim().toLowerCase());
    const label = environmentLabels.get(project.environmentId);
    if (!scopes || scopes.size < 2 || !label) return "";
    return [...scopes].some(
      (scope) =>
        scope !== project.environmentId &&
        environmentLabels.get(scope)?.toLowerCase() === label.toLowerCase(),
    )
      ? ""
      : label;
  };
}
