import { type KeyboardEvent, type RefObject, useEffect, useMemo, useReducer, useRef, useState } from "react";
import type { DiffLayout } from "../../shared/layout";
import type { DiffEditorHandle } from "./DiffEditor";
import { type DiffMatch, FIND_BAR, type ShownDiff, currentMatch, diffFindKey, diffMatches, foundByLine, inDiffText, inTextField, initialFind, reduceFind, selectedText, shownEvent } from "../diff-search";
import { onScreen } from "../on-screen";
import type { AppStore } from "../store/store";
import { describeMatches } from "../text-editor-format";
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
	step(backwards: boolean): void;
	close(): void;
}

/** After `asked` changes from 0, do `then` once the change is drawn. */
function useAfterDraw(asked: number, then: () => void) {
	useEffect(() => {
		if (asked > 0) then();
	}, [asked]);
}

/**
 * The diff's search: Ctrl+F in the window opens it while a diff tab shows,
 * filled from the text selected in the diff, and gives its field the
 * keyboard; again from the field, it selects the field's text. Closing gives
 * the keyboard back to where it was in the diff, or to the diff's lines.
 */
export function useDiffFind({ store, shown, layout, section, body, editor }: {
	store: AppStore;
	/** The diff shown: another file or comparison starts with no match stepped to, other lines keep it. */
	shown: ShownDiff;
	layout: DiffLayout;
	section: RefObject<HTMLElement | null>;
	body: RefObject<HTMLDivElement | null>;
	/** The diff's text editor while it is edited, which draws only the lines in view. */
	editor?: RefObject<DiffEditorHandle | null>;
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
	const matches = useMemo(() => (find.open ? diffMatches(sections, layout, find.query, find.caseSensitive) : []), [find.open, sections, layout, find.query, find.caseSensitive]);
	const byLine = useMemo(() => foundByLine(matches), [matches]);
	const current = currentMatch(find, matches);

	useEffect(() => {
		const openFind = () => {
			const active = document.activeElement;
			dispatch({ type: "opened", selected: selectedText(window.getSelection(), body.current), active: active instanceof HTMLElement ? active : null, section: section.current });
		};
		const onKey = (event: globalThis.KeyboardEvent) => {
			const state = store.getState();
			const action = diffFindKey(event, state, onScreen(state), { inFindBar: inFindBar(event.target), inTextField: inTextField(event.target) && !inDiffText(event.target) });
			if (action === null) return;
			event.preventDefault();
			if (action === "open") openFind();
			setFocusAsked(count => count + 1);
		};
		window.addEventListener("keydown", onKey);
		return () => window.removeEventListener("keydown", onKey);
	}, [store]);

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

	return {
		open: find.open,
		query: find.query,
		caseSensitive: find.caseSensitive,
		count: matches.length,
		current,
		found: { byLine, current: matches[current] ?? null },
		field,
		type: query => dispatch({ type: "typed", query }),
		matchCase: caseSensitive => dispatch({ type: "caseChanged", caseSensitive }),
		step(backwards) {
			if (matches.length === 0) return;
			dispatch({ type: "step", backwards, matches });
			setScrollAsked(count => count + 1);
		},
		close() {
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

/** The bar above the diff's lines, while the search is open. */
export function DiffFindBar({ find, path }: { find: DiffFind; path: string }) {
	if (!find.open) return null;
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
