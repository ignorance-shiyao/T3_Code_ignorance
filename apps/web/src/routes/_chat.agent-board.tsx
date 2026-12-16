import { createFileRoute, useLocation } from "@tanstack/react-router";

import { AgentBoardPage } from "../components/agentBoard/AgentBoardPage";

declare module "@tanstack/react-router" {
  interface HistoryState {
    agentBoardProjectFilter?: string;
  }
}

export const Route = createFileRoute("/_chat/agent-board")({
  validateSearch: (
    raw: Record<string, unknown>,
  ): {
    readonly task?: string;
    readonly project?: string;
  } => {
    const task =
      typeof raw.task === "string" && raw.task.length > 0 && raw.task.length <= 160
        ? raw.task
        : undefined;
    const key = typeof raw.project === "string" ? raw.project : "";
    const separator = key.indexOf(":");
    const project =
      key.length <= 320 && separator > 0 && separator < key.length - 1 ? key : undefined;
    return { ...(task ? { task } : {}), ...(project ? { project } : {}) };
  },
  component: AgentBoardRoute,
});

function AgentBoardRoute() {
  const { task, project } = Route.useSearch();
  const filterOverride = useLocation({
    select: (location) => location.state.agentBoardProjectFilter,
  });
  const navigate = Route.useNavigate();
  return (
    <AgentBoardPage
      key={JSON.stringify([task, project])}
      initialTaskId={task}
      initialProjectKey={project}
      initialProjectFilterOverride={filterOverride}
      onProjectFilterChange={(next) => {
        if (next === filterOverride) return;
        // Restoring this entry must not add a navigation step, change its URL, or scroll it.
        void navigate({
          to: "/agent-board",
          search: true,
          hash: true,
          replace: true,
          resetScroll: false,
          hashScrollIntoView: false,
          state: (previous) => ({ ...previous, agentBoardProjectFilter: next }),
        });
      }}
    />
  );
}
