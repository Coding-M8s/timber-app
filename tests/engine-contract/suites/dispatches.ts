import { describe, expect, test } from "bun:test";
import { NOT_LISTED_TO_DISPATCH } from "../../../src/bun/phone-dispatch";
import { type DispatchIssue, type DispatchRequest, crewRolesOf } from "../../../src/shared/dispatch";
import { windows } from "../../support/runtime";
import type { DispatchQueueRequest } from "../../../src/shared/dispatch-queue";
import { type EngineFactory, onScene } from "../engines";

const CURSOR_WHY = 'Cursor\'s policy bars access "through automated or non-human means", so it gets no role and no place in Dispatch.';
const issue = (change: Partial<DispatchIssue> = {}): DispatchIssue => ({ tracker: "github", key: "51", workflow: null, agent: "Plain", ...change });

/**
 * Dispatch (issue 1091): what `dispatchIssues` refuses before anything runs,
 * said the same by both engines, and what `readDispatches` answers. A
 * dispatch that runs needs an issue in a tracker, which the scene has not:
 * tests/dispatch-runner.test.ts covers what it does.
 */
export function dispatchesSuite(engineName: string, factory: EngineFactory): void {
	describe(`${engineName}: dispatch`, () => {
		const { scene, engine, readOnly } = onScene(factory);

		test("nothing is in line, failed, or dispatched at first, and a repository not in the list has no answer", async () => {
			const repository = scene().primary;
			expect(await readOnly(() => engine().readDispatches(repository))).toEqual({ repository, starting: [], failures: [], workers: [], queue: [], limit: 3, taken: 0, notOffered: [{ name: "Cursor", why: CURSOR_WHY }] });
			expect(await engine().readDispatches("/not/listed")).toBeNull();
		});

		test("the scorecard starts empty, is cleared, and has no answer for a repository not in the list (issue 1248)", async () => {
			const repository = scene().primary;
			expect(await readOnly(() => engine().readScorecard(repository))).toEqual({ repository, entries: [], unread: 0 });
			expect(await engine().clearScorecard(repository)).toEqual({ outcome: "cleared" });
			expect(await engine().readScorecard("/not/listed")).toBeNull();
			expect(await engine().clearScorecard("/not/listed")).toEqual({ outcome: "refused", message: "/not/listed is not a repository in the app's list." });
		});

		test("the crew's implementer is answered with whether it is saved and may hold the role (issue 1231)", async () => {
			const repository = scene().primary;
			const withImplementer = async (agent: string | null, repositories: Record<string, string> = {}) => {
				const list = [{ name: "Duo", ...(agent === null ? {} : { implementer: { agent, model: "opus" } }) }];
				expect(await engine().savePreferences({ crews: { list, default: "Duo", repositories } })).toMatchObject({ outcome: "saved" });
				return crewRolesOf(await engine().readDispatches(repository), undefined).implementer;
			};
			expect(await withImplementer("Plain")).toEqual({ agent: "Plain", model: "opus" });
			expect(await withImplementer("Helium")).toEqual({ agent: "Helium", model: "opus", deleted: true });
			expect(await withImplementer("Cursor")).toEqual({ agent: "Cursor", model: "opus", why: `Cursor cannot be the implementer. ${CURSOR_WHY}` });
			expect(await withImplementer(null)).toBeUndefined();
		});

		test("the crew's label rules are answered in their order, judged the same way (issue 1240)", async () => {
			const repository = scene().primary;
			const rules = [{ label: "docs", agent: "Cursor" }, { label: "bug", agent: "Helium" }, { label: "area: phone", agent: "Plain", model: "opus" }];
			expect(await engine().savePreferences({ crews: { list: [{ name: "Duo", rules }], default: "Duo", repositories: {} } })).toMatchObject({ outcome: "saved" });
			expect((await engine().readDispatches(repository))?.crews?.[0]?.labelRules).toEqual([
				{ label: "docs", agent: "Cursor", why: `Cursor cannot be the implementer. ${CURSOR_WHY}` },
				{ label: "bug", agent: "Helium", deleted: true },
				{ label: "area: phone", agent: "Plain", model: "opus" },
			]);
		});

		test("every crew is answered, with the repository's own (issue 1237)", async () => {
			const repository = scene().primary;
			const list = [{ name: "Duo", implementer: { agent: "Plain" } }, { name: "Lead" }];
			const crewsOf = async (fallback: string) => {
				expect(await engine().savePreferences({ crews: { list, default: fallback, repositories: {} } })).toMatchObject({ outcome: "saved" });
				const { crews, crew } = (await engine().readDispatches(repository))!;
				return { crews, crew };
			};
			expect(await crewsOf("Lead")).toEqual({ crews: list, crew: "Lead" });
			expect(await crewsOf("")).toEqual({ crews: list, crew: undefined });
		});

		test("the saved agents are answered with their commands and whether each was found, and nothing else of them (issue 1237)", async () => {
			const agents = await readOnly(() => engine().readDispatchAgents());
			const plain = agents.find(({ name }) => name === "Plain")!;
			expect(plain.command).not.toBe("");
			expect(plain.lookup).toEqual({ state: "found", path: "" });
			for (const agent of agents) expect(Object.keys(agent).filter(key => !["name", "command", "agent", "lookup"].includes(key))).toEqual([]);
		});

		test("arena tools are read only for a repository in the list (issue 1324)", async () => {
			expect(await readOnly(() => engine().listArenaTools("/not/listed"))).toMatchObject({ state: "failed" });
			expect((await readOnly(() => engine().listArenaTools(scene().primary))).state).not.toBe("failed");
		});

		test("models are listed only for a repository in the list (issue 1237)", async () => {
			expect(await readOnly(() => engine().listArenaModels({ repository: "/not/listed", tool: "codex" }))).toMatchObject({ state: "failed" });
		});

		test("whether Orchestration is on is answered from the settings", async () => {
			expect(await readOnly(() => engine().readShowOrchestration())).toBe(true);
		});

		test("the color of a merged worktree's name is answered from the settings (issue 1190)", async () => {
			expect(await readOnly(() => engine().readMergedName())).toBe("purple");
		});

		test("how worktree rows are grouped and sorted is answered from the settings (issue 1635)", async () => {
			expect(await readOnly(() => engine().readRowArrangement())).toEqual({ groupByTag: true, sort: "my-order" });
			await engine().savePreferences({ groupByTag: false, worktreeSort: "issue" });
			expect(await readOnly(() => engine().readRowArrangement())).toEqual({ groupByTag: false, sort: "issue" });
		});

		test("the plan limits a phone is shown ask no one, and come with the saved colors (issue 1193)", async () => {
			const answer = await readOnly(() => engine().readPlanLimits());
			// The main process has none before its window read them; the mock's window has read none either.
			expect(answer).toEqual({ accounts: null, colors: {} });
		});

		test("a reset for a name no saved agent has uses none, and changes nothing (issue 1357)", async () => {
			expect(await readOnly(() => engine().useUsageReset({ name: "Nobody", attempt: "0f8fad5b-d9cb-469f-a165-70867728950e" }))).toBe("failed");
		});

		test("Refresh of the plan limits, or of a name no saved agent has, changes nothing (issue 1357)", async () => {
			expect(await readOnly(() => engine().refreshPlanLimits({}))).toBeUndefined();
			expect(await readOnly(() => engine().refreshPlanLimits({ name: "Nobody" }))).toBeUndefined();
		});

		test("a request that cannot start whole is refused with why, and starts nothing", async () => {
			const repository = scene().primary;
			const ask = (issues: unknown[], path = repository) => readOnly(() => engine().dispatchIssues({ repository: path, issues } as DispatchRequest));
			const incomplete = { outcome: "refused" as const, message: "The request names no issues or quick fixes this app can dispatch. Nothing was started." };
			for (const issues of [[], [issue({ key: "not a key" })], [issue({ workflow: "--no-agent" })], [issue(), issue()], [{ key: "51" }]]) expect(await ask(issues)).toEqual(incomplete);
			expect(await ask([issue()], "/not/listed")).toEqual({ outcome: "refused", message: "/not/listed is not a repository in this app's list. Nothing was started." });
			expect(await ask([issue(), issue({ key: "52", agent: "Nobody" })])).toEqual({ outcome: "refused", message: "There is no agent named Nobody in Settings, Agents. Nothing was started." });
			expect(await ask([issue({ workflow: "gone" })])).toEqual({ outcome: "refused", message: "This repository has no workflow named gone. Nothing was started." });
			expect(await ask([issue({ workflow: "explore", agent: null })])).toEqual({ outcome: "refused", message: "The explore workflow sets no agent, and none was picked for 51. Nothing was started." });
			expect(await ask([issue(), issue({ key: "52", agent: "Cursor" })])).toEqual({ outcome: "refused", message: `Dispatch does not start Cursor. ${CURSOR_WHY} Nothing was started.` });
			expect(await ask([issue({ agent: null })])).toEqual({ outcome: "refused", message: "No agent was picked for 51. Nothing was started." });
			expect((await engine().readDispatches(repository))?.starting).toEqual([]);
			expect(await ask([issue()].map(one => ({ ...one, workflow: undefined })))).toEqual(incomplete);
			// A quick fix (issue 1233), by the same rules.
			const fixes = (list: unknown[]) => readOnly(() => engine().dispatchIssues({ repository, issues: [], fixes: list } as DispatchRequest));
			const fix = { branch: "fix-typo", brief: "Fix the typo.", agent: "Plain", workflow: null };
			for (const list of [[], [{ ...fix, branch: "51" }], [{ ...fix, brief: " " }], [fix, fix]]) expect(await fixes(list)).toEqual(incomplete);
			expect(await fixes([{ ...fix, agent: "Nobody" }])).toEqual({ outcome: "refused", message: "There is no agent named Nobody in Settings, Agents. Nothing was started." });
			expect(await fixes([{ ...fix, agent: "Cursor" }])).toEqual({ outcome: "refused", message: `Dispatch does not start Cursor. ${CURSOR_WHY} Nothing was started.` });
			expect(await ask([issue({ agent: "Nobody" })])).toMatchObject({ outcome: "refused" });
			// Each ask reads the repository before and after: 28 s on a Windows runner, over 60 s on a busy Windows machine (issue 1386).
		}, windows ? 180_000 : 60_000);

		test("the limit is kept, and a change to a queue that cannot be made is refused with why", async () => {
			const repository = scene().primary;
			const change = (next: unknown, path = repository) => readOnly(() => engine().changeDispatchQueue({ repository: path, change: next } as DispatchQueueRequest));
			const unknown = { outcome: "refused" as const, message: "The request names no change to a queue this app knows." };
			for (const next of [null, { kind: "limit", limit: 0 }, { kind: "limit", limit: 1.5 }, { kind: "limit", limit: 21 }, { kind: "start" }, { kind: "remove", issue: { tracker: "github", key: "not a key" } }, { kind: "stop" }]) expect(await change(next)).toEqual(unknown);
			expect(await change({ kind: "limit", limit: 2 }, "/not/listed")).toEqual({ outcome: "refused", message: "/not/listed is not a repository in this app's list." });
			for (const kind of ["start", "remove"]) expect(await change({ kind, issue: { tracker: "github", key: "51" } })).toEqual({ outcome: "refused", message: "51 is not in the queue any more." });
			expect(await change({ kind: "agent", issue: { tracker: "github", key: "51" }, agent: "Plain" })).toEqual({ outcome: "refused", message: "51 is not in the queue any more." });
			expect(await change({ kind: "agent", issue: { tracker: "github", key: "51" } })).toEqual(unknown);
			expect(await change({ kind: "start", issue: { branch: "fix-typo" } })).toEqual({ outcome: "refused", message: "fix-typo is not in the queue any more." });
			expect(await change({ kind: "recheck" })).toEqual({ outcome: "changed" });
			expect(await change({ kind: "limit", limit: 2 })).toEqual({ outcome: "changed" });
			expect((await engine().readDispatches(repository))?.limit).toBe(2);
			// 14 asks, each reading the repository before and after: over 6 s alone on Windows, and past 30 s on a busy one (issue 1685).
		}, windows ? 120_000 : undefined);
	});
}

/**
 * Dispatch as a phone asks it (issue 1094), on the main process's engine
 * alone: the mock engine has no phone build. The scene has no tracker, so no
 * list ever holds an issue, and only what is refused runs here:
 * tests/phone-dispatch-rules.test.ts covers what a phone may dispatch.
 */
export function phoneDispatchesSuite(engineName: string, factory: EngineFactory): void {
	describe(`${engineName}: dispatch from a phone`, () => {
		const { scene, engine, readOnly } = onScene(factory);

		test("an issue no list answered to a phone held is refused, and starts nothing", async () => {
			const repository = scene().primary;
			for (const path of [repository, "/not/listed"]) {
				expect(await readOnly(() => engine().dispatchIssues({ repository: path, issues: [issue()] }))).toEqual({ outcome: "refused", message: NOT_LISTED_TO_DISPATCH });
			}
			expect(await engine().readDispatches(repository)).toMatchObject({ starting: [], workers: [], queue: [] });
		});

		test("Start now and Remove answer as the window's, on the one queue", async () => {
			const repository = scene().primary;
			for (const kind of ["start", "remove"] as const) {
				expect(await readOnly(() => engine().changeDispatchQueue({ repository, change: { kind, issue: { tracker: "github", key: "51" } } }))).toEqual({ outcome: "refused", message: "51 is not in the queue any more." });
			}
		});
	});
}
