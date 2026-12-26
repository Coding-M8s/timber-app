import { describe, expect, test } from "bun:test";
import type { ArenaLaunch } from "../src/shared/arenas";
import {
	attemptLaunchOf, checkOpenRequest, chopRequestProblem, noPausedRebase, notStartedWords, requestedAgentName, requestedAttemptOf, requestedResolveOf, requestedSetupOf, resolveCommandOf, reviewChopOf, savedAgentCalled, setupCommandOf, typedCommandChopOf,
	overridesWorkflow, replacementPromptProblem, workflowAgentOf, workflowPromptChopOf, workflowRequestReadable,
} from "../src/shared/open-request";
import type { TimberStatus } from "../src/shared/model";
import type { WorkflowAgent, WorkflowList } from "../src/shared/workflows";
import { COMMAND_TEXT_LIMIT, type OpenTerminalRequest, PASTE_TEXT_LIMIT, SESSION_NAME_LIMIT, typedCommandProblem } from "../src/shared/terminal";

const request = (more: Partial<OpenTerminalRequest> = {}): OpenTerminalRequest => ({ repository: "/repo", worktree: "/repo", cols: 80, rows: 24, ...more });
const id = "0b6a9f43-6d5f-4b0e-9b1c-2f9a6c1d3e4f";

describe("chopRequestProblem", () => {
	test("an editor starts with nothing else", () => {
		expect(chopRequestProblem(request(), undefined, {})).toBeNull();
		for (const more of [{ agent: "a" }, { review: "r" }, { resume: id }, { name: "n" }, { timberWorktreeSetup: {} }]) {
			expect(chopRequestProblem(request(more), undefined, {})).toContain("The editor starts on its own");
		}
		expect(chopRequestProblem(request(), { kind: "command", name: "c", text: "ls" }, {})).toContain("The editor starts on its own");
	});

	test("a command chop runs in a plain shell, with a clean name and text", () => {
		expect(chopRequestProblem(request(), { kind: "command", name: "Build", text: "make" }, undefined)).toBeNull();
		expect(chopRequestProblem(request({ agent: "a" }), { kind: "command", name: "Build", text: "make" }, undefined)).toContain("A chop runs in a shell");
		expect(chopRequestProblem(request({ arenaAttempt: { arena: "a", attempt: "b" } }), { kind: "command", name: "Build", text: "make" }, undefined)).toContain("A chop runs in a shell");
		expect(chopRequestProblem(request(), { kind: "command", name: " Build ", text: "make" }, undefined)).toBe("The chop cannot be typed into a shell. Nothing was started.");
		expect(chopRequestProblem(request(), { kind: "command", name: "Build", text: "a\rb" }, undefined)).toBe("The chop cannot be typed into a shell. Nothing was started.");
	});

	test("a prompt chop goes to an agent from Settings only, with text that pastes", () => {
		expect(chopRequestProblem(request({ agent: "a" }), { kind: "prompt", text: "fix it" }, undefined)).toBeNull();
		expect(chopRequestProblem(request(), { kind: "prompt", text: "fix it" }, undefined)).toBe("A prompt goes to an agent from Settings only. Nothing was started.");
		expect(chopRequestProblem(request({ agent: "a", workflowAgent: { workflow: "w" } }), { kind: "prompt", text: "fix it" }, undefined)).toBe("A prompt goes to an agent from Settings only. Nothing was started.");
		expect(chopRequestProblem(request({ agent: "a" }), { kind: "prompt", text: "  " }, undefined)).toBe("The prompt cannot be sent to an agent. Nothing was started.");
	});
});

describe("typedCommandChopOf (issue 950)", () => {
	test("no command keeps the chop", () => {
		const chop = { kind: "command" as const, name: "Build", text: "make" };
		expect(typedCommandChopOf(request(), chop, undefined)).toEqual({ ok: true, chop });
	});

	test("a typed command becomes a command chop named after it, trimmed, its name cut to a session name's length", () => {
		expect(typedCommandChopOf(request({ command: "  npm run dev " }), undefined, undefined)).toEqual({ ok: true, chop: { kind: "command", name: "npm run dev", text: "npm run dev" } });
		const long = `make ${"x".repeat(80)}`;
		const made = typedCommandChopOf(request({ command: long }), undefined, undefined);
		expect(made).toMatchObject({ ok: true, chop: { kind: "command", text: long } });
		expect(made.ok && made.chop?.kind === "command" && made.chop.name.length).toBe(SESSION_NAME_LIMIT);
	});

	test("a command of invisible characters only is refused, so no session is left without a name", () => {
		expect(typedCommandChopOf(request({ command: "\u200b\u200b" }), undefined, undefined)).toMatchObject({ ok: false });
	});

	test("it runs only in a plain new shell", () => {
		const others: Partial<OpenTerminalRequest>[] = [
			{ agent: "a" }, { multiplexer: "tmux" }, { timberWorktreeSetup: {} }, { timberRebaseResolve: {} }, { arenaAttempt: { arena: "a", attempt: "b" } },
			{ workflowAgent: { workflow: "w" } }, { review: "r" }, { resume: id }, { restore: { worktree: "w", index: 0 } }, { name: "n" },
		];
		for (const more of others) expect(typedCommandChopOf(request({ command: "ls", ...more }), undefined, undefined)).toMatchObject({ ok: false, result: { outcome: "failed", message: expect.stringContaining("A typed command runs in a new shell") } });
		expect(typedCommandChopOf(request({ command: "ls" }), { kind: "command", name: "B", text: "make" }, undefined)).toMatchObject({ ok: false });
		expect(typedCommandChopOf(request({ command: "ls" }), undefined, {})).toMatchObject({ ok: false });
	});

	test("checkOpenRequest refuses a command that is not one line, in its own words", () => {
		expect(checkOpenRequest(request({ command: "ls\nrm" }), undefined, undefined)).toEqual({ ok: false, result: { outcome: "failed", message: "The command must be one line, with no tab. Nothing was started." } });
		expect(checkOpenRequest(request({ command: "   " }), undefined, undefined)).toEqual({ ok: false, result: { outcome: "failed", message: "Type a command to run. Nothing was started." } });
		expect(checkOpenRequest(request({ command: "npm test" }), undefined, undefined)).toEqual({ ok: true, chop: { kind: "command", name: "npm test", text: "npm test" } });
	});

	test("typedCommandProblem takes one line of text with no tab or control character, up to the limit", () => {
		expect(typedCommandProblem("ll")).toBeNull();
		expect(typedCommandProblem("x".repeat(COMMAND_TEXT_LIMIT))).toBeNull();
		expect(typedCommandProblem("x".repeat(COMMAND_TEXT_LIMIT + 1))).toContain(`${COMMAND_TEXT_LIMIT}`);
		for (const bad of [undefined, 3, "", "  ", "a\tb", "a\rb", "a\nb", "a\u0007", "a\u202eb"]) expect(typedCommandProblem(bad)).not.toBeNull();
	});
});

describe("reviewChopOf", () => {
	test("no review keeps the chop", () => {
		const chop = { kind: "command" as const, name: "c", text: "ls" };
		expect(reviewChopOf(request(), chop)).toEqual({ ok: true, chop });
	});

	test("a review becomes a prompt chop with no Enter for a fresh agent from Settings", () => {
		expect(reviewChopOf(request({ agent: "a", review: "look" }), undefined)).toEqual({ ok: true, chop: { kind: "prompt", text: "look", review: true } });
	});

	test("a review with anything else, or that does not paste, is refused", () => {
		const fresh = "A review goes to a new agent from Settings only. Nothing was started.";
		expect(reviewChopOf(request({ review: "look" }), undefined)).toEqual({ ok: false, result: { outcome: "failed", message: fresh } });
		expect(reviewChopOf(request({ agent: "a", review: "look", resume: id }), undefined)).toEqual({ ok: false, result: { outcome: "failed", message: fresh } });
		expect(reviewChopOf(request({ agent: "a", review: "look" }), { kind: "prompt", text: "x" })).toEqual({ ok: false, result: { outcome: "failed", message: fresh } });
		expect(reviewChopOf(request({ agent: "a", review: "a\rb" }), undefined)).toEqual({
			ok: false, result: { outcome: "failed", message: "The review cannot be pasted: The text has a carriage return. Line breaks must be \\n. Nothing was started." },
		});
	});
});

describe("workflowRequestReadable", () => {
	test("only a workflow name and a picked agent's name are read", () => {
		expect(workflowRequestReadable(request())).toBe(true);
		expect(workflowRequestReadable(request({ workflowAgent: { workflow: "review" } }))).toBe(true);
		expect(workflowRequestReadable(request({ workflowAgent: { workflow: "review", agent: "Claude" } }))).toBe(true);
		expect(workflowRequestReadable(request({ workflowAgent: { workflow: "--all" } }))).toBe(false);
		expect(workflowRequestReadable(request({ workflowAgent: { workflow: "review", agent: 3 as unknown as string } }))).toBe(false);
		expect(workflowRequestReadable(request({ workflowAgent: { workflow: "review" }, agent: "Claude" }))).toBe(false);
		expect(workflowRequestReadable(request({ workflowAgent: null as unknown as { workflow: string } }))).toBe(false);
		// An override is only `true`, and only with a picked agent's name (issue 769).
		expect(workflowRequestReadable(request({ workflowAgent: { workflow: "review", agent: "Claude", override: true } }))).toBe(true);
		expect(workflowRequestReadable(request({ workflowAgent: { workflow: "review", override: true } }))).toBe(false);
		expect(workflowRequestReadable(request({ workflowAgent: { workflow: "review", agent: "", override: true } }))).toBe(false);
		// A prompt only with an override, and never blank.
		expect(workflowRequestReadable(request({ workflowAgent: { workflow: "review", agent: "Claude", override: true, prompt: "Review it" } }))).toBe(true);
		expect(workflowRequestReadable(request({ workflowAgent: { workflow: "review", agent: "Claude", prompt: "Review it" } }))).toBe(false);
		expect(workflowRequestReadable(request({ workflowAgent: { workflow: "review", agent: "Claude", override: true, prompt: " " } }))).toBe(false);
		expect(workflowRequestReadable(request({ workflowAgent: { workflow: "review", agent: "Claude", override: true, prompt: 3 as unknown as string } }))).toBe(false);
		expect(workflowRequestReadable(request({ workflowAgent: { workflow: "review", agent: "Claude", override: "yes" as unknown as true } }))).toBe(false);
	});
});

describe("checkOpenRequest", () => {
	test("the chop checks come first, then the review, then the workflow", () => {
		expect(checkOpenRequest(request({ review: "look", workflowAgent: { workflow: "--x" } }), undefined, {})).toEqual({
			ok: false, result: { outcome: "failed", message: "The editor starts on its own, not with an agent, setup, a workflow, an arena attempt, or a chop. The editor was not started." },
		});
		expect(checkOpenRequest(request({ review: "look", workflowAgent: { workflow: "--x" } }), undefined, undefined)).toEqual({
			ok: false, result: { outcome: "failed", message: "A review goes to a new agent from Settings only. Nothing was started." },
		});
		expect(checkOpenRequest(request({ workflowAgent: { workflow: "--x" } }), undefined, undefined)).toEqual({
			ok: false, result: { outcome: "failed", message: "The request for a workflow's agent cannot be read. Nothing was started." },
		});
		expect(checkOpenRequest(request({ agent: "a", review: "look" }), undefined, undefined)).toEqual({ ok: true, chop: { kind: "prompt", text: "look", review: true } });
	});
});

describe("workflowPromptChopOf (issue 769)", () => {
	const override = (prompt?: string) => request({ workflowAgent: { workflow: "review", agent: "Claude", override: true, ...(prompt === undefined ? {} : { prompt }) } });

	test("an override's prompt becomes a prompt chop, sent with Enter; none keeps the chop as it was", () => {
		expect(checkOpenRequest(override("Review the open PR"), undefined, undefined)).toEqual({ ok: true, chop: { kind: "prompt", text: "Review the open PR" } });
		expect(workflowPromptChopOf(override(), undefined)).toEqual({ ok: true, chop: undefined });
	});

	test("never beside a chop or a review, and never a text that cannot be pasted", () => {
		expect(workflowPromptChopOf(override("Review"), { kind: "prompt", text: "other" })).toMatchObject({ ok: false, result: { outcome: "failed" } });
		expect(checkOpenRequest({ ...override("Review"), review: "notes" }, undefined, undefined)).toMatchObject({ ok: false });
		const bad = workflowPromptChopOf(override("x".repeat(PASTE_TEXT_LIMIT + 1)), undefined);
		expect(bad.ok || bad.result.outcome === "opened" ? null : bad.result.message).toStartWith("The workflow's prompt cannot be sent:");
	});
});

describe("a prompt in place of the workflow's own (issue 1202)", () => {
	const asked = (prompt: unknown, more: Record<string, unknown> = {}) => request({ workflowAgent: { workflow: "review", prompt, ...more } as never });
	const review = (...args: string[]): WorkflowList => ({ ok: true, workflows: [{ name: "review", description: null, agent: { kind: "command", command: "claude", args } }] });
	const argsOf = (prompt: string | undefined, list: WorkflowList) => {
		const chosen = workflowAgentOf({ repository: "/repo", workflowAgent: { workflow: "review", ...(prompt === undefined ? {} : { prompt }) } }, list);
		if (!chosen.ok || chosen.command === null) return chosen.ok || chosen.result.outcome === "opened" ? null : chosen.result.message;
		return chosen.command.args;
	};

	test("any text is read without an override, but never beside a picked agent or as anything but text", () => {
		expect(workflowRequestReadable(asked("/review"))).toBe(true);
		expect(workflowRequestReadable(asked(""))).toBe(true);
		expect(workflowRequestReadable(asked(["--yolo"]))).toBe(false);
		expect(workflowRequestReadable(asked("/review", { agent: "Claude" }))).toBe(false);
	});

	test("text that would read as an option, or cannot be passed, is refused before Timber is asked, and it is never a chop", () => {
		expect(replacementPromptProblem("Fix - this\nand that")).toBeNull();
		expect(replacementPromptProblem("  ")).toBeNull();
		for (const prompt of ["-p", "a\rb", "a\u0000b", "x".repeat(PASTE_TEXT_LIMIT + 1)]) {
			const checked = checkOpenRequest(asked(prompt), undefined, undefined);
			expect(checked.ok || checked.result.outcome === "opened" ? null : checked.result.message).toStartWith("The workflow's prompt cannot be used:");
		}
		expect(checkOpenRequest(asked("/review"), undefined, undefined)).toEqual({ ok: true, chop: undefined });
	});

	test("it takes the old prompt's place among the arguments Timber reports now, and empty takes that out", () => {
		expect(argsOf(undefined, review("--model=opus", "/loop-review"))).toEqual(["--model=opus", "/loop-review"]);
		expect(argsOf("Fix it", review("--model=opus", "/loop-review"))).toEqual(["--model=opus", "Fix it"]);
		expect(argsOf("", review("--model=opus", "/loop-review"))).toEqual(["--model=opus"]);
		expect(argsOf(" \n ", review("/loop-review"))).toEqual([]);
	});

	test("with no prompt among the arguments now, text starts nothing and empty changes nothing", () => {
		expect(argsOf("Fix it", review("--permission-mode", "plan"))).toBe("The review workflow's agent command has no prompt to replace now. Nothing was started.");
		expect(argsOf("", review("--permission-mode", "plan"))).toEqual(["--permission-mode", "plan"]);
	});
});

describe("notStartedWords", () => {
	const none = { attempt: null, agent: null, workflow: null, editor: false, setup: null, chop: undefined };
	test("the first thing the request starts is named", () => {
		expect(notStartedWords({ ...none, attempt: "attempt-2", agent: "Claude" })).toBe("attempt-2 was not started.");
		expect(notStartedWords({ ...none, agent: "Claude", workflow: "review" })).toBe("Claude was not started.");
		expect(notStartedWords({ ...none, workflow: "review", editor: true })).toBe("The agent of the review workflow was not started.");
		expect(notStartedWords({ ...none, editor: true, setup: "Setup" })).toBe("The editor was not started.");
		expect(notStartedWords({ ...none, setup: "Setup", chop: { kind: "command", name: "Build", text: "make" } })).toBe("Setup was not started.");
		expect(notStartedWords({ ...none, chop: { kind: "command", name: "Build", text: "make" } })).toBe("Build was not started.");
		expect(notStartedWords({ ...none, chop: { kind: "prompt", text: "x" } })).toBe("No terminal was started.");
		expect(notStartedWords(none)).toBe("No terminal was started.");
	});
});

describe("requestedAttemptOf", () => {
	const unreadable = { ok: false, result: { outcome: "failed", message: "The request for an arena attempt cannot be read. Nothing was started." } } as const;

	test("no attempt asked for, and an attempt by its two names", () => {
		expect(requestedAttemptOf(request())).toEqual({ ok: true, attempt: null });
		expect(requestedAttemptOf(request({ arenaAttempt: { arena: "speed", attempt: "a1" } }))).toEqual({ ok: true, attempt: { arena: "speed", attempt: "a1" } });
	});

	test("an attempt with anything else, bad names, or no record cannot be read", () => {
		const wanted = { arenaAttempt: { arena: "speed", attempt: "a1" } };
		for (const more of [{ agent: "a" }, { timberWorktreeSetup: {} }, { workflowAgent: { workflow: "w" } }] as Partial<OpenTerminalRequest>[]) {
			expect(requestedAttemptOf(request({ ...wanted, ...more }))).toEqual(unreadable);
		}
		expect(requestedAttemptOf(request({ arenaAttempt: { arena: "../x", attempt: "a1" } }))).toEqual(unreadable);
		expect(requestedAttemptOf(request({ arenaAttempt: null as never }))).toEqual(unreadable);
		expect(requestedAttemptOf(request({ arenaAttempt: "speed" as never }))).toEqual(unreadable);
	});
});

describe("attemptLaunchOf", () => {
	const ready: ArenaLaunch = { outcome: "ready", argv: ["codex", "go"], cwd: "/repo", environment: { A: "1" }, unset: [] };

	test("Timber's ready answer for the request's folder starts", () => {
		expect(attemptLaunchOf("a1", "/repo", ready)).toEqual({ ok: true, launch: ready });
	});

	test("Timber's answers that start nothing", () => {
		expect(attemptLaunchOf("a1", "/repo", { outcome: "failed", message: "no arena" })).toEqual({ ok: false, result: { outcome: "failed", message: "no arena" } });
		expect(attemptLaunchOf("a1", "/repo", { outcome: "no-agent" })).toEqual({
			ok: false, result: { outcome: "not-configured", message: "a1 is a manual attempt, so it has no agent to start. Open a terminal in it instead. Nothing was started." },
		});
		expect(attemptLaunchOf("a1", "/repo", { ...ready, cwd: "/elsewhere" })).toEqual({ ok: false, result: { outcome: "failed", message: "Timber gives /elsewhere as the folder of a1, not /repo. Nothing was started." } });
	});
});

describe("requestedAgentName and savedAgentCalled", () => {
	test("no agent, an agent by name, and a name that is not text", () => {
		expect(requestedAgentName(request())).toEqual({ ok: true, name: null });
		expect(requestedAgentName(request({ agent: "Claude" }))).toEqual({ ok: true, name: "Claude" });
		expect(requestedAgentName(request({ agent: 3 as never }))).toEqual({ ok: false, result: { outcome: "not-configured", message: "The request names no agent. Nothing was started." } });
	});

	test("an agent saved in Settings, or none by that name", () => {
		const claude = { name: "Claude", command: "claude" };
		expect(savedAgentCalled([claude], "Claude")).toEqual({ ok: true, agent: claude });
		expect(savedAgentCalled([claude], "Grok")).toEqual({ ok: false, result: { outcome: "not-configured", message: `No agent called "Grok" is set in Settings, Agents. Nothing was started.` } });
	});
});

describe("requestedSetupOf and setupCommandOf", () => {
	const unreadable = { ok: false, result: { outcome: "failed", message: "The request for Timber setup cannot be read. Nothing was started." } } as const;

	test("no setup, and a setup with or without a workflow name", () => {
		expect(requestedSetupOf(request(), false)).toEqual({ ok: true, setup: null });
		expect(requestedSetupOf(request({ timberWorktreeSetup: {} }), false)).toEqual({ ok: true, setup: {} });
		expect(requestedSetupOf(request({ timberWorktreeSetup: { workflow: "review" } }), false)).toEqual({ ok: true, setup: { workflow: "review" } });
	});

	test("a setup beside an agent, with a workflow that could read as an option, or that is no record, cannot be read", () => {
		expect(requestedSetupOf(request({ timberWorktreeSetup: {} }), true)).toEqual(unreadable);
		expect(requestedSetupOf(request({ timberWorktreeSetup: { workflow: "--force" } }), false)).toEqual(unreadable);
		expect(requestedSetupOf(request({ timberWorktreeSetup: null as never }), false)).toEqual(unreadable);
		expect(requestedSetupOf(request({ timberWorktreeSetup: "x" as never }), false)).toEqual(unreadable);
	});

	test("only a ready Timber runs setup", () => {
		const ready: TimberStatus = { state: "ready", source: "path", path: "/bin/timber", version: "0.1.1" };
		expect(setupCommandOf(ready, "/repo", {})).toMatchObject({ ok: true, timber: "/bin/timber" });
		expect(setupCommandOf({ state: "not-found", source: "path", path: null }, "/repo", {}))
			.toEqual({ ok: false, result: { outcome: "not-configured", message: "No usable Timber was found, so setup cannot start. Nothing was started." } });
	});
});

describe("workflowAgentOf", () => {
	const listing = (agent: WorkflowAgent): WorkflowList => ({ ok: true, workflows: [{ name: "review", description: null, agent }] });
	const of = (agent?: string) => ({ repository: "/repo", workflowAgent: agent === undefined ? { workflow: "review" } : { workflow: "review", agent } });
	const command: WorkflowAgent = { kind: "command", command: "codex", args: ["--yolo"] };

	test("the command the workflow sets wins over the pick", () => {
		expect(workflowAgentOf(of("Claude"), listing(command))).toEqual({ ok: true, command, picked: null });
	});

	test("a workflow that starts no agent starts nothing, even with a pick", () => {
		expect(workflowAgentOf(of("Claude"), listing({ kind: "none" }))).toEqual({ ok: false, result: { outcome: "not-configured", message: "The review workflow now starts no agent (agent = false). Nothing was started." } });
	});

	test("an override starts the picked agent whatever the workflow sets, and needs no list (issue 769)", () => {
		const override = { repository: "/repo", workflowAgent: { workflow: "review", agent: "Claude", override: true as const } };
		expect(workflowAgentOf(override, listing(command))).toEqual({ ok: true, command: null, picked: "Claude" });
		expect(workflowAgentOf(override, listing({ kind: "none" }))).toEqual({ ok: true, command: null, picked: "Claude" });
		expect(workflowAgentOf(override, null)).toEqual({ ok: true, command: null, picked: "Claude" });
		expect(overridesWorkflow(override.workflowAgent)).toBe(true);
		expect(overridesWorkflow({ agent: "Claude" })).toBe(false);
		// Without an override, a list that was not read starts nothing.
		expect(workflowAgentOf(of("Claude"), null)).toMatchObject({ ok: false, result: { outcome: "failed" } });
	});

	test("with no command from Timber, the pick, else why nothing starts", () => {
		expect(workflowAgentOf(of("Claude"), listing({ kind: "not-set" }))).toEqual({ ok: true, command: null, picked: "Claude" });
		expect(workflowAgentOf(of("Claude"), { ok: false, message: "boom." })).toEqual({ ok: true, command: null, picked: "Claude" });
		expect(workflowAgentOf(of(), { ok: false, message: "boom." })).toEqual({ ok: false, result: { outcome: "failed", message: "Could not read the agent of the review workflow: boom. Nothing was started." } });
		expect(workflowAgentOf(of(), { ok: true, workflows: [] })).toMatchObject({ ok: false, result: { outcome: "not-configured", message: `Timber lists no workflow called "review" for /repo now. Nothing was started.` } });
		expect(workflowAgentOf(of(), listing({ kind: "not-set" }))).toMatchObject({ ok: false, result: { outcome: "not-configured" } });
	});

	test("with what was shown, the agent starts only while the workflow still sets that (issue 918)", () => {
		const shown = (value: string | null, agent?: string) => ({ repository: "/repo", workflowAgent: { workflow: "review", ...(agent === undefined ? {} : { agent }), shown: value } });
		const changed = { ok: false, result: { outcome: "not-configured", message: "The agent of the review workflow changed after it was shown. Nothing was started." } } as const;
		expect(workflowAgentOf(shown("codex --yolo"), listing(command))).toEqual({ ok: true, command, picked: null });
		expect(workflowAgentOf(shown("codex"), listing(command))).toEqual(changed);
		expect(workflowAgentOf(shown("codex --yolo"), listing({ kind: "not-set" }))).toEqual(changed);
		expect(workflowAgentOf(shown(null, "Claude"), listing({ kind: "not-set" }))).toEqual({ ok: true, command: null, picked: "Claude" });
		expect(workflowAgentOf(shown(null, "Claude"), listing(command))).toEqual(changed);
		// A list that cannot say what the workflow sets now starts nothing, the pick included.
		expect(workflowAgentOf(shown(null, "Claude"), { ok: false, message: "boom." })).toMatchObject({ ok: false, result: { outcome: "failed" } });
		expect(workflowAgentOf(shown(null, "Claude"), { ok: true, workflows: [] })).toMatchObject({ ok: false, result: { outcome: "not-configured" } });
	});

	test("what was shown is text or null, and never with an override", () => {
		for (const shown of ["codex", null]) expect(workflowRequestReadable(request({ workflowAgent: { workflow: "review", shown } }))).toBe(true);
		expect(workflowRequestReadable(request({ workflowAgent: { workflow: "review", shown: 3 as unknown as string } }))).toBe(false);
		expect(workflowRequestReadable(request({ workflowAgent: { workflow: "review", agent: "Claude", override: true, shown: null } }))).toBe(false);
	});
});

describe("requestedResolveOf and resolveCommandOf (issue 718)", () => {
	const unreadable = { ok: false, result: { outcome: "failed", message: "The request to resolve the rebase with Timber cannot be read. Nothing was started." } } as const;
	const ready: TimberStatus = { state: "ready", source: "path", path: "/bin/timber", version: "0.5.0" };

	test("no request, no note, a blank note, and a note kept as typed", () => {
		expect(requestedResolveOf(request(), undefined)).toEqual({ ok: true, resolve: null });
		expect(requestedResolveOf(request({ timberRebaseResolve: {} }), undefined)).toEqual({ ok: true, resolve: { note: null } });
		expect(requestedResolveOf(request({ timberRebaseResolve: { note: " \n " } }), undefined)).toEqual({ ok: true, resolve: { note: null } });
		expect(requestedResolveOf(request({ timberRebaseResolve: { note: " $(x) `y`\n" } }), undefined)).toEqual({ ok: true, resolve: { note: " $(x) `y`\n" } });
	});

	test("it starts on its own: with anything else beside it, it cannot be read", () => {
		const extras: Partial<OpenTerminalRequest>[] = [
			{ agent: "a" }, { multiplexer: "m" }, { timberWorktreeSetup: {} }, { arenaAttempt: { arena: "a", attempt: "b" } }, { workflowAgent: { workflow: "w" } },
			{ review: "r" }, { resume: id }, { name: "n" }, { restore: { worktree: "w", index: 0 } },
		];
		for (const extra of extras) expect(requestedResolveOf(request({ timberRebaseResolve: {}, ...extra }), undefined)).toEqual(unreadable);
		expect(requestedResolveOf(request({ timberRebaseResolve: {} }), { kind: "command", name: "c", text: "ls" })).toEqual(unreadable);
		expect(requestedResolveOf(request({ timberRebaseResolve: null as never }), undefined)).toEqual(unreadable);
		// Setup beside it is refused from the other side too.
		expect(requestedSetupOf(request({ timberWorktreeSetup: {}, timberRebaseResolve: {} }), false)).toMatchObject({ ok: false });
	});

	test("a note Timber would refuse is refused before anything starts", () => {
		for (const note of ["x".repeat(4001), "a\0b", 7 as never]) {
			expect(requestedResolveOf(request({ timberRebaseResolve: { note } }), undefined)).toMatchObject({ ok: false, result: { outcome: "failed" } });
		}
	});

	test("only a ready Timber runs it, with the arguments built from the note", () => {
		expect(resolveCommandOf(ready, "/repo/w", { note: null })).toEqual({ ok: true, timber: "/bin/timber", arguments: ["rebase", "--resolve", "--", "/repo/w"] });
		expect(resolveCommandOf(ready, "/repo/w", { note: "-x" })).toEqual({ ok: true, timber: "/bin/timber", arguments: ["rebase", "--resolve", "--resolve-note=-x", "--", "/repo/w"] });
		expect(resolveCommandOf({ state: "not-found", source: "path", path: null }, "/repo/w", { note: null })).toMatchObject({ ok: false, result: { outcome: "not-configured" } });
		expect(noPausedRebase("/repo/w")).toEqual({ ok: false, result: { outcome: "failed", message: "No rebase is paused in /repo/w now, so Timber was not asked to resolve one. Nothing was started." } });
	});
});

describe("a model and effort on a request to start a session", () => {
	const check = (more: Partial<OpenTerminalRequest>) => checkOpenRequest(request(more), undefined, undefined);
	const refused = { ok: false, result: { outcome: "failed", message: "The request for a model or effort level cannot be read. Nothing was started." } };

	test("goes with an agent from Settings or a workflow's", () => {
		expect(check({ agent: "a", model: "opus", effort: "high" })).toMatchObject({ ok: true });
		expect(check({ workflowAgent: { workflow: "w" }, model: "opus" })).toMatchObject({ ok: true });
	});

	test("is refused when it cannot be read, or with no agent to take it", () => {
		expect(check({ agent: "a", model: "--yolo" })).toMatchObject(refused);
		expect(check({ agent: "a", effort: "very high" })).toMatchObject(refused);
		expect(check({ model: "opus" })).toMatchObject(refused);
	});
});
