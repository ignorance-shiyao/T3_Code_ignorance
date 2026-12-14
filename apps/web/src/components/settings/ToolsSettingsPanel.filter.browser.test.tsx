import { RegistryContext } from "@effect/atom-react";
import { Atom, AtomRegistry } from "effect/reactivity";
import { DEFAULT_UNIFIED_SETTINGS, EnvironmentId } from "@t3tools/contracts";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import { ToolsSettingsPanel } from "./ToolsSettingsPanel";

const servers = [
  {
    name: "fixture-codex",
    sources: [{ agent: "Codex", driver: "codex", file: "~/codex-fixture.json" }],
    transport: { type: "http", url: "https://fixture.invalid/codex" },
    valuesToEnter: [],
    dropped: [],
  },
  {
    name: "fixture-claude",
    sources: [{ agent: "Claude", driver: "claude-agent", file: "~/claude-fixture.json" }],
    transport: { type: "http", url: "https://fixture.invalid/claude" },
    valuesToEnter: [],
    dropped: [],
  },
];
const environment = { environmentId: EnvironmentId.make("fixture-laptop") };
vi.mock(import("./SettingsScopeContext"), async (original) => ({
  ...(await original()),
  useSettingsScope: (() => ({ scope: { kind: "all" }, environment })) as never,
}));
vi.mock(import("./McpServerDialog"), async (original) => ({
  ...(await original()),
  useMcpServerDialog: (() => ({
    add: vi.fn(),
    edit: vi.fn(),
    importServer: vi.fn(),
    dialog: null,
  })) as never,
}));
vi.mock(import("../../state/session"), async (original) => ({
  ...(await original()),
  useEnvironmentScope: (() => true) as never,
}));
vi.mock(import("../../state/server"), async (original) => {
  const a = await original();
  const settings = Atom.make(DEFAULT_UNIFIED_SETTINGS),
    permission = Atom.make(true);
  return {
    ...a,
    serverEnvironment: {
      ...a.serverEnvironment,
      settingsValueAtom: (() => settings) as never,
      mcpGatewaySignInStart: {
        ...a.serverEnvironment.mcpGatewaySignInStart,
        permissionAtom: (() => permission) as never,
      },
      agentMcpServers: (() => "fixture-agent-query") as never,
    },
  };
});
vi.mock(import("../../state/query"), async (original) => ({
  ...(await original()),
  useEnvironmentQuery: ((request: unknown) => ({
    data: request === "fixture-agent-query" ? { servers } : null,
    error: null,
    isPending: false,
    refresh: vi.fn(),
  })) as never,
}));

it("keeps imported-agent filtering functional at narrow widths and uses the glass control scale", async () => {
  const root = document.documentElement;
  const previous = root.getAttribute("data-ui-style");
  try {
    root.dataset.uiStyle = "liquid-glass";
    const registry = AtomRegistry.make();
    const outer = document.createElement("div");
    outer.style.width = "330px";
    await using screen = await render(
      <RegistryContext.Provider value={registry}>
        <ToolsSettingsPanel />
      </RegistryContext.Provider>,
      { container: outer },
    );
    const filter = screen.getByRole("combobox", { name: "Show servers from" });
    await expect.element(filter).toBeVisible();
    await expect.element(screen.getByText("fixture-codex", { exact: true })).toBeVisible();
    await expect.element(screen.getByText("fixture-claude", { exact: true })).toBeVisible();
    filter.element().focus();
    await userEvent.keyboard("{Enter}");
    const option = page.getByRole("option", { name: "Codex", exact: true });
    await expect.element(option).toBeVisible();
    option.element().focus();
    await userEvent.keyboard("{Enter}");
    await expect
      .element(screen.getByText("fixture-claude", { exact: true }))
      .not.toBeInTheDocument();
    await expect.element(screen.getByText("fixture-codex", { exact: true })).toBeVisible();
    expect(getComputedStyle(filter.element()).borderRadius).toBe("10px");
    expect(getComputedStyle(filter.element()).borderLeftWidth).toBe(
      getComputedStyle(filter.element()).borderRightWidth,
    );
    expect(filter.element().getBoundingClientRect().width).toBeLessThanOrEqual(330);
    filter.element().focus();
    await userEvent.keyboard("{Enter}");
    const reset = page.getByRole("option", { name: "All agents", exact: true });
    await expect.element(reset).toBeVisible();
    reset.element().focus();
    await userEvent.keyboard("{Enter}");
    await expect.element(screen.getByText("fixture-claude", { exact: true })).toBeVisible();
  } finally {
    if (previous === null) root.removeAttribute("data-ui-style");
    else root.setAttribute("data-ui-style", previous);
  }
}, 25000);
