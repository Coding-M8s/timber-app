import { type KeyboardEvent, type RefObject, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { DiffLayout } from "../../shared/layout";
import type { DiffEditorHandle, DiffSelection } from "./DiffEditor";
import { type DiffMatch, type DiffReplace, FIND_BAR, type FindEvent, type FindSession, type ShownDiff, currentMatch, diffBarPress, diffMatches, foundByLine, inDiffText, inTextField, initialFind, reduceFind, selectedText, shownEvent } from "../diff-search";
import { onScreen } from "../on-screen";
import { isMac } from "../platform";
import type { AppStore } from "../store/store";
import { FindWidget, type FindWidgetProps } from "./FindWidget";
import { badPattern, describeResults } from "../find-options";
import { MAX_MATCHES, describeMatches } from "../text-editor-format";
import { findFieldKey } from "./text-editor-parts";

/*
 * A diff tab's search bar (Ctrl+F), as a file tab's editor has: the
 * text as typed, Match case, "3 of 12", and Enter, Shift+Enter, F3, and
 * Shift+F3 to step through the matches, which are marked in the lines (see
 * ../diff-search.ts). It sits above the diff's lines, inside the diff panel.
 */

/** Whether a key or a focus is in the diff's search bar. */
export const inFindBar = (target: EventTarget | null) => target instanceof Element && target.closest(`.${FIND_BAR}`) !== null;

/** What the bar and the lines need from the search. */
export interface DiffFind {
	open: boolean;
	query: string;
	caseSensitive: boolean;
	count: number;
	/** The index of the match stepped to, or -1. */
	current: number;
	/** The matches of each line as drawn, and the one stepped to, for the lines to mark. */
	found: { byLine: ReadonlyMap<string, readonly { from: number; to: number }[]>; current: DiffMatch | null };
	field: RefObject<HTMLInputElement | null>;
	type(query: string): void;
	matchCase(caseSensitive: boolean): void;
	wholeWord: boolean;
	regex: boolean;
	option(name: "wholeWord" | "regex", on: boolean): void;
	/** Find in selection, or null in a diff that is only read, where there is no editor to select in. */
	scope: { range: DiffSelection["scope"]; selected: boolean; toggle(): void } | null;
	/** What the diff's editor tells of its selection. */
	onSelection(selection: DiffSelection): void;
	step(backwards: boolean): void;
	close(): void;
	/** Find and replace is on, so the bar is the one with icon buttons. */
	widget: boolean;
	/** The replace row (issue 1661), or null where nothing can be replaced. */
	replace: {
		shown: boolean;
		value: string;
		show(shown: boolean): void;
		type(value: string): void;
		preserveCase: boolean;
		keepCase(on: boolean): void;
		one(): void;
		all(): void;
	} | null;
}

/** The widget's Whole word, regular expression, and Find in selection, none of which apply to the plain bar of the setting off. */
function useDiffSwitches(store: AppStore, find: FindSession<HTMLElement>, editor: RefObject<DiffEditorHandle | null> | undefined) {
	// Always as the editor says, so the button never shows on when Replace all would change the whole file.
	const [selection, setSelection] = useState<DiffSelection>({ scope: null, selected: false });
	const widget = store.getState().preferences.findAndReplace;
	useEffect(() => {
		if (!widget) editor?.current?.setScope(false);
	}, [widget]);
	const { wholeWord, regex } = widget ? find : { wholeWord: false, regex: false };
	return { widget, wholeWord, regex, selection, setSelection };
}

function scopeOf(editor: RefObject<DiffEditorHandle | null> | undefined, { scope, selected }: DiffSelection): DiffFind["scope"] {
	return { range: scope, selected, toggle: () => editor?.current?.setScope(scope === null) };
}

/** The matches of the diff's search, kept to the part selected while Find in selection is on. */
function useDiffMatches(find: FindSession<HTMLElement>, sections: ShownDiff["sections"], layout: DiffLayout, scope: DiffSelection["scope"], editor: RefObject<DiffEditorHandle | null> | undefined): DiffMatch[] {
	const { open, query, caseSensitive, wholeWord, regex } = find;
	return useMemo(() => {
		if (!open) return [];
		const options = { wholeWord, regex };
		if (scope === null || !editor?.current) return diffMatches(sections, layout, query, caseSensitive, options);
		// The limit on matches is of those inside the selection, so all are found first.
		return editor.current.scoped(diffMatches(sections, layout, query, caseSensitive, options, Infinity), sections).slice(0, MAX_MATCHES);
	}, [open, sections, layout, query, caseSensitive, wholeWord, regex, scope]);
}

/** What was put in place of `match`, or null when nothing was replaced. */
function replacedBy(editor: RefObject<DiffEditorHandle | null> | undefined, match: DiffMatch | undefined, search: DiffReplace): string | null {
	return match === undefined ? null : editor?.current?.replace(match, search) ?? null;
}

/** After `asked` changes from 0, do `then` once the change is drawn. */
function useAfterDraw(asked: number, then: () => void) {
	useEffect(() => {
		if (asked > 0) then();
	}, [asked]);
}

/** Where a key was pressed, as the search bar's keys count it. */
const keyPlace = (target: EventTarget | null) => ({ inFindBar: inFindBar(target), inTextField: inTextField(target) && !inDiffText(target) });

/** What the diff's replace row holds. */
function useReplaceRow() {
	const [replaceShown, setReplaceShown] = useState(false);
	const [replacement, setReplacement] = useState("");
	const [preserveCase, setPreserveCase] = useState(false);
	return { replaceShown, setReplaceShown, replacement, setReplacement, preserveCase, setPreserveCase };
}

/** The window's keys that open the diff's bar, or give its field the keyboard again. */
function useDiffBarKeys({ store, section, body, dispatch, setReplaceShown, setFocusAsked }: {
	store: AppStore;
	section: RefObject<HTMLElement | null>;
	body: RefObject<HTMLDivElement | null>;
	dispatch: (event: FindEvent<HTMLElement>) => void;
	setReplaceShown: (shown: boolean) => void;
	setFocusAsked: (next: (count: number) => number) => void;
}) {
	useEffect(() => {
		const openFind = () => {
			const active = document.activeElement;
			dispatch({ type: "opened", selected: selectedText(window.getSelection(), body.current), active: active instanceof HTMLElement ? active : null, section: section.current });
		};
		const onKey = (event: globalThis.KeyboardEvent) => {
			const state = store.getState();
			const place = keyPlace(event.target);
			const press = diffBarPress(event, { mac: isMac(), findAndReplace: state.preferences.findAndReplace }, state, onScreen(state), place);
			if (press === null) return;
			event.preventDefault();
			if (press.open) openFind();
			if (press.replaceShown !== null) setReplaceShown(press.replaceShown);
			setFocusAsked(count => count + 1);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [store]);
}

/**
 * The diff's search: Ctrl+F in the window opens it while a diff tab shows,
 * filled from the text selected in the diff, and gives its field the
 * keyboard; again from the field, it selects the field's text. Closing gives
 * the keyboard back to where it was in the diff, or to the diff's lines.
 */
export function useDiffFind({ store, shown, layout, section, body, editor, replaceable = false }: {
	store: AppStore;
	/** The diff shown: another file or comparison starts with no match stepped to, other lines keep it. */
	shown: ShownDiff;
	layout: DiffLayout;
	section: RefObject<HTMLElement | null>;
	body: RefObject<HTMLDivElement | null>;
	/** The diff's text editor while it is edited, which draws only the lines in view. */
	editor?: RefObject<DiffEditorHandle | null>;
	/** Whether the diff is edited with Find and replace on. */
	replaceable?: boolean;
}): DiffFind {
	const [find, dispatch] = useReducer(reduceFind<HTMLElement>, shown, initialFind<HTMLElement>);
	// Told while drawing, so no frame shows another diff with the old match stepped to. `shownEvent` is null once the session is over
	// these very sections, so the sections must keep their identity while nothing changes (`useShownSections` memoizes them).
	const change = shownEvent(find, shown);
	if (change !== null) dispatch(change);
	const { sections } = shown;
	const field = useRef<HTMLInputElement>(null);
	const [focusAsked, setFocusAsked] = useState(0);
	const [scrollAsked, setScrollAsked] = useState(0);
	const { replaceShown, setReplaceShown, replacement, setReplacement, preserveCase, setPreserveCase } = useReplaceRow();
	const { widget, wholeWord, regex, selection, setSelection } = useDiffSwitches(store, find, editor);
	const matches = useDiffMatches({ ...find, wholeWord, regex }, sections, layout, selection.scope, editor);
	const byLine = useMemo(() => foundByLine(matches), [matches]);
	const current = currentMatch(find, matches);

	useDiffBarKeys({ store, section, body, dispatch, setReplaceShown, setFocusAsked });

	useAfterDraw(focusAsked, () => {
		field.current?.focus();
		field.current?.select();
	});
	// Only a step scrolls: the diff read again leaves the lines where they are.
	useAfterDraw(scrollAsked, () => {
		const show = () => body.current?.querySelector(".diff-match.current")?.scrollIntoView({ block: "nearest", inline: "nearest" });
		const match = matches[current];
		if (editor?.current && match !== undefined) editor.current.revealMatch(match, show);
		else show();
	});

	const step = (backwards: boolean) => {
		if (matches.length === 0) return;
		dispatch({ type: "step", backwards, matches });
		setScrollAsked(count => count + 1);
	};
	const searched = { query: find.query, caseSensitive: find.caseSensitive, wholeWord, regex, preserveCase, replacement };
	/** Replace the match stepped to and go on to the next; with none stepped to, or one on a removed line, only step. */
	const replaceOne = () => {
		const match = matches[current];
		const inserted = replacedBy(editor, match, searched);
		if (match === undefined || inserted === null) return step(false);
		dispatch({ type: "replaced", match, inserted });
		setScrollAsked(count => count + 1);
	};

	return {
		widget,
		replace: replaceable
			? { shown: replaceShown, value: replacement, show: setReplaceShown, type: setReplacement, preserveCase, keepCase: setPreserveCase, one: replaceOne, all: () => editor?.current?.replaceAll(searched) }
			: null,
		open: find.open,
		query: find.query,
		caseSensitive: find.caseSensitive,
		count: matches.length,
		current,
		found: { byLine, current: matches[current] ?? null },
		field,
		type: query => dispatch({ type: "typed", query }),
		matchCase: caseSensitive => dispatch({ type: "caseChanged", caseSensitive }),
		wholeWord,
		regex,
		option: (option, on) => dispatch({ type: "optionChanged", option, on }),
		scope: replaceable ? scopeOf(editor, selection) : null,
		onSelection: setSelection,
		step,
		close() {
			// Closed, the next search is of the whole file again.
			editor?.current?.setScope(false);
			dispatch({ type: "closed" });
			const back = find.returnTo;
			(back?.isConnected ? back : body.current)?.focus();
		},
	};
}

/** F3 and Shift+F3 step through the matches from anywhere in the diff while the bar is open. */
export function onDiffFindKey(find: DiffFind, event: KeyboardEvent) {
	if (!find.open || event.key !== "F3" || inFindBar(event.target)) return;
	event.preventDefault();
	find.step(event.shiftKey);
}

/** Enter in the replace field replaces; its other keys are the find field's. */
function onReplaceKey(find: DiffFind, event: KeyboardEvent<HTMLInputElement>) {
	if (event.key !== "Enter") return onFieldKey(find, event);
	event.preventDefault();
	find.replace?.one();
}

function onFieldKey(find: DiffFind, event: KeyboardEvent<HTMLInputElement>) {
	const action = findFieldKey(event, false);
	if (action === "go") {
		event.preventDefault();
		find.step(event.shiftKey);
	} else if (action === "close") {
		// Only the bar closes: not the side panel, a note being written, or a drag.
		event.preventDefault();
		event.stopPropagation();
		find.close();
	}
}

/** The diff's replace row, or null where nothing can be replaced. */
function diffReplace(find: DiffFind): FindWidgetProps["replace"] {
	const { replace } = find;
	if (replace === null) return null;
	return { shown: replace.shown, onShow: replace.show, value: replace.value, onChange: replace.type, preserveCase: replace.preserveCase, onPreserveCase: replace.keepCase, onKey: event => onReplaceKey(find, event), onOne: replace.one, onAll: replace.all, disabled: find.query === "" };
}

/** Find in selection, which takes selected text to turn on. */
function diffScopeButton({ range, selected, toggle }: NonNullable<DiffFind["scope"]>): FindWidgetProps["scope"] {
	return { on: range !== null, disabled: range === null && !selected, toggle };
}

/** The bar with Find and replace on, the file tab's. */
function diffFindWidget(find: DiffFind, path: string) {
	return (
		<FindWidget
			className={FIND_BAR}
			label={`Search the diff of ${path}`}
			field={find.field}
			query={find.query}
			onQuery={find.type}
			onKey={event => onFieldKey(find, event)}
			switches={find}
			onSwitch={(name, on) => (name === "caseSensitive" ? find.matchCase(on) : find.option(name, on))}
			matches={describeResults(find.count, find.current, find.regex && badPattern(find.query))}
			found={find.count > 0}
			onStep={find.step}
			onClose={find.close}
			scope={find.scope && diffScopeButton(find.scope)}
			replace={diffReplace(find)}
		/>
	);
}

/** The bar above the diff's lines, while the search is open. */
export function DiffFindBar({ find, path }: { find: DiffFind; path: string }) {
	if (!find.open) return null;
	if (find.widget) return diffFindWidget(find, path);
	return (
		<div className={`text-editor-find-bar ${FIND_BAR}`} role="search" aria-label={`Search the diff of ${path}`}>
			<input
				ref={find.field}
				type="search"
				className="text-editor-find-field"
				aria-label="Find"
				placeholder="Find"
				value={find.query}
				spellCheck={false}
				onKeyDown={event => onFieldKey(find, event)}
				onChange={event => find.type(event.target.value)}
			/>
			<span className="text-editor-find-count" role="status">{describeMatches(find.query, find.count, find.current)}</span>
			<button type="button" className="button quiet" disabled={find.count === 0} title="Previous match (Shift+Enter)" onClick={() => find.step(true)}>Previous</button>
			<button type="button" className="button quiet" disabled={find.count === 0} title="Next match (Enter)" onClick={() => find.step(false)}>Next</button>
			<label className="text-editor-find-case">
				<input type="checkbox" checked={find.caseSensitive} onChange={event => find.matchCase(event.target.checked)} />
				Match case
			</label>
			<button type="button" className="button quiet" title="Close (Escape)" onClick={find.close}>Close</button>
		</div>
	);
}
