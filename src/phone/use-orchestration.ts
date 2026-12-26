import { type RefObject, useEffect, useLayoutEffect, useMemo, useState, useSyncExternalStore } from "react";
import type { Repository } from "../shared/model";
import { MAX_SUBSCRIPTIONS, type PhoneEngine } from "../shared/phone/methods";
import type { PullRequestList } from "../shared/pull-requests";
import { followLines } from "./follow-lines";
import type { PhoneOrchestration } from "./orchestration-reads";
import { type LineScreen, createScreenPool } from "./screen-pool";

/** What the board of one repository read (issue 1093), read when it opens and again for each new connection. */
export function useOrchestration(board: PhoneOrchestration, engine: PhoneEngine | null, repository: Repository, pullRequests: PullRequestList | undefined) {
	const state = useSyncExternalStore(board.subscribe, board.getState, board.getState);
	useEffect(() => engine === null ? undefined : board.open(engine), [board, engine]);
	useEffect(() => board.listed(repository, pullRequests), [board, repository, pullRequests]);
	return state;
}

export interface FollowedScreens {
	texts: Readonly<Record<string, string>>;
	drawings: Readonly<Record<string, LineScreen | null>>;
}

/** How much of a card is in view before its session is followed. */
const IN_VIEW = 0.25;

/** Tell `show` the sessions of the cards of `box` that are in view, in the board's order, now and whenever that changes. Answers how to stop. */
function watchCards(box: HTMLElement, show: (ids: readonly string[]) => void): () => void {
	const cards = [...box.querySelectorAll<HTMLElement>("[data-screen-of]")];
	// An observer of no card says nothing.
	if (cards.length === 0) show([]);
	const inView = new Map<Element, boolean>();
	const observer = new IntersectionObserver(entries => {
		for (const { target, isIntersecting } of entries) inView.set(target, isIntersecting);
		show(cards.filter(card => inView.get(card)).map(card => card.dataset.screenOf!));
	}, { root: box, threshold: IN_VIEW });
	for (const card of cards) observer.observe(card);
	return () => observer.disconnect();
}

/**
 * The last lines of each session whose card is in view, by session id. The cards are the elements of `scroller` with
 * `data-screen-of`, and `layout` changes whenever one was added, moved, or removed. What was drawn stays while its card is out of view or the phone is not connected (`engine` is
 * null then), and nothing is followed. It ends with the screen, before the next one follows a terminal of its own.
 * `drawings` are the screens of the sessions followed now, for their agents' questions (issue 1236).
 */
export function useScreens(scroller: RefObject<HTMLElement | null>, engine: PhoneEngine | null, layout: string): FollowedScreens {
	const [texts, setTexts] = useState<Record<string, string>>({});
	const [drawings, setDrawings] = useState<Record<string, LineScreen | null>>({});
	const pool = useMemo(() => engine === null ? null : createScreenPool({
		limit: MAX_SUBSCRIPTIONS,
		follow: followLines(engine),
		draw: (id, text) => setTexts(before => before[id] === text ? before : { ...before, [id]: text }),
		screen: (id, screen) => setDrawings(before => ({ ...before, [id]: screen })),
	}), [engine]);
	useLayoutEffect(() => () => pool?.stop(), [pool]);
	useEffect(() => {
		const box = scroller.current;
		if (box === null || pool === null) return;
		return watchCards(box, pool.show);
	}, [scroller, pool, layout]);
	return { texts, drawings };
}
