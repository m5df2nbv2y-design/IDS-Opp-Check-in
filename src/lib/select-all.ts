type Row = { id: string; selectable: boolean; selected: boolean };

/**
 * The dashboard's "Select all": every sendable opportunity on screen, across
 * all shown accounts. Like the account checkbox, never more than is displayed.
 */
export function selectAllState(accounts: { opportunities: Row[] }[]): {
  ids: string[];
  checkbox: "unchecked" | "indeterminate" | "checked";
} {
  const sendable = accounts.flatMap((account) => account.opportunities.filter((row) => row.selectable));
  const selected = sendable.filter((row) => row.selected).length;
  return {
    ids: sendable.map((row) => row.id),
    checkbox: selected === 0 ? "unchecked" : selected === sendable.length ? "checked" : "indeterminate",
  };
}
