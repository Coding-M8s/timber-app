import { describe, expect, test } from "bun:test";
import { type LandingPlan, type LandingStartRequest, landingPullRequestCommand, landingWorktreeCommand } from "../../../src/shared/landing";
import { type EngineFactory, onScene } from "../engines";
import { LANDING, type Scene, sceneFingerprint } from "../scene";

/**
 * The scene without the times of Git's objects. A plan tries its merges with the new objects in a folder of its own,
 * and Git still touches an object of the repository that a merge would have written again.
 */
const contents = (scene: Scene) => sceneFingerprint(scene).replace(/^(.*[\\/]objects[\\/].*) [\d.]+$/gm, "$1");

/**
 * Landing finished branches (issue 1537): the plan, the refusals, and one landing to `ready`, on a scene where
 * `LANDING.one` and `LANDING.other` write the same file. The window's alone. Opening the pull request needs a
 * remote and a GitHub login, so only the refusals before it are checked here.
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
			expect(await scene.engine().startLanding(request)).toEqual({ outcome: "refused", message: "This repository has a landing already. Forget it first." });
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
			expect(await scene.engine().approveLanding(approval)).toEqual({ outcome: "refused", message: "Nothing was tested, so this landing cannot be approved. Land again with a check." });
			expect(await read()).toMatchObject({ phase: "ready", pullRequest: null });
		});
	});
}
