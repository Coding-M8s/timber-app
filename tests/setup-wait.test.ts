import { describe, expect, test } from "bun:test";
import { createMockEngine } from "../src/mainview/engine/mock";
import { agentAfterSetupNote, describeAgentHeldBack, sessionAgentLabel } from "../src/mainview/setup-format";
import { hasStatusMark, shownStatus } from "../src/shared/session-status";
import { createAppStore } from "../src/mainview/store/store";
import { STARTS_BESIDE, agentStartsByItself, foundNames, readEffectiveWith, readSetupWaitWith, setupWaitOf, waitsForSetup, setupExitOf, setupWaitReason, setupThenAgent, afterSetup } from "../src/shared/setup-wait";
import type { TimberValues } from "../src/shared/timber-config";
import { until } from "./support/runtime";

const settle = async () => {
	for (let round = 0; round < 5; round += 1) await Bun.sleep(0);
};
const TIMBER = "/work/timber";
/** Has a worktree already. */
const FEATURE_BRANCH = "feat/github-issue-lookup";
const launcher = (wait?: boolean) => ({ command: "codex", args: [], enabled: true, ...(wait === undefined ? {} : { wait_for_setup: wait }) });

describe("whether an agent waits for setup (issue 527)", () => {
	test("follows the agent table that applies, as Timber's effective settings give it", () => {
		expect(setupWaitOf({})).toEqual(STARTS_BESIDE);
		expect(setupWaitOf({ agent: launcher(true) })).toEqual({ agent: true, workflows: {} });
		expect(setupWaitOf({ agent: launcher() })).toEqual({ agent: false, workflows: {} });
		// An agent that is switched off starts nothing, so nothing waits.
		expect(setupWaitOf({ agent: false })).toEqual({ agent: false, workflows: {} });
	});

	test("a workflow's own agent table replaces the ordinary one whole; one without a table uses it", () => {
		const effective: TimberValues = {
			agent: launcher(true),
			workflows: {
				review: { post_create: [], agent: { command: "claude", args: [] } },
				careful: { post_create: [], agent: { command: "claude", args: [], wait_for_setup: true } },
				off: { post_create: [], agent: false },
				plain: { post_create: [] },
			},
		};
		const rule = setupWaitOf(effective);
		expect(rule.workflows).toEqual({ review: false, careful: true, off: null, plain: null });
		expect(waitsForSetup(rule)).toBe(true);
		expect(waitsForSetup(rule, "review")).toBe(false);
		expect(waitsForSetup(rule, "careful")).toBe(true);
		// A workflow that turns the agent off starts none, so its rule matters only for an agent picked in its place (issue 769): it follows [agent].
		expect(waitsForSetup(rule, "off")).toBe(true);
		expect(waitsForSetup(rule, "plain")).toBe(true);
		// A workflow the settings do not have uses the ordinary table.
		expect(waitsForSetup(rule, "gone")).toBe(true);
	});

	test("the words say when the agent starts, and why it did not", () => {
		expect(agentAfterSetupNote("Codex", "in the new worktree", true)).toBe("And starts Codex in the new worktree once setup succeeds, as wait_for_setup asks:");
		expect(agentAfterSetupNote("Codex", "in the new worktree", false)).toBe("And starts Codex in the new worktree, without waiting for setup:");
		expect(agentAfterSetupNote("Codex", "in the new worktree", null)).toBe("And starts Codex in the new worktree, beside setup, or once setup succeeds if Timber's agent settings say wait_for_setup:");
		expect(setupWaitReason(0)).toBeNull();
		expect(setupWaitReason(2)).toBe("setup ended with exit code 2");
		expect(setupWaitReason(null)).toBe("setup was closed or stopped before it finished");
		expect(sessionAgentLabel({ kind: "saved", name: "Codex" })).toBe("Codex");
		expect(sessionAgentLabel({ kind: "workflow", workflow: "review" })).toBe("the review workflow's agent");
		// An agent picked in place of the workflow's is named as itself (issue 769).
		expect(sessionAgentLabel({ kind: "workflow", workflow: "review", agent: "Codex", override: true })).toBe("Codex");
		expect(sessionAgentLabel({ kind: "workflow", workflow: "review", agent: "Codex" })).toBe("the review workflow's agent");
		expect(describeAgentHeldBack("the review workflow's agent", "feat/x", "setup ended with exit code 1")).toBe(
			"The review workflow's agent did not start in feat/x: setup ended with exit code 1, and Timber's agent settings say wait_for_setup. "
			+ "Fix setup and choose Run setup in the worktree's menu, then start the agent from the + menu.",
		);
	});

	test("how setup ended, also once it went on as a shell, whose own exit does not count (issue 885)", () => {
		const running = { kind: "running" } as const;
		const ended = (exitCode: number | null) => ({ command: "timber open --setup", exitCode, signal: exitCode === null ? "SIGTERM" : null });
		expect(setupExitOf({ state: running })).toBeUndefined();
		expect(setupExitOf({ state: { kind: "exited", exitCode: 2, signal: null } })).toBe(2);
		expect(setupExitOf({ state: { kind: "exited", exitCode: null, signal: "SIGKILL" } })).toBeNull();
		expect(setupExitOf({ state: running, endedSetup: ended(0) })).toBe(0);
		expect(setupExitOf({ state: running, endedSetup: ended(1) })).toBe(1);
		expect(setupExitOf({ state: running, endedSetup: ended(null) })).toBeNull();
		expect(setupWaitReason(setupExitOf({ state: running, endedSetup: ended(null) }) as number | null)).toBe("setup was closed or stopped before it finished");
		expect(setupExitOf({ state: { kind: "exited", exitCode: 5, signal: null }, endedSetup: ended(0) })).toBe(0);
	});
});

describe("setup, then the agent (issue 1406)", () => {
	/** `setup` is how setup ended, "none" when there is none to run, or "not-started". `hold` is what `waits` answers, or null for nothing to hold back. */
	const endings: [name: string, setup: "none" | "not-started" | number | null, hold: boolean | null, steps: string[]][] = [
		["no setup", "none", true, ["start"]],
		["setup that does not start, beside", "not-started", false, ["rule", "setup", "start"]],
		["setup that does not start, waiting", "not-started", true, ["rule", "setup", "start"]],
		["setup with nothing to hold back", 1, null, ["setup", "start"]],
		["an agent that does not wait", 1, false, ["rule", "setup", "start"]],
		["setup that succeeds", 0, true, ["rule", "setup", "until", "start"]],
		["setup that fails", 1, true, ["rule", "setup", "until", "held: setup ended with exit code 1"]],
		["setup that is closed or stopped", null, true, ["rule", "setup", "until", "held: setup was closed or stopped before it finished"]],
	];

	test.each(endings)("%s", async (_name, setup, hold, expected) => {
		const steps: string[] = [];
		const start = () => void steps.push("start");
		await setupThenAgent({
			openSetup: setup === "none" ? null : async () => {
				steps.push("setup");
				return setup === "not-started" ? null : { ended: setup };
			},
			hold: hold === null ? null : {
				waits: async () => {
					steps.push("rule");
					return hold;
				},
				until: ({ ended }) => {
					steps.push("until");
					afterSetup(ended, { start, heldBack: reason => void steps.push(`held: ${reason}`) });
				},
			},
			start,
		});
		expect(steps).toEqual(expected);
	});
});

describe("whether the repository's agent starts by itself (issue 781)", () => {
	test("only [agent] enabled = false, or the table switched off, says no; no table or no key starts as before", () => {
		expect(agentStartsByItself({ agent: { command: "codex", args: [], enabled: false } })).toBe(false);
		expect(agentStartsByItself({ agent: false })).toBe(false);
		expect(agentStartsByItself({ agent: launcher() })).toBe(true);
		// A file Timber reads without the key, which the app's own type always has.
		expect(agentStartsByItself({ agent: { command: "codex", args: [] } } as unknown as TimberValues)).toBe(true);
		expect(agentStartsByItself({})).toBe(true);
	});

	test("the settings are read through Timber as they apply, and a read that fails or throws is null", async () => {
		const engine = createMockEngine();
		engine.setTimberConfig(TIMBER, { agent: { command: "codex", args: [], enabled: false } });
		const effective = await readEffectiveWith(request => engine.readTimberSettings(request), TIMBER);
		expect(effective !== null && agentStartsByItself(effective)).toBe(false);
		engine.breakTimberConfig(TIMBER, "bad file");
		expect(await readEffectiveWith(request => engine.readTimberSettings(request), TIMBER)).toBeNull();
		expect(await readEffectiveWith(async () => { throw new Error("gone"); }, TIMBER)).toBeNull();
	});

	test("the store keeps it beside the setup wait, for the Arena mode's footer", async () => {
		const engine = createMockEngine();
		engine.setTimberConfig(TIMBER, { agent: { command: "codex", args: [], enabled: false } });
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		await store.readSetupWait(TIMBER);
		expect(store.getState().agentStarts[TIMBER]).toBe(false);
		// A read that fails forgets it, so the footer says both ways rather than an old answer.
		engine.breakTimberConfig(TIMBER, "bad file");
		await store.readSetupWait(TIMBER);
		expect(store.getState().agentStarts[TIMBER]).toBeUndefined();
	});
});

describe("starting setup and an agent in a new worktree on the mock engine", () => {
	async function started(wait: boolean | undefined, options: { workflow?: string; config?: TimberValues; unreadable?: boolean } = {}) {
		const engine = createMockEngine();
		engine.setTimberConfig(TIMBER, options.config ?? { agent: launcher(wait) });
		if (options.unreadable) engine.readTimberSettings = async () => ({ outcome: "failed", failure: { command: null, diagnostic: "Timber could not read its settings.", output: null } });
		// Setup keeps running until the test ends it.
		engine.endWorktreeSetups(null);
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		const worktree = store.getState().repositories.find(candidate => candidate.path === TIMBER)!.worktrees.find(candidate => candidate.branch === FEATURE_BRANCH)!;
		const before = new Set(store.getState().terminals.map(session => session.id));
		const fresh = () => store.getState().terminals.filter(session => !before.has(session.id) && session.worktree === worktree.id);
		expect(store.startSessionsIn(TIMBER, { id: worktree.id, path: worktree.path, branch: worktree.branch }, { setup: true, ...(options.workflow === undefined ? {} : { workflow: options.workflow }), agent: { kind: "saved", name: "Codex" } })).toBe(true);
		expect(await until(() => fresh().some(session => session.kind === "timber"))).toBe(true);
		await settle();
		const setup = fresh().find(session => session.kind === "timber")!;
		const agents = () => fresh().filter(session => session.kind === "agent");
		const toasts = () => store.getState().toasts.map(toast => toast.text);
		return { engine, store, worktree, setup, agents, toasts };
	}

	test("without wait_for_setup, the agent starts beside setup while it runs", async () => {
		const { setup, agents, store } = await started(undefined);
		expect(await until(() => agents().length === 1)).toBe(true);
		expect(store.getState().terminals.find(session => session.id === setup.id)?.state.kind).toBe("running");
		expect(store.getState().setupWaits[TIMBER]).toEqual({ agent: false, workflows: {} });
	});

	test("with wait_for_setup, the agent starts only once setup ended with exit code 0", async () => {
		const { engine, setup, agents, store } = await started(true);
		await Bun.sleep(50);
		expect(agents()).toEqual([]);
		expect(store.getState().setupWaits[TIMBER]).toEqual({ agent: true, workflows: {} });
		expect(store.getState().toasts.map(toast => toast.text)).toContain(`Codex starts in ${FEATURE_BRANCH} once setup succeeds, as Timber's wait_for_setup asks. Setup runs in the Setup terminal.`);
		engine.endTerminal(setup.id, 0);
		expect(await until(() => agents().length === 1)).toBe(true);
		expect(agents()[0]!.name).toBe("Codex");
		// Setup's chip went on as a shell in the worktree, and keeps how setup ended (issue 885).
		expect(store.getState().terminals.find(session => session.id === setup.id)).toMatchObject({ kind: "terminal", name: "Setup", state: { kind: "running" }, endedSetup: { exitCode: 0 } });
	});

	test("the run's workflow decides: its own agent table without wait_for_setup starts the agent beside setup", async () => {
		const config: TimberValues = { agent: launcher(true), workflows: { review: { post_create: [], agent: { command: "claude", args: [] } } } };
		const { agents, setup, store } = await started(undefined, { workflow: "review", config });
		expect(await until(() => agents().length === 1)).toBe(true);
		expect(store.getState().terminals.find(session => session.id === setup.id)?.state.kind).toBe("running");
	});

	test("settings that cannot be read start the agent beside setup, as Timber's default", async () => {
		const { agents } = await started(true, { unreadable: true });
		expect(await until(() => agents().length === 1)).toBe(true);
	});

	test("with wait_for_setup, a failed setup starts no agent, and a toast says why and what to do", async () => {
		const { engine, setup, agents, toasts, store } = await started(true);
		engine.endTerminal(setup.id, 1);
		expect(await until(() => toasts().some(text => text.startsWith("Codex did not start")))).toBe(true);
		// The shell setup left keeps its failure, with a crashed mark (issue 885).
		const shell = store.getState().terminals.find(session => session.id === setup.id)!;
		expect(shell).toMatchObject({ kind: "terminal", state: { kind: "running" }, endedSetup: { exitCode: 1 } });
		expect(hasStatusMark(shell)).toBe(true);
		expect(shownStatus(shell)).toEqual({ kind: "crashed", exitCode: 1, signal: null });
		expect(toasts()).toContain(`Codex did not start in ${FEATURE_BRANCH}: setup ended with exit code 1, and Timber's agent settings say wait_for_setup. Fix setup and choose Run setup in the worktree's menu, then start the agent from the + menu.`);
		await Bun.sleep(50);
		expect(agents()).toEqual([]);
	});

	test("setup that went on as a shell reads the repositories again once, not at each later change of that shell (issue 885)", async () => {
		const { engine, setup, store } = await started(true);
		let reads = 0;
		const { listRepositories } = engine;
		engine.listRepositories = () => (reads += 1, listRepositories());
		engine.endTerminal(setup.id, 0);
		expect(await until(() => reads > 0)).toBe(true);
		await settle();
		const after = reads;
		expect(await store.renameTerminal(setup.id, "mine")).toBe(true);
		await settle();
		expect(store.getState().terminals.find(session => session.id === setup.id)?.name).toBe("mine");
		expect(reads).toBe(after);
	});

	test("setup that went on as a shell before the answer of its start arrived stays a shell, and the agent still starts (issue 885)", async () => {
		const engine = createMockEngine();
		engine.setTimberConfig(TIMBER, { agent: launcher(true) });
		// Setup ends at once, while the answer that started it is held back.
		engine.endWorktreeSetups(0);
		const { openTerminal } = engine;
		engine.openTerminal = async request => {
			const answer = await openTerminal(request);
			if (request.timberWorktreeSetup !== undefined) await Bun.sleep(50);
			return answer;
		};
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		const worktree = store.getState().repositories.find(candidate => candidate.path === TIMBER)!.worktrees.find(candidate => candidate.branch === FEATURE_BRANCH)!;
		const before = new Set(store.getState().terminals.map(session => session.id));
		const fresh = () => store.getState().terminals.filter(session => !before.has(session.id) && session.worktree === worktree.id);
		expect(store.startSessionsIn(TIMBER, { id: worktree.id, path: worktree.path, branch: worktree.branch }, { setup: true, agent: { kind: "saved", name: "Codex" } })).toBe(true);
		expect(await until(() => fresh().some(session => session.kind === "agent"))).toBe(true);
		expect(fresh().find(session => session.name === "Setup")).toMatchObject({ kind: "terminal", state: { kind: "running" }, endedSetup: { exitCode: 0 } });
	});

	test("with wait_for_setup, setup that does not start holds no agent back, and the pane says why it did not (issue 1406)", async () => {
		const engine = createMockEngine();
		engine.setTimberConfig(TIMBER, { agent: launcher(true) });
		const { openTerminal } = engine;
		engine.openTerminal = async request => request.timberWorktreeSetup === undefined ? openTerminal(request) : { outcome: "failed", message: "No terminal." };
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		const worktree = store.getState().repositories.find(candidate => candidate.path === TIMBER)!.worktrees.find(candidate => candidate.branch === FEATURE_BRANCH)!;
		const before = new Set(store.getState().terminals.map(session => session.id));
		const agents = () => store.getState().terminals.filter(session => !before.has(session.id) && session.worktree === worktree.id && session.kind === "agent");
		expect(store.startSessionsIn(TIMBER, { id: worktree.id, path: worktree.path, branch: worktree.branch }, { setup: true, agent: { kind: "saved", name: "Codex" } })).toBe(true);
		expect(await until(() => agents().length === 1)).toBe(true);
		expect(store.getState().terminalProblem).toMatchObject({ agent: "Setup", message: "No terminal." });
		expect(store.getState().toasts.map(toast => toast.text).filter(text => text.startsWith("Codex"))).toEqual([]);
	});

	test("with wait_for_setup, closing setup while it runs starts no agent", async () => {
		const { store, setup, agents, toasts } = await started(true);
		await store.closeTerminal(setup.id);
		expect(await until(() => toasts().some(text => text.includes("setup was closed or stopped before it finished")))).toBe(true);
		await Bun.sleep(50);
		expect(agents()).toEqual([]);
	});
});

describe("the phone's reads of agents and the wait rule (issue 455)", () => {
	test("foundNames keeps the names of the agents whose executable was found, in order, and nothing else", () => {
		expect(foundNames([
			{ name: "Claude", lookup: { state: "found" } },
			{ name: "Gone", lookup: { state: "not-found" } },
			{ name: "Relative", lookup: { state: "unusable" } },
			{ name: "Codex", lookup: { state: "found" } },
		])).toEqual(["Claude", "Codex"]);
	});

	test("readSetupWaitWith answers the rule that applies, and null when the settings cannot be read", async () => {
		const asked: unknown[] = [];
		const reading = (outcome: "read" | "failed") => async (request: unknown) => {
			asked.push(request);
			return (outcome === "read" ? { outcome, command: "timber config", settings: { effective: { agent: launcher(true) } } } : { outcome, failure: { command: null, diagnostic: "no", output: null } }) as never;
		};
		expect(await readSetupWaitWith(reading("read"), "/r")).toEqual({ agent: true, workflows: {} });
		expect(asked).toEqual([{ scope: "repository", repository: "/r" }]);
		expect(await readSetupWaitWith(reading("failed"), "/r")).toBeNull();
		expect(await readSetupWaitWith(async () => { throw new Error("gone"); }, "/r")).toBeNull();
	});

	test("the mock engine lists the startable agents by name only, and reads the wait rule of a known repository", async () => {
		const engine = createMockEngine();
		const names = await engine.listStartableAgents();
		const located = await engine.locateAgents();
		expect(names).toEqual(located.filter(location => location.lookup.state === "found").map(location => location.name));
		expect(names.length).toBeGreaterThan(0);
		expect(await engine.readSetupWait(TIMBER)).toMatchObject({ agent: false });
		expect(await engine.readSetupWait("/not/listed")).toBeNull();
	});
});
