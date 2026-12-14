import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { act, render } from "../../../test/render";
import { ModelCatalogToolbar } from "./ModelCatalogToolbar";

it.each([
  { isComposing: true, keyCode: 27 },
  { isComposing: false, keyCode: 229 },
])("keeps the language filter open when an IME handles Escape (%j)", async (ime) => {
  await using screen = await render(
    <ModelCatalogToolbar
      searchLabel="Search speech models"
      search=""
      onSearch={() => {}}
      languages={["en", "zh"]}
      selectedLanguages={[]}
      onSelectLanguages={() => {}}
      sort="name"
      sortLabels={{ name: "Name" }}
      onSort={() => {}}
      downloadedOnly={false}
      onDownloadedOnly={() => {}}
    />,
  );
  const button = screen.getByRole("button", { name: /^Filter by language/ });
  await button.click();
  const input = page.getByPlaceholder("Search languages");
  await userEvent.fill(input, "chi");
  await act(() => {
    const escape = new KeyboardEvent("keydown", {
      key: "Escape",
      code: "Escape",
      bubbles: true,
      cancelable: true,
      isComposing: ime.isComposing,
    });
    Object.defineProperty(escape, "keyCode", { value: ime.keyCode });
    input.element().dispatchEvent(escape);
  });
  await expect.element(button).toHaveAttribute("aria-expanded", "true");
  await expect.element(input).toHaveValue("chi");
  await expect.element(input).toHaveFocus();

  await userEvent.keyboard("{Escape}");
  await expect.element(button).toHaveAttribute("aria-expanded", "false");
  await button.click();
  await expect.element(input).toHaveValue("");
});
