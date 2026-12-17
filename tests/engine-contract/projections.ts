import type { FileChangesResult } from "../../src/shared/file-changes";
import type { ChopOptions } from "../../src/shared/chops";
import type { BranchSuggestion, Repository } from "../../src/shared/model";
import type { TerminalSession } from "../../src/shared/terminal";

/**
 * The parts of an answer both engines must agree on. A suite compares these,
 * never whole answers, and its expectations come from the scene, since each
 * engine runs in a test file of its own.
 *
 * Left out, with why:
 * - A worktree's `id`, `head`, and `canonicalPath`: Git's own identity and
 *   commit hashes, which the mock makes up.
 * - `sync`, `baseCounts`, `base`, `issue`, `review`: the scene has no remote,
 *   saved base, or review; other suites can add them with a scene that has.
 * - A repository's `setup`, `fallbackBase`, and `nothingToFetch`: read from
 *   Timber's settings files and the remotes, not from the repository's worktrees.
 * - A changed file's `added`, `removed`, and `version`: the mock's sample patches
 *   are not the scene's files.
 * - A session's `worktree`: the worktree's `id`, left out above.
 * - A session's `id`, `shell`, and `command`: what runs differs on
 *   purpose (docs/decisions/0002-terminal-session-lifecycle.md), and so does
 *   what it prints, which no suite reads.
 * - The chop options' `newAgent`, beyond that it is a name or a reason: which
 *   agents are installed is the machine's.
 */
export function repositoryPart(repository: Repository) {
	return {
		path: repository.path,
		name: repository.name,
		available: repository.available,
		failure: repository.failure,
		// The scene has no remote, so both engines name none: Git's own `git remote`, and the mock's data.
		remotes: repository.remotes,
		worktrees: repository.worktrees.map(worktree => ({
			path: worktree.path,
			branch: worktree.branch,
			primary: worktree.primary,
			detached: worktree.detached,
			locked: worktree.locked,
			prunable: worktree.prunable,
			pathExists: worktree.pathExists,
			changes: worktree.changes.kind === "known"
				? { kind: "known", modified: [...worktree.changes.modified].sort(), untracked: [...worktree.changes.untracked].sort() }
				: { kind: worktree.changes.kind },
			conflicts: worktree.conflicts ?? null,
		})),
	};
}

export function branchesPart(branches: BranchSuggestion[] | null) {
	return branches === null ? null : branches.map(branch => `${branch.kind} ${branch.selector}`);
}

export function fileChangesPart(result: FileChangesResult) {
	if (result.outcome !== "read") return { outcome: result.outcome };
	const files = result.files.map(file => `${file.area} ${file.kind} ${file.path}`).sort();
	return { outcome: result.outcome, files, more: result.more, compared: result.compared, hasCommit: result.hasCommit, operation: result.operation, detached: result.detached };
}

export function chopOptionsPart(options: ChopOptions | null) {
	if (options === null) return null;
	const { use, arrangement, newAgent } = options;
	return { use, arrangement, newAgent: (newAgent.name === null) !== (newAgent.reason === null) };
}

export function sessionPart(session: TerminalSession) {
	return { kind: session.kind, repository: session.repository, path: session.path, name: session.name, state: session.state.kind };
}
