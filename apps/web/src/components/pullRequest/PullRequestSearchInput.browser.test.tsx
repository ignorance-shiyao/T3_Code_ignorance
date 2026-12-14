import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { render } from "../../../test/render";
import { PullRequestSearchInput } from "./PullRequestListFilters";

it.each(["Search pull requests", "Search issues"])(
  "clears %s by an explicit button and returns focus to the input",
  async (label) => {
    const changes = vi.fn(),
      submissions = vi.fn();
    function Example() {
      const [query, setQuery] = useState("cache transport");
      return (
        <PullRequestSearchInput
          value={query}
          label={label}
          placeholder={label}
          busy={false}
          onChange={(next) => {
            changes(next);
            setQuery(next);
          }}
          onSubmit={submissions}
        />
      );
    }
    await using screen = await render(<Example />);
    const input = screen.getByRole("searchbox", { name: label, exact: true });
    await expect.element(input).toHaveValue("cache transport");
    const clear = screen.getByRole("button", { name: "Clear search", exact: true });
    await expect.element(clear, { timeout: 1200 }).toBeVisible();
    await clear.click();
    await expect.element(input).toHaveValue("");
    await expect.element(input).toHaveFocus();
    await expect.element(clear).not.toBeInTheDocument();
    expect(changes).toHaveBeenCalledExactlyOnceWith("");
    expect(submissions).not.toHaveBeenCalled();
    await input.fill("another term");
    await userEvent.tab();
    await expect.element(clear).toHaveFocus();
    await userEvent.keyboard("{Enter}");
    await expect.element(input).toHaveValue("");
    await expect.element(input).toHaveFocus();
    expect(submissions).not.toHaveBeenCalled();
    await input.fill("escape term");
    await userEvent.keyboard("{Escape}");
    await expect.element(input).toHaveValue("");
    await expect.element(input).toHaveFocus();
  },
);
