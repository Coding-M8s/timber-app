import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { messageOf } from "../shared/error-message";
import type { IssueTrackers } from "../shared/issue-trackers";
import type { IssueTracker } from "../shared/model";
import type { PhoneEngine } from "../shared/phone/methods";
import { pickedBranch } from "../mainview/components/worktree-modes/issue-link";
import { type IssueSuggestions, createIssueSuggestions } from "../mainview/components/worktree-modes/issue-suggestions";
import type { Suggestions } from "../mainview/components/worktree-modes/name-field";
import { preloadedList } from "../mainview/components/worktree-modes/name-suggestions";

/**
 * What the New worktree screen reads from the desktop (issue 821): the
 * trackers and the branches, each read once, the first time it is wanted, and
 * the desktop's own issue suggestions over the phone's engine. Nothing is
 * shown from a read that ends after the screen is gone.
 */

/**
 * Reads once, the first time `wanted` is true, and answers undefined until it ends. A read that throws is
 * `failed(message)`. An answer that comes after the screen is gone is ignored.
 */
export function useReadOnce<T>(wanted: boolean, read: () => Promise<T>, failed: (message: string) => T): T | undefined {
	const [value, setValue] = useState<T>();
	const started = useRef(false);
	const alive = useRef(true);
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
		};
	}, []);
	useEffect(() => {
		if (!wanted || started.current) return;
		started.current = true;
		read().then(
			answer => alive.current && setValue(answer),
			(error: unknown) => alive.current && setValue(failed(messageOf(error))),
		);
	});
	return value;
}

/** The repository's issue trackers, read the first time `wanted`. Undefined while they are read, and `ok: false` when they could not be. */
export function useIssueTrackers(engine: PhoneEngine, repository: string, wanted: boolean): IssueTrackers | undefined {
	return useReadOnce(wanted, () => engine.readIssueTrackers(repository), message => ({ ok: false, message }));
}

/**
 * The issue suggestions the desktop's New worktree dialog makes, over the
 * phone's engine, for its Name field. They start without the keyboard, so
 * the list opens when Name is tapped, not when the screen shows.
 */
export function useIssueSuggestions(engine: PhoneEngine, repository: string, trackers: IssueTrackers | undefined, ask: { active: boolean; text: string; tracker: IssueTracker | null }): Suggestions {
	const latest = useRef(trackers);
	latest.current = trackers;
	const [suggestions] = useState<IssueSuggestions>(() => {
		const made = createIssueSuggestions({
			search: request => engine.searchIssues(request),
			// Only the issues a pick can name here, as the window's dialog lists them: it needs the trackers' GitHub repository, read by then.
			preload: preloadedList({ readSuggestionList: request => engine.listIssues(request) }, repository, { getState: () => ({ trackers: latest.current }) }),
			repository,
			pickedName: pickedBranch,
		});
		made.blur();
		return made;
	});
	const shown = useSyncExternalStore(suggestions.subscribe, suggestions.getState, suggestions.getState);
	const { active, text, tracker } = ask;
	useLayoutEffect(() => {
		if (active) suggestions.type(text, tracker);
		else suggestions.pause();
	}, [suggestions, active, text, tracker]);
	useEffect(() => () => suggestions.pause(), [suggestions]);
	return { controller: suggestions, state: shown };
}
