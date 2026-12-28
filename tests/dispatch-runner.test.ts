import { describe, expect, test } from "bun:test";
import { crewRolesOf } from "../src/shared/dispatch";
import { dispatchWorktreeRequest } from "../src/shared/dispatch";
import type { WorktreeCommandResult } from "../src/shared/model";
import type { SetupWait } from "../src/shared/setup-wait";
import type { TerminalSession } from "../src/shared/terminal";
import { PLAN_NOW, REPOSITORY, failed, issue, linked, made, pathOf, setUp, settle } from "./support/dispatch-scene";

/** What Dispatch does (issue 1091), over parts that record what they were asked, with places for all. The queue is tests/dispatch-queue.test.ts's. */

describe("a dispatch", () => {
	test("three issues become three linked, assigned worktrees in turn, each with its workflow and agent", async () => {
		const scene = setUp();
		const issues = [issue("51"), issue("52", { workflow: "implement", agent: null }), issue("53", { workflow: "implement", agent: "Codex" }), issue("54", { workflow: "explore" })];
		expect(await scene.dispatch(...issues)).toEqual({ outcome: "started" });
		await settle();
		// Exactly the requests the dialog shows the commands of.
		expect(scene.created).toEqual(issues.map(one => dispatchWorktreeRequest(REPOSITORY, one)!));
		expect(scene.created.map(({ name, assign }) => [name, assign])).toEqual([["github:51", "assign"], ["github:52", "assign"], ["github:53", "assign"], ["github:54", "assign"]]);
		expect(scene.opened.map(({ worktree, agent, workflowAgent }) => ({ worktree, agent, workflowAgent }))).toEqual([
			{ worktree: pathOf("51"), agent: "Codex", workflowAgent: undefined },
			{ worktree: pathOf("52"), agent: undefined, workflowAgent: { workflow: "implement" } },
			{ worktree: pathOf("53"), agent: undefined, workflowAgent: { workflow: "implement", agent: "Codex", override: true, prompt: "/implement" } },
			{ worktree: pathOf("54"), agent: undefined, workflowAgent: { workflow: "explore", agent: "Codex" } },
		]);
		expect(await scene.state()).toEqual({ repository: REPOSITORY, starting: [], failures: [], workers: issues.map(one => ({ ...one, worktree: pathOf(one.key), since: new Date(PLAN_NOW).toISOString(), place: true })), queue: [], limit: 20, taken: 4, notOffered: [] });
		expect(scene.changes()).toBe(4);
	});

	test("two issues start with their own model and effort, and a restart keeps what a queued one chose", async () => {
		const scene = setUp({ limit: 2 });
		const chosen = [
			issue("51", { model: "gpt-6.2-sol", effort: "high" }), issue("52", { agent: "Claude Code", model: "haiku" }),
			issue("53", { agent: "Claude Code", model: "opus", effort: "max" }),
		];
		await scene.dispatch(...chosen);
		await settle();
		expect(scene.opened.map(({ agent, model, effort }) => ({ agent, model, effort }))).toEqual([
			{ agent: "Codex", model: "gpt-6.2-sol", effort: "high" },
			{ agent: "Claude Code", model: "haiku", effort: undefined },
		]);
		expect(scene.saved().queue).toMatchObject([{ key: "53", model: "opus", effort: "max" }]);
		expect((await scene.state()).queue).toMatchObject([{ key: "53", model: "opus", effort: "max" }]);
		scene.restart(false);
		await settle();
		scene.pulls({ 51: "open" });
		await settle();
		expect(scene.opened.at(-1)).toMatchObject({ worktree: pathOf("53"), agent: "Claude Code", model: "opus", effort: "max" });
	});

	test("a model the agent's command already sets is refused, when dispatched and when a queued one would start", async () => {
		const scene = setUp({ limit: 1 });
		scene.agents.push({ name: "Fixed", command: "claude --model opus" });
		expect(await scene.dispatch(issue("50", { agent: "Fixed", model: "haiku" }))).toEqual({ outcome: "refused", message: "Fixed cannot start as chosen: its command already sets the model opus, not haiku. Nothing was started." });
		await scene.dispatch(issue("51"), issue("52", { model: "gpt-6.2-sol" }));
		await settle();
		scene.agents[0]!.command = "codex --model gpt-6.2-luna";
		scene.pulls({ 51: "open" });
		await settle();
		expect(scene.created.map(request => request.name)).toEqual(["github:51"]);
		expect(JSON.stringify(await scene.state())).toContain("Codex cannot start as chosen: its command already sets the model gpt-6.2-luna, not gpt-6.2-sol.");
	});

	test("the next worktree waits for the one before, and the state says which are in line", async () => {
		const first = Promise.withResolvers<WorktreeCommandResult>();
		const scene = setUp({ results: { 51: first.promise } });
		await scene.dispatch(issue("51"), issue("52"));
		await settle();
		expect(scene.created.map(request => request.name)).toEqual(["github:51"]);
		expect((await scene.state()).starting).toEqual([{ tracker: "github", key: "51" }, { tracker: "github", key: "52" }]);
		first.resolve(made("51"));
		await settle();
		expect(scene.created.map(request => request.name)).toEqual(["github:51", "github:52"]);
		expect(scene.told.at(-1)).toMatchObject({ starting: [], workers: [{ key: "51" }, { key: "52" }] });
	});

	test("one that fails says Timber's reason, the rest still start, and it can be dispatched again", async () => {
		const results: Record<string, WorktreeCommandResult> = { 51: failed("GitHub is not reachable. Nothing was created.") };
		const scene = setUp({ results });
		await scene.dispatch(issue("51"), issue("52"));
		await settle();
		expect(await scene.state()).toMatchObject({ failures: [{ tracker: "github", key: "51", kind: "not-created", message: "GitHub is not reachable. Nothing was created." }], workers: [{ key: "52" }] });
		delete results[51];
		await scene.dispatch(issue("51"));
		await settle();
		expect(await scene.state()).toMatchObject({ failures: [], workers: [{ key: "52" }, { key: "51" }] });
	});

	test("a create that throws is a failure too, and the rest go on", async () => {
		const scene = setUp({ results: { 51: Promise.reject(new Error("no pipe")) } });
		await scene.dispatch(issue("51"), issue("52"));
		await settle();
		expect(await scene.state()).toMatchObject({ starting: [], failures: [{ key: "51", message: "no pipe" }], workers: [{ key: "52" }] });
	});

	test("an issue someone else took meanwhile names them", async () => {
		const scene = setUp({ results: { 51: failed("Rerun with --reassign.", { assignment: { result: "not-attempted", me: "octo-sam", previous: ["jo-park"], diagnostic: null } }) } });
		await scene.dispatch(issue("51"));
		await settle();
		expect((await scene.state()).failures).toMatchObject([{ kind: "not-created", assignees: ["jo-park"] }]);
	});

	test("the same issue from two devices makes one worktree, in line or once it is there", async () => {
		const first = Promise.withResolvers<WorktreeCommandResult>();
		const scene = setUp({ results: { 51: first.promise } });
		await scene.dispatch(issue("51"));
		await scene.dispatch(issue("51"), issue("52"));
		first.resolve(made("51"));
		await settle();
		await scene.dispatch(issue("51"));
		await settle();
		expect(scene.created.map(request => request.name)).toEqual(["github:51", "github:52"]);
		expect(scene.opened).toHaveLength(2);
	});

	test("a worktree Timber found and did not make gets no agent and is no dispatched worker", async () => {
		const scene = setUp({ results: { 51: made("51", { created: false }) } });
		await scene.dispatch(issue("51"));
		await settle();
		expect(scene.opened).toEqual([]);
		expect((await scene.state()).workers).toEqual([]);
	});

	test("an issue that could not be assigned says so, and its agent starts", async () => {
		const scene = setUp({ results: { 51: made("51", { assignment: { result: "failed", me: "octo-sam", previous: [], diagnostic: "no permission" } }) } });
		await scene.dispatch(issue("51"));
		await settle();
		expect((await scene.state()).failures).toEqual([{ tracker: "github", key: "51", kind: "not-assigned", message: "no permission", worktree: pathOf("51") }]);
		expect(scene.opened).toHaveLength(1);
	});

	test("Timber stopped before setup: the worker is kept, and no agent starts", async () => {
		const scene = setUp({ results: { 51: failed("disk full", { worktree: { id: "x", path: pathOf("51"), branch: "GH-51" }, created: true }) } });
		await scene.dispatch(issue("51"));
		await settle();
		expect(await scene.state()).toMatchObject({ failures: [{ kind: "stopped", message: "disk full", worktree: pathOf("51") }], workers: [{ key: "51" }] });
		expect(scene.opened).toEqual([]);
	});

	test("a worker that could not be saved says so, and its agent still starts", async () => {
		const scene = setUp({ save: next => { if (next.workers.length > 0) throw new Error("disk full"); } });
		await scene.dispatch(issue("51"));
		await settle();
		expect((await scene.state()).failures).toEqual([{ tracker: "github", key: "51", kind: "not-saved", message: "disk full", worktree: pathOf("51") }]);
		expect(scene.opened).toHaveLength(1);
	});

	test("a repository added back while a turn still runs waits for it, and makes one worktree at a time", async () => {
		const first = Promise.withResolvers<WorktreeCommandResult>();
		const scene = setUp({ results: { 51: first.promise } });
		await scene.dispatch(issue("51"), issue("52"));
		await settle();
		scene.remove();
		await scene.dispatch(issue("53"));
		await settle();
		expect(scene.created.map(request => request.name)).toEqual(["github:51"]);
		first.resolve(made("51"));
		await settle();
		expect(scene.created.map(request => request.name)).toEqual(["github:51", "github:53"]);
	});

	test("a repository that leaves the list starts nothing more", async () => {
		const first = Promise.withResolvers<WorktreeCommandResult>();
		const scene = setUp({ results: { 51: first.promise } });
		await scene.dispatch(issue("51"), issue("52"));
		await settle();
		scene.remove();
		first.resolve(made("51"));
		await settle();
		expect(scene.created.map(request => request.name)).toEqual(["github:51"]);
		expect(scene.opened).toEqual([]);
	});
});

describe("a sleeping agent", () => {
	// A worktree's id is not its path, so the listing is what tells where an agent sleeps.
	const renamed = () => ({ ...linked("51"), id: "id-51" });

	test("keeps its worker's place, found by the worktree's id", async () => {
		const scene = setUp({ limit: 1 });
		await scene.dispatch(issue("51"), issue("52"));
		await settle();
		scene.worktrees.splice(0, 1, renamed());
		scene.sleeping.add("id-51");
		scene.endAgent("51");
		await settle();
		expect(scene.created.map(request => request.name)).toEqual(["github:51"]);
		expect((await scene.state()).taken).toBe(1);
	});

	test("is still counted when it is put to sleep while the listing is being answered", async () => {
		const scene = setUp({ limit: 1 });
		await scene.dispatch(issue("51"), issue("52"));
		await settle();
		scene.worktrees.splice(0, 1, renamed());
		scene.hooks.listed = () => {
			scene.hooks.listed = () => {};
			scene.sleeping.add("id-51");
			scene.sessions.length = 0;
		};
		scene.runner.resume(false);
		await settle();
		expect(scene.created.map(request => request.name)).toEqual(["github:51"]);
		expect((await scene.state()).taken).toBe(1);
	});
});

describe("setup, then the agent", () => {
	const skipped = { 51: made("51", { setupSkipped: true }) };
	const waits: SetupWait = { agent: true, workflows: {} };

	test("the agent starts beside setup, which gets the workflow", async () => {
		const scene = setUp({ results: skipped, wait: { agent: false, workflows: {} } });
		await scene.dispatch(issue("51", { workflow: "explore" }));
		await settle();
		expect(scene.opened.map(({ timberWorktreeSetup, workflowAgent }) => ({ timberWorktreeSetup, workflowAgent }))).toEqual([
			{ timberWorktreeSetup: { workflow: "explore" }, workflowAgent: undefined },
			{ timberWorktreeSetup: undefined, workflowAgent: { workflow: "explore", agent: "Codex" } },
		]);
	});

	test("with wait_for_setup, the agent starts once setup exits with 0", async () => {
		const scene = setUp({ results: skipped, wait: waits });
		await scene.dispatch(issue("51"));
		await settle();
		expect(scene.opened).toHaveLength(1);
		scene.runner.terminalChanged({ id: "s1", session: { ...scene.sessions[0]!, state: { kind: "exited", exitCode: 0, signal: null } } as TerminalSession });
		await settle();
		expect(scene.opened.map(request => request.agent)).toEqual([undefined, "Codex"]);
	});

	test("a setup that fails holds the agent back, and an agent started later ends the word of it", async () => {
		const scene = setUp({ results: skipped, wait: waits });
		await scene.dispatch(issue("51"));
		await settle();
		scene.runner.terminalChanged({ id: "s1", session: { ...scene.sessions[0]!, state: { kind: "exited", exitCode: 2, signal: null } } as TerminalSession });
		await settle();
		expect((await scene.state()).failures).toMatchObject([{ kind: "held-back", message: "setup ended with exit code 2" }]);
		expect(scene.opened).toHaveLength(1);
		scene.runner.terminalChanged({ id: "s9", session: { ...scene.sessions[0]!, id: "s9", kind: "agent" } as TerminalSession });
		await settle();
		expect((await scene.state()).failures).toEqual([]);
	});

	test("setup that does not start holds no agent back, also with wait_for_setup, and the failure says so (issue 1406)", async () => {
		const scene = setUp({ results: skipped, wait: waits, open: request => request.timberWorktreeSetup === undefined ? undefined : { outcome: "failed", message: "No terminal." } });
		await scene.dispatch(issue("51"));
		await settle();
		expect(scene.opened.map(request => request.agent)).toEqual([undefined, "Codex"]);
		expect((await scene.state()).failures).toMatchObject([{ kind: "setup", message: "No terminal.", worktree: pathOf("51") }]);
	});

	test("a setup closed while the agent waits holds it back", async () => {
		const scene = setUp({ results: skipped, wait: waits });
		await scene.dispatch(issue("51"));
		await settle();
		scene.runner.terminalChanged({ id: "s1", session: null });
		await settle();
		expect((await scene.state()).failures).toMatchObject([{ kind: "held-back", message: "setup was closed or stopped before it finished" }]);
		expect(scene.opened).toHaveLength(1);
	});

	test("an agent that cannot start says why", async () => {
		const scene = setUp({ open: () => ({ outcome: "not-configured", message: "Codex is gone." }) });
		await scene.dispatch(issue("51"));
		await settle();
		expect((await scene.state()).failures).toMatchObject([{ kind: "agent", message: "Codex is gone.", worktree: pathOf("51") }]);
	});
});

describe("a crew (issue 1231)", () => {
	test("changing it changes no running worker and no queued issue", async () => {
		const scene = setUp({ limit: 1 });
		scene.switches.implementer = { agent: "Codex", model: "gpt-5", effort: "high" };
		const chosen = { ...scene.switches.implementer };
		await scene.dispatch(issue("51", chosen), issue("52", chosen));
		await settle();
		scene.switches.implementer = { agent: "Claude Code", model: "opus" };
		scene.runner.resume(false);
		await settle();
		const state = await scene.state();
		expect(state.crews).toEqual([{ name: "Duo", implementer: { agent: "Claude Code", model: "opus" } }]);
		expect(state.crew).toBe("Duo");
		expect(state.workers).toMatchObject([{ key: "51", ...chosen }]);
		expect(state.queue).toMatchObject([{ key: "52", ...chosen }]);
		expect(scene.opened.map(({ agent, model, effort }) => ({ agent, model, effort }))).toEqual([{ agent: "Codex", model: "gpt-5", effort: "high" }]);
	});

	test("its implementer is judged: deleted, barred by its provider's rules, or neither", async () => {
		const scene = setUp();
		const judged = async (agent: string) => {
			scene.switches.implementer = { agent };
			return crewRolesOf(await scene.state(), undefined).implementer;
		};
		expect(await scene.state()).not.toHaveProperty("crews");
		expect(await judged("Codex")).toEqual({ agent: "Codex" });
		expect(await judged("Helium")).toEqual({ agent: "Helium", deleted: true });
		scene.agents.push({ name: "Mine", command: "cursor-agent" });
		expect(await judged("Mine")).toMatchObject({ why: expect.stringContaining("Mine cannot be the implementer.") });
	});

	test("its label rules are told in their order, each judged as the implementer is (issue 1240)", async () => {
		const scene = setUp();
		expect(crewRolesOf(await scene.state(), undefined).labelRules).toBeUndefined();
		scene.agents.push({ name: "Mine", command: "cursor-agent" });
		scene.switches.rules = [{ label: "docs", agent: "Mine" }, { label: "bug", agent: "Helium" }, { label: "ui", agent: "Codex", model: "gpt-5" }];
		expect(crewRolesOf(await scene.state(), undefined).labelRules).toEqual([
			{ label: "docs", agent: "Mine", why: expect.stringContaining("Mine cannot be the implementer.") },
			{ label: "bug", agent: "Helium", deleted: true },
			{ label: "ui", agent: "Codex", model: "gpt-5" },
		]);
	});
});
