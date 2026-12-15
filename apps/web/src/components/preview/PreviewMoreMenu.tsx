import {
  DEFAULT_PREVIEW_ZOOM_FACTOR, PREVIEW_ZOOM_LEVELS, type DesktopPreviewColorScheme,
} from "@t3tools/contracts";
import { msg, T, useGT, useMessages, Var, type Msg } from "gt-react";
import { useId } from "react";
import { Minus, MoreVertical, Plus as PlusIcon, RotateCcw } from "lucide-react";

import { Button } from "~/components/ui/button";
import {
  Menu,
  MenuItem,
  MenuPopup,
  MenuShortcut,
  MenuRadioGroup,
  MenuRadioItem,
  MenuGroup,
  MenuGroupLabel,
  MenuSeparator,
  MenuSub,
  MenuSubPopup,
  MenuSubTrigger,
  MenuTrigger,
} from "~/components/ui/menu";
import { SharedTooltipTrigger } from "~/components/ui/shared-tooltip";

const COLOR_SCHEME_OPTIONS: ReadonlyArray<{
  value: DesktopPreviewColorScheme;
  label: string | Msg;
}> = [
  { value: "system", label: msg({ context: "color scheme" })`System` },
  { value: "light", label: msg({ context: "color scheme" })`Light` },
  { value: "dark", label: msg({ context: "color scheme" })`Dark` },
];

export interface PreviewMoreMenuActions {
  readonly hardReload: () => void;
  readonly setColorScheme: (colorScheme: DesktopPreviewColorScheme) => void;
  readonly zoomIn: () => void;
  readonly zoomOut: () => void;
  readonly resetZoom: () => void;
  readonly clearCookies: () => void;
  readonly clearCache: () => void;
  readonly openDevTools?: () => void;
  readonly find?: () => void;
}

interface Props {
  enabled: boolean;
  actions: PreviewMoreMenuActions;
  zoomFactor: number;
  colorScheme: DesktopPreviewColorScheme;
  deviceToolbarVisible: boolean;
  onToggleDeviceToolbar: () => void;
  profileName: string | undefined;
  findShortcutLabel?: string | null;
  move?: { readonly label: string; readonly onMove: () => void };
}

const MenuTriggerButton = () => {
  const gt = useGT();
  return (
    <SharedTooltipTrigger
      render={
        <MenuTrigger
          render={
            <Button variant="ghost" size="icon-xs" type="button" aria-label={gt`Preview menu`} />
          }
        />
      }
      label={
        <>
          <T context="more actions menu">More</T>
        </>
      }
    >
      <MoreVertical />
    </SharedTooltipTrigger>
  );
};

export function PreviewMoreMenu({
  enabled,
  actions,
  zoomFactor,
  colorScheme,
  deviceToolbarVisible,
  onToggleDeviceToolbar,
  profileName,
  findShortcutLabel,
  move,
}: Props) {
  const gt = useGT();
  const m = useMessages();
  const zoomGroupLabelId = useId();
  const zoomLabel = `${Math.round(zoomFactor * 100)}%`;
  const disabled = !enabled;
  const zoomTolerance = 0.001;
  const lowestZoom = PREVIEW_ZOOM_LEVELS[0];
  const highestZoom = PREVIEW_ZOOM_LEVELS[PREVIEW_ZOOM_LEVELS.length - 1]!;
  const zoomControl = "size-6 min-h-6 justify-center rounded-sm p-0 data-highlighted:outline-1 data-highlighted:outline-solid data-highlighted:outline-ring data-highlighted:outline-offset-1";
  return (
    <Menu>
      <MenuTriggerButton />
      <MenuPopup align="end" sideOffset={6}>
        {actions.find ? (
          <MenuItem onClick={actions.find} disabled={disabled}>
            <T>Find on page</T>
            {findShortcutLabel ? <MenuShortcut>{findShortcutLabel}</MenuShortcut> : null}
          </MenuItem>
        ) : null}
        <MenuItem onClick={actions.hardReload} disabled={disabled}>
          <T>Hard reload</T>
        </MenuItem>
        {actions.openDevTools ? (
          <MenuItem onClick={actions.openDevTools} disabled={disabled}>
            <T>Open DevTools</T>
          </MenuItem>
        ) : null}
        {move ? <MenuItem onClick={move.onMove}>{move.label}</MenuItem> : null}
        <MenuItem onClick={onToggleDeviceToolbar} disabled={disabled}>
          {deviceToolbarVisible ? gt`Hide device toolbar` : gt`Show device toolbar`}
        </MenuItem>
        <MenuSub>
          <MenuSubTrigger disabled={disabled}>
            <T>Appearance</T>
          </MenuSubTrigger>
          <MenuSubPopup>
            <MenuRadioGroup
              value={colorScheme}
              onValueChange={(value) => actions.setColorScheme(value as DesktopPreviewColorScheme)}
            >
              {COLOR_SCHEME_OPTIONS.map((option) => (
                <MenuRadioItem key={option.value} value={option.value}>
                  {m(option.label)}
                </MenuRadioItem>
              ))}
            </MenuRadioGroup>
          </MenuSubPopup>
        </MenuSub>
        <MenuSeparator />
        <MenuGroup aria-labelledby={zoomGroupLabelId} className="flex items-center justify-between gap-2 px-2 py-1">
          <span id={zoomGroupLabelId} className="text-sm text-foreground">
            <T>Zoom</T>
          </span>
          <div className="flex items-center gap-1">
            <MenuItem
              className={`${zoomControl} border border-border/70`}
              aria-label={gt`Zoom out`}
              disabled={disabled || zoomFactor <= lowestZoom + zoomTolerance}
              closeOnClick={false}
              onClick={actions.zoomOut}
            >
              <Minus aria-hidden />
            </MenuItem>
            <span aria-live="polite" className="min-w-12 text-center text-xs tabular-nums text-muted-foreground">
              {zoomLabel}
            </span>
            <MenuItem
              className={`${zoomControl} border border-border/70`}
              aria-label={gt`Zoom in`}
              disabled={disabled || zoomFactor >= highestZoom - zoomTolerance}
              closeOnClick={false}
              onClick={actions.zoomIn}
            >
              <PlusIcon aria-hidden />
            </MenuItem>
            <MenuItem
              className={zoomControl}
              aria-label={gt`Reset zoom`}
              disabled={disabled || Math.abs(zoomFactor - DEFAULT_PREVIEW_ZOOM_FACTOR) <= zoomTolerance}
              closeOnClick={false}
              onClick={actions.resetZoom}
            >
              <RotateCcw aria-hidden />
            </MenuItem>
          </div>
        </MenuGroup>
        <MenuSeparator />
        <MenuGroup>
          {profileName ? (
            <MenuGroupLabel className="max-w-64">
              <span className="block truncate">
                <T>
                  Profile: <Var>{profileName}</Var>
                </T>
              </span>
            </MenuGroupLabel>
          ) : null}
          <MenuItem onClick={actions.clearCookies}>
            <T>Clear cookies</T>
          </MenuItem>
          <MenuItem onClick={actions.clearCache}>
            <T>Clear cache</T>
          </MenuItem>
        </MenuGroup>
      </MenuPopup>
    </Menu>
  );
}
