import { describe, expect, test } from "bun:test";
import { createMockEngine } from "../src/mainview/engine/mock";
import { HANDOFF_NO_AGENT } from "../src/mainview/handoff-format";
import { selectedWorktree } from "../src/mainview/store/state";
import { createAppStore } from "../src/mainview/store/store";
import type { OpenTerminalRequest, TerminalSession } from "../src/shared/terminal";
import { takeTerminalFocus } from "../src/mainview/terminal-focus";

const settle = async () => {
	for (let round = 0; round < 8; round += 1) await Bun.sleep(0);
};
const TIMBER = "/work/timber";
/** A session's kind, with setup that ended and went on as a shell in its chip (issue 885) told apart. */
const kindOf = (session: TerminalSession) => session.endedSetup !== undefined ? "ended setup" : session.kind;

/** The store on the mock engine, with a terminal already open in another worktree: the one `timber new` is typed in. */
async function started() {
	const engine = createMockEngine();
	const store = createAppStore(engine, () => () => {});
	store.start();
	await settle();
	const typedIn = store.getState().repositories.find(repository => repository.path === TIMBER)!.worktrees[0]!;
	await store.openTerminal({ repository: TIMBER, worktree: typedIn.path, cols: 80, rows: 24 });
	await settle();
	const typing = store.getState().terminals[0]!;
	store.showTab("pull-request");
	return { engine, store, typedIn, typing };
}

describe("timber new typed in an app terminal", () => {
	test("with Timber's agent on, selects the new worktree, shows the Workspace tab, and starts the first saved agent there", async () => {
		const { engine, store, typedIn, typing } = await started();
		const handoff = engine.typeTimberNew(TIMBER, "feat/handoff", true)!;
		await settle();
		const selected = selectedWorktree(store.getState())!.worktree;
		expect(selected.path).toBe(handoff.worktree);
		expect(selected.branch).toBe("feat/handoff");
		expect(store.getState().tab).toBe("workspace");
		const opened = store.getState().terminals.filter(session => session.worktree === selected.id);
		expect(opened.map(session => [session.kind, session.name, session.path])).toEqual([["agent", "Claude Code", handoff.worktree]]);
		expect(store.getState().shownSessions[selected.id]).toBe(opened[0]!.id);
		expect(takeTerminalFocus(selected.id)).toBe(true);
		// The session it was typed in is left as it was, in its own worktree.
		expect(store.getState().terminals.find(session => session.id === typing.id)).toMatchObject({ worktree: typedIn.id, state: { kind: "running" } });
		expect(store.getState().toasts).toEqual([]);
	});

	test("with Timber's agent off, opens a shell in the new worktree", async () => {
		const { engine, store } = await started();
		const handoff = engine.typeTimberNew(TIMBER, "feat/shell", false)!;
		await settle();
		const selected = selectedWorktree(store.getState())!.worktree;
		expect(selected.path).toBe(handoff.worktree);
		expect(store.getState().terminals.filter(session => session.worktree === selected.id).map(session => session.kind)).toEqual(["terminal"]);
		expect(store.getState().tab).toBe("workspace");
	});

	test("with no saved agent, opens a shell and says where to add one", async () => {
		const { engine, store } = await started();
		await store.savePreferences({ agents: [] });
		engine.typeTimberNew(TIMBER, "feat/no-agent", true);
		await settle();
		const selected = selectedWorktree(store.getState())!.worktree;
		expect(store.getState().terminals.filter(session => session.worktree === selected.id).map(session => session.kind)).toEqual(["terminal"]);
		expect(store.getState().toasts.map(toast => toast.text)).toEqual([HANDOFF_NO_AGENT["none-saved"]]);
	});

	test("starts the first saved agent that is found, never a missing one ahead of it", async () => {
		const { engine, store } = await started();
		// Claude Code goes missing after the app looked at start: the handoff looks again.
		engine.missingExecutables(["claude"]);
		engine.typeTimberNew(TIMBER, "feat/codex", true);
		await settle();
		const selected = selectedWorktree(store.getState())!.worktree;
		expect(store.getState().terminals.filter(session => session.worktree === selected.id).map(session => [session.kind, session.name])).toEqual([["agent", "Codex"]]);
		expect(store.getState().toasts).toEqual([]);
	});

	test("with none of the saved agents found, opens a shell and says why", async () => {
		const { engine, store } = await started();
		engine.missingExecutables(["claude", "codex"]);
		engine.typeTimberNew(TIMBER, "feat/none-found", true);
		await settle();
		const selected = selectedWorktree(store.getState())!.worktree;
		expect(store.getState().terminals.filter(session => session.worktree === selected.id).map(session => session.kind)).toEqual(["terminal"]);
		expect(store.getState().toasts.map(toast => toast.text)).toEqual([HANDOFF_NO_AGENT["none-found"]]);
	});

	test("when the app cannot find out which agents are installed, opens a shell and says so, starting no agent", async () => {
		const engine = createMockEngine();
		engine.locateAgents = () => Promise.reject(new Error("gone"));
		const store = createAppStore(engine, () => () => {});
		store.start();
		await settle();
		engine.typeTimberNew(TIMBER, "feat/not-known", true);
		await settle();
		const selected = selectedWorktree(store.getState())!.worktree;
		expect(store.getState().terminals.filter(session => session.worktree === selected.id).map(session => session.kind)).toEqual(["terminal"]);
		expect(store.getState().toasts.map(toast => toast.text)).toEqual([HANDOFF_NO_AGENT["not-known"]]);
	});

	test("with setup left to the app, opens the Setup session first, then the agent, whose pane shows", async () => {
		const { engine, store } = await started();
		const asked: OpenTerminalRequest[] = [];
		const { openTerminal } = engine;
		engine.openTerminal = request => {
			asked.push(request);
			return openTerminal(request);
		};
		const handoff = engine.typeTimberNew(TIMBER, "feat/setup", true, { setup: { workflow: null } })!;
		await settle();
		const selected = selectedWorktree(store.getState())!.worktree;
		expect(selected.path).toBe(handoff.worktree);
		expect(store.getState().tab).toBe("workspace");
		expect(asked.map(request => [request.worktree, request.timberWorktreeSetup, request.agent])).toEqual([[handoff.worktree, {}, undefined], [handoff.worktree, undefined, "Claude Code"]]);
		const opened = store.getState().terminals.filter(session => session.worktree === selected.id);
		expect(opened.map(session => [kindOf(session), session.name])).toEqual([["ended setup", "Setup"], ["agent", "Claude Code"]]);
		expect(store.getState().shownSessions[selected.id]).toBe(opened[1]!.id);
		expect(takeTerminalFocus(selected.id)).toBe(true);
		expect(store.getState().toasts).toEqual([]);
	});

	test("with setup left to the app and a workflow, the Setup session runs that workflow's setup, then a shell when Timber's agent is off", async () => {
		const { engine, store } = await started();
		const asked: OpenTerminalRequest[] = [];
		const { openTerminal } = engine;
		engine.openTerminal = request => {
			asked.push(request);
			return openTerminal(request);
		};
		const handoff = engine.typeTimberNew(TIMBER, "feat/setup-shell", false, { setup: { workflow: "review" } })!;
		await settle();
		const selected = selectedWorktree(store.getState())!.worktree;
		expect(asked.map(request => [request.worktree, request.timberWorktreeSetup, request.agent])).toEqual([[handoff.worktree, { workflow: "review" }, undefined], [handoff.worktree, undefined, undefined]]);
		const opened = store.getState().terminals.filter(session => session.worktree === selected.id);
		expect(opened.map(session => [kindOf(session), session.name])).toEqual([["ended setup", "Setup"], ["terminal", opened[1]!.name]]);
		expect(store.getState().shownSessions[selected.id]).toBe(opened[1]!.id);
		expect(store.getState().toasts).toEqual([]);
	});

	test("with setup left to the app and no saved agent, opens Setup, then a shell, and says where to add one", async () => {
		const { engine, store } = await started();
		await store.savePreferences({ agents: [] });
		engine.typeTimberNew(TIMBER, "feat/setup-no-agent", true, { setup: { workflow: null } });
		await settle();
		const selected = selectedWorktree(store.getState())!.worktree;
		expect(store.getState().terminals.filter(session => session.worktree === selected.id).map(kindOf)).toEqual(["ended setup", "terminal"]);
		expect(store.getState().toasts.map(toast => toast.text)).toEqual([HANDOFF_NO_AGENT["none-saved"]]);
	});

	for (const agent of [true, false]) {
		test(`setup that cannot start shows in the pane as the dialog's does, and the ${agent ? "agent" : "shell"} still opens`, async () => {
			const { engine, store } = await started();
			const { openTerminal } = engine;
			engine.openTerminal = async request => request.timberWorktreeSetup ? { outcome: "failed", message: "Setup could not start." } : openTerminal(request);
			engine.typeTimberNew(TIMBER, `feat/setup-fails-${agent}`, agent, { setup: { workflow: null } });
			await settle();
			const selected = selectedWorktree(store.getState())!.worktree;
			expect(store.getState().terminals.filter(session => session.worktree === selected.id).map(session => session.kind)).toEqual([agent ? "agent" : "terminal"]);
			expect(store.getState().terminalProblem).toMatchObject({ worktree: selected.id, agent: "Setup", message: "Setup could not start." });
		});
	}

	test("in a repository that is not in the list, opens nothing, keeps the selection, and says how to start the agent", async () => {
		const { engine, store, typedIn } = await started();
		store.select(typedIn.id);
		const before = store.getState().terminals.length;
		engine.typeTimberNew("/elsewhere/repo", "feat/outside", true);
		await settle();
		expect(store.getState().terminals).toHaveLength(before);
		expect(selectedWorktree(store.getState())!.worktree.id).toBe(typedIn.id);
		expect(store.getState().toasts.map(toast => toast.text)).toEqual([
			"timber new made /elsewhere/repo-worktrees/feat/outside, but it is not in the list, so no session opened. Add its repository, then start the agent with: timber open --agent --no-editor -- '/elsewhere/repo-worktrees/feat/outside'",
		]);
	});

	test("with setup left to the app in a repository that is not in the list, opens nothing and says how to run setup and the agent", async () => {
		const { engine, store } = await started();
		const before = store.getState().terminals.length;
		engine.typeTimberNew("/elsewhere/repo", "feat/outside-setup", true, { setup: { workflow: "review" } });
		await settle();
		expect(store.getState().terminals).toHaveLength(before);
		expect(store.getState().toasts.map(toast => toast.text)).toEqual([
			"timber new made /elsewhere/repo-worktrees/feat/outside-setup, but it is not in the list, so no session opened. Setup has not run. Add its repository, then run setup and start the agent with: timber open --setup --workflow review --agent --no-editor -- '/elsewhere/repo-worktrees/feat/outside-setup'",
		]);
	});
});

describe("timber new --workflow typed in an app terminal (issue 1106)", () => {
	/** The store with every request to open a session kept, and every read of Timber's workflows counted. */
	async function watched() {
		const opened = await started();
		const { engine } = opened;
		const asked: OpenTerminalRequest[] = [];
		const { openTerminal, listWorkflows } = engine;
		engine.openTerminal = request => {
			asked.push(request);
			return openTerminal(request);
		};
		let reads = 0;
		engine.listWorkflows = repository => {
			reads += 1;
			return listWorkflows(repository);
		};
		return { ...opened, asked, reads: () => reads };
	}
	const sessionsIn = (store: Awaited<ReturnType<typeof started>>["store"]) => {
		const selected = selectedWorktree(store.getState())!.worktree;
		return store.getState().terminals.filter(session => session.worktree === selected.id);
	};

	test("a workflow that sets its own agent starts that agent, with the default agent as its fallback", async () => {
		const { engine, store, asked } = await watched();
		const handoff = engine.typeTimberNew(TIMBER, "feat/review", true, { workflow: "review" })!;
		await settle();
		expect(selectedWorktree(store.getState())!.worktree.path).toBe(handoff.worktree);
		expect(asked.at(-1)).toMatchObject({ worktree: handoff.worktree, workflowAgent: { workflow: "review", agent: "Claude Code" } });
		expect(asked.at(-1)!.agent).toBeUndefined();
		expect(sessionsIn(store).map(session => [session.kind, session.name])).toEqual([["agent", "review"]]);
		expect(store.getState().toasts).toEqual([]);
	});

	for (const [workflow, kind] of [["explore", "sets no agent"], ["triage", "turns its agent off, and Timber's --agent overrode that"], ["nonesuch", "is not listed"]] as const) {
		test(`a workflow that ${kind} starts the default agent, as without one`, async () => {
			const { engine, store, asked } = await watched();
			const handoff = engine.typeTimberNew(TIMBER, `feat/${workflow}`, true, { workflow })!;
			await settle();
			expect(asked.at(-1)).toMatchObject({ worktree: handoff.worktree, agent: "Claude Code" });
			expect(asked.at(-1)!.workflowAgent).toBeUndefined();
			expect(sessionsIn(store).map(session => [session.kind, session.name])).toEqual([["agent", "Claude Code"]]);
			expect(store.getState().toasts).toEqual([]);
		});
	}

	test("Timber's workflows that cannot be read leave the default agent, or today's shell and toast with none", async () => {
		const { engine, store } = await watched();
		engine.setWorkflows(TIMBER, { ok: false, message: "Invalid TOML in /work/timber/.timber.toml" });
		engine.typeTimberNew(TIMBER, "feat/unread", true, { workflow: "review" });
		await settle();
		expect(sessionsIn(store).map(session => [session.kind, session.name])).toEqual([["agent", "Claude Code"]]);
		await store.savePreferences({ agents: [] });
		engine.typeTimberNew(TIMBER, "feat/unread-none", true, { workflow: "review" });
		await settle();
		expect(sessionsIn(store).map(session => session.kind)).toEqual(["terminal"]);
		expect(store.getState().toasts.map(toast => toast.text)).toEqual([HANDOFF_NO_AGENT["none-saved"]]);
	});

	test("with no saved agent, a workflow that sets its own agent still starts it, and one that sets none opens today's shell and toast", async () => {
		const { engine, store, asked } = await watched();
		await store.savePreferences({ agents: [] });
		engine.typeTimberNew(TIMBER, "feat/review-alone", true, { workflow: "review" });
		await settle();
		expect(asked.at(-1)!.workflowAgent).toEqual({ workflow: "review" });
		expect(sessionsIn(store).map(session => [session.kind, session.name])).toEqual([["agent", "review"]]);
		expect(store.getState().toasts).toEqual([]);
		engine.typeTimberNew(TIMBER, "feat/explore-alone", true, { workflow: "explore" });
		await settle();
		expect(sessionsIn(store).map(session => session.kind)).toEqual(["terminal"]);
		expect(store.getState().toasts.map(toast => toast.text)).toEqual([HANDOFF_NO_AGENT["none-saved"]]);
	});

	test("with setup left to the app, the Setup session runs the workflow's setup first, then the workflow's agent", async () => {
		const { engine, store, asked } = await watched();
		const handoff = engine.typeTimberNew(TIMBER, "feat/review-setup", true, { workflow: "review", setup: { workflow: "review" } })!;
		await settle();
		const here = asked.filter(request => request.worktree === handoff.worktree);
		expect<unknown>(here.map(request => [request.timberWorktreeSetup, request.workflowAgent])).toEqual([[{ workflow: "review" }, undefined], [undefined, { workflow: "review", agent: "Claude Code" }]]);
		const opened = sessionsIn(store);
		expect(opened.map(session => [kindOf(session), session.name])).toEqual([["ended setup", "Setup"], ["agent", "review"]]);
		expect(store.getState().shownSessions[selectedWorktree(store.getState())!.worktree.id]).toBe(opened[1]!.id);
	});

	test("Timber's workflows are read only when the record names one and Timber wanted its agent", async () => {
		const { engine, reads } = await watched();
		const before = reads();
		engine.typeTimberNew(TIMBER, "feat/plain", true);
		engine.typeTimberNew(TIMBER, "feat/no-agent-review", false, { workflow: "review" });
		await settle();
		expect(reads()).toBe(before);
	});

	test("in a repository that is not in the list, the command it gives starts the workflow's agent and runs no setup again", async () => {
		const { engine, store } = await started();
		engine.typeTimberNew("/elsewhere/repo", "feat/outside-review", true, { workflow: "review" });
		await settle();
		expect(store.getState().toasts.map(toast => toast.text)).toEqual([
			"timber new made /elsewhere/repo-worktrees/feat/outside-review, but it is not in the list, so no session opened. Add its repository, then start the agent with: timber open --workflow review --agent --no-editor -- '/elsewhere/repo-worktrees/feat/outside-review'",
		]);
	});
});

describe("timber new from a session an agent runs in (issue 1475)", () => {
	const made = (branch: string, agent?: string) => `An agent made ${branch} with timber new. It is in the sidebar.${agent === undefined ? "" : ` ${agent} starts in the new worktree in the background.`}`;
	const toasts = (store: Awaited<ReturnType<typeof started>>["store"]) => store.getState().toasts.map(toast => toast.text);

	/** `started`, with the worktree it is typed in selected, on another tab. `how` is where the agent runs: in a session of its own, or typed into the terminal. */
	async function watching(how: "agent session" | "typed into a terminal" | "plain shell") {
		const opened = await started();
		const { engine, store, typedIn, typing } = opened;
		store.select(typedIn.id);
		let from = typing;
		if (how === "agent session") {
			await store.openTerminal({ repository: TIMBER, worktree: typedIn.path, cols: 80, rows: 24, agent: "Claude Code" });
			await settle();
			from = store.getState().terminals.find(session => session.kind === "agent")!;
		}
		if (how === "typed into a terminal") {
			await engine.writeTerminal(typing.id, "claude\r");
			await settle();
			expect(store.getState().terminals[0]!.typed?.program).toBe("claude");
		}
		takeTerminalFocus(typedIn.id);
		store.showTab("pull-request");
		const shown = store.getState().shownSessions[typedIn.id];
		/** Nothing the person looks at moved, and the new worktree's sessions are there, without the keyboard. */
		const stayed = (path: string) => {
			const state = store.getState();
			const added = state.repositories.find(repository => repository.path === TIMBER)!.worktrees.find(worktree => worktree.path === path)!;
			expect(selectedWorktree(state)!.worktree.id).toBe(typedIn.id);
			expect(state.tab).toBe("pull-request");
			expect(state.shownSessions[typedIn.id]).toBe(shown);
			expect(takeTerminalFocus(added.id)).toBe(false);
			return state.terminals.filter(session => session.worktree === added.id);
		};
		return { ...opened, from, stayed };
	}

	for (const how of ["agent session", "typed into a terminal"] as const) {
		test(`from an agent's ${how}, stays put, starts the agent in the background, and names the worktree`, async () => {
			const { engine, store, from, stayed } = await watching(how);
			const handoff = engine.typeTimberNew(TIMBER, "feat/behind", true, { session: from.id })!;
			await settle();
			expect(stayed(handoff.worktree).map(session => [session.kind, session.name])).toEqual([["agent", "Claude Code"]]);
			expect(toasts(store)).toEqual([made("feat/behind", "Claude Code")]);
		});
	}

	test("with Timber's agent off, starts a shell in the background", async () => {
		const { engine, store, from, stayed } = await watching("agent session");
		const handoff = engine.typeTimberNew(TIMBER, "feat/behind-shell", false, { session: from.id })!;
		await settle();
		expect(stayed(handoff.worktree).map(session => session.kind)).toEqual(["terminal"]);
		expect(toasts(store)).toEqual([made("feat/behind-shell")]);
	});

	test("with setup left to the app, runs setup and the agent in the background", async () => {
		const { engine, store, from, stayed } = await watching("agent session");
		const handoff = engine.typeTimberNew(TIMBER, "feat/behind-setup", true, { session: from.id, setup: { workflow: null } })!;
		await settle();
		expect(stayed(handoff.worktree).map(session => [kindOf(session), session.name])).toEqual([["ended setup", "Setup"], ["agent", "Claude Code"]]);
		expect(toasts(store)).toEqual([made("feat/behind-setup", "Claude Code")]);
	});

	test("with no saved agent, starts a shell in the background and says why", async () => {
		const { engine, store, from, stayed } = await watching("typed into a terminal");
		await store.savePreferences({ agents: [] });
		const handoff = engine.typeTimberNew(TIMBER, "feat/behind-none", true, { session: from.id })!;
		await settle();
		expect(stayed(handoff.worktree).map(session => session.kind)).toEqual(["terminal"]);
		expect(toasts(store)).toEqual([made("feat/behind-none"), HANDOFF_NO_AGENT["none-saved"]]);
	});

	for (const [agent, name] of [[true, "Claude Code"], [false, "The terminal"]] as const) {
		test(`says when ${agent ? "the agent" : "the shell"} did not start`, async () => {
			const { engine, store, from, stayed } = await watching("agent session");
			engine.openTerminal = async () => ({ outcome: "failed", message: "It could not start." });
			const handoff = engine.typeTimberNew(TIMBER, "feat/behind-fails", agent, { session: from.id })!;
			await settle();
			expect(stayed(handoff.worktree)).toEqual([]);
			expect(toasts(store)).toEqual([made("feat/behind-fails", agent ? name : undefined), `${name} did not start in feat/behind-fails. Open the worktree to see why.`]);
		});
	}

	const shown = async (from: "plain shell" | "typed agent that quit" | "session the window does not know") => {
		const { engine, store, typing } = await watching(from === "typed agent that quit" ? "typed into a terminal" : "plain shell");
		if (from === "typed agent that quit") {
			await engine.writeTerminal(typing.id, "exit\r");
			await settle();
			expect(store.getState().terminals[0]!.typed).toBeUndefined();
		}
		const handoff = engine.typeTimberNew(TIMBER, "feat/shown", true, { session: from === "session the window does not know" ? "gone" : typing.id })!;
		await settle();
		expect(selectedWorktree(store.getState())!.worktree.path).toBe(handoff.worktree);
		expect(store.getState().tab).toBe("workspace");
		expect(takeTerminalFocus(selectedWorktree(store.getState())!.worktree.id)).toBe(true);
		expect(toasts(store)).toEqual([]);
	};
	for (const from of ["plain shell", "typed agent that quit", "session the window does not know"] as const) {
		test(`from a ${from}, shows the new worktree`, () => shown(from));
	}
});
