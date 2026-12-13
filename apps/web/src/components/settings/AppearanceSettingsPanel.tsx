import { Radio as RadioPrimitive } from "@base-ui/react/radio";
import { RadioGroup as RadioGroupPrimitive } from "@base-ui/react/radio-group";
import type { CSSProperties } from "react";
import { useState } from "react";
import { msg, useGT, useMessages, type Msg } from "gt-react";
import {
  DEFAULT_ENVIRONMENT_IDENTIFICATION_MODE,
  DEFAULT_UNIFIED_SETTINGS,
  type ChatWidth,
  type HtmlPreviewWidth,
  type EffortDisplay,
  type EnvironmentIdentificationMode,
  MAX_APPEARANCE_CONTRAST,
  MAX_GLASS_OPACITY,
  MAX_PANEL_ANIMATION_DURATION_MS,
  MIN_APPEARANCE_CONTRAST,
  MIN_GLASS_OPACITY,
  MIN_PANEL_ANIMATION_DURATION_MS,
} from "@t3tools/contracts/settings";
import {
  resolveSidebarStageBackdropVariant,
  type SidebarStageBackdropVariant,
  useEnvironmentStageLabel,
} from "../SidebarStageBackdrop";
import { useCustomThemes } from "../../hooks/useCustomThemes";
import { CUSTOM_FRONTEND_META } from "../../workspace/buildMeta";
import { setExtensionEnabled, useExtensionFlags } from "../../workspace/extensionRegistry";
import { OpticalRefractionBench } from "../../workspace/OpticalRefractionBench";
import {
  T3GlassLens,
  useWebGL2GlassActive,
} from "../../workspace/liquid-glass-ui/T3LiquidGlassAdapter";
import { useUiStyle } from "../../workspace/uiStyleStore";
import { exportWorkspaceConfigJson } from "../../workspace/workspaceBackup";
import { useEnvironmentIdentificationMode } from "../../hooks/useSettings";
import { useTheme } from "../../hooks/useTheme";
import { useScopedSettings, useUpdateScopedSettings } from "./useScopedSettings";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Switch } from "../ui/switch";
import { ThemeLibrary } from "./ThemeSettings";
import {
  SettingResetButton,
  SettingsPageContainer,
  SettingsRow,
  SettingsSection,
} from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";
import { AdvancedSettings } from "./AdvancedSettings";
import { PanelAnimationsPreview } from "./PanelAnimationsPreview";
import { TypographySection } from "./TypographySettings";
import { ThreadDetailsItemsRow } from "./ThreadDetailsItemsRow";
import { SidebarRowLayoutRow } from "./SidebarRowLayoutRow";

const ENVIRONMENT_IDENTIFICATION_LABELS: Record<EnvironmentIdentificationMode, string> = {
  artwork: msg("Artwork"),
  "nightly-artwork": msg("Nightly artwork"),
  "dev-artwork": msg("Dev artwork"),
  pill: msg("Version pill"),
  none: msg("None"),
};

// The default "artwork" follows the running channel, so it is labeled as that channel's art,
// or as "None" on Latest. The other channel's art is offered as a fixed choice.
function environmentIdentificationOptions(
  stageVariant: SidebarStageBackdropVariant | null,
): ReadonlyArray<readonly [EnvironmentIdentificationMode, string]> {
  if (stageVariant === "dev") {
    return [
      ["artwork", msg("Dev artwork")],
      ["nightly-artwork", msg("Nightly artwork")],
      ["pill", msg("Version pill")],
      ["none", msg("None")],
    ];
  }
  if (stageVariant === "nightly") {
    return [
      ["artwork", msg("Nightly artwork")],
      ["dev-artwork", msg("Dev artwork")],
      ["pill", msg("Version pill")],
      ["none", msg("None")],
    ];
  }
  return [
    ["artwork", msg("None")],
    ["nightly-artwork", msg("Nightly artwork")],
    ["dev-artwork", msg("Dev artwork")],
  ];
}

const CHAT_WIDTH_LABELS: Record<ChatWidth, string | Msg> = {
  comfortable: msg("Comfortable"),
  wide: msg("Wide"),
  full: msg({ context: "chat width" })`Full`,
};

const HTML_PREVIEW_WIDTH_LABELS: Record<HtmlPreviewWidth, string | Msg> = {
  chat: msg({ context: "HTML preview width" })`Match chat`,
  wide: CHAT_WIDTH_LABELS.wide,
  full: CHAT_WIDTH_LABELS.full,
};

const EFFORT_DISPLAY_LABELS: Record<EffortDisplay, string | Msg> = {
  label: msg({ context: "show effort as a word" })`Word`,
  bars: msg({ context: "show effort as bars" })`Bars`,
};

export function AppearanceSettingsPanel() {
  const searchableSetting = useSearchableSetting();
  const {
    appearanceMode,
    refreshTheme,
    resolvedTheme,
    setAppearanceMode,
    setTheme,
    setThemeHalf,
    theme,
    themeHalves,
  } = useTheme();
  const gt = useGT();
  const m = useMessages();
  const customThemes = useCustomThemes();
  const extensionFlags = useExtensionFlags();
  const {
    uiStyle,
    reducedTransparency,
    reducedMotion,
    chatBubbleTheme,
    setUiStyle,
    setReducedTransparency,
    setReducedMotion,
    setChatBubbleTheme,
  } = useUiStyle();
  const webglGlassActive = useWebGL2GlassActive();
  const [isImportThemeOpen, setIsImportThemeOpen] = useState(false);
  const settings = useScopedSettings();
  const updateSettings = useUpdateScopedSettings();
  const environmentStageLabel = useEnvironmentStageLabel();
  const environmentStageVariant = resolveSidebarStageBackdropVariant(environmentStageLabel);
  const environmentIdentificationOptionList =
    environmentIdentificationOptions(environmentStageVariant);
  const environmentIdentificationLabel = m(
    environmentIdentificationOptionList.find(
      ([value]) => value === settings.environmentIdentificationMode,
    )?.[1] ?? ENVIRONMENT_IDENTIFICATION_LABELS[settings.environmentIdentificationMode],
  );
  const effectiveEnvironmentIdentificationMode = useEnvironmentIdentificationMode();
  const themeHidesEnvironmentArtwork =
    effectiveEnvironmentIdentificationMode === "pill" &&
    resolveSidebarStageBackdropVariant(
      environmentStageLabel,
      settings.environmentIdentificationMode,
    ) !== null;
  const environmentIdentificationDescription = themeHidesEnvironmentArtwork
    ? environmentStageVariant
      ? gt`Only built-in themes show artwork, so this theme shows the version pill.`
      : gt`Only built-in themes show artwork.`
    : environmentStageVariant
      ? gt`Choose how Dev and Nightly environments are identified.`
      : gt`Show Dev or Nightly artwork in the sidebar header.`;
  const glassOpacityRatio =
    (settings.glassOpacity - MIN_GLASS_OPACITY) / (MAX_GLASS_OPACITY - MIN_GLASS_OPACITY);
  const glassOpacitySliderStyle = {
    "--settings-slider-progress": `${glassOpacityRatio * 100}%`,
    "--settings-slider-fill-offset": `${0.5 - glassOpacityRatio}rem`,
  } as CSSProperties;
  const appearanceContrastRatio =
    (settings.appearanceContrast - MIN_APPEARANCE_CONTRAST) /
    (MAX_APPEARANCE_CONTRAST - MIN_APPEARANCE_CONTRAST);
  const appearanceContrastSliderStyle = {
    "--settings-slider-progress": `${appearanceContrastRatio * 100}%`,
    "--settings-slider-fill-offset": `${0.5 - appearanceContrastRatio}rem`,
  } as CSSProperties;
  const panelAnimationDurationRatio =
    (settings.panelAnimationDurationMs - MIN_PANEL_ANIMATION_DURATION_MS) /
    (MAX_PANEL_ANIMATION_DURATION_MS - MIN_PANEL_ANIMATION_DURATION_MS);
  const panelAnimationDurationSliderStyle = {
    "--settings-slider-progress": `${panelAnimationDurationRatio * 100}%`,
    "--settings-slider-fill-offset": `${0.5 - panelAnimationDurationRatio}rem`,
  } as CSSProperties;

  return (
    <SettingsPageContainer>
      <SettingsSection id="appearance" title={gt`Colors & themes`} variant="plain" hideTitle>
        <div id={searchableSetting("theme").id}>
          <ThemeLibrary
            appearanceMode={appearanceMode}
            customThemes={customThemes}
            initialAppearance={resolvedTheme}
            refreshTheme={refreshTheme}
            isImportOpen={isImportThemeOpen}
            setAppearanceMode={setAppearanceMode}
            setTheme={setTheme}
            setThemeHalf={setThemeHalf}
            theme={theme}
            themeHalves={themeHalves}
            onImportOpenChange={setIsImportThemeOpen}
          />
        </div>
      </SettingsSection>

      <SettingsSection id="appearance-interface" title={gt`Interface`}>
        <SettingsRow
          id="setting-ui-style"
          title={gt`UI style`}
          description={gt`Switch between T3 Flat and Liquid Glass (CSS material approximation for web and Electron). Independent of light, dark, and custom themes.`}
          resetAction={
            uiStyle !== "flat" ? (
              <SettingResetButton
                ariaLabel={gt`Reset UI style to T3 Flat`}
                onClick={() => setUiStyle("flat")}
              />
            ) : null
          }
          control={
            <RadioGroupPrimitive
              value={uiStyle}
              onValueChange={setUiStyle}
              aria-label={gt`UI style`}
              data-glass-host={webglGlassActive ? "" : undefined}
              className={
                webglGlassActive
                  ? "relative isolate inline-flex items-center gap-1 rounded-full bg-black/[0.05] p-1 dark:bg-white/[0.08]"
                  : "relative isolate inline-flex items-center rounded-lg border border-border/70 bg-muted/50 p-0.5"
              }
            >
              <T3GlassLens value={uiStyle} />
              <RadioPrimitive.Root
                render={<button type="button" />}
                nativeButton
                value="flat"
                className={
                  uiStyle === "flat"
                    ? "relative rounded-full px-3 py-1 text-xs font-semibold text-foreground transition-colors focus-visible:outline-2 focus-visible:outline-ring"
                    : "relative rounded-full px-3 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                }
              >
                {uiStyle === "flat" ? (
                  <span
                    data-glass-highlight=""
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-full bg-background shadow-xs dark:bg-card [[data-glass-moving]_&]:opacity-0"
                  />
                ) : null}
                <span className="relative z-20">{gt`T3 Flat`}</span>
              </RadioPrimitive.Root>
              <RadioPrimitive.Root
                render={<button type="button" />}
                nativeButton
                value="liquid-glass"
                className={
                  uiStyle === "liquid-glass"
                    ? "relative rounded-full px-3 py-1 text-xs font-semibold text-foreground transition-colors focus-visible:outline-2 focus-visible:outline-ring"
                    : "relative rounded-full px-3 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                }
              >
                {uiStyle === "liquid-glass" ? (
                  <span
                    data-glass-highlight=""
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-full bg-background shadow-xs dark:bg-card [[data-glass-moving]_&]:opacity-0"
                  />
                ) : null}
                <span className="relative z-20">{gt`Liquid Glass`}</span>
              </RadioPrimitive.Root>
            </RadioGroupPrimitive>
          }
        />

        {uiStyle === "liquid-glass" ? (
          <>
            <SettingsRow
              id="setting-reduced-transparency"
              title={gt`Reduce transparency`}
              description={gt`Replace translucent glass surfaces with solid high-contrast surfaces to improve legibility and reduce GPU work.`}
              control={
                <Switch
                  aria-label={gt`Reduce transparency`}
                  checked={reducedTransparency}
                  onCheckedChange={setReducedTransparency}
                />
              }
            />
            <OpticalRefractionBench />
          </>
        ) : null}

        <SettingsRow
          id="setting-reduced-motion"
          title={gt`Reduce motion`}
          description={gt`Disable non-essential interface transitions and animations across workspace surfaces.`}
          control={
            <Switch
              aria-label={gt`Reduce motion`}
              checked={reducedMotion}
              onCheckedChange={setReducedMotion}
            />
          }
        />

        <SettingsRow
          id="setting-chat-bubble-theme"
          title={gt`Conversation bubble style`}
          description={gt`Independent of UI style. Switch user message bubbles between T3 default and iMessage-inspired rounded bubbles.`}
          control={
            <RadioGroupPrimitive
              value={chatBubbleTheme}
              onValueChange={setChatBubbleTheme}
              aria-label={gt`Conversation bubble style`}
              data-glass-host={webglGlassActive ? "" : undefined}
              className="relative isolate inline-flex items-center rounded-lg border border-border/70 bg-muted/50 p-0.5"
            >
              <T3GlassLens value={chatBubbleTheme} />
              <RadioPrimitive.Root
                render={<button type="button" />}
                nativeButton
                value="default"
                className={
                  chatBubbleTheme === "default"
                    ? "relative rounded-md px-2.5 py-1 text-xs font-medium text-foreground transition-colors focus-visible:outline-2 focus-visible:outline-ring"
                    : "relative rounded-md px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                }
              >
                {chatBubbleTheme === "default" ? (
                  <span
                    data-glass-highlight=""
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-md bg-background shadow-xs [[data-glass-moving]_&]:opacity-0"
                  />
                ) : null}
                <span className="relative z-20">{gt`Default`}</span>
              </RadioPrimitive.Root>
              <RadioPrimitive.Root
                render={<button type="button" />}
                nativeButton
                value="imessage"
                className={
                  chatBubbleTheme === "imessage"
                    ? "relative rounded-md px-2.5 py-1 text-xs font-medium text-foreground transition-colors focus-visible:outline-2 focus-visible:outline-ring"
                    : "relative rounded-md px-2.5 py-1 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                }
              >
                {chatBubbleTheme === "imessage" ? (
                  <span
                    data-glass-highlight=""
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 rounded-md bg-background shadow-xs [[data-glass-moving]_&]:opacity-0"
                  />
                ) : null}
                <span className="relative z-20">{gt`iMessage`}</span>
              </RadioPrimitive.Root>
            </RadioGroupPrimitive>
          }
        />

        <SettingsRow
          {...searchableSetting("setting-appearance-contrast")}
          description={gt`Adjust the contrast of colors and borders across the interface.`}
          resetAction={
            settings.appearanceContrast !== DEFAULT_UNIFIED_SETTINGS.appearanceContrast ? (
              <SettingResetButton
                ariaLabel={gt`Reset contrast to default`}
                onClick={() =>
                  updateSettings({
                    appearanceContrast: DEFAULT_UNIFIED_SETTINGS.appearanceContrast,
                  })
                }
              />
            ) : null
          }
          control={
            <div className="flex w-full items-center gap-3 sm:w-52">
              <output
                className="min-w-12 rounded-md bg-muted px-2 py-1 text-center font-mono text-xs font-medium tabular-nums text-foreground"
                htmlFor="appearance-contrast"
              >
                {settings.appearanceContrast}%
              </output>
              <input
                aria-label={gt`Contrast`}
                className="settings-slider min-w-0 flex-1"
                id="appearance-contrast"
                max={MAX_APPEARANCE_CONTRAST}
                min={MIN_APPEARANCE_CONTRAST}
                onChange={(event) => {
                  const appearanceContrast = Number(event.currentTarget.value);
                  if (
                    Number.isInteger(appearanceContrast) &&
                    appearanceContrast >= MIN_APPEARANCE_CONTRAST &&
                    appearanceContrast <= MAX_APPEARANCE_CONTRAST
                  ) {
                    updateSettings({ appearanceContrast });
                  }
                }}
                step={5}
                style={appearanceContrastSliderStyle}
                type="range"
                value={settings.appearanceContrast}
              />
            </div>
          }
        />

        <SettingsRow
          {...searchableSetting("setting-glass-opacity")}
          description={gt`Higher values make menus, dialogs, and the composer more solid.`}
          resetAction={
            settings.glassOpacity !== DEFAULT_UNIFIED_SETTINGS.glassOpacity ? (
              <SettingResetButton
                ariaLabel={gt`Reset glass opacity to default`}
                onClick={() =>
                  updateSettings({ glassOpacity: DEFAULT_UNIFIED_SETTINGS.glassOpacity })
                }
              />
            ) : null
          }
          control={
            <div className="flex w-full items-center gap-3 sm:w-52">
              <output
                className="min-w-12 rounded-md bg-muted px-2 py-1 text-center font-mono text-xs font-medium tabular-nums text-foreground"
                htmlFor="glass-opacity"
              >
                {settings.glassOpacity}%
              </output>
              <input
                aria-label={gt`Glass opacity`}
                className="settings-slider min-w-0 flex-1"
                id="glass-opacity"
                max={MAX_GLASS_OPACITY}
                min={MIN_GLASS_OPACITY}
                onChange={(event) => {
                  const glassOpacity = Number(event.currentTarget.value);
                  if (
                    Number.isInteger(glassOpacity) &&
                    glassOpacity >= MIN_GLASS_OPACITY &&
                    glassOpacity <= MAX_GLASS_OPACITY
                  ) {
                    updateSettings({ glassOpacity });
                  }
                }}
                step={5}
                style={glassOpacitySliderStyle}
                type="range"
                value={settings.glassOpacity}
              />
            </div>
          }
        />

        <SettingsRow
          {...searchableSetting("chat-width")}
          description={gt`Set how wide messages and the composer can grow on large screens.`}
          resetAction={
            settings.chatWidth !== DEFAULT_UNIFIED_SETTINGS.chatWidth ? (
              <SettingResetButton
                ariaLabel={gt`Reset chat width to default`}
                onClick={() => updateSettings({ chatWidth: DEFAULT_UNIFIED_SETTINGS.chatWidth })}
              />
            ) : null
          }
          control={
            <div className="w-full sm:w-40">
              <Select
                value={settings.chatWidth}
                onValueChange={(value) => {
                  if (value === "comfortable" || value === "wide" || value === "full")
                    updateSettings({ chatWidth: value });
                }}
              >
                <SelectTrigger size="sm" className="w-full min-w-0" aria-label={gt`Chat width`}>
                  <SelectValue>{m(CHAT_WIDTH_LABELS[settings.chatWidth])}</SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  <SelectItem value="comfortable">{gt`Comfortable (default)`}</SelectItem>
                  <SelectItem value="wide">{m(CHAT_WIDTH_LABELS.wide)}</SelectItem>
                  <SelectItem value="full">{m(CHAT_WIDTH_LABELS.full)}</SelectItem>
                </SelectPopup>
              </Select>
            </div>
          }
        />
        <SettingsRow
          {...searchableSetting("html-preview-width")}
          description={gt`Let HTML previews in a chat grow wider than its messages, which stay centered.`}
          resetAction={
            settings.htmlPreviewWidth !== DEFAULT_UNIFIED_SETTINGS.htmlPreviewWidth ? (
              <SettingResetButton
                ariaLabel={gt`Reset HTML preview width to default`}
                onClick={() =>
                  updateSettings({ htmlPreviewWidth: DEFAULT_UNIFIED_SETTINGS.htmlPreviewWidth })
                }
              />
            ) : null
          }
          control={
            <div className="w-full sm:w-40">
              <Select
                value={settings.htmlPreviewWidth}
                onValueChange={(value) => {
                  if (value === "chat" || value === "wide" || value === "full")
                    updateSettings({ htmlPreviewWidth: value });
                }}
              >
                <SelectTrigger
                  size="sm"
                  className="w-full min-w-0"
                  aria-label={gt`HTML preview width`}
                >
                  <SelectValue>
                    {m(HTML_PREVIEW_WIDTH_LABELS[settings.htmlPreviewWidth])}
                  </SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  <SelectItem value="chat">{gt`Match chat (default)`}</SelectItem>
                  <SelectItem value="wide">{m(HTML_PREVIEW_WIDTH_LABELS.wide)}</SelectItem>
                  <SelectItem value="full">{m(HTML_PREVIEW_WIDTH_LABELS.full)}</SelectItem>
                </SelectPopup>
              </Select>
            </div>
          }
        />
        <ThreadDetailsItemsRow />
        <SidebarRowLayoutRow />
        <SettingsRow
          {...searchableSetting("effort-display")}
          description={gt`Show reasoning effort in the composer as its name, such as High, or as bars.`}
          resetAction={
            settings.effortDisplay !== DEFAULT_UNIFIED_SETTINGS.effortDisplay ? (
              <SettingResetButton
                ariaLabel={gt`Reset effort display to default`}
                onClick={() =>
                  updateSettings({ effortDisplay: DEFAULT_UNIFIED_SETTINGS.effortDisplay })
                }
              />
            ) : null
          }
          control={
            <div className="w-full sm:w-40">
              <Select
                value={settings.effortDisplay}
                onValueChange={(value) => {
                  if (value === "bars" || value === "label")
                    updateSettings({ effortDisplay: value });
                }}
              >
                <SelectTrigger size="sm" className="w-full min-w-0" aria-label={gt`Effort display`}>
                  <SelectValue>{m(EFFORT_DISPLAY_LABELS[settings.effortDisplay])}</SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  <SelectItem value="label">{gt`Word (default)`}</SelectItem>
                  <SelectItem value="bars">{m(EFFORT_DISPLAY_LABELS.bars)}</SelectItem>
                </SelectPopup>
              </Select>
            </div>
          }
        />
        <SettingsRow
          {...searchableSetting("math-rendering")}
          description={gt`Typeset LaTeX math, such as $x^2$ or \\[x^2\\], in messages and Markdown previews. The composer keeps TeX source editable.`}
          resetAction={
            settings.mathRenderingEnabled !== DEFAULT_UNIFIED_SETTINGS.mathRenderingEnabled ? (
              <SettingResetButton
                ariaLabel={gt`Reset math rendering to default`}
                onClick={() =>
                  updateSettings({
                    mathRenderingEnabled: DEFAULT_UNIFIED_SETTINGS.mathRenderingEnabled,
                  })
                }
              />
            ) : null
          }
          control={
            <Switch
              checked={settings.mathRenderingEnabled}
              onCheckedChange={(checked) =>
                updateSettings({ mathRenderingEnabled: Boolean(checked) })
              }
              aria-label={gt`Render math`}
            />
          }
        />
        <AdvancedSettings
          targetIds={[
            searchableSetting("panel-animations").id,
            searchableSetting("environment-identification").id,
            // Environment identification's search result lands on this section.
            "appearance-interface",
            searchableSetting("composer-context").id,
          ]}
        >
          <SettingsRow
            {...searchableSetting("panel-animations")}
            description={gt`Set how fast panels open and close.`}
            control={
              <div className="grid w-full grid-cols-[5rem_minmax(0,1fr)] items-center gap-3 sm:w-auto sm:grid-cols-[7rem_13rem] sm:gap-4">
                <PanelAnimationsPreview durationMs={settings.panelAnimationDurationMs} />
                <div className="flex w-full items-center gap-3">
                  <output
                    className="min-w-16 rounded-md bg-muted px-2 py-1 text-center font-mono text-xs font-medium tabular-nums text-foreground"
                    htmlFor="panel-animation-duration"
                  >
                    {settings.panelAnimationDurationMs} ms
                  </output>
                  <input
                    aria-label={gt`Panel animation duration`}
                    className="settings-slider min-w-0 flex-1"
                    id="panel-animation-duration"
                    max={MAX_PANEL_ANIMATION_DURATION_MS}
                    min={MIN_PANEL_ANIMATION_DURATION_MS}
                    onChange={(event) => {
                      const panelAnimationDurationMs = Number(event.currentTarget.value);
                      if (
                        Number.isInteger(panelAnimationDurationMs) &&
                        panelAnimationDurationMs >= MIN_PANEL_ANIMATION_DURATION_MS &&
                        panelAnimationDurationMs <= MAX_PANEL_ANIMATION_DURATION_MS
                      ) {
                        updateSettings({ panelAnimationDurationMs });
                      }
                    }}
                    step={25}
                    style={panelAnimationDurationSliderStyle}
                    type="range"
                    value={settings.panelAnimationDurationMs}
                  />
                </div>
              </div>
            }
            resetAction={
              settings.panelAnimationDurationMs !==
              DEFAULT_UNIFIED_SETTINGS.panelAnimationDurationMs ? (
                <SettingResetButton
                  ariaLabel={gt`Reset panel animations to default`}
                  onClick={() =>
                    updateSettings({
                      panelAnimationDurationMs: DEFAULT_UNIFIED_SETTINGS.panelAnimationDurationMs,
                    })
                  }
                />
              ) : null
            }
          />
          <SettingsRow
            {...searchableSetting("environment-identification")}
            description={environmentIdentificationDescription}
            resetAction={
              settings.environmentIdentificationMode !== DEFAULT_ENVIRONMENT_IDENTIFICATION_MODE ? (
                <SettingResetButton
                  ariaLabel={gt`Reset environment identification to default`}
                  onClick={() =>
                    updateSettings({
                      environmentIdentificationMode: DEFAULT_ENVIRONMENT_IDENTIFICATION_MODE,
                    })
                  }
                />
              ) : null
            }
            control={
              <Select
                value={settings.environmentIdentificationMode}
                onValueChange={(value) => {
                  const option = environmentIdentificationOptionList.find(
                    ([optionValue]) => optionValue === value,
                  );
                  if (option) updateSettings({ environmentIdentificationMode: option[0] });
                }}
              >
                <SelectTrigger
                  size="sm"
                  className="w-full sm:w-40"
                  aria-label={gt`Environment identification`}
                >
                  <SelectValue>{environmentIdentificationLabel}</SelectValue>
                </SelectTrigger>
                <SelectPopup align="end" alignItemWithTrigger={false}>
                  {environmentIdentificationOptionList.map(([value, label]) => (
                    <SelectItem hideIndicator key={value} value={value}>
                      {m(label)}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            }
          />
          <SettingsRow
            {...searchableSetting("composer-context")}
            description={gt`Keep branch and worktree controls below the composer after a thread starts.`}
            resetAction={
              settings.persistComposerContextStrip !==
              DEFAULT_UNIFIED_SETTINGS.persistComposerContextStrip ? (
                <SettingResetButton
                  ariaLabel={gt`Reset composer context to default`}
                  onClick={() =>
                    updateSettings({
                      persistComposerContextStrip:
                        DEFAULT_UNIFIED_SETTINGS.persistComposerContextStrip,
                    })
                  }
                />
              ) : null
            }
            control={
              <Switch
                checked={settings.persistComposerContextStrip}
                onCheckedChange={(checked) =>
                  updateSettings({ persistComposerContextStrip: Boolean(checked) })
                }
                aria-label={gt`Keep composer context visible in active threads`}
              />
            }
          />
        </AdvancedSettings>
      </SettingsSection>

      <TypographySection />

      <SettingsSection id="appearance-extensions" title={gt`Workspace extensions`}>
        <SettingsRow
          id="setting-ext-nav-rail"
          title={gt`Left icon navigation rail`}
          description={gt`Pin a compact 44px icon rail on the far left for one-click access to Home, Spaces, Board, and Review Center.`}
          control={
            <Switch
              aria-label={gt`Left icon navigation rail`}
              checked={extensionFlags.navRail}
              onCheckedChange={(checked) => setExtensionEnabled("navRail", Boolean(checked))}
            />
          }
        />
        <SettingsRow
          id="setting-ext-home"
          title={gt`Home decision workspace`}
          description={gt`Show Home navigation entry. Disabling hides the entry without deleting saved data.`}
          control={
            <Switch
              aria-label={gt`Home decision workspace`}
              checked={extensionFlags.home}
              onCheckedChange={(checked) => setExtensionEnabled("home", Boolean(checked))}
            />
          }
        />
        <SettingsRow
          id="setting-ext-spaces"
          title={gt`Spaces project workspaces`}
          description={gt`Show persistent project Spaces and Agent Harness settings.`}
          control={
            <Switch
              aria-label={gt`Spaces project workspaces`}
              checked={extensionFlags.spaces}
              onCheckedChange={(checked) => setExtensionEnabled("spaces", Boolean(checked))}
            />
          }
        />
        <SettingsRow
          id="setting-ext-review-center"
          title={gt`Review center & Design feedback`}
          description={gt`Show Review Center entry for diff comments and visual design annotations.`}
          control={
            <Switch
              aria-label={gt`Review center & Design feedback`}
              checked={extensionFlags.reviewCenter}
              onCheckedChange={(checked) => setExtensionEnabled("reviewCenter", Boolean(checked))}
            />
          }
        />
        <SettingsRow
          id="setting-ext-project-pulse"
          title={gt`Project Pulse in Usage`}
          description={gt`Display real-time per-project activity summary at the bottom of the Usage page.`}
          control={
            <Switch
              aria-label={gt`Project Pulse in Usage`}
              checked={extensionFlags.projectPulse}
              onCheckedChange={(checked) => setExtensionEnabled("projectPulse", Boolean(checked))}
            />
          }
        />
        <SettingsRow
          id="setting-custom-frontend-meta"
          title={gt`Custom frontend build`}
          description={gt`${CUSTOM_FRONTEND_META.edition} ${CUSTOM_FRONTEND_META.version} · Upstream ${CUSTOM_FRONTEND_META.upstreamBaseline} · Use View -> Restore Bundled Frontend to revert.`}
          control={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(exportWorkspaceConfigJson());
                }}
                className="rounded-md border border-border bg-background px-2 py-1 text-2xs font-medium text-foreground transition-colors hover:bg-accent"
              >
                {gt`Copy config JSON`}
              </button>
              <span className="rounded-md bg-muted px-2 py-1 font-mono text-2xs text-muted-foreground">
                {CUSTOM_FRONTEND_META.version}
              </span>
            </div>
          }
        />
      </SettingsSection>
    </SettingsPageContainer>
  );
}
