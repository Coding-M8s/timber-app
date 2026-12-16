import { useState } from "react";
import type { CommitSummary } from "../../shared/commit-history";
import type { Repository, Worktree } from "../../shared/model";
import type { PhoneEngine } from "../../shared/phone/methods";
import { useCommitHistory } from "../use-commit-history";
import { CommitFilesScreen } from "./CommitFilesScreen";
import { CommitsScreen } from "./CommitsScreen";
import type { Status } from "./parts";

export interface CommitHistoryProps {
	engine: PhoneEngine;
	repository: Repository;
	worktree: Worktree;
	status: Status;
	/** Goes up whenever the app reads the workspace again. The newest page is read again with it. */
	reloadTick: number;
	/** Back to the Changes tab. What was loaded is dropped, so the next time reads it anew, as when the app opens again. */
	onBack: () => void;
}

/**
 * A worktree's commit history over its Changes tab (issue 818): the list of commits, and the files of the one that
 * was opened. The list's state is kept here, so going back from a commit finds the pages loaded and the place.
 */
export function CommitHistory({ engine, repository, worktree, status, reloadTick, onBack }: CommitHistoryProps) {
	const history = useCommitHistory(engine, repository.path, worktree.path, reloadTick);
	const [commit, setCommit] = useState<CommitSummary | null>(null);
	if (commit !== null) {
		return <CommitFilesScreen key={commit.hash} engine={engine} repository={repository.path} worktree={worktree.path} commit={commit} status={status} reloadTick={reloadTick} onBack={() => setCommit(null)} />;
	}
	return <CommitsScreen worktree={worktree} history={history} status={status} onBack={onBack} onOpen={setCommit} />;
}
