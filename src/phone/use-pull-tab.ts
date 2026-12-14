import { useCallback, useEffect, useState } from "react";
import type { IssueDetailsResult } from "../shared/issue-details";
import type { IssueLookup } from "../shared/issues";
import type { Repository, Worktree } from "../shared/model";
import type { PhoneEngine } from "../shared/phone/methods";
import type { PullRequestComments } from "../shared/pull-request-comments";
import type { PullRequestList } from "../shared/pull-requests";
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
}

/**
 * The pull request's comments, the worktree's issue and its details, read when the tab opens and again when the
 * phone is connected again, and kept while the worktree is open, so changing tabs loses nothing and a folded section
 * is still read. Never on every change of the workspace (`reloadTick`): each read runs Timber over the network.
 * Opening the tab again reads again, and the last answer stays shown meanwhile (`useRead` keeps it).
 */
export function usePullTab({ engine, repository, worktree, list, shown, status }: PullTabInput): PullTab {
	const [folded, setFolded] = useState<ReadonlySet<PullSection>>(new Set());
	const toggle = useCallback((section: PullSection) => setFolded(before => toggledFold(before, section)), []);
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
	return { comments, issue, details, folded, toggle };
}
