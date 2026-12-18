import { describe, expect, test } from "bun:test";
import { type ConflictSide, type FinishAction, finishArguments, resolveCommands } from "../../../src/shared/conflicts";
import { type EngineFactory, type SceneEngine, onScene } from "../engines";
import { fileChangesPart } from "../projections";
import { MERGING, sceneFingerprint } from "../scene";

/** Resolving a merge conflict, and ending the merge that stopped on it: `resolveConflict` and `finishOperation`. */
export function conflictsSuite(engineName: string, factory: EngineFactory): void {
	describe(`${engineName}: a merge conflict resolved and continued`, () => {
		const on = onScene(factory, { merging: true });
		const { scene, engine } = on;

		test("readFileChanges lists the file in conflict, the sides that have it, and the merge", async () => {
			expect(await read(on)).toEqual(readAnswer([`conflicted conflicted ${MERGING.conflicted}`], MERGING.operation));
			expect((await conflictOf(on)).conflict).toEqual({ ours: true, theirs: true, submodule: false });
		});

		test("loadRepository says the linked worktree has one file in conflict in a merge (issue 839)", async () => {
			expect(await listedConflicts(on)).toEqual({ files: 1, operation: MERGING.operation });
		});

		test("finishOperation refuses to continue while a file is in conflict, and an operation not in progress", async () => {
			await refused(on, () => finish(on, "continue"));
			await refused(on, () => engine().finishOperation({ ...target(on), operation: "rebase", action: "abort", shown: finishArguments("rebase", "abort") }));
		});

		test("finishOperation refuses a command other than the one shown", async () => {
			await refused(on, () => engine().finishOperation({ ...target(on), operation: MERGING.operation, action: "abort", shown: ["merge", "--quit"] }));
		});

		test("resolveConflict refuses other commands than the ones shown, an older version, and a repository not in the list", async () => {
			const request = await resolveRequest(on, "theirs");
			await refused(on, () => engine().resolveConflict({ ...request, shown: [["add", "--", "other.txt"]] }));
			await refused(on, () => engine().resolveConflict({ ...request, version: "older" }));
			await refused(on, () => engine().resolveConflict({ ...request, repository: scene().unlisted, worktree: scene().unlisted }));
		});

		test("resolveConflict stages the side taken, and finishOperation then continues the merge to its end", async () => {
			expect((await engine().resolveConflict(await resolveRequest(on, "theirs"))).outcome).toBe("written");
			expect(await read(on)).toEqual(readAnswer([`staged modified ${MERGING.conflicted}`], MERGING.operation));
			expect((await finish(on, "continue")).outcome).toBe("finished");
			expect(await read(on)).toEqual(readAnswer([], null));
			expect(await listedConflicts(on)).toBeNull();
		});
	});

	describe(`${engineName}: a merge conflict aborted`, () => {
		const on = onScene(factory, { merging: true });

		test("finishOperation aborts the merge with its conflict, and then has none to abort", async () => {
			expect((await finish(on, "abort")).outcome).toBe("finished");
			expect(await read(on)).toEqual(readAnswer([], null));
			expect(await listedConflicts(on)).toBeNull();
			await refused(on, () => finish(on, "abort"));
		});
	});
}

const target = ({ scene }: SceneEngine) => ({ repository: scene().primary, worktree: scene().linked });

const changes = (on: SceneEngine) => on.readOnly(() => on.engine().readFileChanges({ ...target(on), compare: "uncommitted" }));

const read = async (on: SceneEngine) => fileChangesPart(await changes(on));

const readAnswer = (files: string[], operation: typeof MERGING.operation | null) =>
	({ outcome: "read" as const, files, more: false, compared: "uncommitted" as const, hasCommit: true, operation, detached: false });

/** The linked worktree's files in conflict, as the repository lists it, or null when it has none. */
async function listedConflicts(on: SceneEngine) {
	const repository = await on.readOnly(() => on.engine().loadRepository(on.scene().primary));
	return repository?.worktrees.find(worktree => worktree.path === on.scene().linked)?.conflicts ?? null;
}

/** The file in conflict, as the engine lists it. */
async function conflictOf(on: SceneEngine) {
	const result = await changes(on);
	const file = result.outcome === "read" ? result.files.find(each => each.area === "conflicted") : undefined;
	if (file === undefined) throw new Error(`No file is in conflict: ${JSON.stringify(result)}`);
	return file;
}

/** The request the phone's sheet makes to take `side`, with the commands it shows. */
async function resolveRequest(on: SceneEngine, side: ConflictSide) {
	const file = await conflictOf(on);
	const plan = resolveCommands(file, side);
	if (!plan.ok) throw new Error(plan.message);
	return { ...target(on), path: file.path, side, version: file.version, shown: plan.commands.map(command => command.args) };
}

const finish = (on: SceneEngine, action: FinishAction) =>
	on.engine().finishOperation({ ...target(on), operation: MERGING.operation, action, shown: finishArguments(MERGING.operation, action) });

/** Ask for a write that is refused, and check that nothing was changed. */
async function refused(on: SceneEngine, write: () => Promise<{ outcome: string }>): Promise<void> {
	const before = sceneFingerprint(on.scene());
	expect((await write()).outcome).toBe("refused");
	expect(sceneFingerprint(on.scene())).toBe(before);
}
