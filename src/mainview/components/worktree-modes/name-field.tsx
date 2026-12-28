import { type KeyboardEvent, useEffect, useId, useRef } from "react";
import type { SuggestedIssue } from "../../../shared/issue-search";
import { issueKeyLabel } from "../../issue-format";
import { type LinkedIssue, describeLinkedName, linkProblem } from "./issue-link";
import type { IssueSuggestions, SuggestionsState } from "./issue-suggestions";

/** The suggestions controller and what it shows now. */
export interface Suggestions {
	controller: Pick<IssueSuggestions, "key" | "pick" | "settle" | "blur" | "focus">;
	state: SuggestionsState;
}

interface NameFieldProps {
	value: string;
	/** Null when no issues are suggested, as in tests of other parts. */
	suggestions: Suggestions | null;
	/** True while the dialog's command runs: nothing can be picked. */
	disabled: boolean;
	onChange: (value: string) => void;
	/** A pick, with the name it fills in. Left out, a pick only fills the name. */
	onPick?: (name: string, issue: SuggestedIssue) => void;
	/** The issue the name is linked to, shown under it with a button that calls `onUnlink`. Left out where names are not linked, as in Arena. */
	link?: LinkedIssue | null;
	onUnlink?: () => void;
	/** The field's words. Left out, New branch's. */
	label?: string;
	/** Null for none. */
	placeholder?: string | null;
	hint?: string;
}

/** New branch's words for the field. */
const NEW_BRANCH_WORDS = {
	label: "Name",
	placeholder: "Fix login bug",
	hint: "A branch name, a sentence, or an issue: github:123, jira:ENG-1, or linear:ENG-1. Timber decides the branch and the folder.",
};

/** One suggested issue: its key, title, and status, and a mark when it already has a worktree. */
function SuggestionRow({ issue }: { issue: SuggestedIssue }) {
	return (
		<>
			<span className="suggestion-key">{issueKeyLabel(issue.tracker, issue.key)}</span>
			<span className="suggestion-title">{issue.title}</span>
			{issue.worktree !== null && (
				<span className="suggestion-mark" title={issue.worktree.path}>Has a worktree</span>
			)}
			<span className={`suggestion-status ${issue.status.category}`}>{issue.status.name}</span>
		</>
	);
}

interface SuggestionListProps {
	id: string;
	issues: SuggestedIssue[];
	/** The highlighted row, or -1. */
	active: number;
	/** The line above an empty Name's list, or null for typed text. */
	caption: string | null;
	onPick: (issue: SuggestedIssue) => void;
}

/** The list under Name: the caption, when there is one, is its first row, never picked. */
function SuggestionList({ id, issues, active, caption, onPick }: SuggestionListProps) {
	const list = useRef<HTMLUListElement>(null);
	const offset = caption === null ? 0 : 1;
	useEffect(() => {
		if (active >= 0) list.current?.children[active + offset]?.scrollIntoView({ block: "nearest" });
	}, [active, offset]);
	return (
		<ul id={id} ref={list} className="suggestion-list" role="listbox" aria-label={caption ?? "Issues to pick from"}>
			{caption !== null && <li role="presentation" aria-hidden="true" className="suggestion-caption">{caption}</li>}
			{issues.map((issue, index) => (
				<li
					key={`${issue.tracker}:${issue.key}`}
					id={`${id}-${index}`}
					role="option"
					aria-selected={index === active}
					className={index === active ? "suggestion active" : "suggestion"}
					// Keeps the focus in the text field, so typing goes on after a pick.
					onMouseDown={event => event.preventDefault()}
					onClick={() => onPick(issue)}
				>
					<SuggestionRow issue={issue} />
				</li>
			))}
		</ul>
	);
}

/** Under a linked name: the issue, the button that removes the link, and why the name cannot be used, if so. Nothing for a name with no link. */
function LinkLine({ id, link, problem, disabled, onUnlink }: { id: string; link: LinkedIssue | null; problem: string | null; disabled: boolean; onUnlink: () => void }) {
	if (link === null) return null;
	return (
		<div id={id} className="name-link">
			<span className="name-link-issue">Linked to {issueKeyLabel(link.tracker, link.key)}</span>
			<button type="button" className="text-button" data-action="unlink" disabled={disabled} onClick={onUnlink}>Remove link</button>
			{problem !== null && <p className="field-error" role="alert">{problem}</p>}
		</div>
	);
}

/** The field's hint, or a linked name's, and the suggestions' quiet note after it. */
function NameHint({ id, hint, link, note }: { id: string; hint: string; link: LinkedIssue | null; note: string | null }) {
	return (
		<span id={id} className="field-hint">
			{link === null ? hint : describeLinkedName(link)}
			{/* Always there, so a screen reader hears the note when it changes, as Existing branch's "Reading branches". */}
			<span role="status" className="suggestion-hint">{note ? ` ${note}` : ""}</span>
		</span>
	);
}

/** The list as the field draws it: null while it is closed, empty, or the field is disabled. */
function shownList(suggestions: Suggestions | null, disabled: boolean): SuggestionsState | null {
	const state = suggestions?.state;
	return state !== undefined && state.open && state.issues.length > 0 && !disabled ? state : null;
}

/** What a screen reader is told of the list: whether it shows, which it is, and its marked row. */
function listAttributes(list: SuggestionsState | null, listId: string) {
	if (list === null) return { "aria-expanded": false };
	return { "aria-expanded": true, "aria-controls": listId, ...(list.highlighted >= 0 ? { "aria-activedescendant": `${listId}-${list.highlighted}` } : {}) };
}

/** What the suggestion list did with a key: nothing (false), kept it (true), or the issue it picked. Nothing while there is no list or the field is disabled. */
function listKey(suggestions: Suggestions | null, disabled: boolean, key: string): SuggestedIssue | boolean {
	if (!suggestions || disabled) return false;
	return suggestions.controller.key(key);
}

/**
 * The Name field of "New branch", and Arena (Beta)'s "Name or ticket", with the tracker's issues that match the
 * typed text listed under it, and the open issues that are mine or
 * unassigned while it is empty, under a line saying so (see
 * ./issue-suggestions.ts). The list is only a
 * help: whatever is typed is used as it is. Nothing is marked until an arrow
 * key moves there, so Enter on typed text still creates. Enter takes the
 * marked issue, and Escape closes the list without closing the dialog,
 * except on an empty Name's list with nothing marked, where it closes the dialog.
 * With a `link`, the name is the branch of that issue's worktree: the field
 * says which issue, and what the name must start with.
 */
export function NameField({ value, suggestions, disabled, onChange, onPick, link = null, onUnlink, label = NEW_BRANCH_WORDS.label, placeholder = NEW_BRANCH_WORDS.placeholder, hint = NEW_BRANCH_WORDS.hint }: NameFieldProps) {
	const inputId = useId();
	const listId = useId();
	const hintId = useId();
	const linkId = useId();
	const input = useRef<HTMLInputElement>(null);
	const problem = linkProblem(value, link);
	const list = shownList(suggestions, disabled);

	const pick = (issue: SuggestedIssue) => {
		if (disabled || !suggestions) return;
		const name = suggestions.controller.pick(issue);
		if (onPick) onPick(name, issue);
		else onChange(name);
	};

	const unlink = () => {
		// The name stays as it is, and is not searched for until it is edited.
		suggestions?.controller.settle(value);
		onUnlink?.();
		// The button goes away, so the keyboard goes back to the name.
		input.current?.focus();
	};

	const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
		const used = listKey(suggestions, disabled, event.key);
		if (used === false) return;
		// The list used the key: Enter does not submit, and Escape does not close the dialog.
		event.preventDefault();
		event.stopPropagation();
		if (used !== true) pick(used);
	};

	return (
		<div className="field name-field">
			<label className="field-label" htmlFor={inputId}>{label}</label>
			<input
				ref={input}
				id={inputId}
				className="field-input"
				name="name"
				role="combobox"
				aria-autocomplete="list"
				{...listAttributes(list, listId)}
				aria-describedby={link === null ? hintId : `${linkId} ${hintId}`}
				aria-invalid={problem !== null}
				value={value}
				placeholder={placeholder ?? undefined}
				autoComplete="off"
				// The phone page draws this field too: its keyboard would make github:42 into Github:42.
				autoCapitalize="none"
				autoCorrect="off"
				spellCheck={false}
				onChange={event => onChange(event.target.value)}
				onKeyDown={onKeyDown}
				// A click on a row keeps the keyboard here (see its onMouseDown), so this is Tab or a click elsewhere.
				onBlur={() => suggestions?.controller.blur()}
				onFocus={() => suggestions?.controller.focus()}
			/>
			{list && <SuggestionList id={listId} issues={list.issues} active={list.highlighted} caption={list.caption} onPick={pick} />}
			<LinkLine id={linkId} link={link} problem={problem} disabled={disabled} onUnlink={unlink} />
			<NameHint id={hintId} hint={hint} link={link} note={suggestions?.state.hint ?? null} />
		</div>
	);
}
