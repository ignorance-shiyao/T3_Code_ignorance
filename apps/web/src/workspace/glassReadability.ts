export const GLASS_OVERLAYS = [
  '[data-slot="popover-popup"]',
  '[data-slot="menu-popup"]',
  '[data-slot="select-popup"]',
  '[data-slot="combobox-popup"]',
  '[data-slot="autocomplete-popup"]',
  '[data-slot="tooltip-popup"]',
  '[data-slot="toast-popup"]',
  '[data-slot="toast"]',
  '[data-slot="toast-viewport"] > [data-position]',
  '[data-usage-chart-tooltip="true"]',
].join(",");

const busySurface = [
  GLASS_OVERLAYS,
  '[data-sidebar="sidebar"]',
  "[data-thread-details-card]",
  "[data-chat-composer-stack]",
  ".chat-content-lane",
  "[data-right-panel-surface-content]",
  "[data-settings-navigation]",
  '[data-slot="settings-group"]',
  ".ade-glass-surface",
  "button, a, input, textarea, select, [contenteditable], [role=button], [role=menuitem]",
  "p, li, table, pre, code, label, h1, h2, h3, h4, h5, h6",
  "img, svg, canvas, video, iframe, webview, .xterm, .recharts-wrapper",
].join(",");

// Only a positively identified quiet backdrop gets clear glass. Inert or inaccessible
// content, other popups and positions outside the viewport retain the protective fill.
export function hasQuietBackdrop(overlay: HTMLElement): boolean {
  const rect = overlay.getBoundingClientRect();
  if (
    overlay.hasAttribute("data-glass-host") ||
    rect.width < 1 ||
    rect.height < 1 ||
    !CSS.supports("backdrop-filter", "blur(1px)")
  ) {
    return false;
  }
  for (const y of [0.5, 0.1, 0.9]) {
    for (const x of [0.5, 0.08, 0.92]) {
      const stack = document.elementsFromPoint(
        rect.left + rect.width * x,
        rect.top + rect.height * y,
      );
      const behind = stack.find((el) => !overlay.contains(el) && !el.contains(overlay));
      if (
        !behind ||
        !behind.closest('[data-slot="sidebar-wrapper"]') ||
        behind.closest(busySurface)
      ) {
        return false;
      }
      if (getComputedStyle(behind).backgroundImage !== "none") return false;
      for (const child of behind.childNodes) {
        if (child.nodeType === Node.TEXT_NODE) return false;
      }
    }
  }
  return true;
}
