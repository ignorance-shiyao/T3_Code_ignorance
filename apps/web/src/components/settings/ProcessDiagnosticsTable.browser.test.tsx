import type { ServerProcessDiagnosticsEntry } from "@t3tools/contracts";
import { Option } from "effect";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { ProcessDiagnosticsTable } from "./DiagnosticsSettings";

const common = {
  startTimeMs: 20,
  pgid: Option.none(),
  status: "running",
  cpuPercent: 2.1,
  rssBytes: 1024,
  elapsed: "00:15",
} as const;
const processes = [
  { ...common, pid: 8001, ppid: 10, command: "sample-parent", depth: 0, childPids: [8002] },
  { ...common, pid: 8002, ppid: 8001, command: "sample-child", depth: 1, childPids: [] },
  { ...common, pid: 8003, ppid: 10, command: "sample-peer", depth: 0, childPids: [] },
] as const satisfies ReadonlyArray<ServerProcessDiagnosticsEntry>;

it("reports process tree expansion without disturbing keyboard focus", async () => {
  const onSignal = vi.fn();
  await using screen = await render(
    <ProcessDiagnosticsTable
      processes={processes}
      canMaintainEnvironment={false}
      signalingPid={null}
      onSignal={onSignal}
    />,
  );
  const collapse = screen.getByRole("button", { name: "Collapse sample-parent", exact: true });
  const expand = screen.getByRole("button", { name: "Expand sample-parent", exact: true });
  const child = screen.getByRole("row", { name: /sample-child/ });
  const peer = screen.getByRole("row", { name: /sample-peer/ });
  await expect.element(collapse).toHaveAttribute("aria-expanded", "true");
  await expect.element(child).toBeVisible();
  await userEvent.tab();
  await expect.element(collapse).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(expand).toHaveAttribute("aria-expanded", "false");
  await expect.element(expand).toHaveFocus();
  await expect.element(child).not.toBeInTheDocument();
  await expect.element(peer).toBeVisible();
  await userEvent.keyboard("{Space}");
  await expect.element(collapse).toHaveAttribute("aria-expanded", "true");
  await expect.element(child).toBeVisible();
  expect(onSignal).not.toHaveBeenCalled();
});
