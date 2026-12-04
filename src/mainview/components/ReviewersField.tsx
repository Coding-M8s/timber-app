import { type KeyboardEvent, type RefObject, useEffect, useId, useRef, useState } from "react";
import type { PullRequestHost } from "../../shared/pull-requests";
import { REVIEWERS_HINT, type ReviewerChip, type ReviewerSuggestion, chosenReviewers, matchReviewers, reviewerChips, reviewerKeyStep, reviewerListNote, withReviewerToggled, withoutReviewerAt } from "../pull-request-create-format";

interface ReviewersFieldProps {
	/** The reviewers chosen, as the form keeps them: ids separated by commas, in order. */
	value: string;
	/** Called with the ids once one is checked, unchecked, or taken out. */
	onChange: (value: string) => void;
	/** The people and teams to offer (`reviewerSuggestions`). */
	suggestions: readonly ReviewerSuggestion[];
	/** Where the pull request opens. On Bitbucket a chip for an account ID no longer offered shows the end of it. */
	host?: PullRequestHost | undefined;
	/** Quiet lines about who is offered (`reviewerNotes`). */
	notes?: readonly string[];
	/** True until Timber first answers who can review: the list says it is reading. */
	reading?: boolean;
	/** True while Timber runs: nothing is offered or can be chosen. A disabled field may keep the focus without a blur. */
	disabled?: boolean;
}

/**
 * The Reviewers field of the pull request form, in the Pull request tab and
 * in the one-click dialog, which edits the same form: a multiselect list of
 * who can review, GitHub logins or `org/team`, or Bitbucket people by
 * display name. Focusing or clicking the box opens the whole list; typing
 * only narrows it. Each entry has a checkbox, and checking one adds it as a
 * chip and keeps the list open. Only listed entries can be chosen: what is
 * typed is never a reviewer. The field's value is the chosen ids, so the
 * command shown and the one run pass them, each once, in the order chosen.
 * Nothing is ever checked for the person.
 */
export function ReviewersField({ value, onChange, suggestions, host, notes = [], reading = false, disabled = false }: ReviewersFieldProps) {
	const inputId = useId();
	const hintId = useId();
	const box = useRef<HTMLInputElement>(null);
	const chips = reviewerChips(value, suggestions, host === "bitbucket");
	return (
		<div className="field">
			<label className="field-label" htmlFor={inputId}>Reviewers</label>
			<ReviewerChips chips={chips} disabled={disabled} onRemove={index => {
				onChange(withoutReviewerAt(value, index));
				// The button goes away: the keyboard goes back to the box.
				box.current?.focus();
			}} />
			<ReviewerBox
				inputId={inputId}
				box={box}
				describedBy={[hintId, ...notes.map((_, index) => `${hintId}-${index}`)].join(" ")}
				value={value}
				chipCount={chips.length}
				onChange={onChange}
				suggestions={suggestions}
				reading={reading}
				disabled={disabled}
			/>
			<ReviewerHints hintId={hintId} notes={notes} />
		</div>
	);
}

interface ReviewerBoxProps {
	inputId: string;
	box: RefObject<HTMLInputElement | null>;
	/** The ids of the hint and the quiet lines. */
	describedBy: string;
	value: string;
	chipCount: number;
	onChange: (value: string) => void;
	suggestions: readonly ReviewerSuggestion[];
	reading: boolean;
	disabled: boolean;
}

/** The box where the list is narrowed, and the list that opens under it, over the fields below. */
function ReviewerBox({ inputId, box, describedBy, value, chipCount, onChange, suggestions, reading, disabled }: ReviewerBoxProps) {
	const listId = useId();
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	// The marked entry by id, so it stays on the same person when Timber's answer changes the list.
	const [marked, setMarked] = useState<string | null>(null);
	const { showing, matches, shown, active } = listState(open && !disabled, suggestions, query, marked);
	const note = showing ? reviewerListNote(reading, suggestions.length, matches.count) : null;

	// A run that ends leaves the box focused: the list stays shut until it is asked for again.
	useEffect(() => {
		if (disabled) close(setOpen, setMarked);
	}, [disabled]);

	const toggle = (suggestion: ReviewerSuggestion) => {
		if (!disabled) onChange(withReviewerToggled(value, suggestion.id));
	};
	const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		const step = reviewerKeyStep(event.key, {
			open: showing, count: shown.length, active, box: query, marked, disabled, repeat: event.repeat, value,
			shown: shown.map(suggestion => suggestion.id), matched: matches.shown.map(suggestion => suggestion.id),
		});
		if (step === null) return;
		// The key is the field's, so a dialog behind does not take it too: Escape that closes the list leaves the dialog open.
		event.preventDefault();
		setOpen(step.open);
		setMarked(step.marked);
		if (step.value !== value) onChange(step.value);
	};

	return (
		<div className="reviewer-box">
			<input
				ref={box}
				id={inputId}
				className="field-input"
				name="reviewers"
				role="combobox"
				aria-autocomplete="list"
				{...listAria(listId, showing, shown.length, active)}
				aria-describedby={describedBy}
				aria-disabled={disabled || undefined}
				readOnly={disabled}
				autoComplete="off"
				autoCapitalize="off"
				spellCheck={false}
				value={query}
				placeholder={boxPlaceholder(chipCount)}
				onFocus={() => setOpen(!disabled)}
				onClick={() => setOpen(!disabled)}
				onBlur={() => {
					close(setOpen, setMarked);
					setQuery("");
				}}
				onChange={event => {
					setQuery(event.target.value);
					setOpen(true);
					setMarked(null);
				}}
				onKeyDown={onKeyDown}
			/>
			{showing && <ReviewerPopup listId={listId} shown={shown} more={matches.more} active={active} chosen={new Set(chosenReviewers(value).map(id => id.toLowerCase()))} note={note} onToggle={suggestion => {
				setMarked(suggestion.id);
				toggle(suggestion);
			}} />}
			{/* Mounted from the start, so a screen reader hears the line when it changes. */}
			<span className="visually-hidden" role="status">{note ?? ""}</span>
		</div>
	);
}

/** What the list shows: every match while it is open, none while it is closed, and the marked one while it shows. */
function listState(showing: boolean, suggestions: readonly ReviewerSuggestion[], query: string, marked: string | null) {
	const matches = matchReviewers(suggestions, query);
	const shown = showing ? matches.shown : [];
	return { showing, matches, shown, active: shown.findIndex(suggestion => suggestion.id === marked) };
}

const boxPlaceholder = (chipCount: number) => chipCount === 0 ? "None" : "Add another";

function close(setOpen: (open: boolean) => void, setMarked: (marked: string | null) => void): void {
	setOpen(false);
	setMarked(null);
}

/** The combobox's list attributes: whether the list shows, which it is, and the marked option. */
function listAria(listId: string, showing: boolean, count: number, active: number) {
	return {
		"aria-expanded": showing,
		"aria-controls": count > 0 ? listId : undefined,
		"aria-activedescendant": active >= 0 ? `${listId}-${active}` : undefined,
	};
}

/** The field's hint, then the quiet lines about who is offered, each with an id the box names. */
function ReviewerHints({ hintId, notes }: { hintId: string; notes: readonly string[] }) {
	return (
		<>
			<span className="field-hint" id={hintId}>{REVIEWERS_HINT}</span>
			{notes.map((note, index) => <span key={`${index}\0${note}`} className="field-hint" id={`${hintId}-${index}`}>{note}</span>)}
		</>
	);
}

/** The list under the box, over the fields below, and the line beside it. */
function ReviewerPopup({ note, ...options }: Omit<ReviewerOptionsProps, "list"> & { note: string | null }) {
	const popup = useRef<HTMLDivElement>(null);
	const list = useRef<HTMLUListElement>(null);
	// In a short dialog the list would open below what shows: the dialog scrolls to it.
	// Again when Timber's answer fills it.
	const count = options.shown.length;
	useEffect(() => {
		popup.current?.scrollIntoView({ block: "nearest" });
	}, [count]);
	useEffect(() => {
		if (options.active >= 0) list.current?.children[options.active]?.scrollIntoView({ block: "nearest" });
	}, [options.active]);
	return (
		// A press anywhere on the list keeps the focus in the box, so the list stays open and what is typed stays.
		<div ref={popup} className="reviewer-popup" onMouseDown={event => event.preventDefault()}>
			<ReviewerOptions {...options} list={list} />
			{note !== null && <p className="reviewer-list-note" aria-hidden="true">{note}</p>}
		</div>
	);
}

interface ReviewerOptionsProps {
	listId: string;
	list: RefObject<HTMLUListElement | null>;
	shown: readonly ReviewerSuggestion[];
	/** How many more match than show. */
	more: number;
	active: number;
	/** The chosen ids, in lower case. */
	chosen: ReadonlySet<string>;
	onToggle: (suggestion: ReviewerSuggestion) => void;
}

/** The entries that match what is typed, each with a checkbox and a quiet word such as "team" or "code owner" beside it. */
function ReviewerOptions({ listId, list, shown, more, active, chosen, onToggle }: ReviewerOptionsProps) {
	if (shown.length === 0) return null;
	return (
		<ul id={listId} ref={list} className="reviewer-list" role="listbox" aria-multiselectable="true" aria-label="Who can review">
			{shown.map((suggestion, index) => (
				<li
					key={`${suggestion.kind}:${suggestion.id}`}
					id={`${listId}-${index}`}
					role="option"
					aria-selected={chosen.has(suggestion.id.toLowerCase())}
					className={index === active ? "branch-option reviewer-option active" : "branch-option reviewer-option"}
					onClick={() => onToggle(suggestion)}
				>
					<span className="reviewer-check" aria-hidden="true" />
					{/* Names from the host, shown as text. */}
					<span className="branch-name">{suggestion.name}</span>
					{suggestion.label !== null && <span className="branch-kind">{suggestion.label}</span>}
				</li>
			))}
			{more > 0 && <li role="presentation" className="branch-note">{more} more. Type to narrow the list.</li>}
		</ul>
	);
}

/** The chosen reviewers, in order, by name, each with a button that takes it out. */
function ReviewerChips({ chips, disabled, onRemove }: { chips: readonly ReviewerChip[]; disabled: boolean; onRemove: (index: number) => void }) {
	if (chips.length === 0) return null;
	return (
		<ul className="reviewer-chips" aria-label="Reviewers chosen">
			{chips.map((chip, index) => (
				<li key={`${index}\0${chip.id}`} className="reviewer-chip">
					{/* A name from the host, shown as text. The id is what Timber gets. */}
					<span className="reviewer-chip-name" title={chip.id}>{chip.name}</span>
					<button type="button" className="text-button" aria-label={`Remove ${chip.name}`} disabled={disabled} onClick={() => onRemove(index)}>×</button>
				</li>
			))}
		</ul>
	);
}
