import "~/index.css";

import { expect, it, vi } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import { render, act } from "../../test/render";
import { ReviewCenterPage } from "./ReviewCenterPage";
import { readUiStylePreferences, updateUiStylePreferences } from "./uiStyleStore";

const fixture = vi.hoisted(() => ({
  english: "Data Center Campus North Infrastructure and Rack Communications Review Project",
  chinese: "城北数据中心园区一期基础设施验收与机柜网络链路联调运维建设项目",
}));

vi.mock(import("../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() => [
    { id: "english-project", environmentId: "review-width", title: fixture.english },
    { id: "chinese-project", environmentId: "review-width", title: fixture.chinese },
  ]) as never,
}));

it.each([
  { width: 320, uiStyle: "flat" },
  { width: 390, uiStyle: "liquid-glass" },
  { width: 1390, uiStyle: "liquid-glass" },
] as const)(
  "fits the feedback project selector and sibling fields at $width px ($uiStyle)",
  async ({ width, uiStyle }) => {
    const previousViewport = { width: window.innerWidth, height: window.innerHeight };
    const style = readUiStylePreferences();
    const storageKey = "t3code:review-center:v1";
    const previousItems = localStorage.getItem(storageKey);
    try {
      localStorage.setItem(storageKey, "[]");
      await page.viewport(width, 844);
      await act(() =>
        updateUiStylePreferences({ uiStyle, reducedTransparency: true, reducedMotion: true }),
      );
      await using screen = await render(<ReviewCenterPage />);
      const project = screen.getByRole("combobox", { name: "Project", exact: true });
      const feedback = screen.getByRole("combobox", { name: "Feedback type", exact: true });
      const viewport = screen.getByPlaceholder("Viewport (e.g. 1280x800)", { exact: true });
      const title = screen.getByRole("textbox", { name: "Title", exact: true });
      await expect.element(project).toHaveValue("");
      await document.fonts.ready;
      const select = project.element() as HTMLSelectElement;
      const form = select.closest("form")!;
      const bounds = form.getBoundingClientRect();
      const formStyle = getComputedStyle(form);
      const content = {
        left: bounds.left + form.clientLeft + Number.parseFloat(formStyle.paddingLeft),
        right:
          bounds.left +
          form.clientLeft +
          form.clientWidth -
          Number.parseFloat(formStyle.paddingRight),
      };
      for (const field of [project, feedback, viewport]) {
        const node = field.element();
        const rect = node.getBoundingClientRect();
        expect(rect.left).toBeGreaterThanOrEqual(content.left - 1);
        expect(
          rect.right,
          `field ${node.getAttribute("aria-label") ?? "viewport"} must fit the form`,
        ).toBeLessThanOrEqual(Math.min(content.right, width) + 1);
        const x = rect.right - 8;
        const y = rect.top + rect.height / 2;
        expect(document.elementFromPoint(x, y)).toBe(node);
      }
      const options = Array.from(select.options);
      expect(options.map((option) => option.textContent)).toEqual([
        "Any project",
        fixture.english,
        fixture.chinese,
      ]);
      await viewport.fill("1366x768");
      await title.fill("Synthetic unsaved review");
      // Hit the real native control; no claim is made about how headless paints the OS menu.
      await project.click();
      await expect.element(project).toHaveFocus();
      await userEvent.keyboard("{Escape}");
      await project.selectOptions(options[2]!);
      await expect.element(project).toHaveValue("review-width:chinese-project");
      (project.element() as HTMLElement).focus();
      await userEvent.keyboard("{Tab}");
      await expect.element(viewport).toHaveFocus();
      await expect.element(viewport).toHaveValue("1366x768");
      await expect.element(title).toHaveValue("Synthetic unsaved review");
      expect(localStorage.getItem(storageKey)).toBe("[]");
    } finally {
      if (previousItems === null) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, previousItems);
      await act(() => updateUiStylePreferences(style));
      await page.viewport(previousViewport.width, previousViewport.height);
    }
  },
);
