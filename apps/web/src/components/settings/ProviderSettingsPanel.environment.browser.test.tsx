import { RegistryContext } from "@effect/atom-react";
import {
  DEFAULT_UNIFIED_SETTINGS,
  EnvironmentId,
  ProviderDriverKind,
  ProviderInstanceId,
  type ProviderAuthState,
  type ServerProvider,
  type UnifiedSettings,
} from "@t3tools/contracts";
import { AsyncResult, type Atom } from "effect/reactivity";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import "~/index.css";
import { act, render } from "../../../test/render";
import { readUiStylePreferences, updateUiStylePreferences } from "../../workspace/uiStyleStore";

const state = vi.hoisted(() => ({
  providers: null as unknown as Atom.Writable<ReadonlyArray<ServerProvider>>,
  providerAuthQuery: null as unknown,
  providerAuth: null as ProviderAuthState | null,
  settings: null as unknown as UnifiedSettings,
  canManageProviders: true,
  canWriteSettings: true,
  searchTargetId: null as string | null,
  readEnvironmentIds: [] as string[],
  updateEnvironmentIds: [] as string[],
  mutationEnvironmentIds: [] as string[],
  refresh: vi.fn(),
  updateProvider: vi.fn(),
  uninstall: vi.fn(),
  acceptUrlAuth: vi.fn(),
  updateSettings: vi.fn(),
  updateModelPreferences: vi.fn(),
  toggleFavorite: vi.fn(),
  mutateProviderInstance: vi.fn(),
  confirm: vi.fn<() => Promise<boolean>>(),
}));

vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();
  const { Atom } = await import("effect/reactivity");
  const providers = Atom.make<ReadonlyArray<ServerProvider>>([]).pipe(Atom.keepAlive);
  state.providers = providers;
  const config = Atom.make(null);
  const providerAuth = Atom.make(null);
  state.providerAuthQuery = providerAuth;
  const commandLabels = {
    refreshProviders: "refresh",
    updateProvider: "update",
    uninstallAcpRegistryManagedBinary: "uninstall",
    acceptAcpRegistryUrlAuth: "accept-url-auth",
  } as const;
  const labelled = Object.fromEntries(
    Object.entries(commandLabels).map(([key, label]) => [
      key,
      { ...actual.serverEnvironment[key as keyof typeof commandLabels], label },
    ]),
  );
  return {
    ...actual,
    providersIgnoringCheckedAtAtom: (() => providers) as never,
    serverEnvironment: {
      ...actual.serverEnvironment,
      ...labelled,
      configValueAtom: (() => config) as never,
      providerAuthState: (() => providerAuth) as never,
      providersValueAtom: (() => providers) as never,
    } as never,
  };
});
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: ((command: { label?: string }) =>
    ({
      refresh: state.refresh,
      update: state.updateProvider,
      uninstall: state.uninstall,
      "accept-url-auth": state.acceptUrlAuth,
    })[command.label ?? ""] ?? vi.fn()) as never,
}));
vi.mock(import("~/localApi"), async (original) => {
  const api = { dialogs: { confirm: state.confirm } };
  return {
    ...(await original()),
    readLocalApi: (() => api) as never,
    ensureLocalApi: (() => api) as never,
  };
});
vi.mock(import("../../state/query"), async (original) => ({
  ...(await original()),
  useEnvironmentQuery: ((query: unknown) => ({
    data: query === state.providerAuthQuery ? state.providerAuth : null,
    error: null,
    isPending: false,
    refresh: vi.fn(),
  })) as never,
}));
vi.mock(import("../../hooks/useSettings"), async (original) => ({
  ...(await original()),
  useEnvironmentSettings: ((environmentId: string) => {
    state.readEnvironmentIds.push(environmentId);
    return state.settings;
  }) as never,
  useUpdateEnvironmentSettings: ((environmentId: string) => {
    state.updateEnvironmentIds.push(environmentId);
    return state.updateSettings;
  }) as never,
  useUpdateEnvironmentModelPreferences: (() => state.updateModelPreferences) as never,
  useToggleEnvironmentModelFavorite: (() => state.toggleFavorite) as never,
  usePersistEnvironmentProviderInstanceMutation: ((environmentId: string) => {
    state.mutationEnvironmentIds.push(environmentId);
    return state.mutateProviderInstance;
  }) as never,
}));
vi.mock(import("../../state/session"), async (original) => {
  const scope = (environmentId: string, requested: string) =>
    environmentId === "remote-device" &&
    (requested === "providers:manage"
      ? state.canManageProviders
      : requested === "settings:write"
        ? state.canWriteSettings
        : requested === "orchestration:read");
  return {
    ...(await original()),
    useEnvironmentScope: scope as never,
    readEnvironmentScope: scope as never,
  };
});
vi.mock(import("../../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() => []) as never,
}));
vi.mock(import("./settingsLayout"), async (original) => ({
  ...(await original()),
  useSettingsSearchTargetId: () => state.searchTargetId,
  SettingsRow: (({
    id,
    title,
    description,
    status,
    control,
    children,
  }: {
    id?: string;
    title: ReactNode;
    description?: ReactNode;
    status?: ReactNode;
    control?: ReactNode;
    children?: ReactNode;
  }) => (
    <div id={id}>
      <h4>{title}</h4>
      {description}
      {status}
      {control}
      {children}
    </div>
  )) as never,
}));
vi.mock(import("./UsageProviderSettings"), async (original) => ({
  ...(await original()),
  UsageProviderSettings: (() => null) as never,
}));
vi.mock(import("../ProviderUpdatesAction"), async (original) => ({
  ...(await original()),
  ProviderUpdatesAction: (() => null) as never,
}));

import { appAtomRegistry } from "~/rpc/atomRegistry";
import { providerManualRefreshStampAtom } from "../../state/server";
import { EnvironmentProviderSettings } from "./ProviderSettingsPanel";
import { SettingsPageContainer } from "./settingsLayout";

const environmentId = EnvironmentId.make("remote-device");
const codexId = ProviderInstanceId.make("codex");
const customId = ProviderInstanceId.make("codex_work");

function provider(): ServerProvider {
  return {
    instanceId: codexId,
    driver: ProviderDriverKind.make("codex"),
    enabled: true,
    installed: true,
    version: "1.0.0",
    status: "ready",
    auth: { status: "authenticated" },
    checkedAt: "2026-07-24T12:00:00.000Z",
    models: [{ slug: "chosen", name: "Chosen", isCustom: false, capabilities: null }],
    slashCommands: [],
    skills: [],
    versionAdvisory: {
      status: "behind_latest",
      currentVersion: "1.0.0",
      latestVersion: "1.1.0",
      updateCommand: "pnpm add -g @openai/codex@latest",
      canUpdate: true,
      checkedAt: "2026-07-24T12:00:00.000Z",
      message: "Update available.",
    },
  };
}

const setProviders = (providers: ReadonlyArray<ServerProvider>) =>
  act(async () => appAtomRegistry.set(state.providers, providers));

function panel(options?: {
  readonly readOnly?: boolean;
  readonly targetInstanceId?: ProviderInstanceId;
}) {
  return (
    <RegistryContext.Provider value={appAtomRegistry}>
      <div className="@container/providers">
        <EnvironmentProviderSettings
          environmentId={environmentId}
          environmentLabel="Remote device"
          {...(options?.readOnly === undefined ? {} : { readOnly: options.readOnly })}
          {...(options?.targetInstanceId === undefined
            ? {}
            : { targetInstanceId: options.targetInstanceId })}
        />
      </div>
    </RegistryContext.Provider>
  );
}

// The section header and the end of the provider list both offer Add provider.

async function setup() {
  await page.viewport(1280, 900);
  state.settings = DEFAULT_UNIFIED_SETTINGS;
  state.canManageProviders = true;
  state.canWriteSettings = true;
  state.searchTargetId = null;
  state.providerAuth = null;
  state.readEnvironmentIds = [];
  state.updateEnvironmentIds = [];
  state.mutationEnvironmentIds = [];
  state.updateSettings.mockReset();
  state.updateModelPreferences.mockReset();
  state.toggleFavorite.mockReset();
  state.mutateProviderInstance.mockReset().mockResolvedValue(AsyncResult.success({}));
  state.confirm.mockReset().mockResolvedValue(false);
  state.refresh.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.updateProvider.mockReset().mockResolvedValue(AsyncResult.success(undefined));
  state.uninstall.mockReset().mockResolvedValue(AsyncResult.success({}));
  state.acceptUrlAuth.mockReset().mockResolvedValue(AsyncResult.success({ accepted: true }));
  await setProviders([]);
}

describe("EnvironmentProviderSettings routing", () => {
  it("does not substitute another account when the requested instance was removed", async () => {
    await setup();
    await setProviders([provider()]);
    await using _screen = await render(panel({ targetInstanceId: customId }));
    await expect
      .element(page.getByText("This provider instance is no longer available on this device."))
      .toBeVisible();
    expect(state.updateSettings).not.toHaveBeenCalled();
  });

  it("updates one provider instance without sending a stale whole map", async () => {
    await setup();
    state.settings = {
      ...DEFAULT_UNIFIED_SETTINGS,
      providerInstances: {
        [customId]: {
          driver: ProviderDriverKind.make("codex"),
          enabled: true,
          displayName: "Work",
        },
      },
    };
    await using _screen = await render(panel());
    await userEvent.click(page.getByRole("switch", { name: "Enable Work" }).first());

    expect(state.mutateProviderInstance).toHaveBeenCalledWith(
      {
        operation: "upsert",
        instanceId: customId,
        instance: { driver: ProviderDriverKind.make("codex"), enabled: false, displayName: "Work" },
      },
      {},
    );
  });

  it("routes explicit ACP browser authentication consent to the selected environment", async () => {
    await setup();
    const instanceId = ProviderInstanceId.make("acpRegistry_antigravity");
    const action = {
      elicitationId: "google-login-1",
      url: "https://accounts.google.com/login",
      message: "Continue with Google",
    };
    state.settings = {
      ...DEFAULT_UNIFIED_SETTINGS,
      providerInstances: {
        [instanceId]: {
          driver: ProviderDriverKind.make("acpRegistry"),
          enabled: true,
          config: { agentId: "antigravity" },
        },
      },
    };
    await setProviders([
      {
        ...provider(),
        instanceId,
        driver: ProviderDriverKind.make("acpRegistry"),
        auth: { status: "unauthenticated", action },
      },
    ]);
    await using _screen = await render(panel({ targetInstanceId: instanceId }));
    const link = page.getByRole("link", { name: "Continue authentication" });
    link.element().addEventListener("click", (event) => event.preventDefault());
    await userEvent.click(link);

    expect(state.acceptUrlAuth).toHaveBeenCalledWith({
      environmentId,
      input: { instanceId, elicitationId: action.elicitationId },
    });
  });

  it("lists an ACP instance once when its id is a built-in driver's default id", async () => {
    await setup();
    const instanceId = ProviderInstanceId.make("antigravity");
    state.settings = {
      ...DEFAULT_UNIFIED_SETTINGS,
      providerInstances: {
        [instanceId]: {
          driver: ProviderDriverKind.make("acpRegistry"),
          enabled: true,
          displayName: "Antigravity",
          config: { source: "local", commandPath: "/path/to/acp-agent", commandArgs: ["acp"] },
        },
      },
    };
    await setProviders([
      {
        ...provider(),
        instanceId,
        driver: ProviderDriverKind.make("acpRegistry"),
        displayName: "Antigravity",
      },
    ]);
    await using _screen = await render(panel());
    await expect
      .element(page.getByRole("switch", { name: "Enable Antigravity" }).first())
      .toBeVisible();

    expect(page.getByRole("switch", { name: "Enable Antigravity" }).elements()).toHaveLength(1);
  });

  it("lets a signed-out managed Codex account switch to the existing CLI", async () => {
    await setup();
    const codex = ProviderDriverKind.make("codex");
    state.settings = {
      ...DEFAULT_UNIFIED_SETTINGS,
      providerInstances: {
        [codexId]: {
          driver: codex,
          enabled: true,
          config: { enabled: true, setupMode: "managed" },
        },
      },
    };
    state.providerAuth = {
      instanceId: codexId,
      phase: "idle",
      flowId: null,
      authorizationUrl: null,
      expiresAt: null,
      message: null,
      methods: [{ id: "chatgpt-profile:work", name: "Work", description: null, type: "agent" }],
    };
    await setProviders([
      {
        ...provider(),
        auth: { status: "unauthenticated" },
        setup: { canAuthenticate: true, canInstall: true },
      },
    ]);
    await using _screen = await render(panel({ targetInstanceId: codexId }));
    await expect.element(page.getByRole("button", { name: "Reconnect account" })).toBeVisible();
    await userEvent.click(page.getByRole("button", { name: "Use existing CLI" }).element());

    expect(state.mutateProviderInstance).toHaveBeenCalledWith(
      {
        operation: "upsert",
        instanceId: codexId,
        instance: {
          driver: codex,
          enabled: true,
          config: { enabled: true, setupMode: "existing" },
        },
      },
      {},
    );
  });
});

describe("EnvironmentProviderSettings instance removal", () => {
  it("offers delete for an ACP instance whose id is a built-in driver's default id", async () => {
    await setup();
    const instanceId = ProviderInstanceId.make("antigravity");
    state.settings = {
      ...DEFAULT_UNIFIED_SETTINGS,
      providerInstances: {
        [instanceId]: {
          driver: ProviderDriverKind.make("acpRegistry"),
          enabled: true,
          displayName: "Antigravity",
          config: { source: "local", commandPath: "/path/to/acp-agent", commandArgs: ["acp"] },
        },
      },
    };
    await using _screen = await render(panel({ targetInstanceId: instanceId }));

    await expect
      .element(page.getByRole("button", { name: `Delete instance ${instanceId}` }))
      .toBeVisible();
  });

  it("deletes a custom instance only once the user confirms", async () => {
    await setup();
    state.settings = {
      ...DEFAULT_UNIFIED_SETTINGS,
      providerInstances: {
        [customId]: { driver: ProviderDriverKind.make("codex"), enabled: true },
      },
    };
    await using _screen = await render(panel({ targetInstanceId: customId }));
    const remove = page.getByRole("button", { name: `Delete instance ${customId}` });
    await userEvent.click(remove);

    expect(state.mutateProviderInstance).not.toHaveBeenCalled();
    expect(state.confirm).toHaveBeenCalledOnce();

    state.confirm.mockResolvedValue(true);
    await userEvent.click(remove);
    await vi.waitFor(() =>
      expect(state.mutateProviderInstance).toHaveBeenCalledWith({
        operation: "remove",
        instanceId: customId,
      }),
    );
  });
  it("records the latest server checkedAt on refresh completion after a concurrent provider push", async () => {
    await setup();
    const initial = provider();
    await setProviders([initial]);
    let resolveRefresh!: (value: AsyncResult.AsyncResult<undefined>) => void;
    state.refresh.mockImplementationOnce(
      () =>
        new Promise<AsyncResult.AsyncResult<undefined>>((resolve) => {
          resolveRefresh = resolve;
        }),
    );

    await using _screen = await render(panel());
    await userEvent.click(page.getByRole("button", { name: /Refresh provider status/ }));
    expect(state.refresh).toHaveBeenCalledTimes(1);

    // A concurrent provider push advances checkedAt before the refresh RPC resolves.
    const concurrentCheckedAt = "2026-07-24T12:01:00.000Z";
    await setProviders([{ ...initial, checkedAt: concurrentCheckedAt }]);

    await act(async () => {
      resolveRefresh(AsyncResult.success(undefined));
    });

    await expect
      .poll(
        () => appAtomRegistry.get(providerManualRefreshStampAtom(environmentId))?.serverCheckedAt,
      )
      .toBe(concurrentCheckedAt);
  });
});

const modelAccessCases = [
  { width: 320, style: "liquid-glass" },
  { width: 390, style: "flat" },
  { width: 1390, style: "liquid-glass" },
] as const;

function providerModelsSection() {
  const el = page
    .getByRole("heading", { name: "Models", exact: true })
    .element()
    .closest("section");
  if (!el) throw new Error("Provider Models section missing");
  return page.elementLocator(el);
}

it.each(modelAccessCases)(
  "skips the read-only custom model action and retains editable keyboard access ($width px, $style)",
  async ({ width, style }) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const previous = readUiStylePreferences();
    const wasDark = document.documentElement.classList.contains("dark");
    try {
      await setup();
      await page.viewport(width, width > 600 ? 900 : 690);
      document.documentElement.classList.toggle("dark", style === "liquid-glass");
      await act(() => updateUiStylePreferences({ uiStyle: style, reducedMotion: true }));
      // Settings preferences and provider management are distinct grants. Keep the existing
      // preference controls enabled while exercising the production read-only provider prop.
      state.canManageProviders = false;
      await setProviders([provider()]);
      await using screen = await render(panel({ readOnly: true, targetInstanceId: codexId }));
      await expect
        .element(page.getByRole("heading", { name: "Models", exact: true }))
        .toBeVisible();
      const models = providerModelsSection();
      const bulk = models.getByRole("button", { name: "Disable all", exact: true });
      const favorite = models.getByRole("button", { name: "Add Chosen to favorites", exact: true });
      const add = models.getByRole("button", { name: "Add custom model", exact: true });
      await expect.element(models.getByText("Chosen", { exact: true })).toBeVisible();
      bulk.element().focus();
      await userEvent.keyboard("{Tab}");
      expect(
        document.activeElement,
        "provider-only read access should bypass an unavailable Add action",
      ).toBe(favorite.element());
      await expect.element(add).not.toBeInTheDocument();
      expect(state.mutateProviderInstance).not.toHaveBeenCalled();
      expect(state.updateModelPreferences).not.toHaveBeenCalled();

      // Restore provider management while retaining the same environment and known model.
      state.canManageProviders = true;
      await screen.rerender(panel({ readOnly: false, targetInstanceId: codexId }));
      await expect.element(add).toBeEnabled();
      bulk.element().focus();
      await userEvent.keyboard("{Tab}");
      await expect.element(add).toHaveFocus();
      await userEvent.keyboard("{Enter}");
      const input = models.getByPlaceholder("gpt-6.7-codex-ultra-preview");
      await expect.element(input).toHaveFocus();
      await userEvent.fill(input, "fixture-unsaved-model");
      await userEvent.keyboard("{Escape}");
      await expect.element(input).not.toBeInTheDocument();
      await expect.element(add).toHaveFocus();
      expect(state.mutateProviderInstance).not.toHaveBeenCalled();
      expect(state.updateModelPreferences).not.toHaveBeenCalled();
    } finally {
      document.documentElement.classList.toggle("dark", wasDark);
      await act(() => updateUiStylePreferences(previous));
      await page.viewport(viewport.width, viewport.height);
    }
  },
  15_000,
);

const ACTIVATED_PROVIDER = "Fixture provider 02";

async function seedTallProviderList() {
  await setup();
  const providerInstances = Object.fromEntries(
    Array.from({ length: 8 }, (_, index) => [
      `fixture-list-${index + 1}`,
      {
        driver: ProviderDriverKind.make("codex"),
        displayName: `Fixture provider ${String(index + 1).padStart(2, "0")}`,
        config: { enabled: true },
      },
    ]),
  );
  state.settings = { ...DEFAULT_UNIFIED_SETTINGS, providerInstances };
  await setProviders([provider()]);
}

function scrollingProviderPanel() {
  return (
    <div data-fixture-provider-page className="flex h-dvh flex-col">
      <SettingsPageContainer>{panel()}</SettingsPageContainer>
    </div>
  );
}

const providerDetailsPaint = () =>
  new Promise<void>((resolve) =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
  );

function providerDetailsGeometry(container: HTMLElement) {
  const scroll = container.querySelector<HTMLElement>("[data-settings-page-scroll]");
  const detail = container.querySelector<HTMLElement>("[data-provider-detail]");
  if (!scroll || !detail?.parentElement)
    throw new Error("Missing actual settings scroll container");
  return { scroll, detail, stacked: getComputedStyle(detail.parentElement).display !== "grid" };
}

const providerActivationCases = [
  { width: 390, style: "flat", input: "keyboard" },
  { width: 390, style: "liquid-glass", input: "keyboard" },
  { width: 390, style: "flat", input: "pointer" },
  { width: 1390, style: "flat", input: "keyboard" },
] as const;

it.each(providerActivationCases)(
  "reveals a new provider detail only when stacked ($width px, $style, $input)",
  async ({ width, style, input }) => {
    const previousViewport = { width: window.innerWidth, height: window.innerHeight };
    const previousStyle = readUiStylePreferences();
    const originalDark = document.documentElement.classList.contains("dark");
    try {
      await seedTallProviderList();
      await page.viewport(width, 720);
      document.documentElement.classList.toggle("dark", style === "liquid-glass");
      await act(() =>
        updateUiStylePreferences({
          uiStyle: style,
          reducedMotion: true,
          reducedTransparency: false,
        }),
      );
      await using screen = await render(scrollingProviderPanel(), { locale: "en" });
      const { scroll, detail, stacked } = providerDetailsGeometry(screen.container);
      expect(stacked).toBe(width === 390);
      const button = screen.getByRole("button", {
        name: `Select ${ACTIVATED_PROVIDER}`,
        exact: true,
      });
      await expect.element(button).toHaveAttribute("aria-pressed", "false");
      const view = scroll.getBoundingClientRect();
      if (stacked) {
        expect(
          detail.getBoundingClientRect().top,
          "the detail is genuinely below the actual settings viewport",
        ).toBeGreaterThan(view.bottom + 4);
      }
      const initialScroll = scroll.scrollTop;
      const documentY = window.scrollY;

      if (input === "keyboard") {
        (button.element() as HTMLButtonElement).focus({ preventScroll: true });
        await expect.element(button).toHaveFocus();
        await userEvent.keyboard("{Enter}");
      } else {
        const hit = button.element().getBoundingClientRect();
        expect(hit.top).toBeGreaterThanOrEqual(view.top);
        expect(hit.bottom).toBeLessThanOrEqual(view.bottom);
        await button.click();
      }
      await expect.element(button).toHaveAttribute("aria-pressed", "true");
      const heading = screen.getByRole("heading", { name: ACTIVATED_PROVIDER, exact: true });
      await expect.element(heading).toBeVisible();
      await providerDetailsPaint();
      const bounds = heading.element().getBoundingClientRect();
      if (stacked) {
        expect(
          bounds.bottom,
          "an explicitly activated provider detail must enter the settings viewport",
        ).toBeLessThanOrEqual(view.bottom - 7);
        expect(bounds.top).toBeGreaterThanOrEqual(view.top);
        expect(scroll.scrollTop).toBeGreaterThan(initialScroll);
        if (input === "keyboard") {
          await expect
            .element(screen.getByRole("region", { name: ACTIVATED_PROVIDER, exact: true }))
            .toHaveFocus();
        } else {
          await expect.element(button).toHaveFocus();
        }

        // Return to the list as a user might and reselect the same provider.
        await page.elementLocator(scroll).wheel({ delta: { x: 0, y: -2_000 } });
        await expect.poll(() => scroll.scrollTop).toBe(0);
        (button.element() as HTMLButtonElement).focus({ preventScroll: true });
        await userEvent.keyboard("{Enter}");
        await providerDetailsPaint();
        expect(scroll.scrollTop).toBe(0);
        await expect.element(button).toHaveFocus();
      } else {
        expect(scroll.scrollTop).toBe(initialScroll);
        await expect.element(button).toHaveFocus();
      }
      const idleTop = scroll.scrollTop;
      await setProviders([{ ...provider(), checkedAt: "2026-07-25T12:00:00.000Z" }]);
      await providerDetailsPaint();
      expect(scroll.scrollTop).toBe(idleTop);
      expect(window.scrollY).toBe(documentY);
      await expect.element(heading).toBeVisible();
      expect(state.updateSettings).not.toHaveBeenCalled();
      expect(state.mutateProviderInstance).not.toHaveBeenCalled();
      expect(state.acceptUrlAuth).not.toHaveBeenCalled();
    } finally {
      document.documentElement.classList.toggle("dark", originalDark);
      await act(() => updateUiStylePreferences(previousStyle));
      await page.viewport(previousViewport.width, previousViewport.height);
    }
  },
);

describe("provider list actions", () => {
  const storageKey = "t3.providers.settings-order.v1:remote-device";
  const alpha = ProviderInstanceId.make("alpha-sort-fixture");
  const beta = ProviderInstanceId.make("beta-sort-fixture");

  async function seedList() {
    await setup();
    localStorage.removeItem(storageKey);
    state.settings = {
      ...DEFAULT_UNIFIED_SETTINGS,
      providerInstances: {
        [alpha]: { driver: ProviderDriverKind.make("codex"), displayName: "Alpha fixture" },
        [beta]: { driver: ProviderDriverKind.make("codex"), displayName: "Beta fixture" },
      },
    };
  }

  const handleFor = (name: string) =>
    page.getByRole("button", { name: `Drag to reorder ${name}`, exact: true });
  const ordered = () =>
    page
      .getByRole("button", { name: /Select (Alpha|Beta) fixture/ })
      .elements()
      .map((x) => x.getAttribute("aria-label"));

  it("places the drag handle at the bottom-left without a three-dot menu and reorders via keyboard", async () => {
    await seedList();
    try {
      await using first = await render(panel({ targetInstanceId: beta }));
      expect(ordered()).toEqual(["Select Alpha fixture", "Select Beta fixture"]);
      await expect
        .element(page.getByRole("button", { name: "More actions for Beta fixture", exact: true }))
        .not.toBeInTheDocument();

      const handle = handleFor("Beta fixture");
      const toggle = page.getByRole("switch", { name: "Enable Beta fixture", exact: true });
      const handleRect = handle.element().getBoundingClientRect();
      const toggleRect = toggle.element().getBoundingClientRect();
      const rowRect = handle
        .element()
        .closest('[data-slot="settings-row"]')!
        .getBoundingClientRect();
      expect(handleRect.left).toBeLessThan(toggleRect.left);
      expect(handleRect.bottom).toBeGreaterThan(rowRect.top + rowRect.height / 2);

      (handle.element() as HTMLElement).focus();
      await userEvent.keyboard(" ");
      await userEvent.keyboard("{ArrowUp}");
      await userEvent.keyboard(" ");
      await expect.poll(ordered).toEqual(["Select Beta fixture", "Select Alpha fixture"]);
      await expect
        .element(page.getByRole("button", { name: "Select Beta fixture" }))
        .toHaveAttribute("aria-pressed", "true");
      await first[Symbol.asyncDispose]();
      await using _second = await render(panel());
      expect(ordered()).toEqual(["Select Beta fixture", "Select Alpha fixture"]);
      expect(state.mutateProviderInstance).not.toHaveBeenCalled();
      expect(state.updateSettings).not.toHaveBeenCalled();
    } finally {
      localStorage.removeItem(storageKey);
    }
  });

  it("truly removes a confirmed custom provider from the detail header and does not offer deletion on built-in slots", async () => {
    await seedList();
    await page.viewport(390, 844);
    try {
      await using ui = await render(panel({ targetInstanceId: alpha }));
      const deleteButton = page.getByRole("button", {
        name: `Delete instance ${alpha}`,
        exact: true,
      });
      await deleteButton.click();
      expect(state.confirm).toHaveBeenCalledOnce();
      expect(state.mutateProviderInstance).not.toHaveBeenCalled();
      state.confirm.mockResolvedValue(true);
      await deleteButton.click();
      await vi.waitFor(() =>
        expect(state.mutateProviderInstance).toHaveBeenCalledExactlyOnceWith({
          operation: "remove",
          instanceId: alpha,
        }),
      );

      await page.getByRole("button", { name: "Select Codex", exact: true }).click();
      await expect
        .element(page.getByRole("button", { name: /^Delete instance / }))
        .not.toBeInTheDocument();
      expect(new Set(state.mutationEnvironmentIds)).toEqual(new Set(["remote-device"]));
      const { [alpha]: _removed, ...providerInstances } = state.settings.providerInstances;
      state.settings = { ...state.settings, providerInstances };
      await ui[Symbol.asyncDispose]();
      await using _reopened = await render(panel());
      await expect
        .element(page.getByRole("button", { name: "Select Alpha fixture", exact: true }))
        .not.toBeInTheDocument();
      await expect
        .element(page.getByRole("button", { name: "Select Beta fixture", exact: true }))
        .toBeVisible();
      expect(state.mutateProviderInstance).toHaveBeenCalledTimes(1);
      expect(state.updateSettings).not.toHaveBeenCalled();
    } finally {
      localStorage.removeItem(storageKey);
    }
  });
});

describe("provider drag and removal", () => {
  const storageKey = "t3.providers.settings-order.v1:remote-device";
  const alpha = ProviderInstanceId.make("drag-alpha");
  const beta = ProviderInstanceId.make("drag-beta");
  const rows = () =>
    page
      .getByRole("button", { name: /Select (Alpha drag|Beta drag)/ })
      .elements()
      .map((x) => x.getAttribute("aria-label"));
  async function arrangeProviders() {
    await setup();
    state.settings = {
      ...DEFAULT_UNIFIED_SETTINGS,
      providerInstances: {
        [alpha]: { driver: ProviderDriverKind.make("codex"), displayName: "Alpha drag" },
        [beta]: { driver: ProviderDriverKind.make("codex"), displayName: "Beta drag" },
      },
    };
    localStorage.setItem(storageKey, JSON.stringify({ order: [], hidden: [alpha] }));
  }

  it("drags an explicit provider handle and retains the selected provider without a server write", async () => {
    await arrangeProviders();
    try {
      await using ui = await render(panel({ targetInstanceId: beta }));
      await expect
        .element(page.getByRole("button", { name: "Select Alpha drag", exact: true }))
        .toBeVisible();
      const alphaHandle = page
        .getByRole("button", { name: "Drag to reorder Alpha drag", exact: true })
        .element();
      const betaHandle = page
        .getByRole("button", { name: "Drag to reorder Beta drag", exact: true })
        .element();
      const a = alphaHandle.getBoundingClientRect(),
        b = betaHandle.getBoundingClientRect();
      await userEvent.pointer([
        { target: betaHandle, coords: { x: b.width / 2, y: b.height / 2 }, keys: "[MouseLeft>]" },
        { coords: { x: b.x + b.width / 2, y: b.y + b.height / 2 - 9 } },
      ]);
      await expect
        .element(page.getByRole("button", { name: "Drag to reorder Beta drag" }))
        .toHaveAttribute("aria-pressed", "true");
      await userEvent.pointer([{ coords: { x: a.x + a.width / 2, y: a.y + a.height / 2 } }]);
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
      );
      await userEvent.pointer([
        { coords: { x: a.x + a.width / 2, y: a.y + a.height / 2 }, keys: "[/MouseLeft]" },
      ]);
      await expect.poll(rows).toEqual(["Select Beta drag", "Select Alpha drag"]);
      await expect
        .element(page.getByRole("button", { name: "Select Beta drag" }))
        .toHaveAttribute("aria-pressed", "true");
      expect(state.mutateProviderInstance).not.toHaveBeenCalled();
      expect(state.updateSettings).not.toHaveBeenCalled();
      await ui[Symbol.asyncDispose]();
      await using _restored = await render(panel());
      expect(rows()).toEqual(["Select Beta drag", "Select Alpha drag"]);
    } finally {
      localStorage.removeItem(storageKey);
    }
  });
});
