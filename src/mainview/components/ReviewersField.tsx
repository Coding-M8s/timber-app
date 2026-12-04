import { type KeyboardEvent, type RefObject, useEffect, useId, useRef, useState } from "react";
import type { PullRequestHost } from "../../shared/pull-requests";
import { BITBUCKET_REVIEWERS_HINT, REVIEWERS_HINT, type ReviewerChip, type ReviewerSuggestion, matchReviewers, removesLastChip, reviewerChips, reviewerToken, reviewersBeforeToken, withReviewerPicked, withoutReviewer } from "../pull-request-create-format";
import { type SuggestionKey, stepActive, suggestionKeyAction } from "./BranchField";

interface ReviewersFieldProps {
	value: string;
	/** Called with the text as typed, or with a picked reviewer's id put in place of the name being typed. */
	onChange: (value: string) => void;
	/** The people and teams to offer (`reviewerSuggestions`). */
	suggestions: readonly ReviewerSuggestion[];
	/** Where the pull request opens. On Bitbucket the reviewers before the name being typed show as chips with their display names. */
	host?: PullRequestHost | undefined;
	/** Quiet lines about who is offered (`reviewerNotes`). */
	notes?: readonly string[];
	/** True while Timber runs: nothing is offered or can be picked. A disabled field may keep the focus without a blur. */
	disabled?: boolean;
}

/**
 * The Reviewers field of the pull request form, in the Pull request tab and
 * in the one-click dialog, which edits the same form: ids separated by
 * commas or spaces, GitHub logins or `org/team`, or Bitbucket account IDs. Once a
 * character of a name is typed (the text after the last comma or space),
 * the people and teams who can review that match it show under the field,
 * without the ones already typed. Nothing is ever filled in for the person.
 * The list is only a help: whatever is typed is passed to Timber as it is,
 * and a pick puts the reviewer's id in place of the name being typed. Arrow
 * keys move through the list and Enter takes the marked reviewer; with none
 * marked, Enter submits the form as usual.
 *
 * On Bitbucket, where an account ID means nothing to a person, the
 * reviewers before the name being typed show as chips with the display
 * name Timber listed, and the text box holds only the name being typed,
 * which only a comma ends, since a display name holds spaces.
 * The field's value stays the text of ids, so the command shown and the
 * one run pass the account IDs.
 */
export function ReviewersField({ value, onChange, suggestions, host, notes = [], disabled = false }: ReviewersFieldProps) {
	const inputId = useId();
	const listId = useId();
	const hintId = useId();
	const list = useRef<HTMLUListElement>(null);
	const [focused, setFocused] = useState(false);
	const [marked, setMarked] = useState(-1);
	const bitbucket = host === "bitbucket";
	const shown = focused && !disabled ? matchReviewers(suggestions, value, bitbucket) : [];
	const active = marked < shown.length ? marked : -1;

	useEffect(() => {
		if (active >= 0) list.current?.children[active]?.scrollIntoView({ block: "nearest" });
	}, [active]);

	const pick = (suggestion: ReviewerSuggestion) => {
		if (disabled) return;
		onChange(withReviewerPicked(value, suggestion.id, bitbucket));
		setMarked(-1);
	};
	const takeKey = (action: SuggestionKey) => {
		if (action.kind === "pick") return pick(shown[active]!);
		if (action.kind === "unmark") return setMarked(-1);
		const count = shown.length;
		// From the latest mark, so two quick presses move two steps.
		setMarked(current => stepActive(current < count ? current : -1, action.step, count));
	};
	const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		// Enter takes the marked reviewer. With none marked it submits the form.
		const action = suggestionKeyAction(event.key, shown.length, active);
		if (action !== null) {
			event.preventDefault();
			takeKey(action);
		} else if (removesLastChip(event.key, event.currentTarget.value, bitbucket)) {
			event.preventDefault();
			removeLast(value, onChange);
		}
	};

	return (
		<div className="field">
			<label className="field-label" htmlFor={inputId}>Reviewers</label>
			{bitbucket && <ReviewerChips chips={reviewerChips(value, suggestions)} disabled={disabled} onRemove={index => onChange(withoutReviewer(value, index))} />}
			<input
				id={inputId}
				className="field-input mono"
				name="reviewers"
				role="combobox"
				aria-autocomplete="list"
				{...listAria(listId, shown.length, active)}
				aria-describedby={[hintId, ...notes.map((_, index) => `${hintId}-${index}`)].join(" ")}
				autoComplete="off"
				autoCapitalize="off"
				spellCheck={false}
				{...boxText(value, bitbucket)}
				onFocus={() => setFocused(true)}
				onBlur={() => {
					setFocused(false);
					setMarked(-1);
				}}
				onChange={event => {
					setMarked(-1);
					onChange(typedText(value, event.target.value, bitbucket));
				}}
				onKeyDown={onKeyDown}
			/>
			<ReviewerOptions listId={listId} list={list} shown={shown} active={active} onPick={pick} />
			<ReviewerHints hintId={hintId} bitbucket={bitbucket} notes={notes} />
		</div>
	);
}

/** The combobox's list attributes: whether the list shows, which it is, and the marked option. */
function listAria(listId: string, count: number, active: number) {
	return {
		"aria-expanded": count > 0,
		"aria-controls": count > 0 ? listId : undefined,
		"aria-activedescendant": active >= 0 ? `${listId}-${active}` : undefined,
	};
}

/** The field's hint for the host, then the quiet lines about who is offered, each with an id the box names. */
function ReviewerHints({ hintId, bitbucket, notes }: { hintId: string; bitbucket: boolean; notes: readonly string[] }) {
	return (
		<>
			<span className="field-hint" id={hintId}>{bitbucket ? BITBUCKET_REVIEWERS_HINT : REVIEWERS_HINT}</span>
			{notes.map((note, index) => <span key={`${index}\0${note}`} className="field-hint" id={`${hintId}-${index}`}>{note}</span>)}
		</>
	);
}

/** The field's text once the box changed: on Bitbucket the box holds only the name being typed, after the chips. */
function typedText(value: string, box: string, bitbucket: boolean): string {
	return bitbucket ? reviewersBeforeToken(value, true) + box : box;
}

/** What the text box shows: the whole text, or on Bitbucket only the name being typed, after the chips. */
function boxText(value: string, bitbucket: boolean): { value: string; placeholder: string } {
	if (!bitbucket) return { value, placeholder: "None" };
	return { value: reviewerToken(value, true), placeholder: reviewersBeforeToken(value, true) === "" ? "None" : "Add another" };
}

/** Put away the last reviewer before the name being typed. */
function removeLast(value: string, onChange: (value: string) => void): void {
	const count = reviewerChips(value, []).length;
	if (count > 0) onChange(withoutReviewer(value, count - 1));
}

interface ReviewerOptionsProps {
	listId: string;
	list: RefObject<HTMLUListElement | null>;
	shown: readonly ReviewerSuggestion[];
	active: number;
	onPick: (suggestion: ReviewerSuggestion) => void;
}

/** The suggestions that match the name being typed, with a quiet word such as "team" or "code owner" beside each that has one. */
function ReviewerOptions({ listId, list, shown, active, onPick }: ReviewerOptionsProps) {
	if (shown.length === 0) return null;
	return (
		<ul id={listId} ref={list} className="reviewer-list" role="listbox" aria-label="Reviewers to pick from">
			{shown.map((suggestion, index) => (
				<li
					key={`${suggestion.kind}:${suggestion.id}`}
					id={`${listId}-${index}`}
					role="option"
					aria-selected={index === active}
					className={index === active ? "branch-option active" : "branch-option"}
					// Keeps the focus in the text field, so typing goes on after a pick.
					onMouseDown={event => event.preventDefault()}
					onClick={() => onPick(suggestion)}
				>
					{/* Names from the host, shown as text. */}
					<span className="branch-name">{suggestion.name}</span>
					{suggestion.label !== null && <span className="branch-kind">{suggestion.label}</span>}
				</li>
			))}
		</ul>
	);
}

/** The Bitbucket reviewers before the name being typed, by display name, each with a button that puts it away. */
function ReviewerChips({ chips, disabled, onRemove }: { chips: readonly ReviewerChip[]; disabled: boolean; onRemove: (index: number) => void }) {
	if (chips.length === 0) return null;
	return (
		<ul className="reviewer-chips" aria-label="Reviewers picked">
			{chips.map((chip, index) => (
				<li key={`${index}\0${chip.id}`} className="reviewer-chip">
					{/* A display name from the host, shown as text. The account ID is what Timber gets. */}
					<span className="reviewer-chip-name" title={chip.id}>{chip.name}</span>
					<button type="button" className="text-button" aria-label={`Remove ${chip.name}`} disabled={disabled} onClick={() => onRemove(index)}>×</button>
				</li>
			))}
		</ul>
	);
}
