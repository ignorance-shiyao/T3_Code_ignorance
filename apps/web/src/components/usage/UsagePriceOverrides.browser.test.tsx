import "~/index.css";

import { RegistryContext } from "@effect/atom-react";
import {
  AuthSettingsWriteScope,
  DEFAULT_SERVER_SETTINGS,
  EnvironmentId,
  type AuthSessionState,
} from "@t3tools/contracts";
import { AsyncResult, Atom } from "effect/reactivity";
import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";

import { act, render } from "../../../test/render";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { readUiStylePreferences, updateUiStylePreferences } from "../../workspace/uiStyleStore";
import { UsagePriceOverrides } from "./UsagePriceOverrides";

const mocks = vi.hoisted(() => ({
  write: vi.fn(),
  presentations: undefined as unknown,
  settings: undefined as unknown,
  session: undefined as unknown,
}));

vi.mock(import("../../state/presentation"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    environmentPresentations: {
      ...actual.environmentPresentations,
      get presentationsAtom() {
        return mocks.presentations as typeof actual.environmentPresentations.presentationsAtom;
      },
    },
  };
});
vi.mock(import("../../state/server"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    serverEnvironment: {
      ...actual.serverEnvironment,
      settingsValueAtom: (() => mocks.settings) as typeof actual.serverEnvironment.settingsValueAtom,
    },
  };
});
vi.mock(import("../../state/session"), async (original) => {
  const actual = await original();
  return {
    ...actual,
    environmentSession: {
      ...actual.environmentSession,
      sessionStateAtom: (() => mocks.session) as typeof actual.environmentSession.sessionStateAtom,
    },
  };
});
vi.mock(import("../../state/use-atom-command"), async (original) => ({
  ...(await original()),
  useAtomCommand: (() => mocks.write) as never,
}));

const alpha = EnvironmentId.make("fixture-alpha");
const beta = EnvironmentId.make("fixture-beta");
const longName = "远程实验环境 Alpha development workstation for pricing verification";
const otherName = "Beta laboratory";

function setupUsage() {
  mocks.write.mockReset();
  mocks.presentations = Atom.make(
    new Map(
      [
        [alpha, longName],
        [beta, otherName],
      ].map(([id, label]) => [
        id,
        {
          entry: { target: { label } },
          connection: { phase: "connected" },
          serverConfig: { environment: { capabilities: { usageModelAliases: true } } },
        },
      ]),
    ),
  );
  mocks.settings = Atom.make(DEFAULT_SERVER_SETTINGS);
  const session: AuthSessionState = {
    authenticated: true,
    scopes: [AuthSettingsWriteScope],
    auth: {
      policy: "remote-reachable",
      bootstrapMethods: ["one-time-token"],
      sessionMethods: ["bearer-access-token"],
      sessionCookieName: "fixture_session",
    },
  };
  mocks.session = Atom.make(AsyncResult.success(session));
}

function PricingFixture() {
  const [open, setOpen] = useState(true);
  return (
    <RegistryContext.Provider value={appAtomRegistry}>
      {open ? (
        <UsagePriceOverrides
          usage={[]}
          initialSelectedEnvironmentIds={new Set([alpha])}
          onOpenChange={setOpen}
        />
      ) : (
        <p>Fixture pricing dialog closed</p>
      )}
    </RegistryContext.Provider>
  );
}

const labels = {
  en: { add: "Add model price", input: "New model ID" },
  zh: { add: "添加模型价格", input: "新模型 ID" },
} as const;
const cases = [
  { width: 320, style: "liquid-glass", locale: "zh" },
  { width: 390, style: "flat", locale: "en" },
  { width: 1390, style: "liquid-glass", locale: "en" },
] as const;

function tableScroller() {
  const container = document.querySelector<HTMLElement>('[data-slot="dialog-popup"] [data-slot="table-container"]');
  if (!container) throw new Error("Usage pricing table missing");
  return container;
}

function hitTarget(element: HTMLElement) {
  const box = element.getBoundingClientRect();
  return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)?.closest("button");
}

it.each(cases)("offers Add before horizontal table scroll at $width pixels ($style/$locale)", async ({ width, style, locale }) => {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  const previous = readUiStylePreferences();
  const originalDark = document.documentElement.classList.contains("dark");
  try {
    setupUsage();
    await page.viewport(width, width > 600 ? 850 : 650);
    document.documentElement.classList.toggle("dark", style === "liquid-glass");
    await act(() => updateUiStylePreferences({ uiStyle: style, reducedMotion: true, reducedTransparency: false }));
    await using _screen = await render(<PricingFixture />, { router: false, locale });
    const dialog = page.getByRole("dialog");
    const add = dialog.getByRole("button", { name: labels[locale].add, exact: true });
    await expect.element(add).toBeEnabled();
    const node = add.element() as HTMLButtonElement;
    const scroller = tableScroller();
    expect(scroller.scrollLeft).toBe(0);
    if (width < 400) expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);
    await expect.poll(() => hitTarget(node) === node).toBe(true);

    // This click cannot scroll in a hidden button because we already verified the hit target.
    await add.click();
    const input = dialog.getByLabelText(labels[locale].input, { exact: true });
    await expect.element(input).toHaveFocus();
    await input.fill("fixture-model");
    await expect.element(input).toHaveValue("fixture-model");
    await userEvent.keyboard("{Escape}");
    await expect.element(page.getByText("Fixture pricing dialog closed")).toBeVisible();
    expect(mocks.write).not.toHaveBeenCalled();

    // Keep the long environment trigger usable before adding any draft.
    await _screen.unmount();
    await using _keyboardScreen = await render(<PricingFixture />, { router: false, locale });
    const secondDestination = dialog.getByRole("button", { name: new RegExp(longName) });
    const destinationNode = secondDestination.element();
    await secondDestination.click();
    const betaItem = page.getByRole("menuitemcheckbox", { name: otherName });
    await expect.element(betaItem).toHaveAttribute("aria-checked", "false");
    await betaItem.click();
    await expect.element(betaItem).toHaveAttribute("aria-checked", "true");
    await userEvent.keyboard("{Escape}");
    await expect.poll(() => document.activeElement === destinationNode).toBe(true);
    await userEvent.keyboard("{Tab}");
    await expect.element(add).toHaveFocus();
    expect(tableScroller().scrollLeft).toBe(0);
    await userEvent.keyboard("{Enter}");
    await expect.element(input).toHaveFocus();
    expect(mocks.write).not.toHaveBeenCalled();
  } finally {
    document.documentElement.classList.toggle("dark", originalDark);
    await act(() => updateUiStylePreferences(previous));
    await page.viewport(viewport.width, viewport.height);
  }
}, 20_000);
