import { describe, expect, test } from "bun:test";
import type { AgentSetting } from "../src/shared/agent";
import { agentById } from "../src/shared/agent-registry";
import type { ArenaLaunch } from "../src/shared/arenas";
import type { TimberStatus } from "../src/shared/model";
import type { ChopInput } from "../src/shared/open-request";
import { type StartFacts, type StartWants, readSessionStart, resolveSessionStart } from "../src/shared/session-start-rules";
import type { OpenTerminalRequest, OpenTerminalResult } from "../src/shared/terminal";
import type { WorkflowList } from "../src/shared/workflows";

const base: OpenTerminalRequest = { repository: "/work/timber", worktree: "/work/timber-worktrees/a", cols: 80, rows: 24 };
const asked = (extra: Partial<OpenTerminalRequest> = {}): OpenTerminalRequest => ({ ...base, ...extra });
const claude: AgentSetting = { name: "Claude", command: "claude" };
const mux = { name: "tmux", command: "tmux new-session -A -s {session}" };
const command: ChopInput = { kind: "command", name: "Build", text: "bun run build" };
const attempt = { arenaAttempt: { arena: "speed", attempt: "a1" } };
const ready: TimberStatus = { state: "ready", source: "path", path: "/bin/timber", version: "1" } as TimberStatus;
const none: TimberStatus = { state: "not-found", source: "path", path: null };

const value = <Value>(found: Value) => ({ ok: true as const, value: found });
const failure = (message: string) => ({ ok: false as const, message });
const agents = value([claude]);
const message = (answer: { ok: true } | { ok: false; result: OpenTerminalResult }) => (answer.ok || !("message" in answer.result) ? null : answer.result.message);

/** The first step, which must have refused: its words. */
const refusal = (request: OpenTerminalRequest, chop?: ChopInput, editor?: unknown) => message(readSessionStart(request, chop, editor));

function read(request: OpenTerminalRequest, chop?: ChopInput, editor?: unknown) {
	const answer = readSessionStart(request, chop, editor);
	if (!answer.ok) throw new Error(`Refused: ${JSON.stringify(answer.result)}`);
	return answer.read;
}
const wants = (request: OpenTerminalRequest, chop?: ChopInput, editor?: unknown): StartWants => read(request, chop, editor).wants;
const resolve = (request: OpenTerminalRequest, facts: StartFacts, chop?: ChopInput, editor?: unknown) => resolveSessionStart(read(request, chop, editor), facts);
function plan(request: OpenTerminalRequest, facts: StartFacts, chop?: ChopInput, editor?: unknown) {
	const answer = resolve(request, facts, chop, editor);
	if (!answer.ok) throw new Error(`Refused: ${JSON.stringify(answer.result)}`);
	return answer.plan;
}
const words = (request: OpenTerminalRequest, facts: StartFacts) => message(resolve(request, facts));

describe("readSessionStart says the one thing to look up", () => {
	test("for each kind of request", () => {
		expect(wants(base)).toEqual({ kind: "none" });
		expect(wants(base, command)).toEqual({ kind: "none" });
		expect(wants(base, undefined, {})).toEqual({ kind: "none" });
		expect(wants(asked(attempt))).toEqual({ kind: "attempt", arena: "speed", attempt: "a1" });
		expect(wants(asked({ agent: "Claude" }))).toEqual({ kind: "agent", name: "Claude" });
		expect(wants(asked({ multiplexer: "tmux" }))).toEqual({ kind: "multiplexer", name: "tmux" });
		expect(wants(asked({ signIn: { agent: "Claude", shown: "claude login" } }))).toEqual({ kind: "sign-in", agent: "Claude", shown: "claude login" });
		expect(wants(asked({ timberWorktreeSetup: {} }))).toEqual({ kind: "setup", setup: {} });
		expect(wants(asked({ timberRebaseResolve: { note: "keep mine" } }))).toEqual({ kind: "resolve", note: "keep mine" });
		expect(wants(asked({ workflowAgent: { workflow: "review" } }))).toEqual({ kind: "workflow", workflowAgent: { workflow: "review" } });
	});

	test("a review becomes the prompt chop to start with", () => {
		expect(read(asked({ agent: "Claude", review: "look" })).chop).toEqual({ kind: "prompt", text: "look", review: true });
	});

	test("a multiplexer never starts with anything else, whatever Settings holds", () => {
		const together = "A multiplexer cannot start together with an agent, a workflow, an arena attempt, an editor, or a chop. Nothing was started.";
		const request = asked({ multiplexer: "tmux" });
		expect(refusal(request, command)).toBe(together);
		expect(refusal(request, undefined, {})).toBe(together);
		expect(refusal(asked({ multiplexer: "tmux", ...attempt }))).toBe(together);
		expect(refusal(asked({ multiplexer: "tmux", workflowAgent: { workflow: "review" } }))).toBe(together);
		expect(refusal(asked({ multiplexer: "tmux", agent: "Claude" }))).toBe("The request names no multiplexer, or an agent as well. Nothing was started.");
		expect(refusal(asked({ multiplexer: 3 as never }))).toBe("The request names no multiplexer, or an agent as well. Nothing was started.");
		expect(refusal(asked({ multiplexer: "tmux", timberWorktreeSetup: {} }))).toBe("A multiplexer cannot start together with a Timber command. Nothing was started.");
		expect(refusal(asked({ multiplexer: "tmux", timberRebaseResolve: {} }))).toBe("A multiplexer cannot start together with a Timber command. Nothing was started.");
	});

	test("a request that cannot be read", () => {
		expect(refusal(asked({ ...attempt, agent: "Claude" }))).toBe("The request for an arena attempt cannot be read. Nothing was started.");
		expect(refusal(asked({ arenaAttempt: { arena: "../x", attempt: "a1" } }))).toBe("The request for an arena attempt cannot be read. Nothing was started.");
		expect(refusal(asked({ agent: 3 as never }))).toBe("The request names no agent. Nothing was started.");
		expect(refusal(asked({ timberWorktreeSetup: {}, agent: "Claude" }))).toBe("The request for Timber setup cannot be read. Nothing was started.");
		expect(refusal(asked({ timberWorktreeSetup: { workflow: "../x" } }))).toBe("The request for Timber setup cannot be read. Nothing was started.");
		expect(refusal(asked({ timberRebaseResolve: {}, agent: "Claude" }))).toBe("The request to resolve the rebase with Timber cannot be read. Nothing was started.");
	});
});

describe("resolveSessionStart", () => {
	test("a plain shell, which alone may go back to a typed agent", () => {
		expect(plan(base, { kind: "none" })).toEqual({ chop: undefined, attempt: null, agent: null, multiplexer: null, signIn: null, run: null, workflow: null, typedAgentMayReturn: true, notStarted: "No terminal was started." });
		expect(plan(asked({ resume: "x" }), { kind: "none" }).typedAgentMayReturn).toBe(false);
		expect(resolve(base, { kind: "none" }, command)).toMatchObject({ plan: { typedAgentMayReturn: false, notStarted: "Build was not started." } });
		expect(resolve(base, { kind: "none" }, undefined, {})).toMatchObject({ plan: { typedAgentMayReturn: false, notStarted: "The editor was not started." } });
	});

	test("an arena attempt runs what Timber says, in the folder asked for only", () => {
		const launch: ArenaLaunch = { outcome: "ready", argv: ["codex", "go"], cwd: base.worktree, environment: {}, unset: [] };
		const request = asked(attempt);
		expect(plan(request, { kind: "attempt", launch: value(launch) })).toMatchObject({ attempt: { label: "a1", launch }, notStarted: "a1 was not started.", typedAgentMayReturn: false });
		expect(words(request, { kind: "attempt", launch: failure("boom") })).toBe("Could not ask Timber how to start a1: boom. Nothing was started.");
		expect(words(request, { kind: "attempt", launch: value<ArenaLaunch>({ outcome: "failed", message: "no arena" }) })).toBe("no arena");
		expect(resolve(request, { kind: "attempt", launch: value<ArenaLaunch>({ outcome: "no-agent" }) })).toMatchObject({ ok: false, result: { outcome: "not-configured" } });
		expect(words(request, { kind: "attempt", launch: value<ArenaLaunch>({ ...launch, cwd: "/elsewhere" }) })).toBe(`Timber gives /elsewhere as the folder of a1, not ${base.worktree}. Nothing was started.`);
	});

	test("the agent and the multiplexer the request names, from Settings", () => {
		expect(plan(asked({ agent: "Claude" }), { kind: "agent", agents })).toMatchObject({ agent: claude, notStarted: "Claude was not started." });
		expect(words(asked({ agent: "Grok" }), { kind: "agent", agents })).toBe(`No agent called "Grok" is set in Settings, Agents. Nothing was started.`);
		expect(words(asked({ agent: "Claude" }), { kind: "agent", agents: failure("boom") })).toBe("Could not read the agents in Settings: boom. Nothing was started.");
		const multiplexers = value([mux]);
		expect(plan(asked({ multiplexer: "tmux" }), { kind: "multiplexer", multiplexers })).toMatchObject({ multiplexer: mux, notStarted: "tmux was not started." });
		expect(words(asked({ multiplexer: "Zellij" }), { kind: "multiplexer", multiplexers })).toBe(`No multiplexer called "Zellij" is set in Settings, Multiplexers. Nothing was started.`);
		expect(words(asked({ multiplexer: "tmux" }), { kind: "multiplexer", multiplexers: failure("boom") })).toBe("Could not read the multiplexers in Settings: boom. Nothing was started.");
	});

	test("Sign in starts the saved row's login, named after it", () => {
		const row = () => ({ executable: "/bin/claude", agent: agentById("claude"), own: true });
		const login = agentById("claude").signIn.login!;
		const shown = ["/bin/claude", ...login.arguments].join(" ");
		const request = asked({ signIn: { agent: "Claude", shown } });
		expect(plan(request, { kind: "sign-in", agents, row })).toMatchObject({ signIn: { name: "Sign in to Claude", agent: claude, executable: "/bin/claude", arguments: [...login.arguments] }, agent: null, notStarted: "Sign in to Claude was not started." });
		expect(resolve(request, { kind: "sign-in", agents, row: () => null })).toMatchObject({ ok: false, result: { outcome: "not-configured" } });
		expect(words(request, { kind: "sign-in", agents: value([]), row })).toStartWith(`No agent called "Claude"`);
	});

	test("setup and a paused rebase run the Timber found now", () => {
		const setup = plan(asked({ timberWorktreeSetup: {} }), { kind: "setup", timber: value(ready) });
		expect(setup).toMatchObject({ run: { timber: "/bin/timber", what: "Setup" }, notStarted: "Setup was not started." });
		expect(words(asked({ timberWorktreeSetup: {} }), { kind: "setup", timber: value(none) })).toStartWith("No usable Timber was found");
		expect(words(asked({ timberWorktreeSetup: {} }), { kind: "setup", timber: failure("boom") })).toBe("Could not find Timber: boom. Nothing was started.");
		const request = asked({ timberRebaseResolve: { note: "keep $(x)" } });
		expect(plan(request, { kind: "resolve", timber: value(ready), paused: true })).toMatchObject({
			run: { timber: "/bin/timber", arguments: ["rebase", "--resolve", "--resolve-note=keep $(x)", "--", base.worktree], name: "Resolve", what: "Resolve" }, notStarted: "Resolve was not started.",
		});
		expect(words(request, { kind: "resolve", timber: value(ready), paused: false })).toStartWith("No rebase is paused in");
		expect(words(request, { kind: "resolve", timber: failure("boom"), paused: true })).toStartWith("Could not find Timber");
		expect(words(request, { kind: "resolve", timber: value(none), paused: true })).toStartWith("No usable Timber was found");
	});

	const listing = (agent: unknown) => ({ ok: true, workflows: [{ name: "review", description: null, agent }] }) as WorkflowList;
	const picked = (agent?: string, extra: { override?: true } = {}) => asked({ workflowAgent: { workflow: "review", ...(agent === undefined ? {} : { agent }), ...extra } });
	const workflow = (list: WorkflowList | null, saved: StartFacts & { kind: "workflow" } extends { agents: infer Agents } ? Agents : never = agents): StartFacts => ({ kind: "workflow", list, agents: saved });

	test("a workflow's own command goes before the picked agent, and Settings need not be read for it", () => {
		const set = listing({ kind: "command", command: "codex", args: ["-q"] });
		const answer = { agent: null, workflow: { command: "codex", args: ["-q"] }, notStarted: "The agent of the review workflow was not started." };
		expect(plan(picked("Claude"), workflow(set))).toMatchObject(answer);
		expect(plan(picked("Claude"), workflow(set, failure("boom")))).toMatchObject(answer);
	});

	test("the pick starts when the workflow sets no agent, and an override reads no workflow (issue 769)", () => {
		expect(plan(picked("Claude"), workflow(listing({ kind: "not-set" })))).toMatchObject({ agent: claude, workflow: null, notStarted: "Claude was not started." });
		expect(words(picked("Claude"), workflow(listing({ kind: "not-set" }), failure("boom")))).toStartWith("Could not read the agents in Settings");
		expect(plan(picked("Claude", { override: true }), workflow(null))).toMatchObject({ agent: claude, workflow: null });
		expect(words(picked("Grok", { override: true }), workflow(listing({ kind: "command", command: "codex", args: [] })))).toStartWith(`No agent called "Grok"`);
	});

	test("a workflow that starts nothing", () => {
		expect(words(picked(), workflow(listing({ kind: "none" })))).toBe("The review workflow now starts no agent (agent = false). Nothing was started.");
		expect(words(picked(), workflow({ ok: false, message: "boom." }))).toBe("Could not read the agent of the review workflow: boom. Nothing was started.");
		expect(words(picked(), workflow({ ok: true, workflows: [] }))).toBe(`Timber lists no workflow called "review" for /work/timber now. Nothing was started.`);
		expect(words(picked(), workflow(listing({ kind: "not-set" })))).toStartWith("The review workflow no longer sets an agent.");
	});

	test("facts of another kind start nothing, never a shell in place of what was asked for", () => {
		expect(() => resolve(asked({ agent: "Claude" }), { kind: "none" })).toThrow("Facts of kind none given for a start of kind agent.");
	});
});
