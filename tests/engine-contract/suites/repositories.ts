import { describe, expect, test } from "bun:test";
import type { BotOverview } from "../../../src/shared/bot-overview";
import { type EngineFactory, onScene } from "../engines";
import { branchesPart, chopOptionsPart, repositoryPart } from "../projections";
import { SCENE } from "../scene";

/** Repository and worktree reads: `listRepositories`, `loadRepository`, `listBranches`, `readChopOptions`, and `readBotOverview` with what `shareBotOverview` gave it. Every one is read-only. */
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

		test("readChopOptions answers chops in use, with nothing arranged and one new agent or the reason there is none", async () => {
			const options = await readOnly(() => engine().readChopOptions(scene().primary));
			expect(chopOptionsPart(options)).toEqual({ use: true, arrangement: { favorites: [], rest: [] }, newAgent: true });
		});

		test("readChopOptions of a repository not in the list answers null", async () => {
			expect(await readOnly(() => engine().readChopOptions(scene().unlisted))).toBeNull();
		});

		test("readBotOverview says the bots are being read, then answers what was shared, with only an overview's own fields", async () => {
			const row = { name: "fixer", on: true, state: "on", stateWords: "On", summary: null, problem: null, last: null, slack: null, canSwitch: true, switchHint: "Turn fixer off.", approved: true, worktrees: [] } as const;
			await readOnly(async () => {
				expect(await engine().readBotOverview(scene().primary)).toMatchObject({ state: "reading" });
				await engine().shareBotOverview(scene().primary, { state: "listed", bots: [{ ...row, instructions: "x" }] } as unknown as BotOverview);
				expect(await engine().readBotOverview(scene().primary)).toEqual({ state: "listed", bots: [{ ...row, worktrees: [] }] });
				await engine().shareBotOverview(scene().primary, { state: "odd" } as unknown as BotOverview);
				expect(await engine().readBotOverview(scene().primary)).toMatchObject({ state: "listed" });
			});
		});

		test("readBotOverview of a repository not in the list fails, also after a share of it", async () => {
			await engine().shareBotOverview(scene().unlisted, { state: "empty", message: "None." });
			expect(await readOnly(() => engine().readBotOverview(scene().unlisted))).toEqual({ state: "failed", message: `${scene().unlisted} is not a repository in this app's list.` });
		});
	});
}
