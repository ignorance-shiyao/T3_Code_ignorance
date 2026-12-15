import {
  AuthStandardClientScopes,
  EnvironmentId,
  managedCapabilityDenial,
  type ManagedPolicySummary,
  type AdvertisedEndpoint,
} from "@t3tools/contracts";
import { describe, expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { render } from "../../../test/render";
import { readUiStylePreferences, updateUiStylePreferences } from "../../workspace/uiStyleStore";
import {
  AdvertisedEndpointListRow,
  AuthorizedClientsHeaderAction,
} from "./AuthorizedClientsSettings";

const localId = EnvironmentId.make("local");
const serviceId = EnvironmentId.make("service");

const state = vi.hoisted(() => ({
  primaryEnvironmentId: null as string | null,
  policies: new Map<string, unknown>(),
  createPairingCredential: vi.fn(),
}));

vi.mock(import("../../state/environments"), async (original) => ({
  ...(await original()),
  usePrimaryEnvironmentId: (() => state.primaryEnvironmentId) as never,
}));
vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useServerConfigs: (() =>
    new Map(
      [...state.policies].map(([environmentId, managedPolicy]) => [
        environmentId,
        { managedPolicy },
      ]),
    )) as never,
}));
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (() => state.createPairingCredential) as never,
}));
vi.mock(import("~/state/session"), async (original) => ({
  ...(await original()),
  readEnvironmentScope: (() => true) as never,
}));

const remoteClientsOff: ManagedPolicySummary = {
  organization: "Example Corp",
  lockedSettings: [],
  limits: { clients: ["desktop"] },
};

function setup(policies: ReadonlyArray<readonly [EnvironmentId, ManagedPolicySummary]>) {
  state.primaryEnvironmentId = localId;
  state.policies = new Map(policies);
}

const renderHeader = (environmentId: EnvironmentId) =>
  render(
    <AuthorizedClientsHeaderAction
      environmentId={environmentId}
      onPairingLinkCreated={() => {}}
      clientSessions={null}
      isRevokingOtherClients={false}
      onRevokeOtherClients={() => {}}
      delegatableScopes={[]}
    />,
  );

describe("AuthorizedClientsHeaderAction", () => {
  const denial = managedCapabilityDenial(remoteClientsOff, "remoteClients")!;

  it("follows the selected service's policy, not the primary's", async () => {
    setup([[serviceId, remoteClientsOff]]);
    await using screen = await renderHeader(serviceId);

    await expect.element(screen.getByRole("group", { name: denial })).toBeVisible();
    await expect.element(screen.getByRole("button", { name: "Create link" })).toBeDisabled();
  });

  it("creates the link when Enter is pressed in the client label field", async () => {
    setup([]);
    state.createPairingCredential.mockReset();
    state.createPairingCredential.mockReturnValue(new Promise(() => {}));
    await using screen = await render(
      <AuthorizedClientsHeaderAction
        environmentId={localId}
        onPairingLinkCreated={() => {}}
        clientSessions={null}
        isRevokingOtherClients={false}
        onRevokeOtherClients={() => {}}
        delegatableScopes={[...AuthStandardClientScopes]}
      />,
    );
    await screen.getByRole("button", { name: "Create link" }).click();
    const label = screen.getByPlaceholder("e.g. Living room iPad");
    await expect.element(label).toHaveFocus();
    await userEvent.keyboard("iPad{Enter}");

    await vi.waitFor(() => expect(state.createPairingCredential).toHaveBeenCalledTimes(1));
    expect(state.createPairingCredential).toHaveBeenCalledWith(
      expect.objectContaining({ input: expect.objectContaining({ label: "iPad" }) }),
    );
  });
});

it("marks the default network endpoint without a thick one-sided bar", async () => {
  setup([]);
  const endpoint: AdvertisedEndpoint = {
    id: "fixture-endpoint",
    label: "Office network fixture",
    provider: { id: "fixture", label: "Fixture provider", kind: "core", isAddon: false },
    httpBaseUrl: "https://fixture.invalid",
    wsBaseUrl: "wss://fixture.invalid",
    reachability: "lan",
    compatibility: { hostedHttpsApp: "compatible", desktopApp: "compatible" },
    source: "server",
    status: "available",
  };
  const setDefault = vi.fn();
  const settings = (isDefault: boolean) => (
    <AdvertisedEndpointListRow
      endpoint={endpoint}
      isDefault={isDefault}
      onSetDefault={setDefault}
      onSetupTailscaleServe={() => {}}
      onDisableTailscaleServe={() => {}}
      isUpdatingTailscaleServe={false}
    />
  );
  await using screen = await render(settings(true));
  await expect.element(screen.getByText("Default", { exact: true })).toBeVisible();
  expect(
    screen.container.querySelector('[aria-hidden="true"][class*="left-0"][class*="w-1"]'),
  ).toBeNull();
  const row = screen.container.querySelector("[data-default-endpoint]")!;
  expect(getComputedStyle(row).outlineWidth).toBe("1px");
  expect(getComputedStyle(row).outlineStyle).toBe("solid");
  await screen.rerender(settings(false));
  expect(screen.container.querySelector("[data-default-endpoint]")).toBeNull();
  await screen.getByRole("button", { name: "Set as default" }).click();
  expect(setDefault).toHaveBeenCalledExactlyOnceWith(endpoint);
});

it("makes a truncated network address reachable by keyboard without changing the default", async () => {
  setup([]);
  const endpoint: AdvertisedEndpoint = {
    id: "long-fixture-endpoint",
    label: "Fixture",
    provider: {
      id: "fixture",
      label: "Fixture provider",
      kind: "core",
      isAddon: false,
    },
    httpBaseUrl:
      "https://very-long-synthetic-workstation-name-for-network-settings.fixture.invalid",
    wsBaseUrl: "wss://fixture.invalid",
    reachability: "lan",
    compatibility: { hostedHttpsApp: "compatible", desktopApp: "compatible" },
    source: "server",
    status: "available",
  };
  const changed = vi.fn();
  await using screen = await render(
    <div style={{ width: 280 }}>
      <button type="button">Previous control</button>
      <AdvertisedEndpointListRow
        endpoint={endpoint}
        isDefault
        onSetDefault={changed}
        onSetupTailscaleServe={() => {}}
        onDisableTailscaleServe={() => {}}
        isUpdatingTailscaleServe={false}
      />
    </div>,
  );
  const address = screen.getByText(endpoint.httpBaseUrl, { exact: true });
  const node = address.element() as HTMLElement;
  expect(node.scrollWidth).toBeGreaterThan(node.clientWidth);
  (screen.getByRole("button", { name: "Previous control" }).element() as HTMLElement).focus();
  await userEvent.keyboard("{Tab}");
  await expect.poll(() => document.activeElement, { timeout: 1500 }).toBe(node);
  const popup = () => document.querySelector('[data-slot="tooltip-popup"][data-open]');
  await expect.poll(() => popup()?.textContent, { timeout: 1500 }).toBe(endpoint.httpBaseUrl);
  expect(popup()!.getBoundingClientRect().width).toBeGreaterThan(10);
  await userEvent.keyboard("{Escape}");
  await expect.poll(popup, { timeout: 1500 }).toBeNull();
  expect(changed).not.toHaveBeenCalled();
});

it("uses a glass address hint, with an opaque hint whenever transparency is reduced", async () => {
  setup([]);
  const endpoint: AdvertisedEndpoint = {
    id: "long-fixture-endpoint",
    label: "Fixture",
    provider: {
      id: "fixture",
      label: "Fixture provider",
      kind: "core",
      isAddon: false,
    },
    httpBaseUrl:
      "https://very-long-synthetic-workstation-name-for-network-settings.fixture.invalid",
    wsBaseUrl: "wss://fixture.invalid",
    reachability: "lan",
    compatibility: { hostedHttpsApp: "compatible", desktopApp: "compatible" },
    source: "server",
    status: "available",
  };

  const previous = readUiStylePreferences();
  const popup = () => document.querySelector('[data-slot="tooltip-popup"][data-open]');
  try {
    updateUiStylePreferences({
      uiStyle: "liquid-glass",
      reducedTransparency: false,
      reducedMotion: true,
    });
    await using screen = await render(
      <div style={{ width: 280 }}>
        <button type="button">Previous control</button>
        <AdvertisedEndpointListRow
          endpoint={endpoint}
          isDefault
          onSetDefault={() => {}}
          onSetupTailscaleServe={() => {}}
          onDisableTailscaleServe={() => {}}
          isUpdatingTailscaleServe={false}
        />
      </div>,
    );
    const start = screen.getByRole("button", { name: "Previous control" }).element() as HTMLElement;
    start.focus();
    await userEvent.keyboard("{Tab}");
    await expect.poll(() => popup()?.textContent, { timeout: 1500 }).toBe(endpoint.httpBaseUrl);
    expect(popup()!.classList.contains("dropdown-glass")).toBe(true);
    const protectiveFill = getComputedStyle(popup()!).backgroundColor;
    // No readability observer is mounted here; the busy backdrop stays protected.
    expect(getComputedStyle(popup()!).backdropFilter).toBe("none");
    await userEvent.keyboard("{Escape}");
    updateUiStylePreferences({ reducedTransparency: true });
    start.focus();
    await userEvent.keyboard("{Tab}");
    await expect.poll(() => popup()?.textContent, { timeout: 1500 }).toBe(endpoint.httpBaseUrl);
    expect(popup()!.classList.contains("dropdown-glass")).toBe(false);
    expect(getComputedStyle(popup()!).backdropFilter).toBe("none");
    expect(getComputedStyle(popup()!).backgroundColor).not.toBe(protectiveFill);
  } finally {
    updateUiStylePreferences(previous);
  }
});
