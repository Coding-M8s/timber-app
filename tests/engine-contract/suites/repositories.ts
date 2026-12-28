import { describe, expect, test } from "bun:test";
import type { BotOverview } from "../../../src/shared/bot-overview";
import { type EngineFactory, onScene } from "../engines";
import { branchesPart, chopOptionsPart, repositoryPart } from "../projections";
import { SCENE } from "../scene";

/** Repository and worktree reads: `listRepositories`, `loadRepository`, `listBranches`, `readBase` with the refusals of Sync base and its fetch, `readChopOptions`, and `readBotOverview` with what `shareBotOverview` gave it. Every one is read-only. */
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

		test("keyPlaces says where each of the app's keys is, and none before any is saved", async () => {
			const places = await readOnly(() => engine().keyPlaces());
			expect(places).toMatchObject({ phone: "none", agents: "none", slack: "none" });
			expect(places.folder).not.toBe("");
		});

		test("unlockKeys with no key locked changes nothing and answers where the keys are", async () => {
			const before = await engine().keyPlaces();
			expect(await readOnly(() => engine().unlockKeys())).toEqual(before);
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

		test("readBase answers what a typed base names: a local branch with where it is checked out, or nothing, and reads nothing else", async () => {
			const named = async (base: string) => {
				const read = await readOnly(() => engine().readBase({ repository: scene().primary, base }));
				return read?.kind === "local" ? { kind: read.kind, branch: read.branch, argument: read.argument, checkout: read.checkout } : read;
			};
			expect(await named("main")).toEqual({ kind: "local", branch: "main", argument: "refs/heads/main", checkout: { path: scene().primary, changed: false } });
			// The linked worktree's `tracked.txt` is modified, so Sync base would not run there.
			expect(await named("refs/heads/feat/x")).toEqual({ kind: "local", branch: "feat/x", argument: "refs/heads/feat/x", checkout: { path: scene().linked, changed: true } });
			expect(await named("spare")).toEqual({ kind: "local", branch: "spare", argument: "refs/heads/spare", checkout: null });
			expect(await named("nope")).toEqual({ kind: "unknown", message: "This repository has no branch, tag, or commit named nope." });
		});

		test("readBase of a repository not in the list, or of empty text, answers null", async () => {
			expect(await readOnly(() => engine().readBase({ repository: scene().unlisted, base: "main" }))).toBeNull();
			expect(await readOnly(() => engine().readBase({ repository: scene().primary, base: " " }))).toBeNull();
		});

		test("syncBase, undoSyncBase, and fetchBaseBranch refuse what they cannot run, and change nothing", async () => {
			const sync = { repository: scene().primary, branch: "main", commit: "0".repeat(40), remote: "origin", upstreamRef: "refs/remotes/origin/main", checkout: scene().primary };
			await readOnly(async () => {
				expect(await engine().syncBase({ ...sync, repository: scene().unlisted, backup: null })).toEqual({ outcome: "refused", message: `${scene().unlisted} is not a repository in this app's list. Nothing was changed.` });
				expect(await engine().syncBase({ ...sync, backup: "other" })).toEqual({ outcome: "refused", message: "other is not a backup branch name for main. Nothing was changed." });
				expect(await engine().undoSyncBase({ repository: scene().unlisted, branch: "main", commit: "0".repeat(40), backup: "backup/main-20261220-093005", backupCommit: "1".repeat(40), checkout: null }))
					.toEqual({ outcome: "refused", message: `${scene().unlisted} is not a repository in this app's list. Nothing was changed.` });
				expect(await engine().fetchBaseBranch({ repository: scene().primary, remote: "origin", branch: "main" })).toEqual({ outcome: "failed", message: "This repository has no remote origin. Nothing was run." });
				expect(await engine().fetchBaseBranch({ repository: scene().unlisted, remote: "origin", branch: "main" })).toEqual({ outcome: "failed", message: `${scene().unlisted} is not a repository in this app's list. Nothing was run.` });
			});
		});

		test("readAlign fails, and reads nothing else, for a branch with no upstream on a remote or a repository not in the list", async () => {
			expect(await readOnly(() => engine().readAlign({ repository: scene().primary, worktree: scene().linked }))).toEqual({ outcome: "failed", message: `The branch of ${scene().linked} has no upstream on a remote.` });
			expect(await readOnly(() => engine().readAlign({ repository: scene().unlisted, worktree: scene().linked }))).toMatchObject({ outcome: "failed" });
		});

		test("readForcePush fails, and reads nothing else, for a branch with no upstream on a remote or a repository not in the list", async () => {
			expect(await readOnly(() => engine().readForcePush({ repository: scene().primary, worktree: scene().linked }))).toEqual({ outcome: "failed", message: `The branch of ${scene().linked} has no upstream on a remote.` });
			expect(await readOnly(() => engine().readForcePush({ repository: scene().unlisted, worktree: scene().linked }))).toMatchObject({ outcome: "failed" });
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
