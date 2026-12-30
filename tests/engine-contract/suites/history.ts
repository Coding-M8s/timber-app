import { describe, expect, test } from "bun:test";
import type { CommitHistoryRequest, CommitHistoryResult, CommitRef } from "../../../src/shared/commit-history";
import type { CommitFileDiffResult } from "../../../src/shared/commit-history";
import { type EngineFactory, onScene } from "../engines";
import { REMOTE, SCENE } from "../scene";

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

/** The Changes view's commit graph and the sections under it (issue 836): `readCommitHistory`, `readCommitFiles`, `readCommitFileDiff`, `readLocalBranches`, `readStashes`, `readRepositoryCounts`, and `readRemoteBranches` (issue 1618). */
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
			const image = (path: string, side: "before" | "after") => readOnly(() => engine().readCommitImage({ repository: scene().primary, worktree: scene().linked, commit, file: { kind: "added", path, previousPath: null }, side }));
			expect(await image("tracked.txt", "before")).toEqual({ outcome: "absent" });
			expect(await image("tracked.txt", "after")).toEqual({ outcome: "not-image" });
			expect((await image("other.txt", "after")).outcome).toBe("failed");
		});

		test("readLocalBranches lists every branch, readStashes no stash, and readRepositoryCounts the counts", async () => {
			const place = { repository: scene().primary, worktree: scene().linked };
			const branches = await readOnly(() => engine().readLocalBranches(place));
			expect(branches.outcome === "read" && branches.branches.map(branch => branch.name).sort()).toEqual([...SCENE.branches].sort());
			expect(await readOnly(() => engine().readStashes(place))).toEqual({ outcome: "read", stashes: [] });
			// The size and the last fetch depend on the disk and the clock.
			expect(await readOnly(() => engine().readRepositoryCounts(place))).toMatchObject({ outcome: "read", counts: { localBranches: 3, remoteBranches: 0, tags: 0 } });
		});
	});
}

/** The Remotes section (issue 1618), over a scene with a remote. */
export function remoteBranchesSuite(engineName: string, factory: EngineFactory): void {
	describe(`${engineName}: remote branches`, () => {
		const { scene, engine, readOnly } = onScene(factory, { remote: true });

		test("readRemoteBranches gives each remote's branches, without its HEAD, with what follows each and where", async () => {
			const read = await readOnly(() => engine().readRemoteBranches({ repository: scene().primary, worktree: scene().linked }));
			// Each engine stamps the times itself.
			const remotes = read.outcome === "read" && read.remotes.map(remote => ({ ...remote, branches: remote.branches.map(({ at: _at, ...branch }) => branch).sort((one, other) => one.name < other.name ? -1 : 1) }));
			expect(remotes).toEqual([{
				name: REMOTE.name, url: REMOTE.url, followed: true,
				branches: [
					{ name: "main", followers: [{ branch: "main", worktree: scene().primary }], local: "main", follows: null },
					{ name: "topic", followers: [], local: null, follows: null },
				],
			}]);
		});

		test("readCommitHistory of a remote branch is its commit", async () => {
			const page = await readOnly(() => engine().readCommitHistory({ repository: scene().primary, worktree: scene().linked, scope: "remote", ref: `${REMOTE.name}/topic`, tips: null, skip: 0 }));
			expect(historyPart(page)).toMatchObject({ outcome: "read", commits: [{ subject: "Initial commit" }] });
		});
	});
}
