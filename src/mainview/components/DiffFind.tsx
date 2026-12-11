import { type KeyboardEvent, type RefObject, useEffect, useMemo, useRef, useState } from "react";
import type { DiffLayout } from "../../shared/layout";
import { type DiffMatch, diffFindKey, diffMatches, foundByLine, inTextField, keepCurrent, openingQuery, stepMatch } from "../diff-search";
import type { ShownSection } from "../diff-unchanged";
import type { AppStore } from "../store/store";
import { describeMatches } from "../text-editor-format";
import { findFieldKey } from "./text-editor-parts";

/*
 * The diff tab's search bar (Ctrl+F), as the File tab's editor has: the
 * text as typed, Match case, "3 of 12", and Enter, Shift+Enter, F3, and
 * Shift+F3 to step through the matches, which are marked in the lines (see
 * ../diff-search.ts). It sits above the diff's lines, inside the diff panel.
 */

const FIND_BAR = "diff-find-bar";

/** Whether a key or a focus is in the diff's search bar. */
export const inFindBar = (target: EventTarget | null) => target instanceof Element && target.closest(`.${FIND_BAR}`) !== null;

interface FindState {
	open: boolean;
	query: string;
	caseSensitive: boolean;
	/** The match stepped to last, kept by its place so it stays put when the matches change. Null until the first step. */
	stepped: DiffMatch | null;
}

/** The text selected in the diff's lines, or "" when there is none there. */
function selectedIn(body: HTMLElement | null): string {
	const selection = window.getSelection();
	if (body === null || selection === null || selection.isCollapsed) return "";
	return body.contains(selection.anchorNode) && body.contains(selection.focusNode) ? selection.toString() : "";
}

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
 * The diff's search: Ctrl+F in the window opens it while the diff tab shows,
 * filled from the text selected in the diff, and gives its field the
 * keyboard; again from the field, it selects the field's text. Closing gives
 * the keyboard back to where it was in the diff, or to the diff's lines.
 */
export function useDiffFind({ store, sections, layout, section, body, shownWith }: {
	store: AppStore;
	sections: readonly ShownSection[];
	layout: DiffLayout;
	section: RefObject<HTMLElement | null>;
	body: RefObject<HTMLDivElement | null>;
	/** What, when it changes, shows another diff: none is stepped to there yet. */
	shownWith: readonly unknown[];
}): DiffFind {
	const [find, setFind] = useState<FindState>({ open: false, query: "", caseSensitive: false, stepped: null });
	const field = useRef<HTMLInputElement>(null);
	const returnTo = useRef<HTMLElement | null>(null);
	const [focusAsked, setFocusAsked] = useState(0);
	const [scrollAsked, setScrollAsked] = useState(0);
	const matches = useMemo(() => (find.open ? diffMatches(sections, layout, find.query, find.caseSensitive) : []), [find.open, sections, layout, find.query, find.caseSensitive]);
	const byLine = useMemo(() => foundByLine(matches), [matches]);
	const current = keepCurrent(find.stepped, matches);

	useEffect(() => setFind(state => ({ ...state, stepped: null })), shownWith);

	useEffect(() => {
		const onKey = (event: globalThis.KeyboardEvent) => {
			const action = diffFindKey(event, store.getState(), { inFindBar: inFindBar(event.target), inTextField: inTextField(event.target) });
			if (action === null) return;
			event.preventDefault();
			if (action === "open") {
				const selected = selectedIn(body.current);
				const active = document.activeElement;
				returnTo.current = active instanceof HTMLElement && section.current?.contains(active) && !inFindBar(active) ? active : null;
				setFind(state => {
					const query = openingQuery(selected, state.query);
					return { ...state, open: true, query, stepped: query === state.query ? state.stepped : null };
				});
			}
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
	useAfterDraw(scrollAsked, () => body.current?.querySelector(".diff-match.current")?.scrollIntoView({ block: "nearest", inline: "nearest" }));

	return {
		open: find.open,
		query: find.query,
		caseSensitive: find.caseSensitive,
		count: matches.length,
		current,
		found: { byLine, current: matches[current] ?? null },
		field,
		type: query => setFind(state => ({ ...state, query, stepped: null })),
		matchCase: caseSensitive => setFind(state => ({ ...state, caseSensitive })),
		step(backwards) {
			const next = stepMatch(current, matches.length, backwards);
			if (next < 0) return;
			setFind(state => ({ ...state, stepped: matches[next]! }));
			setScrollAsked(count => count + 1);
		},
		close() {
			setFind(state => ({ ...state, open: false, stepped: null }));
			const back = returnTo.current;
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
