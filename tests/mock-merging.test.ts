import { afterEach, expect, spyOn, test } from "bun:test";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { agentPullRequest } from "../src/mainview/engine/mock-pull-requests";
import { CHECKS_APPEAR_MILLISECONDS } from "../src/shared/crew-pull";

/* "Merge when ready" over the mock's pretend GitHub (issue 1554): the same runner as the desktop app's, to the merge. */

const REPOSITORY = "/work/timber";
let later: { mockRestore(): void } | null = null;

afterEach(() => later?.mockRestore());

test("an approved plan's ready pull request is merged, and Do not merge this one holds the other", async () => {
	const engine = createMockEngine(sampleRepositories);
	await engine.savePreferences({ showOrchestration: true, reviewRounds: 0 });
	const settle = async (done: () => Promise<boolean> = async () => false) => {
		for (let turn = 0; turn < 300 && !await done(); turn += 1) await new Promise(resolve => setTimeout(resolve, 2));
	};
	const plan = async () => (await engine.readCrewPlan(REPOSITORY))!;
	const orchestrator = await engine.openTerminal({ repository: REPOSITORY, worktree: REPOSITORY, agent: "Claude Code", orchestrator: {}, cols: 80, rows: 24 });
	if (orchestrator.outcome !== "opened") throw new Error(JSON.stringify(orchestrator));
	const tasks = ["fix-one", "fix-two"].map(branch => ({ title: branch, brief: "Fix it.", branch }));
	/** As the CLI does it: the command, then a read of its reply. */
	const send = async (command: Parameters<typeof engine.crewCommand>[1]) => engine.crewReply((await engine.crewCommand(orchestrator.session.id, command))!);
	await send({ command: "propose", text: JSON.stringify({ goal: "Fix both.", tasks }) });
	await settle(async () => (await plan())?.proposed != null);
	const { id, revision, rows } = (await plan()).proposed!;
	expect(await engine.decideCrewPlan({ repository: REPOSITORY, planId: id, decision: "approve", revision, rows, merge: true })).toEqual({ outcome: "done" });
	for (const branch of ["fix-one", "fix-two"]) await send({ command: "delegate", worker: `worker:${branch}`, text: "Fix it." });
	const workers = async () => (await engine.readDispatches(REPOSITORY))!.workers as ((Awaited<ReturnType<typeof engine.readDispatches>> & object)["workers"][number] & { branch: string })[];
	await settle(async () => (await workers()).filter(worker => worker.place === true && worker.delegated !== undefined).length === 2);
	expect((await plan()).merge).toMatchObject({ on: true });
	expect(await engine.changeCrewMerge({ repository: REPOSITORY, planId: id, change: { kind: "worker", worker: "worker:fix-two", merge: false } })).toEqual({ outcome: "done" });

	// Their agents end their turns, and each has a pull request with passing checks.
	for (const session of await engine.listTerminals()) if (session.path !== REPOSITORY) await engine.closeTerminal(session.id);
	const list = {
		ok: true as const,
		worktrees: (await workers()).map((worker, at) => ({ path: worker.worktree, branch: worker.branch, outcome: "found" as const, pullRequest: { ...agentPullRequest("timber", worker.branch, at + 7), checks: { summary: "passing" as const, passing: 1, failing: 0, pending: 0, runs: [{ name: "test", status: "passing" as const, url: null }] }, review: "none" as const } })),
	};
	engine.setPullRequests(REPOSITORY, list);
	await engine.readPullRequests(REPOSITORY);
	await settle();
	expect(engine.merged()).toEqual([]);

	const real = Date.now.bind(Date);
	later = spyOn(Date, "now").mockImplementation(() => real() + CHECKS_APPEAR_MILLISECONDS + 1);
	await engine.readPullRequests(REPOSITORY);
	const card = async (branch: string) => (await plan()).merge!.cards.find(each => each.worker === `worker:${branch}`)!;
	await settle(async () => engine.merged().length > 0 && (await card("fix-one")).merged);
	const first = list.worktrees.find(each => each.branch === "fix-one")!.pullRequest;
	expect(engine.merged()).toEqual([first.url]);
	expect(await card("fix-one")).toMatchObject({ words: "Merged", merged: true });
	expect(await card("fix-two")).toMatchObject({ held: true, merged: false });
});
