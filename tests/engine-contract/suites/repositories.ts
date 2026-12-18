import { describe, expect, test } from "bun:test";
import { type EngineFactory, onScene } from "../engines";
import { branchesPart, repositoryPart } from "../projections";
import { SCENE } from "../scene";

/** Repository and worktree reads: `listRepositories`, `loadRepository`, and `listBranches`. Every one is read-only. */
export function repositorySuite(engineName: string, factory: EngineFactory): void {
	describe(`${engineName}: repository and worktree reads`, () => {
		const { scene, engine, readOnly } = onScene(factory);

		const expected = () => ({
			path: scene().primary,
			name: SCENE.name,
			available: true,
			failure: null,
			// The scene's repository has no remote.
			remotes: [],
			worktrees: SCENE.worktrees.map(worktree => ({
				path: worktree.primary ? scene().primary : scene().linked,
				branch: worktree.branch,
				primary: worktree.primary,
				detached: false,
				locked: false,
				prunable: false,
				pathExists: true,
				changes: { kind: "known", modified: [...worktree.modified], untracked: [...worktree.untracked] },
				conflicts: null,
			})),
		});

		test("listRepositories answers the listed repository with its worktrees in Timber's order and their changes", async () => {
			const listed = await readOnly(() => engine().listRepositories());
			expect(listed.map(repositoryPart)).toEqual([expected()]);
		});

		test("loadRepository answers the same repository again", async () => {
			const loaded = await readOnly(() => engine().loadRepository(scene().primary));
			expect(loaded && repositoryPart(loaded)).toEqual(expected());
		});

		test("loadRepository of a repository not in the list answers null and reads nothing", async () => {
			expect(await readOnly(() => engine().loadRepository(scene().unlisted))).toBeNull();
		});

		test("listBranches answers every local branch, one that no worktree has checked out too, in name order", async () => {
			const branches = await readOnly(() => engine().listBranches(scene().primary));
			expect(branchesPart(branches)).toEqual(SCENE.branches.map(branch => `local ${branch}`));
		});

		test("listBranches of a repository not in the list answers null and reads nothing", async () => {
			expect(await readOnly(() => engine().listBranches(scene().unlisted))).toBeNull();
		});
	});
}
