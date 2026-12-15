import { createFileRoute } from "@tanstack/react-router";

import { AgentBoardPage } from "../components/agentBoard/AgentBoardPage";

export const Route = createFileRoute("/_chat/agent-board")({
  validateSearch: (raw: Record<string, unknown>): { readonly task?: string } =>
    typeof raw.task === "string" && raw.task.length > 0 && raw.task.length <= 160
      ? { task: raw.task }
      : {},
  component: AgentBoardRoute,
});

function AgentBoardRoute() {
  const { task } = Route.useSearch();
  return <AgentBoardPage key={task ?? ""} initialTaskId={task} />;
}
