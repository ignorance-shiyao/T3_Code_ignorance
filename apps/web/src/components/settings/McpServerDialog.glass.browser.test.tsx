import { RegistryContext } from "@effect/atom-react";
import { AtomRegistry } from "effect/reactivity";
import { EnvironmentId } from "@t3tools/contracts";
import { expect, it } from "vite-plus/test";
import { page, userEvent } from "vite-plus/test/browser";
import "~/index.css";
import { render } from "../../../test/render";
import { useMcpServerDialog } from "./McpServerDialog";

function Fixture() {
  const setup = useMcpServerDialog({
    environmentId: EnvironmentId.make("fixture"),
    names: new Set(),
  });
  return (
    <>
      <button onClick={setup.add} type="button">
        Open tool setup
      </button>
      {setup.dialog}
    </>
  );
}

it("matches the tool setup fields to the glass scale without losing invalid-input styling", async () => {
  const root = document.documentElement;
  const saved = root.getAttribute("data-ui-style");
  try {
    root.dataset.uiStyle = "liquid-glass";
    await using screen = await render(
      <RegistryContext.Provider value={AtomRegistry.make()}>
        <Fixture />
      </RegistryContext.Provider>,
    );
    await userEvent.click(screen.getByRole("button", { name: "Open tool setup" }));
    const name = page.getByRole("textbox", { name: /^Name/ });
    await expect.element(name).toBeVisible();
    const style = () =>
      getComputedStyle(name.element().closest('[data-slot="input-control"]') ?? name.element());
    expect(style().borderRadius).toBe("10px");
    const clean = style().borderColor;
    await userEvent.click(page.getByRole("button", { name: "Add server", exact: true }));
    await expect.element(name).toHaveAttribute("aria-invalid", "true");
    expect(style().borderColor).not.toBe(clean);
    await userEvent.fill(name, "fixture-tool");
    await expect.element(name).not.toHaveAttribute("aria-invalid", "true");
    await userEvent.click(page.getByRole("button", { name: "Cancel", exact: true }));
    await expect.element(page.getByRole("dialog")).not.toBeInTheDocument();
  } finally {
    if (saved === null) root.removeAttribute("data-ui-style");
    else root.setAttribute("data-ui-style", saved);
  }
}, 25000);
