import type { Engine } from "../../shared/engine";
import type { BranchSuggestion, Repository, TimberStatus } from "../../shared/model";
import {
	type BranchDeletePreview, type BranchDeletePreviewResult, type BranchDeleteResult, describeBranchDeleteApply, whyNoBranchDelete,
} from "../../shared/timber-branch-delete";
import { type MockHistoryControls, mockHash } from "./mock-history";

/**
 * Deleting a branch that has no worktree (issue 1614), acted out over the
 * mock's branches and pretend commits: a preview says what would be lost, and
 * a delete takes the branch out of the list.
 */

/**
 * How the next pretend deletes end: as asked, with Timber leaving no result
 * (the branch stays), or with the branch gone though Timber then failed.
 */
export type BranchDeleteEnding = "deletes" | "no-result" | "gone";

export interface BranchDeleteControls {
	setBranchDeleteEnding(ending: BranchDeleteEnding): void;
}

export type BranchDeleteCapabilities = Pick<Engine, "previewBranchDelete" | "deleteBranch">;

export interface MockBranchDeleteDependencies {
	/** The repository of the app's list at this path. */
	repository(path: string): Repository | undefined;
	timber(): TimberStatus;
	/** The branches the pretend Git knows, worktrees' and spare ones. */
	branches(repository: Repository): readonly BranchSuggestion[];
	history: Pick<MockHistoryControls, "branchTip" | "forgetBranch">;
	/** Take the branch out of the list of branches. */
	remove(repository: Repository, branch: string): void;
	/** How long a pretend command takes. */
	delay(): number;
}

/** How long Timber accepts a preview. */
const PREVIEW_MILLISECONDS = 10 * 60_000;

export function createMockBranchDelete(dependencies: MockBranchDeleteDependencies): BranchDeleteCapabilities & BranchDeleteControls {
	const { repository: find, timber, branches, history, remove, delay } = dependencies;
	const held = new Map<string, { repository: string; preview: BranchDeletePreview }>();
	let ending: BranchDeleteEnding = "deletes";
	let previews = 0;
	const wait = async () => {
		if (delay() > 0) await new Promise(resolve => setTimeout(resolve, delay()));
	};

	/** The preview Timber would give now, or why it gives none. */
	function inspect(path: string, branch: string): { ok: true; preview: BranchDeletePreview } | { ok: false; diagnostic: string } {
		const repository = find(path);
		if (!repository) return { ok: false, diagnostic: `${path} is not a repository in the app's list. Nothing was run.` };
		const why = whyNoBranchDelete(timber());
		if (why !== null) return { ok: false, diagnostic: `${why} Nothing was run.` };
		if (!branches(repository).some(known => known.kind === "local" && known.selector === branch)) {
			return { ok: false, diagnostic: `No local branch is named ${branch}. Give the exact branch name.` };
		}
		const holder = repository.worktrees.find(worktree => worktree.branch === branch);
		if (holder) {
			const why = holder.primary
				? `is checked out in the primary worktree at ${holder.path}. Switch that checkout to another branch first.`
				: `is checked out in the worktree at ${holder.path}. Use timber done to remove that worktree and its branch.`;
			return { ok: false, diagnostic: `Branch ${branch} ${why}` };
		}
		if (branch === "main" || branch === "master") return { ok: false, diagnostic: `Branch ${branch} is possibly the default branch, so it cannot be deleted.` };

		const { tip, lost } = history.branchTip(path, branch);
		const kept = lost.length === 0;
		return {
			ok: true,
			preview: {
				branch,
				commit: tip?.hash ?? mockHash(`${path} ${branch}`),
				subject: tip?.subject ?? `Work on ${branch}`,
				expiresAt: Date.now() + PREVIEW_MILLISECONDS,
				preservation: kept ? "integrated" : "none",
				keptIn: kept ? "main" : null,
				reason: kept ? null : "Its work is not in main. It has no remote upstream branch.",
				lost: lost.slice(0, 200).map(commit => ({ commit: commit.hash, subject: commit.subject })),
				lostCount: lost.length,
			},
		};
	}

	const evidence = (preview: BranchDeletePreview) => JSON.stringify([preview.commit, preview.lostCount, preview.lost.map(entry => entry.commit)]);

	return {
		setBranchDeleteEnding(next) {
			ending = next;
		},
		async previewBranchDelete({ repository, branch }): Promise<BranchDeletePreviewResult> {
			await wait();
			const found = inspect(repository, branch);
			if (!found.ok) return { outcome: "failed", failure: { command: null, diagnostic: found.diagnostic, output: null } };
			const id = `branch-preview-${++previews}`;
			held.set(id, { repository, preview: found.preview });
			return { outcome: "previewed", id, preview: structuredClone(found.preview) };
		},
		async deleteBranch({ repository, branch, preview }): Promise<BranchDeleteResult> {
			const command = describeBranchDeleteApply(branch);
			const failed = (diagnostic: string, ran: boolean): BranchDeleteResult => ({ outcome: "failed", ran, failure: { command: ran ? command : null, diagnostic, output: null } });
			const approved = held.get(preview);
			held.delete(preview);
			if (!approved || approved.repository !== repository || approved.preview.branch !== branch) {
				return failed("The app no longer holds that preview, so there is nothing to approve. Nothing was run. Close this and choose Delete branch again.", false);
			}
			await wait();
			const now = inspect(repository, branch);
			if (!now.ok) return failed(now.diagnostic, true);
			if (evidence(now.preview) !== evidence(approved.preview)) return failed("Branch, its commits, settings or repository changed. Review the updated preview before deleting.", true);
			if (ending === "no-result") return failed("timber __app-branch-delete apply exited with code 1 and left no result, so what it did is unknown. The details below show what it printed.", true);
			const { commit } = approved.preview;
			history.forgetBranch(repository, branch);
			remove(find(repository)!, branch);
			if (ending === "gone") {
				return { ...failed("The review ref refs/timber/reviews could not be deleted.", true), gone: { commit, restore: `git branch -- '${branch}' ${commit}` } } as BranchDeleteResult;
			}
			return { outcome: "deleted" };
		},
	};
}
