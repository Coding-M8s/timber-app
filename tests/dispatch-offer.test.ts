import { taskName } from "../src/shared/dispatch";
import { describe, expect, test } from "bun:test";
import { describeQueued, freePlaces } from "../src/mainview/dispatch-queue-format";
import type { AgentSetting } from "../src/shared/agent";
import { agentById } from "../src/shared/agent-registry";
import { type ProgramOf, notOfferedAgents, programByName, resumeAfterSave, whyNotOffered } from "../src/shared/dispatch-offer";
import type { QueueLine } from "../src/shared/dispatch";
import { readDispatchQueueRequest } from "../src/shared/dispatch-queue";
import type { Workflow } from "../src/shared/workflows";
import { REPOSITORY, issue, made as madeResult, setUp, settle } from "./support/dispatch-scene";

/**
 * Cursor is out of Dispatch and its queue (issue 1232): which commands that
 * covers, and what becomes of an issue already queued for one.
 */

const WHY = 'Cursor\'s policy bars access "through automated or non-human means", so it gets no role and no place in Dispatch.';
const refusal = (name: string) => `Dispatch does not start ${name}. ${WHY}`;
const why = (agent: AgentSetting, programOf: ProgramOf = programByName) => whyNotOffered({ agent: agent.name, workflow: null }, [agent], null, programOf, {});
const running = (command: string, args: string[] = []): Workflow => ({ name: "ship", description: null, agent: { kind: "command", command, args } });

describe("which commands Dispatch does not start", () => {
	test("cursor-agent, by name, by path, through env, and whatever it was picked as", () => {
		for (const command of ["cursor-agent", "/opt/bin/cursor-agent --model x", "env A=1 cursor-agent"]) expect(why({ name: "C", command })).toBe(refusal("C"));
		expect(why({ name: "C", command: "cursor-agent", agent: "claude" })).toBe(refusal("C"));
		expect(why({ name: "C", command: "my-wrapper", agent: "cursor" })).toBe(refusal("C"));
	});

	test("not grok, nor another agent, nor a command no row knows", () => {
		for (const command of ["grok", "claude", "codex", "my-wrapper"]) expect(why({ name: "C", command })).toBeNull();
	});

	test("a name other programs install too, such as agent, by the file it leads to", () => {
		const follows: ProgramOf = (executable, _args, chosen) => chosen ?? (executable === "agent" ? "cursor" : null);
		expect(why({ name: "C", command: "agent" }, follows)).toBe(refusal("C"));
		expect(why({ name: "C", command: "agent", agent: "claude" }, follows)).toBe(refusal("C"));
		expect(why({ name: "C", command: "agent" })).toBeNull();
	});

	test("a workflow's own command, however long and whatever it quotes", () => {
		for (const prompt of ["don't stop", "x".repeat(2000)]) {
			expect(whyNotOffered({ agent: null, workflow: "ship" }, [], running("cursor-agent", [prompt]), programByName, {})).toBe(refusal("the ship workflow's agent"));
		}
		expect(whyNotOffered({ agent: null, workflow: "ship" }, [], running("claude"), programByName, {})).toBeNull();
	});

	test("changing the registry's record is enough to bring it back", () => {
		const terms = agentById("cursor").terms!;
		const allows = terms.allows;
		terms.allows = "by-hand";
		try {
			expect(why({ name: "C", command: "cursor-agent" })).toBeNull();
			expect(notOfferedAgents([{ name: "C", command: "cursor-agent" }], programByName, {})).toEqual([]);
		} finally {
			terms.allows = allows;
		}
	});
});

test("a save looks at the queues again when Orchestration is turned on, or the agents or their sign-ins changed", () => {
	const saved = { showOrchestration: true, agents: [{ name: "C", command: "codex" }], agentSignInKinds: {}, planHoldPercent: 10, orchestratorReservePercent: 10, crews: { list: [], default: "", repositories: {} } };
	expect(resumeAfterSave(saved, structuredClone(saved))).toBeNull();
	expect(resumeAfterSave({ ...saved, showOrchestration: false }, saved)).toEqual({ reread: true });
	expect(resumeAfterSave(saved, { ...saved, agents: [{ name: "C", command: "cursor-agent" }] })).toEqual({ reread: false });
	expect(resumeAfterSave(saved, { ...saved, agentSignInKinds: { opencode: "own" } })).toEqual({ reread: false });
	// What is kept of a plan decides what waits for it (issue 1230).
	expect(resumeAfterSave(saved, { ...saved, planHoldPercent: 0 })).toEqual({ reread: false });
	expect(resumeAfterSave(saved, { ...saved, orchestratorReservePercent: 30 })).toEqual({ reread: false });
	expect(resumeAfterSave(saved, { ...saved, crews: { list: [{ name: "Duo" }], default: "Duo", repositories: {} } })).toEqual({ reread: false });
});

type Scene = ReturnType<typeof setUp>;
const LATER = { name: "Later", command: "codex" };
const made = (scene: Scene) => scene.created.map(request => request.name.split(":")[1]);
const lines = async (scene: Scene) => (await scene.state()).queue;
const dispatch = async (scene: Scene, ...issues: ReturnType<typeof issue>[]) => {
	const answer = await scene.dispatch(...issues);
	await settle();
	return answer;
};
const change = async (scene: Scene, kind: "start" | "remove", key: string) => {
	const answer = await scene.change({ kind, issue: { tracker: "github", key } });
	await settle();
	return answer;
};
const give = async (scene: Scene, key: string, agent: string) => {
	const answer = await scene.change({ kind: "agent", issue: { tracker: "github", key }, agent });
	await settle();
	return answer;
};
/** Saved agents changed, as Settings saves them. */
const setCommand = async (scene: Scene, name: string, command: string) => {
	scene.agents.find(agent => agent.name === name)!.command = command;
	scene.runner.resume(false);
	await settle();
};

/** One issue at work and, waiting behind it, one whose agent becomes Cursor, then a third. */
async function queuedForCursor() {
	const scene = setUp({ limit: 1 });
	scene.agents.push({ ...LATER });
	await dispatch(scene, issue("51"), issue("52", { agent: "Later", model: "o4" }), issue("53"));
	await setCommand(scene, "Later", "cursor-agent");
	return scene;
}

describe("Dispatch and the queue", () => {
	test("a request that names it is refused with the reason, and nothing is queued", async () => {
		const scene = setUp();
		scene.agents.push({ name: "Cursor", command: "cursor-agent" });
		expect(await dispatch(scene, issue("51"), issue("52", { agent: "Cursor" }))).toEqual({ outcome: "refused", message: `${refusal("Cursor")} Nothing was started.` });
		expect(made(scene)).toEqual([]);
		expect(scene.saved().queue).toEqual([]);
		expect((await scene.state()).notOffered).toEqual([{ name: "Cursor", why: WHY }]);
	});

	test("a queued issue for it stays, with the reason, takes no place, and the next one passes it", async () => {
		const scene = await queuedForCursor();
		expect(await lines(scene)).toMatchObject([{ key: "52", held: refusal("Later") }, { key: "53" }]);
		scene.endAgent("51");
		await settle();
		expect(made(scene)).toEqual(["51", "53"]);
		expect(await lines(scene)).toMatchObject([{ key: "52", held: refusal("Later") }]);
		expect((await scene.state()).failures).toEqual([]);
	});

	test("the reason is there after a restart, and while another copy has the queue", async () => {
		const scene = await queuedForCursor();
		scene.switches.elsewhere = "Another copy has the queue.";
		scene.restart();
		await settle();
		expect((await lines(scene))[0]!.held).toBe(refusal("Later"));
	});

	test("Start now is refused with the reason, and Remove still works", async () => {
		const scene = await queuedForCursor();
		expect(await change(scene, "start", "52")).toEqual({ outcome: "refused", message: refusal("Later") });
		expect(made(scene)).toEqual(["51"]);
		expect(await change(scene, "remove", "52")).toEqual({ outcome: "changed" });
		expect((await lines(scene)).map(taskName)).toEqual(["53"]);
	});

	test("given another agent, it keeps its place, loses the model, and starts", async () => {
		const scene = await queuedForCursor();
		expect(await give(scene, "52", "Claude Code")).toEqual({ outcome: "changed" });
		const [first] = await lines(scene);
		expect(first).toMatchObject({ key: "52", agent: "Claude Code" });
		expect(first).not.toHaveProperty("held");
		expect(first).not.toHaveProperty("model");
		scene.endAgent("51");
		await settle();
		expect(made(scene)).toEqual(["51", "52"]);
		expect(scene.opened.at(-1)).toMatchObject({ agent: "Claude Code" });
	});

	test("only a held issue takes another agent, and only one Dispatch offers", async () => {
		const scene = await queuedForCursor();
		scene.agents.push({ name: "Cursor", command: "cursor-agent" });
		expect(await give(scene, "52", "Cursor")).toEqual({ outcome: "refused", message: refusal("Cursor") });
		expect(await give(scene, "52", "Nobody")).toEqual({ outcome: "refused", message: "There is no agent named Nobody in Settings, Agents." });
		expect(await give(scene, "53", "Claude Code")).toEqual({ outcome: "refused", message: "53 is not held back, so its agent stays." });
		expect((await lines(scene)).map(line => line.agent)).toEqual(["Later", "Codex"]);
	});

	test("its turn holds it though nothing said the agents changed", async () => {
		const scene = setUp({ limit: 1 });
		scene.agents.push({ ...LATER });
		await dispatch(scene, issue("51"), issue("52", { agent: "Later" }));
		scene.agents.find(agent => agent.name === "Later")!.command = "cursor-agent";
		scene.endAgent("51");
		await settle();
		expect(made(scene)).toEqual(["51"]);
		expect(await lines(scene)).toMatchObject([{ key: "52", held: refusal("Later") }]);
	});

	const ship = (command: string) => ({ ok: true as const, workflows: [{ name: "ship", description: null, agent: { kind: "command" as const, command, args: ["/ship"] } }] });
	const own = (key: string) => issue(key, { workflow: "ship", agent: null });

	test("a workflow's own agent that became Cursor holds its issue, which another agent starts with the workflow's prompt", async () => {
		const scene = setUp({ limit: 1 });
		scene.workflows.list = ship("claude");
		await dispatch(scene, issue("51"), own("52"));
		scene.workflows.list = ship("cursor-agent");
		scene.runner.resume(false);
		await settle();
		expect(await lines(scene)).toMatchObject([{ key: "52", held: refusal("the ship workflow's agent") }]);
		expect(await give(scene, "52", "Claude Code")).toEqual({ outcome: "changed" });
		scene.endAgent("51");
		await settle();
		expect(scene.opened.at(-1)).toMatchObject({ workflowAgent: { workflow: "ship", agent: "Claude Code", override: true, prompt: "/ship" } });
	});

	test("it is not lost while the workflows cannot be read", async () => {
		const scene = setUp({ limit: 1 });
		scene.workflows.list = ship("claude");
		await dispatch(scene, issue("51"), own("52"));
		scene.workflows.list = { ok: false, message: "Timber did not answer." };
		scene.endAgent("51");
		await settle();
		expect(made(scene)).toEqual(["51"]);
		expect(await lines(scene)).toMatchObject([{ key: "52", held: "Timber did not answer." }]);
		expect((await scene.state()).failures).toEqual([]);
		scene.workflows.list = ship("claude");
		scene.runner.resume(false);
		await settle();
		expect(made(scene)).toEqual(["51", "52"]);
	});

	test("Start now pressed on one that becomes held is over, so another agent does not start it past the limit", async () => {
		let finish = () => {};
		const slow = new Promise<ReturnType<typeof madeResult>>(resolve => {
			finish = () => resolve(madeResult("51"));
		});
		const scene = setUp({ limit: 1, results: { 51: slow } });
		scene.agents.push({ ...LATER });
		await dispatch(scene, issue("51"), issue("52", { agent: "Later" }));
		expect(await change(scene, "start", "52")).toEqual({ outcome: "changed" });
		expect((await lines(scene)).find(line => taskName(line) === "52")).toMatchObject({ now: true });
		await setCommand(scene, "Later", "cursor-agent");
		expect((await lines(scene)).find(line => taskName(line) === "52")).toMatchObject({ now: false, held: refusal("Later") });
		expect(await give(scene, "52", "Claude Code")).toEqual({ outcome: "changed" });
		finish();
		await settle();
		expect(made(scene)).toEqual(["51"]);
		expect(await lines(scene)).toMatchObject([{ key: "52", now: false }]);
	});

	test("held, closed in the tracker, it leaves the queue and says so", async () => {
		const scene = await queuedForCursor();
		scene.tracker.closed.add("52");
		await change(scene, "remove", "53");
		await scene.change({ kind: "recheck" });
		await settle();
		expect(await lines(scene)).toEqual([]);
		expect((await scene.state()).failures).toMatchObject([{ kind: "closed", key: "52" }]);
	});

	test("an agent that became Cursor while setup ran does not open", async () => {
		const scene: Scene = setUp({
			results: { 51: { outcome: "succeeded", worktree: { id: "/w/GH-51", path: "/w/GH-51", branch: "GH-51" }, created: true, setupSkipped: true, assignment: { result: "assigned", me: "octo-sam", previous: [], diagnostic: null } } },
			open: request => {
				if (request.timberWorktreeSetup) scene.agents.find(agent => agent.name === "Codex")!.command = "cursor-agent";
				return undefined;
			},
		});
		await dispatch(scene, issue("51"));
		expect(scene.opened.filter(request => request.agent !== undefined)).toEqual([]);
		expect((await scene.state()).failures).toMatchObject([{ kind: "agent", message: refusal("Codex") }]);
	});

	test("the change reads from the bridge only with an agent's name", () => {
		const ask = (agent: unknown) => readDispatchQueueRequest({ repository: REPOSITORY, change: { kind: "agent", issue: { tracker: "github", key: "51" }, agent } });
		expect(ask("Codex")?.change).toMatchObject({ kind: "agent", agent: "Codex" });
		expect(ask("")).toBeNull();
		expect(ask(3)).toBeNull();
	});

	test("a held line says why and takes no free place", () => {
		const line: QueueLine = { tracker: "github", key: "52", workflow: null, agent: "Later", title: null, url: null, wait: { on: "label" }, unread: null, now: false, held: refusal("Later") };
		expect(describeQueued(line)).toBe(`Later. ${refusal("Later")} Labeled blocked`);
		expect(freePlaces({ queue: [{ ...line, wait: null }], taken: 0, starting: [] }, 2)).toBe(2);
	});
});
