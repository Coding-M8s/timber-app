import { useCallback, useEffect, useRef, useState } from "react";
import { messageOf } from "../shared/error-message";
import type { PhoneEngine } from "../shared/phone/methods";
import { type WorktreeTextSearchResult, textQueryProblem } from "../shared/worktree-text-search";
import { type TextState, askText, idleText, textInterrupted, withTextAnswer } from "./text-search-state";

/** How long the typing must pause before the text is searched. */
export const TEXT_PAUSE_MS = 300;

export interface TextSearch {
	state: TextState;
	/** Search again now, without saying so on screen: a pull down, or the workspace read again. */
	again: () => void;
}

interface Asked {
	engine: PhoneEngine;
	repository: string;
	worktree: string;
	/** The query exactly as typed. */
	query: string;
	wholeWord: boolean;
	/** Whether the text search is the one shown, while the search is open. */
	enabled: boolean;
}

const failed = (error: unknown): WorktreeTextSearchResult => ({ outcome: "failed", message: messageOf(error) });

/**
 * The text search of the Files tab: the query is sent as typed 300 ms after the typing pauses, when it is a query at
 * all. Only the newest search's answer counts, and the old rows stay while it runs. An answer of "stopped" for the
 * newest search, which another phone's search can cause, is asked once more, and then the search says it was
 * interrupted. Searching again during the pause sends one search, not two. The alive and sequence guards drop an answer that comes after the screen is gone or a newer ask.
 */
export function useTextSearch({ engine, repository, worktree, query, wholeWord, enabled }: Asked): TextSearch {
	const [state, setState] = useState<TextState>(idleText);
	const sequence = useRef(0);
	/** The timer of the pause before a search is sent, if one is waiting. */
	const pause = useRef<ReturnType<typeof setTimeout> | null>(null);
	const alive = useRef(true);
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
		};
	}, []);

	const run = useCallback(async (mine: number) => {
		const outcome = await askText(
			() => engine.searchWorktreeText({ repository, worktree, query, ...(wholeWord ? { wholeWord } : {}) }).catch(failed),
			() => alive.current && sequence.current === mine,
		);
		if (outcome === null) return;
		setState(before => outcome === "interrupted" ? textInterrupted(before) : withTextAnswer(before, query, wholeWord, outcome));
	}, [engine, repository, worktree, query, wholeWord]);

	useEffect(() => {
		sequence.current += 1;
		const mine = sequence.current;
		if (!enabled || textQueryProblem(query) !== null) {
			setState(idleText);
			return;
		}
		setState(before => ({ ...before, searching: true, problem: null, interrupted: false }));
		const timer = setTimeout(() => {
			pause.current = null;
			void run(mine);
		}, TEXT_PAUSE_MS);
		pause.current = timer;
		return () => {
			clearTimeout(timer);
			pause.current = null;
		};
	}, [enabled, query, wholeWord, run]);

	const again = useCallback(() => {
		if (!enabled || textQueryProblem(query) !== null) return;
		// A search still waiting out the pause is this one: it is not sent a second time.
		if (pause.current !== null) {
			clearTimeout(pause.current);
			pause.current = null;
		}
		sequence.current += 1;
		setState(before => ({ ...before, problem: null, interrupted: false }));
		void run(sequence.current);
	}, [enabled, query, run]);

	return { state, again };
}
