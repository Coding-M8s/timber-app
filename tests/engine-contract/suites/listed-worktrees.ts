import { describe, expect, test } from "bun:test";
import { NOT_WRITTEN } from "../../../src/shared/change-writes";
import { NOT_FINISHED, NOT_RESOLVED, finishArguments } from "../../../src/shared/conflicts";
import { indexCommand } from "../../../src/shared/index-writes";
import { type ContractEngine, type EngineFactory, onScene } from "../engines";

interface Target {
	repository: string;
	worktree: string;
}

const file = { area: "untracked" as const, path: "new.txt", previousPath: null };
const commit = "0".repeat(40);
const committed = { kind: "added" as const, path: "tracked.txt", previousPath: null };

/** Each request the two engines can both be asked here, with what ends its refusal. */
const requests: [name: string, consequence: string, ask: (engine: ContractEngine, target: Target) => Promise<unknown>][] = [
	["readFileChanges", "No changes were read.", (engine, target) => engine.readFileChanges({ ...target, compare: "uncommitted" })],
	["readFileImage", "No changes were read.", (engine, target) => engine.readFileImage({ ...target, compare: "uncommitted", file, side: "after" })],
	["stageFiles", NOT_WRITTEN.stage, (engine, target) => engine.stageFiles({ ...target, files: [file], shown: indexCommand("stage", [file], true).args })],
	["unstageFiles", NOT_WRITTEN.unstage, (engine, target) => engine.unstageFiles({ ...target, files: [file], shown: indexCommand("unstage", [file], true).args })],
	["resolveConflict", NOT_RESOLVED, (engine, target) => engine.resolveConflict({ ...target, path: "tracked.txt", side: "theirs", version: "", shown: [["add", "--", "tracked.txt"]] })],
	["finishOperation continue", NOT_FINISHED.continue, (engine, target) => engine.finishOperation({ ...target, operation: "merge", action: "continue", shown: finishArguments("merge", "continue") })],
	["finishOperation abort", NOT_FINISHED.abort, (engine, target) => engine.finishOperation({ ...target, operation: "merge", action: "abort", shown: finishArguments("merge", "abort") })],
	["readCommitHistory", "The history was not read.", (engine, target) => engine.readCommitHistory({ ...target, scope: "branch", ref: null, tips: null, skip: 0 })],
	["readCommitFiles", "Its files were not read.", (engine, target) => engine.readCommitFiles({ ...target, commit })],
	["readCommitFileDiff", "The diff was not read.", (engine, target) => engine.readCommitFileDiff({ ...target, commit, file: committed })],
	["readCommitImage", "The picture was not read.", (engine, target) => engine.readCommitImage({ ...target, commit, file: committed, side: "after" })],
	["readLocalBranches", "The branches were not read.", (engine, target) => engine.readLocalBranches(target)],
	["readStashes", "The stashes were not read.", (engine, target) => engine.readStashes(target)],
	["readRepositoryCounts", "The repository's counts were not read.", (engine, target) => engine.readRepositoryCounts(target)],
	["readRemoteBranches", "The remote branches were not read.", (engine, target) => engine.readRemoteBranches(target)],
	["openTerminal", "No terminal was started.", (engine, target) => engine.openTerminal({ ...target, cols: 80, rows: 24 })],
];

/**
 * The refusal of a worktree that is not listed (`listedIn`, issue 1405), in
 * each engine's own words for it, so a mock that words one another way fails.
 * A repository that is not in the list, and a path its repository does not list.
 */
export function listedWorktreeSuite(engineName: string, factory: EngineFactory): void {
	describe(`${engineName}: a worktree that is not listed`, () => {
		const { scene, engine, readOnly } = onScene(factory);

		test.each(requests)("%s refuses it in the app's words", async (_name, consequence, ask) => {
			const { primary, unlisted, root } = scene();
			const nowhere = `${root}/no-such-worktree`;
			// The whole answer is searched: each request carries its message in a place of its own.
			const unknown = JSON.stringify(await readOnly(() => ask(engine(), { repository: unlisted, worktree: unlisted })));
			expect(unknown).toContain(JSON.stringify(`${unlisted} is not a repository in this app's list. ${consequence}`));
			const elsewhere = JSON.stringify(await readOnly(() => ask(engine(), { repository: primary, worktree: nowhere })));
			expect(elsewhere).toContain(JSON.stringify(`Timber lists no worktree at ${nowhere} in ${primary}. ${consequence} Refresh the list.`));
		});
	});
}
