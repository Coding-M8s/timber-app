import { describe, expect, test } from "bun:test";
import { type LandingPlan, type LandingStartRequest, landingPullRequestCommand, landingWorktreeCommand } from "../../../src/shared/landing";
import { FINISH_CHANGED, FINISH_LEFT, FINISH_REFUSED, landedCloseCommand } from "../../../src/shared/landing-finish";
import { type EngineFactory, onScene } from "../engines";
import { LANDING, LANDING_LIST, type Scene, sceneFingerprint } from "../scene";

/**
 * The scene without the times of Git's objects. A plan tries its merges with the new objects in a folder of its own,
 * and Git still touches an object of the repository that a merge would have written again.
 */
const contents = (scene: Scene) => sceneFingerprint(scene).replace(/^(.*[\\/]objects[\\/].*) [\d.]+$/gm, "$1");

/**
 * Landing finished branches (issue 1537): the plan, the refusals, and one landing to `ready`, on a scene where
 * `LANDING.one` and `LANDING.other` write the same file. The window's alone. Opening the pull request needs a
 * remote and a GitHub login, so the refusals before it are checked here, and finishing (issue 1552) over a
 * pretend host (`openAndMerge`).
 */
export function landingsSuite(engineName: string, factory: EngineFactory): void {
	describe(`${engineName}: landings`, () => {
		const scene = onScene(factory, { landing: true });
		const repository = () => scene.scene().primary;
		const chosen = [LANDING.one, LANDING.other, LANDING.notes, "feat/x"];

		async function plan(): Promise<LandingPlan> {
			const answer = await scene.engine().planLanding({ repository: repository(), branches: chosen });
			if (answer.outcome !== "planned") throw new Error(answer.message);
			return answer.plan;
		}
		const startOf = ({ branches, main, branch, command }: LandingPlan, check: string): LandingStartRequest =>
			({ repository: repository(), branches: branches.filter(entry => entry.name !== "feat/x"), main, branch, command, check });
		async function read() {
			const landing = await scene.engine().readLanding(repository());
			if (landing === null) throw new Error("There is no landing.");
			return landing;
		}

		test("the plan names the conflict, the order, and what cannot take part, and changes nothing", async () => {
			const before = contents(scene.scene());
			const planned = await plan();
			expect(contents(scene.scene())).toBe(before);
			expect(planned.conflicts).toEqual([{ branch: LANDING.other, with: LANDING.one, files: ["tracked.txt"] }]);
			expect(planned.order).toEqual([LANDING.one, LANDING.other, LANDING.notes]);
			expect(planned.setAside).toEqual([{ branch: "feat/x", reason: { kind: "uncommitted", worktree: scene.scene().linked } }]);
			expect(planned.branch).toMatch(/^landing\/\d{4}-\d{2}-\d{2}$/);
			expect(planned.command).toBe(landingWorktreeCommand(repository(), planned.branch, planned.main.ref));
		});

		test("there is no landing before one starts, and no plan outside the list", async () => {
			expect(await scene.engine().readLanding(repository())).toBeNull();
			expect(await scene.engine().readLanding(scene.scene().unlisted)).toBeNull();
			const answer = await scene.engine().planLanding({ repository: scene.scene().unlisted, branches: [LANDING.one] });
			expect(answer).toEqual({ outcome: "failed", message: `${scene.scene().unlisted} is not a repository in the app's list.` });
		});

		test("a start is refused when the command or a branch is not what the plan showed", async () => {
			const request = startOf(await plan(), "");
			expect(await scene.engine().startLanding({ ...request, command: `${request.command} --more` }))
				.toEqual({ outcome: "refused", message: "The command is not the one shown any more. Plan again." });
			const branches = request.branches.map(entry => entry.name === LANDING.notes ? { ...entry, head: "0".repeat(40) } : entry);
			expect(await scene.engine().startLanding({ ...request, branches }))
				.toEqual({ outcome: "refused", message: `Moved since the plan: ${LANDING.notes}. Plan again.` });
			expect(await scene.engine().readLanding(repository())).toBeNull();
		});

		test("a second start is refused, and a landing can be stopped and forgotten", async () => {
			scene.landings().hold();
			// The check runs until it is stopped: the mock is held, and the main process kills it.
			const request = startOf(await plan(), "sleep 600");
			const started = await scene.engine().startLanding(request);
			if (started.outcome !== "done" || started.landing === null) throw new Error(JSON.stringify(started));
			const { id } = started.landing;
			expect(await scene.engine().startLanding(request)).toEqual({ outcome: "refused", message: "This repository has a mass-merge already. Forget it first." });
			expect((await scene.engine().changeLanding({ repository: repository(), id, action: "stop" })).outcome).toBe("done");
			await scene.landings().settled(repository());
			expect((await read()).phase).toBe("stopped");
			expect(await scene.engine().changeLanding({ repository: repository(), id, action: "stop" })).toEqual({ outcome: "refused", message: "Nothing is running that could be stopped." });
			expect(await scene.engine().changeLanding({ repository: repository(), id, action: "forget" })).toEqual({ outcome: "done", landing: null });
			expect(await scene.engine().readLanding(repository())).toBeNull();
			scene.landings().release();
		});

		test("a landing combines the branches, sets the conflicting one aside, and is ready on a commit", async () => {
			const started = await scene.engine().startLanding(startOf(await plan(), "test -f notes.txt"));
			expect(started.outcome).toBe("done");
			await scene.landings().settled(repository());
			const landing = await read();
			expect({ phase: landing.phase, message: landing.phase === "ready" ? "" : landing.message }).toEqual({ phase: "ready", message: "" });
			expect(landing.landed.map(entry => entry.branch)).toEqual([LANDING.one, LANDING.notes]);
			expect(landing.setAside).toMatchObject([{ branch: LANDING.other, reason: { kind: "refused", file: "tracked.txt" } }]);
			expect(landing.commit).not.toBeNull();
			expect(landing.worktree).not.toBeNull();
		});

		test("approval is refused for another commit, and nothing opens once main moved", async () => {
			const landing = await read();
			const approval = { repository: repository(), id: landing.id, commit: landing.commit!, title: "Land", body: "Two branches.", command: landingPullRequestCommand(landing, "Land", "Two branches.") };
			expect(await scene.engine().approveLanding({ ...approval, commit: "0".repeat(40) })).toEqual({ outcome: "refused", message: "That is not the commit the check passed on." });
			scene.landings().moveMain();
			expect(await scene.engine().approveLanding(approval)).toMatchObject({ outcome: "moved", moved: ["main"] });
			expect(await read()).toMatchObject({ phase: "ready", pullRequest: null });
		});

		test("a landing without a check is made, and cannot be approved", async () => {
			const { id } = await read();
			await scene.engine().changeLanding({ repository: repository(), id, action: "forget" });
			expect((await scene.engine().startLanding(startOf(await plan(), ""))).outcome).toBe("done");
			await scene.landings().settled(repository());
			const landing = await read();
			expect(landing.phase).toBe("ready");
			const approval = { repository: repository(), id: landing.id, commit: landing.commit!, title: "Land", body: "", command: landingPullRequestCommand(landing, "Land", "") };
			expect(await scene.engine().approveLanding(approval)).toEqual({ outcome: "refused", message: "Nothing was tested, so this mass-merge cannot be approved. Mass-merge again with a check." });
			expect(await read()).toMatchObject({ phase: "ready", pullRequest: null });
		});

		test("a conflict the merge by structure decides lands, and both sides and the result can be read", async () => {
			const { id: before } = await read();
			await scene.engine().changeLanding({ repository: repository(), id: before, action: "forget" });
			const planned = await scene.engine().planLanding({ repository: repository(), branches: [LANDING.list, LANDING.more] });
			if (planned.outcome !== "planned") throw new Error(planned.message);
			const { branches, main, branch, command } = planned.plan;
			expect((await scene.engine().startLanding({ repository: repository(), branches, main, branch, command, check: "test -f list.ts" })).outcome).toBe("done");
			await scene.landings().settled(repository());
			const landing = await read();
			expect({ phase: landing.phase, now: landing.now, setAside: landing.setAside }).toEqual({ phase: "ready", now: null, setAside: [] });
			const rules = ['Kept both additions to the items of names, ours first: "b", then "c".'];
			expect(landing.landed[1]).toMatchObject({ branch: LANDING.more, merged: [{ path: LANDING_LIST.path, rules }] });

			const request = { repository: repository(), id: landing.id, branch: LANDING.more, path: LANDING_LIST.path };
			const answer = await scene.readOnly(() => scene.engine().readLandingMerge(request));
			if (answer.outcome !== "read") throw new Error(answer.message);
			expect(answer.oursFrom).toEqual([LANDING.list]);
			for (const [side, text] of [[answer.ours, LANDING_LIST.ours], [answer.theirs, LANDING_LIST.theirs]] as const) {
				expect(side).toMatchObject({ added: 1, removed: 0, text, diff: { kind: "text" } });
			}
			expect(answer.result).toMatchObject({ added: 2, removed: 0, text: LANDING_LIST.merged });
			expect(await scene.engine().readLandingMerge({ ...request, path: "tracked.txt" }))
				.toEqual({ outcome: "failed", message: "The merge decided no such file of this branch." });
			expect(await scene.engine().readLandingMerge({ ...request, id: "another" })).toEqual({ outcome: "failed", message: "This mass-merge is not there any more." });
		});

		test("a check command is suggested from the repository's files, and none outside the list", async () => {
			expect(await scene.readOnly(() => scene.engine().suggestLandingCheck(repository()))).toBe("bun run test");
			expect(await scene.engine().suggestLandingCheck(scene.scene().unlisted)).toBeNull();
		});

		test("finishing is refused while the landing's pull request is not merged, and changes nothing", async () => {
			const { id, phase } = await read();
			expect(phase).toBe("ready");
			const request = { repository: repository(), id };
			const refused = { outcome: "refused" as const, message: FINISH_REFUSED.notOpened };
			expect(await scene.readOnly(() => scene.engine().planLandingFinish(request))).toEqual(refused);
			expect(await scene.readOnly(() => scene.engine().closeLandedPullRequests({ ...request, close: [] }))).toEqual(refused);
		});

		test("a merged landing says what finishing would do, and closes only what it showed", async () => {
			await scene.landings().openAndMerge(repository());
			const landing = await read();
			const request = { repository: repository(), id: landing.id };
			const planned = await scene.readOnly(() => scene.engine().planLandingFinish(request));
			if (planned.outcome !== "planned") throw new Error(planned.message);
			expect(planned.pullRequest).toEqual(landing.pullRequest!);
			// The scene's landing branches are checked out nowhere, so only the landing's own has something to finish.
			expect(planned.branches.map(({ branch, kind, worktree, pullRequest, left }) => ({ branch, kind, worktree, pullRequest, left }))).toEqual([
				...[LANDING.list, LANDING.more].map(branch => ({ branch, kind: "landed" as const, worktree: null, pullRequest: null, left: FINISH_LEFT.nothing })),
				{ branch: landing.branch, kind: "landing", worktree: landing.worktree, pullRequest: null, left: null },
			]);
			const close = [{ branch: LANDING.list, number: 1, command: landedCloseCommand(1, planned.pullRequest) }];
			expect(await scene.readOnly(() => scene.engine().closeLandedPullRequests({ ...request, close })))
				.toEqual({ outcome: "done", closed: [], failed: [{ branch: LANDING.list, message: FINISH_CHANGED }] });
		});
	});
}
