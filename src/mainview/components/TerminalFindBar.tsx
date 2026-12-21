import { type KeyboardEvent, useEffect, useId, useRef, useState } from "react";
import type { TerminalSession } from "../../shared/terminal";
import { openingQuery } from "../diff-search";
import { isMac } from "../platform";
import { useAppState, useStore } from "../store/react";
import type { TerminalFind, TerminalFound } from "../terminal-find";
import { type FindBarAction, ONLY_SHOWN_ROWS, findBarAction, onTerminalFindRequest } from "../terminal-find-format";
import { describeMatches } from "../text-editor-format";

const NOTHING_FOUND: TerminalFound = { count: 0, current: -1, alternate: false };

/**
 * The find bar of a session's terminal (issue 1126), with the diff's words
 * and look. It lies over the terminal's top right corner and takes no
 * height from it: a program told of a new size would draw its screen again.
 * It lasts while the pane shows the session, and only while finding is on
 * in Settings, Terminal.
 */
export function TerminalFindBar({ session }: { session: Pick<TerminalSession, "id"> }) {
	const { terminalFind } = useAppState().preferences;
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	/** Counts the requests, so that each gives the field the keyboard. */
	const [asked, setAsked] = useState(0);

	useEffect(() => onTerminalFindRequest(session.id, selected => {
		setOpen(true);
		setQuery(last => openingQuery(selected, last));
		setAsked(count => count + 1);
	}), [session.id]);
	useEffect(() => {
		if (!terminalFind) setOpen(false);
	}, [terminalFind]);

	if (!open || !terminalFind) return null;
	return <OpenBar id={session.id} query={query} asked={asked} onQuery={setQuery} onClose={() => setOpen(false)} />;
}

/** The search of the session's drawn terminal while the bar is open, once there is one, and what it found. */
function useTerminalFind(id: string, query: string, caseSensitive: boolean, bar: () => Element | null) {
	const store = useStore();
	const [find, setFind] = useState<TerminalFind | null>(null);
	const [found, setFound] = useState(NOTHING_FOUND);
	useEffect(() => {
		let closed = false;
		let opened: TerminalFind | null = null;
		void import("../terminal-view").then(views => {
			// A session closed meanwhile must not get a drawn terminal again.
			if (closed || views.sessionTerminal(id) === undefined) return;
			opened = views.terminalView(store, id).find({ onFound: setFound, bar });
			setFind(opened);
		});
		return () => {
			closed = true;
			opened?.close();
		};
	}, [store, id]);
	useEffect(() => find?.search(query, caseSensitive), [find, query, caseSensitive]);
	return { find, found };
}

function OpenBar({ id, query, asked, onQuery, onClose }: { id: string; query: string; asked: number; onQuery: (query: string) => void; onClose: () => void }) {
	const store = useStore();
	const bar = useRef<HTMLDivElement>(null);
	const field = useRef<HTMLInputElement>(null);
	const noteId = useId();
	const [caseSensitive, setCaseSensitive] = useState(false);
	const { find, found } = useTerminalFind(id, query, caseSensitive, () => bar.current);

	const focusField = () => {
		field.current?.focus();
		field.current?.select();
	};
	useEffect(focusField, [asked]);

	const close = () => {
		onClose();
		// At once: later, it would take the keyboard from a bar opened again right away.
		find?.focusTerminal();
	};
	const actions: Record<FindBarAction, () => void> = { next: () => find?.step(false), previous: () => find?.step(true), close, select: focusField };
	const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
		const action = findBarAction(event.nativeEvent, event.target === field.current, store.getState().preferences, isMac());
		if (action === null) return;
		event.preventDefault();
		// Only the bar closes: not a drag of a tab.
		event.stopPropagation();
		actions[action]();
	};

	return (
		// A right-click keeps the field's own menu, over the pane's.
		<div ref={bar} className="terminal-find-bar" role="search" aria-label="Find in this terminal" onKeyDown={onKeyDown} onContextMenu={event => event.stopPropagation()}>
			<div className="text-editor-find-bar">
				<input
					ref={field}
					type="search"
					className="text-editor-find-field"
					aria-label="Find"
					aria-describedby={found.alternate ? noteId : undefined}
					placeholder="Find"
					value={query}
					spellCheck={false}
					onChange={event => onQuery(event.target.value)}
				/>
				<span className="text-editor-find-count" role="status">{describeMatches(query, found.count, found.current)}</span>
				<button type="button" className="button quiet" disabled={found.count === 0} title="Previous match, printed earlier (Shift+Enter)" onClick={() => find?.step(true)}>Previous</button>
				<button type="button" className="button quiet" disabled={found.count === 0} title="Next match, printed later (Enter)" onClick={() => find?.step(false)}>Next</button>
				<label className="text-editor-find-case">
					<input type="checkbox" checked={caseSensitive} onChange={event => setCaseSensitive(event.target.checked)} />
					Match case
				</label>
				<button type="button" className="button quiet" title="Close (Escape)" onClick={close}>Close</button>
			</div>
			{found.alternate && <p id={noteId} className="terminal-find-note">{ONLY_SHOWN_ROWS}</p>}
		</div>
	);
}
