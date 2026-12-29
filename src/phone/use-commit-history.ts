import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { messageOf } from "../shared/error-message";
import type { PhoneEngine } from "../shared/phone/methods";
import { type CommitList, type HistoryAnswer, type ReadPage, historyProblem, historyReader, listIn, mergeFirstPage, nextPageAnswered, wantsMore } from "./commit-list";
import { memorySpot } from "./places";
import { useRead, useReadAgain } from "./use-read";

/** What the next page's read is doing: nothing, running, or why it failed. A failed one is not asked again until the person says so. */
interface NextPage {
	reading: boolean;
	problem: string | null;
	/** The list the page was asked for, so a problem about an old list is not shown for another. */
	of: CommitList | null;
}

const IDLE: NextPage = { reading: false, problem: null, of: null };

/**
 * The commit history of a worktree as the phone has it (issue 818): the commits loaded so far, the newest page read
 * when it opens and again, quietly, with every reload of the workspace, and the next page of the same history, one at
 * a time. The state is the screen's own, so it is gone when the history is left and not restored when the app opens
 * again; going from a commit back to the list keeps it, with the place the list was scrolled to (`spot`).
 */
export function useCommitHistory(engine: PhoneEngine, repository: string, worktree: string, reloadTick: number) {
	const [list, setListState] = useState<CommitList | null>(null);
	/** The list as the newest answer left it, which a read that ends later checks itself against. */
	const kept = useRef<CommitList | null>(null);
	const [spot] = useState(memorySpot);
	const put = useCallback((now: CommitList) => {
		kept.current = now;
		setListState(now);
	}, []);
	const readPage = useMemo(() => historyReader((tips, skip) => engine.readCommitHistory({ repository, worktree, scope: "branch", ref: null, tips, skip })), [engine, repository, worktree]);

	const run = useCallback(async () => {
		const answer = await readPage(null, 0);
		const first = listIn(answer);
		if (first !== null) put(mergeFirstPage(kept.current, first));
		return answer;
	}, [readPage, put]);
	const [read, load, loadQuiet] = useRead(run);
	useEffect(load, [load]);
	useReadAgain(reloadTick, loadQuiet);

	const { next, loadMore, retry } = useNextPage(readPage, kept, put);
	const message = read.result === null ? null : historyProblem(read.result);
	return { list, spot, read, message, next, load, loadMore, retry };
}

/**
 * The next page of the list, asked one at a time. A page that fails is not asked again until `retry`. An answer that
 * comes after the list changed is not used.
 */
function useNextPage(readPage: ReadPage, kept: { current: CommitList | null }, put: (list: CommitList) => void) {
	const [next, setNext] = useState<NextPage>(IDLE);
	const asking = useRef(false);
	/**
	 * The list whose next page failed. Set as the answer comes, not with the draw after it: the end of the list is still
	 * watched until then, and Chrome may say it is in view even after the watch was let go (issue 1527).
	 */
	const failed = useRef<CommitList | null>(null);
	const alive = useRef(true);
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
		};
	}, []);

	const loadMore = useCallback(() => {
		const before = kept.current;
		if (asking.current || before === null || before === failed.current || !wantsMore(before)) return;
		asking.current = true;
		setNext({ reading: true, problem: null, of: before });
		/** An answer that ends after the list changed is not used, but the page is no longer being read. */
		const settle = (answer: HistoryAnswer) => {
			asking.current = false;
			if (!alive.current) return;
			const { list, problem } = nextPageAnswered(kept.current, before, answer);
			failed.current = problem === null ? null : before;
			if (list !== null) put(list);
			setNext({ reading: false, problem, of: before });
		};
		readPage(before.tips, before.commits.length).then(settle, (error: unknown) => settle({ outcome: "failed", message: messageOf(error) }));
	}, [readPage, kept, put]);

	const retry = useCallback(() => {
		failed.current = null;
		loadMore();
	}, [loadMore]);

	// A problem about a list that was replaced is gone with it.
	const shown = next.problem !== null && next.of !== kept.current ? IDLE : next;
	return { next: { reading: shown.reading, problem: shown.problem }, loadMore, retry };
}
