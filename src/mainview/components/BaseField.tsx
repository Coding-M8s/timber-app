import { type BaseEntry, type BaseSuggestion, pickedBase, typedBase } from "../../shared/rebase-command";
import { BranchField } from "./BranchField";

interface BaseFieldProps {
	label: string;
	/** What the field holds: its text, and the full ref of a picked or saved local branch. */
	entry: BaseEntry;
	onEntry: (entry: BaseEntry) => void;
	/** The bases to offer (`useBaseSuggestions`). Undefined while they are read, null when they could not be read. */
	bases: readonly BaseSuggestion[] | null | undefined;
	disabled: boolean;
	/** As `BranchField`'s: list every base until the person types, `savedBase` first. */
	browse?: { savedBase: string };
	/** As `BranchField`'s: false keeps the keyboard down when the field first shows, as the phone's Rebase sheet does (issue 820). */
	autoFocus?: boolean;
}

/**
 * The base field of Rebase (Onto), Set base, and Set up with Timber: a
 * `BranchField` over the bases, showing each by its name. A pick from the
 * list holds a local branch's full ref and marks the field local; any edit
 * to the text drops it, so the text is what Timber gets (see `BaseEntry`).
 */
export function BaseField({ label, entry, onEntry, bases, disabled, browse, autoFocus }: BaseFieldProps) {
	return (
		<BranchField
			label={label} value={entry.text} local={entry.local} branches={bases} disabled={disabled}
			onChange={text => onEntry(typedBase(text))} onPick={branch => onEntry(pickedBase(branch))} {...browse ? { browse } : {}} {...autoFocus === undefined ? {} : { autoFocus }}
		/>
	);
}
