import { createFileRoute } from "@tanstack/react-router";

import { AgentBoardPage } from "../components/agentBoard/AgentBoardPage";

export const Route = createFileRoute("/_chat/agent-board")({
  validateSearch: (raw: Record<string, unknown>): {
    readonly task?: string;
    readonly project?: string;
  } => {
    const task = typeof raw.task === "string" && raw.task.length > 0 && raw.task.length <= 160
      ? raw.task
      : undefined;
    const key = typeof raw.project === "string" ? raw.project : "";
    const separator = key.indexOf(":");
    const project = key.length <= 320 && separator > 0 && separator < key.length - 1
      ? key
      : undefined;
    return { ...(task ? { task } : {}), ...(project ? { project } : {}) };
  },
  component: AgentBoardRoute,
});

function AgentBoardRoute() {
  const { task, project } = Route.useSearch();
  return <AgentBoardPage key={JSON.stringify([task, project])} initialTaskId={task} initialProjectKey={project} />;
}
