import { describe, expect, test } from "bun:test";
import type { CommitHistoryRequest, CommitHistoryResult, CommitRef } from "../../../src/shared/commit-history";
import type { CommitFileDiffResult } from "../../../src/shared/commit-history";
import type { TrialSectionsResult } from "../../../src/shared/trial-sections";
import { type EngineFactory, onScene } from "../engines";
import { SCENE } from "../scene";

const refName = (ref: CommitRef) => ref.kind === "head" ? "HEAD" : `${ref.kind} ${ref.name}${ref.kind === "branch" && ref.current ? " (current)" : ""}`;

/** What both engines must agree on of a page: each commit's subject, parent count, and refs in name order. Hashes and times differ. */
function historyPart(result: CommitHistoryResult) {
	if (result.outcome !== "read") return { outcome: result.outcome };
	return { outcome: result.outcome, more: result.more, tips: result.tips.length, commits: result.commits.map(commit => ({ subject: commit.subject, parents: commit.parents.length, refs: commit.refs.map(refName).sort() })) };
}

/** A diff's kind and its lines, as both engines read them. */
function diffPart(result: CommitFileDiffResult) {
	if (result.outcome !== "read") return { outcome: result.outcome };
	return { outcome: result.outcome, lines: result.diff.kind === "text" ? result.diff.sections.flatMap(section => section.hunks.flatMap(hunk => hunk.lines.map(line => `${line.kind} ${line.text}`))) : result.diff.kind };
}

/** The trial sections without what depends on the disk and the clock: the size, the fetch time, and the commit times. */
function trialPart(result: TrialSectionsResult) {
	if (result.outcome !== "read") return { outcome: result.outcome };
	const { localBranches, remoteBranches, tags } = result.counts;
	return { outcome: result.outcome, branches: result.branches.map(branch => branch.name).sort(), stashes: result.stashes, counts: { localBranches, remoteBranches, tags } };
}

/** The Changes view's commit graph and trial sections (issue 836): `readCommitHistory`, `readCommitFiles`, `readCommitFileDiff`, and `readTrialSections`. */
export function historySuite(engineName: string, factory: EngineFactory): void {
	describe(`${engineName}: history`, () => {
		const { scene, engine, readOnly } = onScene(factory);
		const page = (change: Partial<CommitHistoryRequest> = {}) =>
			readOnly(() => engine().readCommitHistory({ repository: scene().primary, worktree: scene().linked, scope: "branch", ref: null, tips: null, skip: 0, ...change }));
		const initial = {
			subject: "Initial commit", parents: 0,
			refs: SCENE.branches.map(branch => `branch ${branch}${branch === "feat/x" ? " (current)" : ""}`).sort(),
		};

		test("readCommitHistory of the linked worktree is its one commit, with every branch on it and its own current", async () => {
			expect(historyPart(await page())).toEqual({ outcome: "read", more: false, tips: 1, commits: [initial] });
		});

		test("readCommitHistory of every branch, and of one branch by name, is the same commit", async () => {
			expect(historyPart(await page({ scope: "all" }))).toMatchObject({ outcome: "read", more: false, commits: [initial] });
			expect(historyPart(await page({ scope: "ref", ref: "spare" }))).toEqual({ outcome: "read", more: false, tips: 1, commits: [initial] });
		});

		test("readCommitHistory of a branch that is not there is empty, and of a repository not in the list is not-listed", async () => {
			expect(historyPart(await page({ scope: "ref", ref: "gone" }))).toEqual({ outcome: "empty" });
			expect(historyPart(await page({ repository: scene().unlisted, worktree: scene().unlisted }))).toEqual({ outcome: "not-listed" });
		});

		test("readCommitFiles and readCommitFileDiff of the commit: the file it added, with its line", async () => {
			const read = await page();
			if (read.outcome !== "read") throw new Error(read.outcome);
			const commit = read.commits[0]!.hash;
			const files = await readOnly(() => engine().readCommitFiles({ repository: scene().primary, worktree: scene().linked, commit }));
			expect(files).toEqual({ outcome: "read", message: "Initial commit", more: false, files: [{ kind: "added", path: "tracked.txt", previousPath: null, added: 1, removed: 0 }] });
			const diff = await readOnly(() => engine().readCommitFileDiff({ repository: scene().primary, worktree: scene().linked, commit, file: { kind: "added", path: "tracked.txt", previousPath: null } }));
			expect(diffPart(diff)).toEqual({ outcome: "read", lines: ["added one"] });
		});

		test("readTrialSections lists every branch, no stash, and the counts", async () => {
			const read = await readOnly(() => engine().readTrialSections({ repository: scene().primary, worktree: scene().linked }));
			expect(trialPart(read)).toEqual({ outcome: "read", branches: [...SCENE.branches].sort(), stashes: [], counts: { localBranches: 3, remoteBranches: 0, tags: 0 } });
			expect(trialPart(await engine().readTrialSections({ repository: scene().unlisted, worktree: scene().unlisted }))).toEqual({ outcome: "not-listed" });
		});
	});
}
