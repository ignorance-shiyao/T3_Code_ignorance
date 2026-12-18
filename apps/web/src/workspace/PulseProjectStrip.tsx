import { useAtomValue } from "@effect/atom-react";
import { Link } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { ActivityIcon, ArrowUpRightIcon } from "lucide-react";

import { useProjects } from "../state/entities";
import { environmentSummaries } from "../state/presentation";
import { environmentThreadShells } from "../state/threads";
import { useBoardTasksSnapshot } from "./decisionQueue";
import { useExtensionFlags } from "./extensionRegistry";
import { projectEnvironmentLabels } from "./projectEnvironmentLabel";
import { aggregatePulseByProject } from "./pulseAdapters";

export function PulseProjectStrip() {
  const gt = useGT();
  const extensionFlags = useExtensionFlags();
  const projects = useProjects();
  const environmentIdentities = useAtomValue(environmentSummaries.identitiesAtom);
  const live = useAtomValue(environmentThreadShells.threadShellsAtom);
  const quiet = useAtomValue(environmentThreadShells.quietThreadShellsAtom);
  const boardTasks = useBoardTasksSnapshot();

  if (!extensionFlags.projectPulse) return null;

  const envLabel = projectEnvironmentLabels(projects, environmentIdentities);
  const projectByKey = new Map<string, (typeof projects)[number]>(
    projects.map((p) => [`${p.environmentId}:${p.id}`, p] as const),
  );
  const rows = aggregatePulseByProject({
    threads: [...quiet, ...live],
    boardTasks,
    projectTitleOf: (envId, projId) => projectByKey.get(`${envId}:${projId}`)?.title ?? "",
  }).slice(0, 6);

  if (rows.length === 0) return null;

  return (
    <section
      data-pulse-project-strip=""
      className="mt-6 rounded-xl border border-border/75 bg-card/70 p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <ActivityIcon className="size-4 text-primary" />
          <h2 className="text-sm font-semibold text-foreground">{gt`Project Pulse`}</h2>
          <span className="rounded-full bg-muted px-2 py-0.5 text-3xs font-medium text-muted-foreground">
            {gt`Actual live state`}
          </span>
        </div>
        <Link to="/spaces" className="text-xs text-primary hover:underline">
          {gt`Open spaces`}
        </Link>
      </div>

      <div className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
        {rows.map((row) => {
          const project = projectByKey.get(row.projectKey);
          const disambiguator = project ? envLabel(project) : undefined;
          return (
            <div
              key={row.projectKey}
              className="flex flex-col justify-between rounded-lg border border-border/60 bg-background/70 px-3 py-2 text-xs transition-colors hover:border-border"
            >
              <div className="flex items-start justify-between gap-2">
                <Link
                  to="/spaces"
                  state={{ spacesEntryContext: { projectKey: row.projectKey, linkedSearch: "" } }}
                  className="min-w-0 flex-1 hover:underline"
                >
                  <div className="truncate font-medium text-foreground">{row.projectTitle}</div>
                  {disambiguator ? (
                    <div className="truncate text-3xs text-muted-foreground">{disambiguator}</div>
                  ) : null}
                </Link>
                {row.openBoardTasks > 0 ? (
                  <Link
                    to="/agent-board"
                    search={{ project: row.projectKey }}
                    aria-label={gt`Open board for ${row.projectTitle}`}
                    className="inline-flex shrink-0 items-center gap-0.5 text-3xs font-medium text-primary hover:underline"
                  >
                    <span>{gt`Board`}</span>
                    <ArrowUpRightIcon aria-hidden="true" className="size-3" />
                  </Link>
                ) : null}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-2 text-2xs text-muted-foreground tabular-nums">
                <span>{gt`${row.activeThreads} threads`}</span>
                {row.runningThreads > 0 ? (
                  <span className="text-primary">{gt`${row.runningThreads} running`}</span>
                ) : null}
                {row.needsYouThreads > 0 ? (
                  <span className="text-warning">{gt`${row.needsYouThreads} needs you`}</span>
                ) : null}
                {row.openBoardTasks > 0 ? (
                  <span>{gt`${row.openBoardTasks} board tasks`}</span>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
