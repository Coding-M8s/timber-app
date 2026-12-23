import { type BaseEntry, type BaseSuggestion, pickedBase, typedBase } from "../../shared/rebase-command";
import { BranchField, type BranchFieldProps } from "./BranchField";

/**
 * What `BaseField` passes to its `BranchField` as it is. `browse` lists every
 * base until the person types, the saved one first; `autoFocus` false keeps
 * the keyboard down when the field first shows, as the phone's Rebase sheet
 * does (issue 820).
 */
type PassedProps = Pick<BranchFieldProps<BaseSuggestion>, "label" | "browse" | "autoFocus" | "input" | "listOnFocus" | "unlistedNote">;

interface BaseFieldProps extends PassedProps {
	/** What the field holds: its text, and the full ref of a picked or saved local branch. */
	entry: BaseEntry;
	onEntry: (entry: BaseEntry) => void;
	/** The bases to offer (`useBaseSuggestions`). Undefined while they are read, null when they could not be read. */
	bases: readonly BaseSuggestion[] | null | undefined;
	disabled: boolean;
}

/**
 * The base field of Rebase (Onto), Set base, Set up with Timber, and Start
 * from: a `BranchField` over the bases, showing each by its name. A pick from
 * the list holds a local branch's full ref and marks the field local; any
 * edit to the text drops it, so the text is what Timber gets (see
 * `BaseEntry`).
 */
export function BaseField({ entry, onEntry, bases, disabled, ...field }: BaseFieldProps) {
	return (
		<BranchField
			{...field} value={entry.text} local={entry.local} branches={bases} disabled={disabled}
			onChange={text => onEntry(typedBase(text))} onPick={branch => onEntry(pickedBase(branch))}
		/>
	);
}
