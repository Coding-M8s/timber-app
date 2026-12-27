import { type RefObject, useEffect, useRef } from "react";
import type { CommitSummary } from "../../shared/commit-history";
import type { Worktree } from "../../shared/model";
import { type CommitList, wantsMore } from "../commit-list";
import { COMMIT_PLACES, LIST_LIMIT_NOTE, NO_COMMITS, commitLook, historyView } from "../commit-format";
import { worktreeName } from "../phone-format";
import type { useCommitHistory } from "../use-commit-history";
import { useHoldPlace } from "../use-hold-place";
import { useKeepPlace } from "../use-keep-place";
import { usePull } from "../use-pull";
import { useSpot } from "../use-spot";
import { Chevron, ConnectionStatus, HeaderButtons, PullStrip, type Status } from "./parts";

export interface CommitsScreenProps {
	worktree: Worktree;
	history: ReturnType<typeof useCommitHistory>;
	status: Status;
	onBack: () => void;
	onOpen: (commit: CommitSummary) => void;
}

/** How far before the end of the list the next page is asked for, so it is there before the reader is. */
const NEAR_END = "400px";

/** The commits of the worktree's branch, newest first, a page more as the list is scrolled (issue 818). Read only. */
export function CommitsScreen({ worktree, history, status, onBack, onOpen }: CommitsScreenProps) {
	const { list, spot, read, message, load } = history;
	const scroller = useRef<HTMLDivElement>(null);
	const { pull, touch } = usePull(scroller, load);
	// The list is on screen again, as after a commit: back to where it was.
	useSpot(scroller, spot, list !== null, COMMIT_PLACES);
	useKeepPlace(scroller);
	// A read of the newest page that adds commits above the view leaves the commit at the top where it was.
	useHoldPlace(scroller, COMMIT_PLACES);
	const view = historyView({ list, problem: read.problem, reading: read.reading, message });
	const now = Date.now();
	return (
		<main className="screen" data-screen="commits">
			<header className="header diff-header">
				<button type="button" className="back" aria-label="Back to Changes" onClick={onBack}>
					<Chevron back size={20} />
				</button>
				<div className="worktree-title">
					<h1>Commit history</h1>
					<span className="row-detail">{worktreeName(worktree)}</span>
				</div>
				<HeaderButtons />
				<ConnectionStatus status={status} />
			</header>
			<div ref={scroller} className="scroller commit-list" data-panel="commits" {...touch}>
				<PullStrip refreshing={view.refreshing} pull={pull} />
				{view.problem !== null && <p className="repository-problem" role="alert">{view.problem}</p>}
				{view.loading && <p className="empty" data-loading="true">Reading commits…</p>}
				{view.empty && <p className="empty">{NO_COMMITS}</p>}
				{list?.commits.map(commit => <CommitRow key={commit.hash} commit={commit} now={now} onOpen={onOpen} />)}
				{list !== null && <ListEnd scroller={scroller} list={list} history={history} />}
			</div>
		</main>
	);
}

/** Under the last commit: the next page as it comes near, why it failed with Try again, or where the list stops. Nothing when no commits follow. */
export function ListEnd({ scroller, list, history }: { scroller: RefObject<HTMLDivElement | null>; list: CommitList; history: Pick<CommitsScreenProps["history"], "next" | "loadMore" | "retry"> }) {
	const { next, loadMore, retry } = history;
	if (!list.more) return null;
	if (!wantsMore(list)) return <p className="note" data-list-limit="true">{LIST_LIMIT_NOTE}</p>;
	if (next.problem === null) return <Sentinel scroller={scroller} list={list} onNear={loadMore} reading={next.reading} />;
	return (
		<div className="commit-page-problem" data-page-problem="true">
			<p className="repository-problem" role="alert">{next.problem}</p>
			<button type="button" className="button-second" data-action="retry-page" onClick={retry}>Try again</button>
		</div>
	);
}

function CommitRow({ commit, now, onOpen }: { commit: CommitSummary; now: number; onOpen: (commit: CommitSummary) => void }) {
	const look = commitLook(commit, now);
	return (
		<button type="button" className="row commit-row" data-commit={commit.hash} title={look.date} onClick={() => onOpen(commit)}>
			<span className="row-text">
				<span className="row-name commit-subject">{look.subject}</span>
				<span className="row-detail commit-meta">
					<span className="commit-who">{look.author}, {look.age}</span>
					<span className="commit-hash">{look.hash}</span>
				</span>
			</span>
			<Chevron />
		</button>
	);
}

/**
 * The end of the list: asks for the next page when it comes near the view. The watch starts again whenever the list
 * changes, so a page that does not fill the view is followed by another, and it is the list's last row, never a
 * button the person must find.
 */
function Sentinel({ scroller, list, onNear, reading }: { scroller: RefObject<HTMLDivElement | null>; list: CommitList; onNear: () => void; reading: boolean }) {
	const end = useRef<HTMLDivElement>(null);
	const latest = useRef(onNear);
	latest.current = onNear;
	useEffect(() => {
		const target = end.current;
		if (target === null || typeof IntersectionObserver === "undefined") return;
		const watch = new IntersectionObserver(entries => {
			if (entries.some(entry => entry.isIntersecting)) latest.current();
		}, { root: scroller.current, rootMargin: `0px 0px ${NEAR_END} 0px` });
		watch.observe(target);
		return () => watch.disconnect();
	// Again whenever the list changes, even to one of the same length, and when a page stops being read, so a sentinel that came into view meanwhile asks. The sentinel is not drawn for a failed page or when none follow, so this cannot loop.
	}, [scroller, list, reading]);
	return <div ref={end} className="commit-end" data-sentinel="true" aria-busy={reading}>{reading ? "Reading older commits…" : ""}</div>;
}
