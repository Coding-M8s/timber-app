import { type KeyboardEvent, type RefObject, useEffect, useId, useRef, useState } from "react";
import type { BranchSuggestion } from "../../shared/model";

/** A branch as a field lists it: `name`, when given, is what shows in place of `selector`, as a base list gives it (`BaseSuggestion`). */
type ListedBranch = BranchSuggestion & { name?: string };

/** The branch as the list shows it. */
const shownName = (branch: ListedBranch) => branch.name ?? branch.selector;

/** How many matching branches are listed at once. Typing narrows the list. */
export const SHOWN_BRANCHES = 100;

/**
 * The branches whose shown name or selector contains the typed text,
 * whatever its case, in the order they were given, so typing
 * `refs/heads/ma` still finds local `main`. Every branch when nothing is
 * typed.
 */
export function matchBranches<T extends ListedBranch>(branches: readonly T[], text: string): T[] {
	const query = text.trim().toLowerCase();
	const matches = (branch: T) => shownName(branch).toLowerCase().includes(query) || branch.selector.toLowerCase().includes(query);
	return query === "" ? [...branches] : branches.filter(matches);
}

/**
 * The branches a field in browse mode lists: every one, with the saved base
 * first, until the person types (`typed`), then those that match as usual.
 * A field that starts filled in would otherwise list only its own value.
 */
export function browsedBranches<T extends ListedBranch>(branches: readonly T[], text: string, typed: boolean, savedBase: string): T[] {
	const matches = matchBranches(branches, typed ? text : "");
	const isSaved = (branch: T) => branch.selector === savedBase;
	return [...matches.filter(isSaved), ...matches.filter(branch => !isSaved(branch))];
}

/** The next option to mark when an arrow key is pressed. `active` is -1 when none is marked. Wraps around. */
export function stepActive(active: number, step: 1 | -1, count: number): number {
	if (count === 0) return -1;
	if (active === -1) return step === 1 ? 0 : count - 1;
	return (active + step + count) % count;
}

/** Where an arrow key steps from: the latest mark while it is in the list, else the branch in the field (-1 for none). */
function markedOrChosen(current: number, chosen: number, count: number): number {
	return current >= 0 && current < count ? current : chosen;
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

interface BranchFieldProps<T extends ListedBranch> {
	label: string;
	value: string;
	/** Called with the text as typed, and with the selector of a picked branch unless `onPick` is given. */
	onChange: (value: string) => void;
	/** Called in place of `onChange` with a picked branch, for a field that holds more than its text. */
	onPick?: (branch: T) => void;
	/**
	 * The full ref of the local branch the field holds, when it was picked or
	 * filled in and shows only the branch's name: the field is marked local,
	 * and the list checks that branch. Null or absent when the text is what
	 * is used.
	 */
	local?: string | null;
	/** The branches to offer. Undefined while they are read, null when they could not be read. */
	branches: readonly T[] | null | undefined;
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
function BranchNote({ branches, shown }: { branches: readonly ListedBranch[] | null | undefined; shown: number }) {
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
function listedBranches<T extends ListedBranch>(branches: readonly T[] | null | undefined, value: string, typed: boolean, browse: { savedBase: string } | undefined): T[] {
	if (!branches) return [];
	return browse ? browsedBranches(branches, value, typed, browse.savedBase) : matchBranches(branches, value);
}

/**
 * The "local" marker at the field's right end while it holds a picked or
 * saved local branch shown by its name, with the full ref Timber gets in its
 * tooltip. The field names it in `aria-describedby`.
 */
function LocalMarker({ id, local }: { id: string; local: string | null | undefined }) {
	if (!local) return null;
	return <span id={id} className="branch-kind branch-input-kind" title={`Given to Timber as ${local}`}>local</span>;
}

/** The kind beside a listed branch, "local" or "remote", named "saved base" too in browse mode. */
function optionKind(branch: ListedBranch, browse: { savedBase: string } | undefined): string {
	return browse && branch.selector === browse.savedBase ? `saved base, ${branch.kind}` : branch.kind;
}

const optionClass = (active: boolean, chosen: boolean) => `branch-option${active ? " active" : ""}${chosen ? " chosen" : ""}`;

/**
 * Where the branch the field holds is listed, checked in browse mode, or -1.
 * It is the picked local branch (`local`, its full ref), or else the one
 * whose selector is the text.
 */
function chosenIndex(shown: readonly ListedBranch[], browse: { savedBase: string } | undefined, local: string | null | undefined, value: string): number {
	const held = local ?? value.trim();
	return browse ? shown.findIndex(branch => branch.selector === held) : -1;
}

/** The input's class and description: room for the "local" marker, and the marker named, while the field holds a local branch. */
function markedInput(local: string | null | undefined, markerId: string): { className: string; "aria-describedby"?: string } {
	return !local ? { className: "field-input" } : { className: "field-input branch-input-marked", "aria-describedby": markerId };
}

/** What a pick calls: `onPick`, or without it `onChange` with the branch's selector, which puts it in the field as text. */
function taking<T extends ListedBranch>(onPick: ((branch: T) => void) | undefined, onChange: (value: string) => void): (branch: T) => void {
	return onPick ?? (branch => onChange(branch.selector));
}

interface BranchListProps<T extends ListedBranch> {
	listId: string;
	list: RefObject<HTMLUListElement | null>;
	shown: readonly T[];
	/** How many more match than are shown. */
	more: number;
	active: number;
	chosen: number;
	browse: { savedBase: string } | undefined;
	onPick: (branch: T) => void;
}

/** The branches under the field, each by its shown name and kind, or nothing when none is shown. */
function BranchList<T extends ListedBranch>({ listId, list, shown, more, active, chosen, browse, onPick }: BranchListProps<T>) {
	if (shown.length === 0) return null;
	return (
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
					onClick={() => onPick(branch)}
				>
					<span className="branch-name">{shownName(branch)}</span>
					<span className="branch-kind">{optionKind(branch, browse)}</span>
				</li>
			))}
			{more > 0 && <li role="presentation" className="branch-note">{more} more. Type to narrow the list.</li>}
		</ul>
	);
}

/**
 * A text field with the repository's branches listed under it for picking.
 * The list is only a help: it narrows as the person types, and whatever is
 * typed is used as it is, whether or not a branch matches. Arrow keys move
 * through the list and Enter takes the marked branch.
 */
export function BranchField<T extends ListedBranch>({ label, value, onChange, onPick, local, branches, disabled = false, autoFocus, browse }: BranchFieldProps<T>) {
	const inputId = useId();
	const listId = useId();
	const list = useRef<HTMLUListElement>(null);
	const [marked, setMarked] = useState(-1);
	// Whether the text was typed since the last pick, so browse mode knows to narrow the list.
	const [typed, setTyped] = useState(false);
	const matches = listedBranches(branches, value, typed, browse);
	const shown = matches.slice(0, SHOWN_BRANCHES);
	const active = marked < shown.length ? marked : -1;
	const chosen = chosenIndex(shown, browse, local, value);
	const inSight = active >= 0 ? active : chosen;

	useEffect(() => {
		if (inSight >= 0) list.current?.children[inSight]?.scrollIntoView({ block: "nearest" });
	}, [inSight]);

	const pick = (branch: T) => {
		if (disabled) return;
		taking(onPick, onChange)(branch);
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
		setMarked(current => stepActive(markedOrChosen(current, chosen, count), action.step, count));
	};

	return (
		<div className="field">
			<label className="field-label" htmlFor={inputId}>{label}</label>
			<div className="branch-input">
				<input
					id={inputId}
					{...markedInput(local, `${inputId}-local`)}
					role="combobox"
					aria-autocomplete="list"
					aria-expanded={shown.length > 0}
					aria-controls={shown.length > 0 ? listId : undefined}
					aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
					autoComplete="off"
					autoCapitalize="off"
					autoCorrect="off"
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
				<LocalMarker id={`${inputId}-local`} local={local} />
			</div>
			<div className="branch-box">
				<BranchNote branches={branches} shown={shown.length} />
				<BranchList listId={listId} list={list} shown={shown} more={matches.length - shown.length} active={active} chosen={chosen} browse={browse} onPick={pick} />
			</div>
		</div>
	);
}
