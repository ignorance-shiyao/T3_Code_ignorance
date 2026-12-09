import { EnvironmentId, ProjectId, ProviderInstanceId } from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult, Atom } from "effect/reactivity";
import { expect, it, vi } from "vite-plus/test";
import { page } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { AgentBoardPage } from "./AgentBoardPage";
import { boardSnapshot, parseBoard } from "./boardState";

const { startTurn } = vi.hoisted(() => ({ startTurn: vi.fn() }));
const environmentId = EnvironmentId.make("board-environment");
const projectId = ProjectId.make("board-project");
const instanceId = ProviderInstanceId.make("board-provider");

vi.mock("../../state/entities", () => ({
  useProjects: () => [
    {
      id: projectId,
      environmentId,
      title: "Board fixture",
      workspaceRoot: "/board-fixture",
      defaultModelSelection: { instanceId, model: "fixture" },
    },
  ],
}));
vi.mock("../../state/environments", () => ({
  useEnvironmentProviders: () =>
    new Map([
      [
        environmentId,
        [
          {
            instanceId,
            driver: "fixture",
            enabled: true,
            installed: true,
            status: "ready",
            auth: { status: "authenticated" },
            models: [{ slug: "fixture", name: "Fixture model" }],
          },
        ],
      ],
    ]),
}));
vi.mock("../../state/threads", () => ({
  environmentThreadShells: {
    threadShellsAtom: Atom.make([]),
    quietThreadShellsAtom: Atom.make([]),
  },
  environmentThreadStateAtom: () => Atom.make(AsyncResult.initial()),
  threadEnvironment: { startTurn: undefined },
}));
vi.mock("../../state/use-orchestration-command", () => ({
  useOrchestrationCommand: () => startTurn,
}));

it("restores a task after remount and retries an unconfirmed launch with the same identities", async () => {
  const key = "t3.agent-board.v1";
  localStorage.removeItem(key);
  startTurn
    .mockReset()
    .mockResolvedValueOnce(AsyncResult.failure(Cause.fail(new Error("Connection lost"))))
    .mockResolvedValueOnce(AsyncResult.failure(Cause.fail(new Error("Still disconnected"))));
  try {
    await page.viewport(1280, 800);
    {
      await using screen = await render(<AgentBoardPage />);
      await screen.getByRole("button", { name: "New task" }).click();
      const form = screen.getByRole("complementary", { name: "New task" });
      await form
        .getByRole("combobox", { name: "Project" })
        .selectOptions(JSON.stringify([environmentId, projectId]));
      await form.getByRole("textbox", { name: "Title" }).fill("Verify the board");
      await form.getByRole("textbox", { name: "Goal" }).fill("Run a fixture");
      await form.getByRole("textbox", { name: "Acceptance criteria" }).fill("Evidence is attached");
      await form.getByRole("button", { name: "Save task" }).click();
      await screen.getByRole("button", { name: "Dispatch task" }).click();
      await expect.element(screen.getByRole("alert")).toHaveTextContent("Connection lost");
      expect(parseBoard(boardSnapshot())[0]?.attempts).toHaveLength(1);
    }
    {
      await using screen = await render(<AgentBoardPage />);
      await page.viewport(390, 844);
      await screen.getByRole("combobox", { name: "Task status" }).selectOptions("blocked");
      await screen.getByRole("button", { name: /Verify the board/ }).click();
      await screen.getByRole("button", { name: "Retry dispatch" }).click();
      await expect.element(screen.getByRole("alert")).toHaveTextContent("Still disconnected");
      expect(startTurn).toHaveBeenCalledTimes(2);
      expect(startTurn.mock.calls[1]).toEqual(startTurn.mock.calls[0]);
      expect(parseBoard(boardSnapshot())[0]?.attempts).toHaveLength(1);
    }
  } finally {
    localStorage.removeItem(key);
  }
});
