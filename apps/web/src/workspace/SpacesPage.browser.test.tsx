import { expect, it, vi } from "vite-plus/test";
import "~/index.css";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../test/render";
import { SpacesPage } from "./SpacesPage";

vi.mock(import("../state/entities"), async (original) => ({
  ...(await original()),
  useProjects: (() => [
    { environmentId: "fixture-env", id: "alpha", title: "Alpha fixture" },
    { environmentId: "fixture-env", id: "beta", title: "Beta fixture" },
  ]) as never,
}));

it("keeps unsaved notes and harness drafts scoped to a project when the list is filtered", async () => {
  await using screen = await render(<SpacesPage />);
  const filter = screen.getByPlaceholder("Filter spaces...");
  const notes = screen.getByPlaceholder(/Record an architectural decision/);
  const rules = screen.getByLabelText(/Project execution rules/);
  const save = screen.getByRole("button", { name: "Save", exact: true });

  await notes.fill("Alpha-only architecture decision");
  await rules.fill("Alpha-only execution rules");
  await filter.fill("Beta");
  await expect
    .element(screen.getByRole("button", { name: /Beta fixture/ }))
    .toHaveAttribute("aria-current", "true");
  await expect.element(notes).toHaveValue("");
  await expect.element(rules).not.toHaveValue("Alpha-only execution rules");
  await expect.element(save).toBeDisabled();

  await notes.fill("Beta-only architecture decision");
  await rules.fill("Beta-only execution rules");
  await filter.clear();
  await screen.getByRole("button", { name: /Alpha fixture/ }).click();
  await expect.element(notes).toHaveValue("Alpha-only architecture decision");
  await expect.element(rules).toHaveValue("Alpha-only execution rules");
  await screen.getByRole("button", { name: /Beta fixture/ }).click();
  await expect.element(notes).toHaveValue("Beta-only architecture decision");
  await expect.element(rules).toHaveValue("Beta-only execution rules");
});

const saveEffects = vi.hoisted(() => ({
  addSpaceDecision: vi.fn(),
  updateProjectHarness: vi.fn(),
}));

vi.mock(import("./spacesStore"), async (original) => ({
  ...(await original()),
  addSpaceDecision: saveEffects.addSpaceDecision,
}));

vi.mock(import("./harnessStore"), async (original) => ({
  ...(await original()),
  updateProjectHarness: saveEffects.updateProjectHarness,
}));

it("saves only the active project's content and keeps confirmation scoped to that project", async () => {
  await using screen = await render(<SpacesPage />);
  const project = (name: RegExp) => screen.getByRole("button", { name });
  const notes = screen.getByPlaceholder(/Record an architectural decision/);
  const rules = screen.getByLabelText(/Project execution rules/);
  const model = screen.getByLabelText(/Preferred model hint/);
  const confirm = screen.getByText("Project harness saved.");

  await notes.fill("Alpha unsaved note");
  await rules.fill("Alpha synthetic rule");
  await model.fill("Alpha model hint");

  await project(/Beta fixture/).click();
  await notes.fill("Beta to save");
  await rules.fill("Beta synthetic rule");
  await model.fill("Beta model hint");
  await screen.getByRole("button", { name: "Save", exact: true }).click();
  await screen.getByRole("button", { name: "Save harness" }).click();

  expect(saveEffects.addSpaceDecision).toHaveBeenCalledExactlyOnceWith(
    "fixture-env:beta",
    "Beta to save",
    "manual",
  );
  expect(saveEffects.updateProjectHarness).toHaveBeenCalledExactlyOnceWith("fixture-env:beta", {
    rulesMarkdown: "Beta synthetic rule",
    preferredModelHint: "Beta model hint",
  });
  await expect.element(confirm).toBeVisible();
  await expect.element(notes).toHaveValue("");

  await project(/Alpha fixture/).click();
  await expect.element(confirm).not.toBeInTheDocument();
  await expect.element(notes).toHaveValue("Alpha unsaved note");
  await expect.element(rules).toHaveValue("Alpha synthetic rule");
  await expect.element(model).toHaveValue("Alpha model hint");

  await project(/Beta fixture/).click();
  await expect.element(confirm).toBeVisible();
  await notes.fill("Beta next note");
  await rules.fill("Beta next rule");
  await rules.fill("");
  await expect.element(confirm).not.toBeInTheDocument();
  await expect.element(rules).toHaveValue("");
});

it("restores the explicitly selected space when a temporary filter is cleared", async () => {
  await using screen = await render(<SpacesPage />);
  const filter = screen.getByPlaceholder("Filter spaces...");
  const alpha = screen.getByRole("button", { name: /Alpha fixture/ });
  const beta = screen.getByRole("button", { name: /Beta fixture/ });

  await alpha.click();
  await filter.fill("Beta");
  await expect.element(beta).toHaveAttribute("aria-current", "true");
  await screen.getByRole("button", { name: "Clear search", exact: true }).click();
  await expect.element(filter).toHaveFocus();
  await expect.element(alpha).toHaveAttribute("aria-current", "true");

  await filter.fill("Beta");
  await beta.click();
  await filter.fill("Alpha");
  await userEvent.keyboard("{Escape}");
  await expect.element(filter).toHaveValue("");
  await expect.element(beta).toHaveAttribute("aria-current", "true");
});

it("clears a project-space filter from its own keyboard-accessible control", async () => {
  await using screen = await render(<SpacesPage />);
  const filter = screen.getByPlaceholder("Filter spaces...");
  await filter.fill("Beta");
  const beta = screen.getByRole("button", { name: /Beta fixture/ });
  await expect.element(beta).toHaveAttribute("aria-current", "true");
  const clear = screen.getByRole("button", { name: "Clear search", exact: true });
  await expect.element(clear, { timeout: 2_000 }).toBeVisible();
  await clear.click();
  await expect.element(filter).toHaveValue("");
  await expect.element(filter).toHaveFocus();
  await expect.element(beta).toHaveAttribute("aria-current", "true");
  await expect.element(screen.getByRole("button", { name: /Alpha fixture/ })).toBeVisible();

  await filter.fill("No matching project");
  await userEvent.keyboard("{Escape}");
  await expect.element(filter).toHaveValue("");
  await expect.element(beta).toHaveAttribute("aria-current", "true");

  await filter.fill("Beta");
  (clear.element() as HTMLElement).focus();
  await userEvent.keyboard("{Enter}");
  await expect.element(filter).toHaveFocus();
  await expect.element(filter).toHaveValue("");
});
