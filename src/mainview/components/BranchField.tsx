import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import type { BranchSuggestion } from "../../shared/model";

/** How many matching branches are listed at once. Typing narrows the list. */
export const SHOWN_BRANCHES = 100;

/**
 * The branches whose name contains the typed text, whatever its case, in the
 * order they were given. Every branch when nothing is typed.
 */
export function matchBranches(branches: readonly BranchSuggestion[], text: string): BranchSuggestion[] {
	const query = text.trim().toLowerCase();
	return query === "" ? [...branches] : branches.filter(branch => branch.selector.toLowerCase().includes(query));
}

/**
 * The branches a field in browse mode lists: every one, with the saved base
 * first, until the person types (`typed`), then those that match as usual.
 * A field that starts filled in would otherwise list only its own value.
 */
export function browsedBranches(branches: readonly BranchSuggestion[], text: string, typed: boolean, savedBase: string): BranchSuggestion[] {
	const matches = matchBranches(branches, typed ? text : "");
	const isSaved = (branch: BranchSuggestion) => branch.selector === savedBase;
	return [...matches.filter(isSaved), ...matches.filter(branch => !isSaved(branch))];
}

/** The next option to mark when an arrow key is pressed. `active` is -1 when none is marked. Wraps around. */
export function stepActive(active: number, step: 1 | -1, count: number): number {
	if (count === 0) return -1;
	if (active === -1) return step === 1 ? 0 : count - 1;
	return (active + step + count) % count;
}

/** What a key does in a list of suggestions under a field: move the mark, take the marked one, or clear the mark. */
export type SuggestionKey = { kind: "step"; step: 1 | -1 } | { kind: "pick" } | { kind: "unmark" };

/**
 * The list's use of a key, or null when the key is not the list's. The
 * arrows move the mark while anything is listed; Enter and Escape count only
 * while one is marked (`active` is -1 when none is).
 */
export function suggestionKeyAction(key: string, count: number, active: number): SuggestionKey | null {
	if (key === "ArrowDown" || key === "ArrowUp") return count > 0 ? { kind: "step", step: key === "ArrowDown" ? 1 : -1 } : null;
	if (active < 0) return null;
	if (key === "Enter") return { kind: "pick" };
	return key === "Escape" ? { kind: "unmark" } : null;
}

interface BranchFieldProps {
	label: string;
	value: string;
	/** Called with the text as typed, or with the name of a picked branch. */
	onChange: (value: string) => void;
	/** The branches to offer. Undefined while they are read, null when they could not be read. */
	branches: readonly BranchSuggestion[] | null | undefined;
	/** True while the dialog's command runs: nothing can be picked. */
	disabled?: boolean;
	/**
	 * Whether the field takes the keyboard when it shows, true unless said. A
	 * dialog that decides itself when its fields take the keyboard, as New
	 * worktree's modes do, passes false.
	 */
	autoFocus?: boolean;
	/**
	 * Given, the field lists every branch until the person types, with the one
	 * in the field checked and `savedBase` (empty for none) first and named as
	 * such. For a field that starts filled in, as Rebase's Onto.
	 */
	browse?: { savedBase: string };
}

/** What the box under the field says in place of a list: reading, unreadable, or nothing to show. */
function BranchNote({ branches, shown }: { branches: readonly BranchSuggestion[] | null | undefined; shown: number }) {
	if (branches === undefined) return <p className="branch-note">Reading branches</p>;
	if (branches === null) return <p className="branch-note">The branches could not be listed. Type the name instead.</p>;
	if (shown > 0) return null;
	return (
		<p className="branch-note">
			{branches.length === 0 ? "This repository has no branch to list." : "No listed branch matches."} Timber decides what the text means.
		</p>
	);
}

/** What the field lists: what matches the text, or in browse mode see `browsedBranches`. */
function listedBranches(branches: BranchFieldProps["branches"], value: string, typed: boolean, browse: BranchFieldProps["browse"]): BranchSuggestion[] {
	if (!branches) return [];
	return browse ? browsedBranches(branches, value, typed, browse.savedBase) : matchBranches(branches, value);
}

const optionClass = (active: boolean, chosen: boolean) => `branch-option${active ? " active" : ""}${chosen ? " chosen" : ""}`;

/**
 * A text field with the repository's branches listed under it for picking.
 * The list is only a help: it narrows as the person types, and whatever is
 * typed is used as it is, whether or not a branch matches. Arrow keys move
 * through the list and Enter takes the marked branch.
 */
export function BranchField({ label, value, onChange, branches, disabled = false, autoFocus, browse }: BranchFieldProps) {
	const inputId = useId();
	const listId = useId();
	const list = useRef<HTMLUListElement>(null);
	const [marked, setMarked] = useState(-1);
	// Whether the text was typed since the last pick, so browse mode knows to narrow the list.
	const [typed, setTyped] = useState(false);
	const matches = listedBranches(branches, value, typed, browse);
	const shown = matches.slice(0, SHOWN_BRANCHES);
	const active = marked < shown.length ? marked : -1;
	const chosen = browse ? shown.findIndex(branch => branch.selector === value.trim()) : -1;
	const inSight = active >= 0 ? active : chosen;

	useEffect(() => {
		if (inSight >= 0) list.current?.children[inSight]?.scrollIntoView({ block: "nearest" });
	}, [inSight]);

	const pick = (branch: BranchSuggestion) => {
		if (disabled) return;
		onChange(branch.selector);
		setTyped(false);
		setMarked(-1);
	};

	const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		const action = suggestionKeyAction(event.key, shown.length, active);
		// Escape is the dialog's here: it closes it, mark or not.
		if (action === null || action.kind === "unmark") return;
		event.preventDefault();
		// Enter takes the marked branch. The next Enter submits the dialog.
		if (action.kind === "pick") return pick(shown[active]!);
		const count = shown.length;
		// From the latest mark, so two quick presses move two steps.
		// With none marked, browse mode starts from the branch in the field.
		setMarked(current => stepActive(current >= 0 && current < count ? current : chosen, action.step, count));
	};

	return (
		<div className="field">
			<label className="field-label" htmlFor={inputId}>{label}</label>
			<input
				id={inputId}
				className="field-input"
				role="combobox"
				aria-autocomplete="list"
				aria-expanded={shown.length > 0}
				aria-controls={shown.length > 0 ? listId : undefined}
				aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
				autoComplete="off"
				autoCapitalize="off"
				spellCheck={false}
				autoFocus={autoFocus !== false}
				value={value}
				onChange={event => {
					setMarked(-1);
					setTyped(true);
					onChange(event.target.value);
				}}
				onKeyDown={onKeyDown}
			/>
			<div className="branch-box">
				<BranchNote branches={branches} shown={shown.length} />
				{shown.length > 0 && (
					<ul id={listId} ref={list} className="branch-list" role="listbox" aria-label="Branches to pick from">
						{shown.map((branch, index) => (
							<li
								key={`${branch.kind}:${branch.selector}`}
								id={`${listId}-${index}`}
								role="option"
								aria-selected={index === active}
								className={optionClass(index === active, index === chosen)}
								// Keeps the focus in the text field, so typing goes on after a pick.
								onMouseDown={event => event.preventDefault()}
								onClick={() => pick(branch)}
							>
								<span className="branch-name">{branch.selector}</span>
								<span className="branch-kind">{browse && branch.selector === browse.savedBase ? `saved base, ${branch.kind}` : branch.kind}</span>
							</li>
						))}
						{matches.length > shown.length && (
							<li role="presentation" className="branch-note">{matches.length - shown.length} more. Type to narrow the list.</li>
						)}
					</ul>
				)}
			</div>
		</div>
	);
}
