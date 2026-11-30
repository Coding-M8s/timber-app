import { describe, expect, test } from "bun:test";
import {
	type MockLaunch, type MockSessionParts, actedOf, agentOf, agentStartOf, attemptOf, checkOpenRequest, chopRequestProblem, commandOf, greetingOf, launchOf, launchWhat,
	launchedShell, notStartedWords, restoredNamesOf, resumeNoteOf, reviewChopOf, sessionBaseNameOf, sessionKindOf, sessionOf, setupOf, workflowLaunchOf, workflowRequestReadable,
} from "../src/mainview/engine/mock-terminals";
import { sampleRepositories } from "../src/mainview/engine/mock";
import type { AgentSetting } from "../src/shared/agent";
import type { ArenaLaunch } from "../src/shared/arenas";
import type { OpenTerminalRequest, OpenTerminalResult } from "../src/shared/terminal";
import type { WorkflowList } from "../src/shared/workflows";

const worktree = sampleRepositories[0]!.worktrees[1]!;
const base: OpenTerminalRequest = { repository: "/work/timber", worktree: worktree.path, cols: 80, rows: 24 };
const asked = (extra: Partial<OpenTerminalRequest> = {}): OpenTerminalRequest => ({ ...base, ...extra });
const claude: AgentSetting = { name: "Claude", command: "claude" };
const agents = () => [claude];
const editor = { name: "nvim", executable: "nvim", arguments: ["."] };
const command = { kind: "command" as const, name: "Build", text: "bun run build" };
const promptChop = { kind: "prompt" as const, text: "hi" };
const CONVERSATION = "0b7a1c2e-3d4f-4a5b-8c6d-7e8f9a0b1c2d";
const launch = (extra: Partial<MockLaunch> = {}): MockLaunch => ({ name: "Claude", executable: "claude", arguments: [], command: "The command of Claude", section: "Settings, Agents", ...extra });
const parts = (extra: Partial<MockSessionParts> = {}): MockSessionParts => ({
	chop: undefined, editor: undefined, launch: null, attempt: null, agent: null, setup: null, savedName: null, shell: "/bin/mock-shell", args: [], ...extra,
});
const failedWith = (answer: { ok: true } | { ok: false; result: OpenTerminalResult }) => (answer.ok || !("message" in answer.result) ? null : answer.result.message);

describe("chopRequestProblem", () => {
	test("an editor starts with nothing else in the request", () => {
		expect(chopRequestProblem(base, undefined, editor)).toBeNull();
		for (const extra of [{ agent: "Claude" }, { review: "r" }, { resume: CONVERSATION }, { name: "n" }, { timberWorktreeSetup: {} }] as Partial<OpenTerminalRequest>[]) {
			expect(chopRequestProblem(asked(extra), undefined, editor)).toStartWith("The editor starts on its own");
		}
		expect(chopRequestProblem(base, command, editor)).toStartWith("The editor starts on its own");
	});

	test("a prompt goes to an agent from Settings only", () => {
		expect(chopRequestProblem(base, promptChop, undefined)).toStartWith("A prompt goes");
		expect(chopRequestProblem(asked({ agent: "Claude", arenaAttempt: { arena: "a", attempt: "a1" } }), promptChop, undefined)).toStartWith("A prompt goes");
		expect(chopRequestProblem(asked({ agent: "Claude" }), promptChop, undefined)).toBeNull();
	});

	test("a command chop runs in a shell", () => {
		expect(chopRequestProblem(asked({ agent: "Claude" }), command, undefined)).toStartWith("A chop runs in a shell");
		expect(chopRequestProblem(asked({ workflowAgent: { workflow: "w" } }), command, undefined)).toStartWith("A chop runs in a shell");
		expect(chopRequestProblem(base, command, undefined)).toBeNull();
	});
});

describe("reviewChopOf", () => {
	test("no review keeps the chop", () => {
		expect(reviewChopOf(base, command)).toEqual({ ok: true, chop: command });
	});

	test("a review becomes a prompt with no Enter for a fresh agent", () => {
		expect(reviewChopOf(asked({ agent: "Claude", review: "look" }), undefined)).toEqual({ ok: true, chop: { kind: "prompt", text: "look", review: true } });
	});

	test("a review for anything else is refused", () => {
		const refused = "A review goes to a new agent from Settings only. Nothing was started.";
		for (const extra of [{ resume: CONVERSATION }, { workflowAgent: { workflow: "w" } }, { restore: { worktree: "w", index: 0 } }] as Partial<OpenTerminalRequest>[]) {
			expect(failedWith(reviewChopOf(asked({ agent: "Claude", review: "look", ...extra }), undefined))).toBe(refused);
		}
		expect(failedWith(reviewChopOf(asked({ review: "look" }), undefined))).toBe("A review goes to a new agent from Settings only. Nothing was started.");
		expect(failedWith(reviewChopOf(asked({ agent: "Claude", review: "look" }), command))).toBe("A review goes to a new agent from Settings only. Nothing was started.");
	});

	test("a review that cannot be pasted is refused", () => {
		expect(failedWith(reviewChopOf(asked({ agent: "Claude", review: "a\x1b[201~b" }), undefined))).toStartWith("The review cannot be pasted:");
	});
});

describe("workflowRequestReadable", () => {
	test("only names are read", () => {
		expect(workflowRequestReadable(base)).toBe(true);
		expect(workflowRequestReadable(asked({ workflowAgent: { workflow: "review" } }))).toBe(true);
		expect(workflowRequestReadable(asked({ workflowAgent: { workflow: "review", agent: "Claude" } }))).toBe(true);
		expect(workflowRequestReadable(asked({ workflowAgent: null as never }))).toBe(false);
		expect(workflowRequestReadable(asked({ workflowAgent: { workflow: "review", agent: 3 as never } }))).toBe(false);
		expect(workflowRequestReadable(asked({ workflowAgent: { workflow: "review" }, agent: "Claude" }))).toBe(false);
		expect(workflowRequestReadable(asked({ workflowAgent: { workflow: "review" }, timberWorktreeSetup: {} }))).toBe(false);
	});
});

describe("checkOpenRequest", () => {
	test("the checks go in order", () => {
		expect(failedWith(checkOpenRequest(asked({ agent: "Claude" }), undefined, editor))).toStartWith("The editor starts on its own");
		expect(failedWith(checkOpenRequest(asked({ review: "r" }), undefined, undefined))).toStartWith("A review goes");
		expect(failedWith(checkOpenRequest(asked({ workflowAgent: { workflow: "w" }, agent: "Claude" }), undefined, undefined)))
			.toBe("The request for a workflow's agent cannot be read. Nothing was started.");
		expect(checkOpenRequest(asked({ agent: "Claude", review: "r" }), undefined, undefined)).toEqual({ ok: true, chop: { kind: "prompt", text: "r", review: true } });
	});
});

describe("attemptOf", () => {
	const ready: ArenaLaunch = { outcome: "ready", argv: ["codex", "go"], cwd: worktree.path, environment: {}, unset: [] };
	const arena = (answer: ArenaLaunch) => () => answer;
	const wanted = { arenaAttempt: { arena: "speed", attempt: "a1" } };

	test("no attempt asked for", () => {
		expect(attemptOf(base, arena(ready))).toEqual({ ok: true, attempt: null });
	});

	test("Timber says what the attempt runs", () => {
		expect(attemptOf(asked(wanted), arena(ready))).toEqual({ ok: true, attempt: { label: "a1", argv: ["codex", "go"] } });
	});

	test("a request with anything else, or bad names, cannot be read", () => {
		expect(failedWith(attemptOf(asked({ ...wanted, agent: "Claude" }), arena(ready)))).toBe("The request for an arena attempt cannot be read. Nothing was started.");
		expect(failedWith(attemptOf(asked({ arenaAttempt: { arena: "../x", attempt: "a1" } }), arena(ready)))).toBe("The request for an arena attempt cannot be read. Nothing was started.");
	});

	test("Timber's answers that start nothing", () => {
		expect(attemptOf(asked(wanted), arena({ outcome: "failed", message: "no arena" }))).toEqual({ ok: false, result: { outcome: "failed", message: "no arena" } });
		expect(attemptOf(asked(wanted), arena({ outcome: "no-agent" }))).toMatchObject({ ok: false, result: { outcome: "not-configured" } });
		expect(failedWith(attemptOf(asked(wanted), arena({ ...ready, cwd: "/elsewhere" })))).toBe(`Timber gives /elsewhere as the folder of a1, not ${worktree.path}. Nothing was started.`);
	});
});

describe("agentOf", () => {
	test("the agent the request names", () => {
		expect(agentOf(base, agents)).toEqual({ ok: true, agent: null });
		expect(agentOf(asked({ agent: "Claude" }), agents)).toEqual({ ok: true, agent: claude });
		expect(agentOf(asked({ agent: 3 as never }), agents)).toEqual({ ok: false, result: { outcome: "not-configured", message: "The request names no agent. Nothing was started." } });
		expect(failedWith(agentOf(asked({ agent: "Grok" }), agents))).toBe(`No agent called "Grok" is set in Settings, Agents. Nothing was started.`);
	});
});

describe("setupOf", () => {
	const ready = () => ({ state: "ready", source: "path", path: "/bin/timber", version: "1" }) as never;

	test("no setup asked for", () => {
		expect(setupOf(base, null, ready)).toEqual({ ok: true, setup: null });
	});

	test("the setup command from the Timber found now", () => {
		const setup = setupOf(asked({ timberWorktreeSetup: {} }), null, ready);
		expect(setup.ok && setup.setup?.[0]).toBe("/bin/timber");
	});

	test("a request that cannot be read, or no Timber", () => {
		expect(failedWith(setupOf(asked({ timberWorktreeSetup: {} }), claude, ready))).toBe("The request for Timber setup cannot be read. Nothing was started.");
		expect(failedWith(setupOf(asked({ timberWorktreeSetup: { workflow: "../x" } }), null, ready))).toBe("The request for Timber setup cannot be read. Nothing was started.");
		expect(failedWith(setupOf(asked({ timberWorktreeSetup: {} }), null, () => ({ state: "not-found", source: "path", path: null })))).toStartWith("No usable Timber was found");
	});
});

describe("workflowLaunchOf", () => {
	const listing = (list: WorkflowList) => async () => list;
	const of = (agent?: string) => ({ ...base, workflowAgent: { workflow: "review", ...(agent === undefined ? {} : { agent }) } });
	const workflow = (agent: unknown) => ({ ok: true, workflows: [{ name: "review", description: null, agent }] }) as WorkflowList;

	test("the agent command the workflow sets now", async () => {
		expect(await workflowLaunchOf(of("Claude"), agents, listing(workflow({ kind: "command", command: "codex", args: ["-q"] })))).toEqual({
			ok: true, agent: null,
			launch: { name: "review", executable: "codex", arguments: ["-q"], command: "The agent command of the review workflow", section: "Timber's settings" },
		});
	});

	test("a workflow that starts no agent", async () => {
		expect(failedWith(await workflowLaunchOf(of(), agents, listing(workflow({ kind: "none" }))))).toBe("The review workflow now starts no agent (agent = false). Nothing was started.");
	});

	test("the pick starts when the workflow sets no agent", async () => {
		expect(await workflowLaunchOf(of("Claude"), agents, listing(workflow({ kind: "not-set" })))).toEqual({ ok: true, launch: null, agent: claude });
		expect(failedWith(await workflowLaunchOf(of("Grok"), agents, listing(workflow({ kind: "not-set" }))))).toStartWith(`No agent called "Grok"`);
	});

	test("without a pick: the list cannot be read, the workflow is gone, or it sets no agent", async () => {
		expect(failedWith(await workflowLaunchOf(of(), agents, async () => { throw new Error("boom"); }))).toBe("Could not read the agent of the review workflow: boom. Nothing was started.");
		expect(failedWith(await workflowLaunchOf(of(), agents, async () => { throw "odd"; }))).toBe("Could not read the agent of the review workflow: odd. Nothing was started.");
		expect(failedWith(await workflowLaunchOf(of(), agents, listing({ ok: true, workflows: [] })))).toBe(`Timber lists no workflow called "review" for /work/timber now. Nothing was started.`);
		expect(failedWith(await workflowLaunchOf(of(), agents, listing(workflow({ kind: "not-set" }))))).toStartWith("The review workflow no longer sets an agent.");
	});
});

describe("notStartedWords", () => {
	test("names what did not start", () => {
		expect(notStartedWords(base, undefined, editor, null, null)).toBe("The editor was not started.");
		expect(notStartedWords(base, undefined, undefined, { label: "a1", argv: [] }, null)).toBe("a1 was not started.");
		expect(notStartedWords(base, undefined, undefined, null, claude)).toBe("Claude was not started.");
		expect(notStartedWords(asked({ workflowAgent: { workflow: "review" } }), undefined, undefined, null, null)).toBe("The agent of the review workflow was not started.");
		expect(notStartedWords(asked({ timberWorktreeSetup: {} }), undefined, undefined, null, null)).toBe("Setup was not started.");
		expect(notStartedWords(base, command, undefined, null, null)).toBe("Build was not started.");
		expect(notStartedWords(base, undefined, undefined, null, null)).toBe("No terminal was started.");
	});
});

describe("restoredNamesOf", () => {
	const restore = { worktree: "w", index: 0 };

	test("an agent from Settings keeps its conversation, name, and place", () => {
		expect(restoredNamesOf(asked({ resume: CONVERSATION, name: " Mine ", restore }), undefined, claude, null, null)).toEqual({ resume: CONVERSATION, savedName: "Mine", restored: restore });
	});

	test("a conversation only for an agent from Settings, and only as a UUID", () => {
		expect(restoredNamesOf(asked({ resume: CONVERSATION }), undefined, null, null, null).resume).toBeNull();
		expect(restoredNamesOf(asked({ resume: "nope" }), undefined, claude, null, null).resume).toBeNull();
	});

	test("no name or place for setup, an attempt, a workflow's own agent; no name for a chop", () => {
		const request = asked({ name: "Mine", restore });
		expect(restoredNamesOf(request, undefined, null, ["/bin/timber"], null)).toEqual({ resume: null, savedName: null, restored: null });
		expect(restoredNamesOf(request, undefined, null, null, { label: "a1", argv: [] })).toEqual({ resume: null, savedName: null, restored: null });
		expect(restoredNamesOf(asked({ name: "Mine", restore, workflowAgent: { workflow: "w" } }), undefined, null, null, null)).toEqual({ resume: null, savedName: null, restored: null });
		expect(restoredNamesOf(request, command, null, null, null)).toEqual({ resume: null, savedName: null, restored: restore });
	});
});

describe("launchOf", () => {
	test("the agent from Settings, then the editor, then the workflow's", () => {
		expect(launchOf(editor, claude, launch({ name: "w" }))).toEqual({ ok: true, launch: launch() });
		expect(launchOf(editor, null, launch({ name: "w" }))).toEqual({ ok: true, launch: { name: "nvim", executable: "nvim", arguments: ["."], command: "The editor command", section: "Settings, Editor" } });
		expect(launchOf(undefined, null, launch({ name: "w" }))).toEqual({ ok: true, launch: launch({ name: "w" }) });
		expect(launchOf(undefined, null, null)).toEqual({ ok: true, launch: null });
	});

	test("an agent command that cannot be split", () => {
		expect(failedWith(launchOf(undefined, { name: "Bad", command: "" }, null))).toEndWith("Change it in Settings, Agents. Nothing was started.");
	});
});

describe("launchWhat and launchedShell", () => {
	test("names the launch", () => {
		expect(launchWhat(launch(), editor, null)).toBe("the editor");
		expect(launchWhat(launch(), undefined, claude)).toBe("Claude");
		expect(launchWhat(launch({ name: "review" }), undefined, null)).toBe("the agent of the review workflow");
	});

	test("a plain shell without a launch", () => {
		expect(launchedShell(null, undefined, null, [])).toEqual({ ok: true, shell: "/bin/mock-shell", args: [] });
	});

	test("found on the PATH, or a full path", () => {
		expect(launchedShell(launch({ arguments: ["-c"] }), undefined, claude, [])).toEqual({ ok: true, shell: "/usr/local/bin/claude", args: ["-c"] });
		expect(launchedShell(launch({ executable: "/opt/claude" }), undefined, claude, ["claude"])).toEqual({ ok: true, shell: "/opt/claude", args: [] });
	});

	test("a relative path, or a missing executable", () => {
		expect(launchedShell(launch({ executable: "bin/claude" }), undefined, claude, [])).toMatchObject({ ok: false, result: { outcome: "failed", command: "bin/claude" } });
		expect(launchedShell(launch(), undefined, claude, ["claude"])).toMatchObject({ ok: false, result: { outcome: "not-found", executable: "claude", command: "claude" } });
	});
});

describe("agentStartOf", () => {
	test("an agent that cannot go back to a conversation starts as it is", () => {
		expect(agentStartOf({ name: "Shell", command: "bash" }, launch({ executable: "bash" }), ["-l"], CONVERSATION, [])).toEqual({ resumable: null, conversation: null, args: ["-l"] });
	});

	test("the conversation asked for, when it is still there", () => {
		const started = agentStartOf(claude, launch(), [], CONVERSATION, []);
		expect(started.resumable).toBe("claude");
		expect(started.conversation).toBe(CONVERSATION);
		expect(started.args).toContain(CONVERSATION);
	});

	test("a new conversation when none is asked for or it is gone", () => {
		for (const [resume, gone] of [[null, []], [CONVERSATION, [CONVERSATION]]] as const) {
			const started = agentStartOf(claude, launch(), [], resume, gone);
			expect(started.conversation).not.toBeNull();
			expect(started.conversation).not.toBe(CONVERSATION);
			expect(started.args).toContain(started.conversation!);
		}
	});
});

describe("agentStartOf for OpenCode", () => {
	const opencode: AgentSetting = { name: "OpenCode", command: "opencode" };
	const SES = "ses_dd5046e40ffe49qTfvkIcYRRNk";

	test("goes back with --session when the conversation is there, and starts as typed with an id of its own otherwise", () => {
		const back = agentStartOf(opencode, launch({ executable: "opencode", arguments: ["--model", "x"] }), ["--model", "x"], SES, []);
		expect(back).toEqual({ resumable: "opencode", conversation: SES, args: ["--session", SES, "--model", "x"] });
		const fresh = agentStartOf(opencode, launch({ executable: "opencode", arguments: ["--model", "x"] }), ["--model", "x"], SES, [SES]);
		expect(fresh.args).toEqual(["--model", "x"]);
		expect(fresh.conversation).not.toBeNull();
	});
});

describe("commandOf", () => {
	const launched = { shell: "/usr/local/bin/claude", args: ["-c"] };

	test("the attempt's command, then setup's, then the launch's", () => {
		expect(commandOf(launched, null, { label: "a1", argv: ["codex", "go"] })).toEqual({ shell: "/usr/local/bin/codex", args: ["go"] });
		expect(commandOf(launched, null, { label: "a1", argv: ["/opt/codex"] })).toEqual({ shell: "/opt/codex", args: [] });
		expect(commandOf(launched, ["/bin/timber", "open"], null)).toEqual({ shell: "/bin/timber", args: ["open"] });
		expect(commandOf(launched, null, null)).toBe(launched);
	});
});

describe("sessionKindOf and sessionBaseNameOf", () => {
	test("the kind", () => {
		expect(sessionKindOf(parts({ editor }))).toBe("editor");
		expect(sessionKindOf(parts({ launch: launch() }))).toBe("agent");
		expect(sessionKindOf(parts({ attempt: { label: "a1", argv: [] } }))).toBe("agent");
		expect(sessionKindOf(parts({ setup: ["/bin/timber"] }))).toBe("timber");
		expect(sessionKindOf(parts())).toBe("terminal");
	});

	test("the name before it is made unique", () => {
		const plain = () => "plain" as const;
		let asks = 0;
		const counted = () => (asks++, "branch" as const);
		expect(sessionBaseNameOf(base, parts({ chop: command }), "main", counted)).toBe("Build");
		expect(sessionBaseNameOf(base, parts({ attempt: { label: "a1", argv: [] } }), "main", counted)).toBe("a1");
		expect(sessionBaseNameOf(asked({ timberWorktreeSetup: {} }), parts(), "main", counted)).toBe("Setup");
		expect(sessionBaseNameOf(base, parts({ savedName: "Mine" }), "main", counted)).toBe("Mine");
		expect(asks).toBe(0);
		expect(sessionBaseNameOf(base, parts({ launch: launch() }), "main", plain)).toBe("Claude");
		expect(sessionBaseNameOf(base, parts(), "main", plain)).toBe("Terminal");
	});
});

describe("sessionOf", () => {
	test("a running session in the worktree, named apart", () => {
		const session = sessionOf("mock-terminal-9", base, worktree, parts({ launch: launch(), agent: claude, shell: "/usr/local/bin/claude", args: ["-c"] }), ["Claude"], () => "plain");
		expect(session).toMatchObject({
			id: "mock-terminal-9", kind: "agent", name: "Claude 2", worktree: worktree.id, path: worktree.path, shell: "/usr/local/bin/claude",
			command: "/usr/local/bin/claude -c", state: { kind: "running" }, program: "claude",
		});
		expect("prompt" in session).toBe(false);
	});

	test("a shell has no program; a prompt chop is pending", () => {
		expect("program" in sessionOf("t", base, worktree, parts(), [], () => "plain")).toBe(false);
		expect(sessionOf("t", base, worktree, parts({ chop: promptChop, launch: launch() }), [], () => "plain").prompt).toEqual({ state: "pending" });
		expect(sessionOf("t", base, worktree, parts({ chop: { ...promptChop, review: true }, launch: launch() }), [], () => "plain").prompt).toEqual({ state: "pending", what: "review" });
	});
});

describe("resumeNoteOf and greetingOf", () => {
	const session = sessionOf("t", base, worktree, parts(), [], () => "plain");

	test("the note shows only when the conversation asked for was not used", () => {
		expect(resumeNoteOf(claude, CONVERSATION, "other")).toContain("Claude started fresh");
		expect(resumeNoteOf(claude, CONVERSATION, CONVERSATION)).toBe("");
		expect(resumeNoteOf(claude, null, "other")).toBe("");
		expect(resumeNoteOf(null, CONVERSATION, "other")).toBe("");
	});

	test("an agent greets with bracketed paste on; an attempt without; a shell as a shell", () => {
		expect(greetingOf(session, { launch: launch(), attempt: null }, "N")).toBe(`NA pretend Terminal in ${worktree.path}, started as /bin/mock-shell. Nothing runs in the browser. Try exit.\r\n\x1b[?2004h`);
		expect(greetingOf(session, { launch: null, attempt: { label: "a1", argv: [] } }, "")).toEndWith("Try exit.\r\n");
		expect(greetingOf(session, { launch: null, attempt: null }, "")).toBe(`A pretend shell in ${worktree.path}. Try pwd, clear, or exit.\r\n`);
	});
});

describe("actedOf", () => {
	const session = sessionOf("t", base, worktree, parts(), [], () => "plain");
	const none = { resumable: null, conversation: null };

	test("an agent's acted state", () => {
		const acted = actedOf(session, asked({ cols: 100, rows: 30 }), parts({ launch: launch(), agent: claude, savedName: "Mine", chop: promptChop }), { resumable: "claude", conversation: CONVERSATION }, { worktree: "w", index: 1 });
		expect(acted).toMatchObject({
			size: { cols: 100, rows: 30 }, agent: "Claude", launchName: "Claude", resumable: "claude", conversation: CONVERSATION, renamed: true,
			restored: { worktree: "w", index: 1 }, waiting: { text: "hi", review: false },
		});
	});

	test("an attempt, and a plain shell", () => {
		expect(actedOf(session, base, parts({ attempt: { label: "a1", argv: [] } }), none, null)).toMatchObject({ agent: null, launchName: "a1", renamed: false, waiting: null });
		expect(actedOf(session, base, parts({ chop: command }), none, null)).toMatchObject({ launchName: "", waiting: null });
	});
});
