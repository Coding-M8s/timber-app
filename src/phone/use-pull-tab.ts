import { useCallback, useEffect, useState } from "react";
import type { IssueDetailsResult } from "../shared/issue-details";
import type { IssueLookup } from "../shared/issues";
import type { Repository, Worktree } from "../shared/model";
import type { PhoneEngine } from "../shared/phone/methods";
import type { PullRequestComments } from "../shared/pull-request-comments";
import type { PullRequestList } from "../shared/pull-requests";
import { type PlaceKeeper, type SpotKeeper, spotKeeper } from "./places";
import { type PullSection, noCommentsAnswer, plannedPullRead, toggledFold } from "./pull-comments";
import type { Status } from "./screens/parts";
import { type Read, useRead } from "./use-read";

/** What the Pull request tab holds while the worktree is open: its three reads and which sections are folded. */
export interface PullTab {
	comments: Read<PullRequestComments>;
	issue: Read<IssueLookup>;
	details: Read<IssueDetailsResult>;
	folded: ReadonlySet<PullSection>;
	toggle: (section: PullSection) => void;
	/** Everything the tab asks for has answered, so its scroll place can be put back. */
	settled: boolean;
	/** Where the tab is scrolled to (issue 911). */
	spot: SpotKeeper;
}

interface PullTabInput {
	engine: PhoneEngine;
	repository: Repository;
	worktree: Worktree;
	list: PullRequestList | undefined;
	/** The tab is the one shown. */
	shown: boolean;
	/** The connection: the desktop can be asked unless it is not connected. */
	status: Status;
	place: PlaceKeeper;
}

/** Whether a read has ended once, well or not. */
const answered = (read: Read<unknown>): boolean => read.result !== null || read.problem !== null;

/** What the tab keeps of the worktree's place (issue 911): the folded sections and the scroll place. */
function useKeptTab(place: PlaceKeeper) {
	const [folded, setFolded] = useState<ReadonlySet<PullSection>>(() => new Set(place.now().folded));
	useEffect(() => place.change({ folded: [...folded] }), [place, folded]);
	const toggle = useCallback((section: PullSection) => setFolded(before => toggledFold(before, section)), []);
	const [spot] = useState(() => spotKeeper(place, "pull-request"));
	return { folded, toggle, spot };
}

/**
 * The pull request's comments, the worktree's issue and its details, read when the tab opens and again when the
 * phone is connected again, and kept while the worktree is open, so changing tabs loses nothing and a folded section
 * is still read. Never on every change of the workspace (`reloadTick`): each read runs Timber over the network.
 * Opening the tab again reads again, and the last answer stays shown meanwhile (`useRead` keeps it).
 */
export function usePullTab({ engine, repository, worktree, list, shown, status, place }: PullTabInput): PullTab {
	const { folded, toggle, spot } = useKeptTab(place);
	const connected = status !== "not-connected";
	const plan = plannedPullRead(list, worktree);
	const { path } = repository;
	const { branch } = worktree;
	const worktreePath = worktree.path;
	const link = worktree.issue?.kind === "linked" ? worktree.issue : null;
	const tracker = link?.tracker ?? null;
	const key = link?.key ?? null;

	const readComments = useCallback(
		async () => plan === "none" ? noCommentsAnswer(branch) : engine.readPullRequestComments({ repository: path, worktree: worktreePath }),
		[engine, plan, branch, path, worktreePath],
	);
	const readIssue = useCallback(() => engine.readIssue({ repository: path, worktree: worktreePath }), [engine, path, worktreePath]);
	const readDetails = useCallback(
		() => engine.readIssueDetails({ repository: path, tracker: tracker!, key: key! }),
		[engine, path, tracker, key],
	);
	const [comments, loadComments] = useRead(readComments);
	const [issue, loadIssue] = useRead(readIssue);
	const [details, loadDetails] = useRead(readDetails);

	useEffect(() => {
		if (shown && connected && plan !== "skip") loadComments();
	}, [shown, connected, plan, loadComments]);
	useEffect(() => {
		if (!shown || !connected || link === null) return;
		loadIssue();
		loadDetails();
	}, [shown, connected, link === null, loadIssue, loadDetails]);
	const asked = [...(plan === "skip" ? [] : [comments]), ...(link === null ? [] : [issue, details])];
	const settled = list !== undefined && asked.every(answered);
	return { comments, issue, details, folded, toggle, settled, spot };
}
