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
      settingsValueAtom: (() =>
        mocks.settings) as typeof actual.serverEnvironment.settingsValueAtom,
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

function setupUsage(
  pricesLoaded = true,
  priceOverrides: typeof DEFAULT_SERVER_SETTINGS.usagePriceOverrides = {},
) {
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
  mocks.settings = Atom.make(
    pricesLoaded ? { ...DEFAULT_SERVER_SETTINGS, usagePriceOverrides: priceOverrides } : null,
  );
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
  const container = document.querySelector<HTMLElement>(
    '[data-slot="dialog-popup"] [data-slot="table-container"]',
  );
  if (!container) throw new Error("Usage pricing table missing");
  return container;
}

function hitTarget(element: HTMLElement) {
  const box = element.getBoundingClientRect();
  return document
    .elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
    ?.closest("button");
}

it.each(cases)(
  "offers Add before horizontal table scroll at $width pixels ($style/$locale)",
  async ({ width, style, locale }) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const previous = readUiStylePreferences();
    const originalDark = document.documentElement.classList.contains("dark");
    try {
      setupUsage();
      await page.viewport(width, width > 600 ? 850 : 650);
      document.documentElement.classList.toggle("dark", style === "liquid-glass");
      await act(() =>
        updateUiStylePreferences({
          uiStyle: style,
          reducedMotion: true,
          reducedTransparency: false,
        }),
      );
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
  },
  20_000,
);

const emptyPriceText = {
  en: {
    loaded: "No custom prices or mappings. Add a row to set one.",
    unavailable: "Some environment prices are unavailable.",
  },
  zh: {
    loaded: "还没有自定义价格或映射。添加一行即可设置。",
    unavailable: "部分环境的价格不可用。",
  },
} as const;

const emptyCases = [
  ...cases.map((item) => ({ ...item, availability: "loaded" as const })),
  { ...cases[0], availability: "unavailable" as const },
];

function noticeLineRects(node: Element): DOMRect[] {
  const range = document.createRange();
  range.selectNodeContents(node);
  return Array.from(range.getClientRects()).filter((rect) => rect.width > 0);
}

function noticeFits(node: Element, scroller: HTMLElement): boolean {
  const bounds = scroller.getBoundingClientRect();
  const lines = noticeLineRects(node);
  return (
    lines.length > 0 &&
    lines.every(
      ({ left, right, top, bottom }) =>
        left >= bounds.left - 1 &&
        right <= bounds.right + 1 &&
        top >= 0 &&
        bottom <= window.innerHeight,
    )
  );
}

it.each(emptyCases)(
  "shows the whole $availability price notice without scrolling ($width px, $locale)",
  async ({ width, style, locale, availability }) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const previous = readUiStylePreferences();
    const originalDark = document.documentElement.classList.contains("dark");
    try {
      setupUsage(availability === "loaded");
      await page.viewport(width, width > 600 ? 850 : 650);
      document.documentElement.classList.toggle("dark", style === "liquid-glass");
      await act(() =>
        updateUiStylePreferences({
          uiStyle: style,
          reducedMotion: true,
          reducedTransparency: false,
        }),
      );
      await using _screen = await render(<PricingFixture />, { router: false, locale });
      const dialog = page.getByRole("dialog");
      const notice = dialog.getByText(emptyPriceText[locale][availability], { exact: true });
      await expect.element(notice).toBeInTheDocument();
      const scroller = tableScroller();
      expect(scroller.scrollLeft).toBe(0);
      if (width < 400) expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);
      await expect.poll(() => noticeFits(notice.element(), scroller)).toBe(true);
      expect(scroller.scrollLeft).toBe(0);

      // Creating a local draft restores the normal seven-column body with no stale notice.
      await dialog.getByRole("button", { name: labels[locale].add, exact: true }).click();
      await expect
        .element(dialog.getByLabelText(labels[locale].input, { exact: true }))
        .toHaveFocus();
      await expect.element(notice).not.toBeInTheDocument();
      expect(scroller.querySelector("[data-row-id]")?.children.length).toBe(7);
      if (width < 400) expect(scroller.scrollWidth).toBeGreaterThan(scroller.clientWidth);
      expect(mocks.write).not.toHaveBeenCalled();
    } finally {
      document.documentElement.classList.toggle("dark", originalDark);
      await act(() => updateUiStylePreferences(previous));
      await page.viewport(viewport.width, viewport.height);
    }
  },
  20_000,
);

const removeDraftCases = [
  { width: 390, style: "flat" },
  { width: 390, style: "liquid-glass" },
] as const;

async function exercisePriceDraftRemoval(capture?: (state: "before" | "after") => Promise<void>) {
  const dialog = page.getByRole("dialog");
  const add = dialog.getByRole("button", { name: "Add model price", exact: true });
  const input = dialog.getByLabelText("New model ID", { exact: true });
  (add.element() as HTMLButtonElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(input).toHaveFocus();
  await input.fill("temporary-fixture-model");
  const remove = dialog.getByRole("button", { name: "Remove new model", exact: true });
  (remove.element() as HTMLButtonElement).focus();
  await expect.element(remove).toHaveFocus();
  await capture?.("before");

  await userEvent.keyboard("{Enter}");
  await expect.element(input).not.toBeInTheDocument();
  await expect.element(add, { timeout: 1_000 }).toHaveFocus();
  await expect.element(dialog.getByText(emptyPriceText.en.loaded)).toBeVisible();
  expect(mocks.write).not.toHaveBeenCalled();
  await capture?.("after");

  await userEvent.keyboard("{Enter}");
  await expect.element(input).toHaveFocus();
  await expect.element(input).toHaveValue("");
  expect(mocks.write).not.toHaveBeenCalled();
}

it.each(removeDraftCases)(
  "returns keyboard focus to Add when a price draft is removed ($width px, $style)",
  async ({ width, style }) => {
    const viewport = { width: window.innerWidth, height: window.innerHeight };
    const previous = readUiStylePreferences();
    const originalDark = document.documentElement.classList.contains("dark");
    try {
      setupUsage();
      await page.viewport(width, 760);
      document.documentElement.classList.toggle("dark", style === "liquid-glass");
      await act(() =>
        updateUiStylePreferences({
          uiStyle: style,
          reducedMotion: true,
          reducedTransparency: false,
        }),
      );
      await using _screen = await render(<PricingFixture />, { router: false, locale: "en" });
      await exercisePriceDraftRemoval();
    } finally {
      document.documentElement.classList.toggle("dark", originalDark);
      await act(() => updateUiStylePreferences(previous));
      await page.viewport(viewport.width, viewport.height);
    }
  },
);

it("keeps keyboard focus on reset and undo for a saved price", async () => {
  setupUsage(true, {
    "saved-fixture-model": { inputCostPerMillionTokens: 1, outputCostPerMillionTokens: 2 },
  });
  await using _screen = await render(<PricingFixture />, { router: false, locale: "en" });
  const dialog = page.getByRole("dialog");
  const reset = dialog.getByRole("button", {
    name: "Reset price for saved-fixture-model to automatic",
    exact: true,
  });
  const undo = dialog.getByRole("button", {
    name: "Undo reset for saved-fixture-model",
    exact: true,
  });
  (reset.element() as HTMLButtonElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(undo).toHaveFocus();
  await userEvent.keyboard("{Enter}");
  await expect.element(reset).toHaveFocus();
  expect(mocks.write).not.toHaveBeenCalled();
});

it("keeps other unsaved prices when keyboard removes one row", async () => {
  const viewport = { width: window.innerWidth, height: window.innerHeight };
  const previous = readUiStylePreferences();
  try {
    setupUsage();
    await page.viewport(390, 760);
    await act(() => updateUiStylePreferences({ uiStyle: "flat", reducedMotion: true }));
    await using _screen = await render(<PricingFixture />, { router: false, locale: "en" });
    const dialog = page.getByRole("dialog");
    const add = dialog.getByRole("button", { name: "Add model price", exact: true });
    const model = dialog.getByLabelText("New model ID", { exact: true });
    (add.element() as HTMLButtonElement).focus();
    await userEvent.keyboard("{Enter}");
    const discarded = model.nth(0);
    await expect.element(discarded).toHaveFocus();
    await discarded.fill("fixture-discarded-price");
    (add.element() as HTMLButtonElement).focus();
    await userEvent.keyboard("{Enter}");
    const retained = model.nth(1);
    await expect.element(retained).toHaveFocus();
    await retained.fill("fixture-retained-price");
    await userEvent.keyboard("{Shift>}{Tab}{/Shift}");
    const firstRemove = dialog
      .getByRole("button", { name: "Remove new model", exact: true })
      .nth(0);
    await expect.element(firstRemove).toHaveFocus();
    await userEvent.keyboard("{Enter}");

    await expect.element(model).toHaveValue("fixture-retained-price");
    await expect.element(add, { timeout: 1_000 }).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(model.nth(1)).toHaveFocus();
    await expect.element(model.nth(1)).toHaveValue("");
    await expect.element(model.nth(0)).toHaveValue("fixture-retained-price");
    expect(mocks.write).not.toHaveBeenCalled();
  } finally {
    await act(() => updateUiStylePreferences(previous));
    await page.viewport(viewport.width, viewport.height);
  }
});
