import { beforeAll, describe, expect, test } from "bun:test";
import { BRANCH_DELETE_TIMBER_VERSION } from "../../../src/shared/timber-branch-delete";
import { type EngineFactory, onScene } from "../engines";

/**
 * Deleting a branch that has no worktree (issue 1614): `previewBranchDelete`
 * and `deleteBranch` of the scene's `spare` branch, and what is refused.
 *
 * Timber got the command after its release 0.5.10, so an engine with an older
 * Timber, as CI's main process has, is held to the refusal alone: it says what
 * it needs, and the repository does not change. Run with a newer Timber first
 * on PATH for the rest.
 */
export function branchDeleteSuite(engineName: string, factory: EngineFactory): void {
	describe(`${engineName}: deleting a branch`, () => {
		const { scene, engine, readOnly } = onScene(factory);
		/** Whether this engine's Timber has no such command, as its own answer says. */
		let tooOld = false;
		beforeAll(async () => {
			const answer = await preview("spare");
			tooOld = answer.outcome === "failed" && answer.failure.diagnostic.startsWith(`Needs Timber ${BRANCH_DELETE_TIMBER_VERSION}`);
		});

		const preview = (branch: string, repository: string = scene().primary) => engine().previewBranchDelete({ repository, branch });
		const branches = async () => {
			const read = await engine().readLocalBranches({ repository: scene().primary, worktree: scene().linked });
			if (read.outcome !== "read") throw new Error(`Not read: ${JSON.stringify(read)}`);
			return read.branches.map(branch => branch.name);
		};
		const refusal = async (branch: string, repository?: string) => {
			const answer = await readOnly(() => preview(branch, repository));
			if (answer.outcome !== "failed") throw new Error(`Not refused: ${JSON.stringify(answer)}`);
			return answer.failure.diagnostic;
		};

		test("a repository not in the list, and a preview never made, run nothing", async () => {
			const repository = scene().unlisted;
			expect(await refusal("spare", repository)).toContain("is not a repository in the app's list.");
			expect(await readOnly(() => engine().deleteBranch({ repository: scene().primary, branch: "spare", preview: "never-made" }))).toMatchObject({ outcome: "failed", ran: false });
		});

		test("an older Timber is refused with what it needs; a newer one refuses the branch a worktree has, and one that is not there", async () => {
			if (tooOld) {
				expect(await refusal("spare")).toMatch(/^Needs Timber [\d.]+ or newer\. This one is [\d.]+\. Nothing was run\.$/);
				return;
			}
			expect(await refusal("main")).toContain("Branch main is checked out in the primary worktree at");
			expect(await refusal("no-such-branch")).toBe("No local branch is named no-such-branch. Give the exact branch name.");
		});

		test("previewing spare deletes nothing, and deleting it takes it off the list, once", async () => {
			if (tooOld) return;
			const found = await readOnly(() => preview("spare"));
			if (found.outcome !== "previewed") throw new Error(JSON.stringify(found));
			expect(found.preview).toMatchObject({ branch: "spare", preservation: "integrated", keptIn: "main", lost: [], lostCount: 0 });
			expect(await branches()).toContain("spare");

			const request = { repository: scene().primary, branch: "spare", preview: found.id };
			expect(await engine().deleteBranch(request)).toEqual({ outcome: "deleted" });
			expect(await branches()).not.toContain("spare");
			expect(await engine().deleteBranch(request)).toMatchObject({ outcome: "failed", ran: false });
		});
	});
}
