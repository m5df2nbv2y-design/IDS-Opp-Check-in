import { describe, expect, it } from "vitest";
import { selectAllState } from "@/lib/select-all";

/** "Select all" above the account checkboxes (Josh, 2026-12-08): only sendable rows on screen. */
const row = (id: string, selectable: boolean, selected: boolean) => ({ id, selectable, selected });
const account = (...opportunities: ReturnType<typeof row>[]) => ({ opportunities });

describe("selectAllState", () => {
  it("covers only sendable opportunities, across every shown account", () => {
    const state = selectAllState([account(row("a", true, false), row("b", false, false)), account(row("c", true, false))]);
    expect(state.ids).toEqual(["a", "c"]);
    expect(state.checkbox).toBe("unchecked");
  });

  it("is indeterminate when some sendable rows are selected", () => {
    expect(selectAllState([account(row("a", true, true), row("c", true, false))]).checkbox).toBe("indeterminate");
  });

  it("is checked when every sendable row is selected, ignoring unsendable ones", () => {
    expect(selectAllState([account(row("a", true, true), row("b", false, false))]).checkbox).toBe("checked");
  });

  it("is unchecked with nothing sendable", () => {
    const state = selectAllState([account(row("b", false, false))]);
    expect(state).toEqual({ ids: [], checkbox: "unchecked" });
  });
});
