import { useEffect, useRef, useState } from "react";
import { textQueryProblem } from "../../shared/worktree-text-search";
import { SEARCH_FILES_PAUSE_MILLISECONDS, type SearchFilesAnswer, searchFilesKey } from "../search-files-format";
import type { AppStore } from "../store/store";

/*
 * Running a search of a worktree's files as its words change, for the search
 * in files box (./SearchFilesDialog.tsx) and the Search view
 * (./SearchPanel.tsx).
 */

export interface TextSearchRun {
	store: AppStore;
	worktree: string;
	query: string;
	wholeWord: boolean;
	/** Left out, case counts by the query's own letters. */
	matchCase?: boolean;
	/** Ask for one row per match, and what each file holds, so they can be replaced. */
	each?: boolean;
	/** The answer shown: not searched again while it is for these words, unless it is marked `stale`. */
	shown: SearchFilesAnswer | null;
	/** Counts the times the same words were asked for again, which also runs a search that was stopped. */
	again?: number;
	/** The newest search's answer, or null for words that are not searched. */
	answered: (answer: SearchFilesAnswer | null) => void;
}

/**
 * What to do for words and switches of `key`: keep the answer shown, which is
 * for them and not stale; drop it, for words that are not searched; or search.
 */
export function nextSearch(shown: SearchFilesAnswer | null, query: string, key: string): "keep" | "clear" | "search" {
	if (shown !== null && shown.stale !== true && searchFilesKey(shown) === key) return "keep";
	return textQueryProblem(query) === null ? "search" : "clear";
}

/**
 * Each change stops the search still running at once, and starts a new one
 * after a pause in typing. Only the newest search's answer is kept: an older
 * one that comes late is dropped, so it never replaces newer results. Leaving
 * stops the search still running. Answers whether one is under way, and
 * whether the last was stopped by something else.
 */
export function useTextSearchRun({ store, worktree, query, wholeWord, matchCase, each, shown, again = 0, answered }: TextSearchRun): { searching: boolean; stopped: boolean } {
	const [searching, setSearching] = useState(false);
	const [stopped, setStopped] = useState(false);
	const latest = useRef(0);
	const running = useRef(false);
	const key = searchFilesKey({ query, wholeWord, matchCase });
	const stale = shown?.stale === true;
	useEffect(() => {
		const mine = ++latest.current;
		if (running.current) {
			store.stopWorktreeTextSearch();
			running.current = false;
		}
		setStopped(false);
		const next = nextSearch(shown, query, key);
		if (next !== "search") {
			if (next === "clear") answered(null);
			setSearching(false);
			return;
		}
		setSearching(true);
		const timer = setTimeout(() => {
			running.current = true;
			void store.searchWorktreeText(worktree, query, wholeWord, { matchCase, each }).then(result => {
				if (mine !== latest.current) return;
				running.current = false;
				// Stopped by something other than this one: the rows stay as they were.
				if (result.outcome === "stopped") setStopped(true);
				else answered({ query, wholeWord, ...(matchCase === undefined ? {} : { matchCase }), result });
				setSearching(false);
			});
		}, SEARCH_FILES_PAUSE_MILLISECONDS);
		return () => clearTimeout(timer);
	}, [store, worktree, key, stale, again]);
	useEffect(() => () => {
		latest.current++;
		if (running.current) store.stopWorktreeTextSearch();
	}, [store]);
	return { searching, stopped };
}
