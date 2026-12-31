import { beforeAll, describe, expect, test } from "bun:test";
import { finishArguments } from "../../../src/shared/conflicts";
import { whyNoMerge } from "../../../src/shared/timber-merge";
import { type EngineFactory, type SceneEngine, onScene } from "../engines";

/**
 * Merge in (issue 1629): `mergeInBase` with `main` into `feat/x`, as a merge commit, as a move forward, and stopped on
 * a conflict that `finishOperation` aborts.
 *
 * Timber got the command after its release 0.5.10, so an engine with an older Timber, as CI's main process has, is
 * held to the refusal alone: it says what it needs, and the repository does not change. Run with a newer Timber first
 * on PATH for the rest.
 */
export function mergeSuite(engineName: string, factory: EngineFactory): void {
	describe(`${engineName}: merging the base in`, () => {
		const on = onScene(factory, { updating: "merge" });
		const tooOld = oldTimber(on);

		test("an older Timber is refused with what it needs, and a repository not in the list runs nothing", async () => {
			const { scene, engine, readOnly } = on;
			expect(await readOnly(() => engine().mergeInBase({ repository: scene().unlisted, worktree: scene().unlisted, onto: null }))).toMatchObject({ outcome: "failed", ran: false });
			if (!tooOld()) return;
			const answer = await readOnly(() => merge(on));
			if (answer.outcome !== "failed") throw new Error(JSON.stringify(answer));
			expect(answer.ran).toBe(false);
			expect(answer.failure.diagnostic).toMatch(/^Needs Timber [\d.]+ or newer\. This one is [\d.]+\. Nothing was run\.$/);
		});

		test("a branch with its own commits gets a merge commit, needs only a push, and is then up to date", async () => {
			if (tooOld()) return;
			expect(await merge(on)).toMatchObject({ outcome: "merged", base: "refs/heads/main", fastForward: false });
			await expectUpdated(on);
			expect(await merge(on)).toMatchObject({ outcome: "up-to-date" });
		});
	});

	describe(`${engineName}: merging the base into a branch with no commit of its own`, () => {
		const on = onScene(factory, { updating: "forward" });
		const tooOld = oldTimber(on);

		test("the branch moves forward to the base, and needs only a push", async () => {
			if (tooOld()) return;
			expect(await merge(on)).toMatchObject({ outcome: "merged", fastForward: true });
			await expectUpdated(on);
		});
	});

	describe(`${engineName}: a merge of the base that stops on a conflict`, () => {
		const on = onScene(factory, { updating: "conflict" });
		const tooOld = oldTimber(on);

		test("lists the files, is left for Changes to show, and is aborted from there", async () => {
			if (tooOld()) return;
			const answer = await merge(on);
			if (answer.outcome !== "conflicts") throw new Error(JSON.stringify(answer));
			expect(answer.conflicts.length).toBeGreaterThan(0);
			const stopped = await changes(on);
			expect(stopped.operation).toBe("merge");
			expect(stopped.conflicted).toBeGreaterThan(0);

			const { scene, engine } = on;
			const finished = await engine().finishOperation({ repository: scene().primary, worktree: scene().linked, operation: "merge", action: "abort", shown: finishArguments("merge", "abort") });
			expect(finished.outcome).toBe("finished");
			expect(await changes(on)).toEqual({ operation: null, conflicted: 0 });
		});
	});
}

/** Whether the scene's engine has a Timber with no merge command, as its own status says. */
function oldTimber({ engine }: SceneEngine): () => boolean {
	let tooOld = false;
	beforeAll(async () => {
		tooOld = whyNoMerge(await engine().timberStatus()) !== null;
	});
	return () => tooOld;
}

const merge = ({ scene, engine }: SceneEngine) => engine().mergeInBase({ repository: scene().primary, worktree: scene().linked, onto: "refs/heads/main" });

/** The row's counts after a merge: nothing left to take from the base, and ahead of the published branch only, so Push and not Force push. */
async function expectUpdated({ scene, engine }: SceneEngine): Promise<void> {
	const repository = await engine().loadRepository(scene().primary);
	const worktree = repository?.worktrees.find(candidate => candidate.branch === "feat/x");
	expect(worktree?.baseCounts).toMatchObject({ kind: "counted", behind: 0 });
	expect(worktree?.sync).toMatchObject({ kind: "tracking", behind: 0 });
	expect(worktree?.sync?.kind === "tracking" && worktree.sync.ahead).toBeGreaterThan(0);
}

async function changes({ scene, engine }: SceneEngine): Promise<{ operation: string | null; conflicted: number }> {
	const read = await engine().readFileChanges({ repository: scene().primary, worktree: scene().linked, compare: "uncommitted" });
	if (read.outcome !== "read") throw new Error(JSON.stringify(read));
	return { operation: read.operation, conflicted: read.files.filter(file => file.area === "conflicted").length };
}
