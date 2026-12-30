// Looking at a merged landing's branches in the repository (issue 1552). Read-only: what they mean is decided in
// ../shared/landing-finish.ts.
import type { Repository } from "../shared/model";
import type { FinishFacts, FinishTrouble } from "../shared/landing-finish";
import type { StoredLanding } from "../shared/landing-runner";
import type { Git, GitOptions } from "./landing-git";
import { commitOf, localHeads, uncommittedBranches } from "./landing-plan";

/** `git status` would refresh the index otherwise. */
const READ_ONLY: GitOptions = { environment: { GIT_OPTIONAL_LOCKS: "0" } };

/** Why the landing's own worktree is not at the commit its check passed on, or null. */
async function landingTrouble(git: Git, { landing }: StoredLanding, dirty: ReadonlyMap<string, string>): Promise<FinishTrouble | null> {
	const { worktree, branch, commit } = landing;
	const on = await git.attempt(worktree!, ["symbolic-ref", "--quiet", "HEAD"]);
	if (on.stdout.trim() !== `refs/heads/${branch}` || await commitOf(git, worktree!, "HEAD") !== commit) return "moved";
	return dirty.has(branch) ? "uncommitted" : null;
}

export async function finishFactsOf(git: Git, stored: StoredLanding, repository: Repository): Promise<Omit<FinishFacts, "taken">> {
	const { landing, memory } = stored;
	const heads = await localHeads(git, repository.path);
	const landed = new Set(landing.landed.map(entry => entry.branch));
	const dirty = await uncommittedBranches(git, repository, new Set([...landed, landing.branch]), READ_ONLY);
	const own = await landingTrouble(git, stored, dirty);
	const taken = new Map(memory.branches.map(branch => [branch.name, branch.head]));
	const trouble = (branch: string): FinishTrouble | null => {
		if (branch === landing.branch) return own;
		if (!heads.has(branch)) return "gone";
		if (heads.get(branch) !== taken.get(branch)) return "moved";
		return dirty.has(branch) ? "uncommitted" : null;
	};
	return {
		// A worktree that is rebasing the branch may be listed without it.
		worktreeOf: branch => repository.worktrees.find(worktree => worktree.branch === branch)?.path ?? dirty.get(branch) ?? null,
		trouble,
		sameHead: (_branch, head, headCommit) => head.startsWith(headCommit),
	};
}
