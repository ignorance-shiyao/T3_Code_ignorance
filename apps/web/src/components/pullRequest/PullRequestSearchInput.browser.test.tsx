import { useState } from "react";
import { expect, it, vi } from "vite-plus/test";
import { userEvent } from "vite-plus/test/browser";
import { act, render } from "../../../test/render";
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

it.each(["Search pull requests","Search issues"])(
  "keeps IME composition local before publishing the final %s query",
  async(label)=>{
    const change=vi.fn(),submit=vi.fn();
    await using screen=await render(<PullRequestSearchInput value="" label={label} placeholder={label}
      onChange={change} onSubmit={submit}/>);
    const locator=screen.getByRole("searchbox",{name:label});
    const field=locator.element() as HTMLInputElement;
    field.focus();
    const setValue=Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!;
    await act(()=>{
      field.dispatchEvent(new CompositionEvent("compositionstart",{bubbles:true,data:""}));
      setValue.call(field,"xing");
      field.dispatchEvent(new InputEvent("input",{bubbles:true,inputType:"insertCompositionText",data:"xing",isComposing:true}));
    });
    await expect.element(locator).toHaveValue("xing");
    expect(change).not.toHaveBeenCalled();
    await act(()=>{
      field.dispatchEvent(new KeyboardEvent("keydown",{key:"Enter",bubbles:true,isComposing:true}));
      setValue.call(field,"现场告警");
      field.dispatchEvent(new CompositionEvent("compositionend",{bubbles:true,data:"现场告警"}));
      field.dispatchEvent(new InputEvent("input",{bubbles:true,inputType:"insertText",data:"现场告警"}));
    });
    await expect.element(locator).toHaveValue("现场告警");
    expect(change).toHaveBeenCalledExactlyOnceWith("现场告警");
    expect(submit).not.toHaveBeenCalled();
    await userEvent.keyboard("{Enter}");
    expect(submit).toHaveBeenCalledExactlyOnceWith("现场告警");
  },
);

it("abandons an unfinished IME draft on blur without blocking the next search", async () => {
  const change=vi.fn(),submit=vi.fn();
  await using screen=await render(
    <><button type="button">Outside</button>
      <PullRequestSearchInput value="" label="Search issues" placeholder="Search issues"
        onChange={change} onSubmit={submit}/></>,
  );
  const input=screen.getByRole("searchbox",{name:"Search issues"});
  const field=input.element() as HTMLInputElement;
  field.focus();
  await act(()=>{
    field.dispatchEvent(new CompositionEvent("compositionstart",{bubbles:true,data:""}));
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,"value")!.set!.call(field,"wei");
    field.dispatchEvent(new InputEvent("input",{bubbles:true,inputType:"insertCompositionText",data:"wei",isComposing:true}));
  });
  await expect.element(input).toHaveValue("wei");
  await screen.getByRole("button",{name:"Outside"}).click();
  await act(()=>{
    field.dispatchEvent(new CompositionEvent("compositionend",{bubbles:true,data:"wei"}));
    field.dispatchEvent(new InputEvent("input",{bubbles:true,inputType:"insertText",data:"wei"}));
  });
  expect(change).not.toHaveBeenCalled();
  await input.click();
  await input.fill("incident");
  await expect.element(input).toHaveValue("incident");
  expect(change).toHaveBeenCalledExactlyOnceWith("incident");
});
