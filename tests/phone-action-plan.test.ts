import { describe, expect, test } from "bun:test";
import type { TerminalChange, TerminalSession } from "../src/shared/terminal";
import type { BranchSuggestion, Worktree, WorktreeCommandResult } from "../src/shared/model";
import type { CreatePullRequestResult } from "../src/shared/timber-pr";
import type { RebaseResult } from "../src/shared/timber-rebase";
import { STARTS_BESIDE, type SetupWait } from "../src/shared/setup-wait";
import { PERMISSION_REFUSED } from "../src/shared/phone/settings";
import { sampleRepositories } from "../src/mainview/engine/mock";
import { doneOff } from "../src/phone/done-format";
import { type NewBranchFields, shownCommand } from "../src/mainview/components/worktree-modes/new-branch-model";
import { initialOnto, NO_BASE, rebaseBases, typedBase } from "../src/shared/rebase-command";
import { rebaseResultCommandFor } from "../src/mainview/components/RebaseDialog";
import { openWorktreeArguments } from "../src/shared/worktree-commands";
import { RESULT_FILE_PLACEHOLDER, describeTimberCommand } from "../src/shared/timber-result";
import { setupCommand as desktopSetupCommand } from "../src/mainview/components/worktree-modes/agent-choice";
import { pullRequestCommandFor } from "../src/mainview/pull-request-create-format";
import { RUN_GUARD_MS, runTooSoon } from "../src/phone/run-guard";
import { RUN_SETUP_FOLDER_MISSING, describeAgentHeldBack } from "../src/mainview/setup-format";
import { REBASE_FOLDER_MISSING, REBASE_REWRITES, RESOLVE_YOURSELF_STEPS, describeDirty, ontoBases } from "../src/mainview/rebase-format";
import {
	PULL_REQUEST_TOO_LARGE, branchSheetRows, hasName, defaultStart, keptStart, initialTitle, newWorktreeCommand, phoneWorktreeRequest, pullRequestBase, pullRequestBlocker, pullRequestCommand,
	ALREADY_THERE_NOTE, openBranchCommand, phoneOpenRequest, pullRequestRequest, rebaseSheet, rebaseTitle, shownRebaseTitle, startBaseOf, runNewWorktree, runPullRequest, runRebase, followSetup, setupCommandFor, startRows, startSession, startOfRow, setupRows, commandBlocker, NO_AGENT_FOUND, watchSession, waitDropped, waitingNotice, setupSheet, startChoices, startKey, startLabel, startNote,
} from "../src/phone/action-plan";

const repository = sampleRepositories[0]!;
const linked = repository.worktrees.find(worktree => !worktree.primary)!;
const assigned: Worktree = { ...linked, base: { kind: "assigned", ref: "refs/remotes/origin/main" }, pathExists: true };
const failure = { command: "timber x", diagnostic: "Timber said no.", output: { text: "more words", truncated: false } };

describe("the commands come from the desktop's builders", () => {
	test("timber new equals the desktop's shown command for the same name, and follows the name", () => {
		for (const name of ["fix login", "  padded name  ", ""]) {
			const fields: NewBranchFields = { name, link: null, base: NO_BASE, workflow: null, tracker: null };
			expect(newWorktreeCommand(repository.path, name)).toBe(shownCommand(repository.path, { fields, step: { kind: "form" } }));
		}
		expect(phoneWorktreeRequest(repository.path, "  a b ")).toEqual({ repository: repository.path, name: "a b", base: null });
	});

	test("setup's command is the desktop's, with a placeholder before the worktree exists and no workflow", () => {
		expect(setupCommandFor(null)).toBe(desktopSetupCommand(null));
		expect(setupCommandFor("/work/x")).toBe(desktopSetupCommand("/work/x"));
		expect(setupCommandFor("/work/x")).toContain("--setup");
		expect(setupCommandFor(null)).toContain("<worktree>");
	});

	test("the pull request command equals the desktop form's for the same fields", () => {
		const request = pullRequestRequest(repository.path, assigned, { title: "Fix: it", body: "Why", draft: true });
		expect(pullRequestCommand(request)).toBe(pullRequestCommandFor(assigned.path, { title: "Fix: it", body: "Why", base: "origin/main", draft: true, reviewers: "" }));
		expect(request).toEqual({ repository: repository.path, worktree: assigned.path, title: "Fix: it", body: "Why", base: "origin/main", draft: true, reviewers: [] });
	});
});

describe("the Start chips and the Name field", () => {
	test("each agent, then Shell and None, with the first agent chosen, else Shell", () => {
		expect(startChoices(["Claude Code", "Codex"]).map(startLabel)).toEqual(["Claude Code", "Codex", "Shell", "None"]);
		expect(startKey(defaultStart(["Claude Code"]))).toBe("agent:Claude Code");
		expect(defaultStart([])).toEqual({ kind: "shell" });
		// The agents changed (issue 867): a chosen agent still there stays chosen, one gone falls back to the default, Shell and None always stay.
		expect(keptStart({ kind: "agent", name: "Codex" }, ["Claude Code", "Codex"])).toEqual({ kind: "agent", name: "Codex" });
		expect(keptStart({ kind: "agent", name: "Codex" }, ["Claude Code"])).toBeNull();
		expect(keptStart({ kind: "shell" }, [])).toEqual({ kind: "shell" });
		expect(keptStart({ kind: "none" }, [])).toEqual({ kind: "none" });
		expect(keptStart(null, ["Claude Code"])).toBeNull();
		expect(startChoices([]).map(startKey)).toEqual(["shell", "none"]);
	});

	test("Create is off without a name, and the note says what starts", () => {
		expect(hasName("  ")).toBe(false);
		expect(hasName("fix")).toBe(true);
		expect(startNote({ kind: "none" }, true)).toBeNull();
		expect(startNote({ kind: "shell" }, true)).toBe("Then starts a shell in the new worktree.");
		expect(startNote({ kind: "agent", name: "Codex" }, false)).toBe("Then starts Codex in the new worktree.");
		expect(startNote({ kind: "agent", name: "Codex" }, true)).toContain("wait_for_setup");
	});
});

const made = { id: "w", path: "/work/timber-worktrees/new", branch: "new" };
const succeeded = (rest: Partial<Extract<WorktreeCommandResult, { outcome: "succeeded" }>> = {}): WorktreeCommandResult => ({ outcome: "succeeded", worktree: made, created: true, setupSkipped: true, ...rest });

const session = (id: string, state: TerminalSession["state"] = { kind: "running" }) => ({ id, state } as unknown as TerminalSession);

/** A fake desktop that records each call, and lets a test end the setup session. */
function fake(result: WorktreeCommandResult | Error, options: { rule?: SetupWait | null; tag?: "saved" | "unknown"; opened?: (request: Record<string, unknown>) => unknown } = {}) {
	const calls: string[] = [];
	const opened: unknown[] = [];
	const listeners = new Set<(change: TerminalChange) => void>();
	/** The desktop's list of sessions, as it stands: opened ones join, and a change updates or removes one. */
	const listed = new Map<string, TerminalSession>();
	const engine = {
		async listTerminals() {
			return [...listed.values()];
		},
		async openWorktree(request: unknown) {
			calls.push("open");
			opened.push(request);
			if (result instanceof Error) throw result;
			return result;
		},
		async newWorktree() {
			calls.push("new");
			if (result instanceof Error) throw result;
			return result;
		},
		async setWorktreeTag(request: { tag: string }) {
			calls.push(`tag:${request.tag}`);
			return options.tag === "unknown" ? { outcome: "unknown" as const } : { outcome: "saved" as const, tags: {} as never };
		},
		async openTerminal(request: Record<string, unknown>) {
			const kind = request.timberWorktreeSetup !== undefined ? "setup" : typeof request.agent === "string" ? `agent:${request.agent}` : "shell";
			calls.push(kind);
			const answer = options.opened?.(request) ?? { outcome: "opened" as const, session: session(kind) };
			if ((answer as { session?: TerminalSession }).session) listed.set(kind, (answer as { session: TerminalSession }).session);
			return answer;
		},
		async readSetupWait() {
			calls.push("rule");
			return options.rule === undefined ? STARTS_BESIDE : options.rule;
		},
		onTerminalChanged(listener: (change: TerminalChange) => void) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
	};
	const emit = (change: TerminalChange) => {
		if (change.session === null) listed.delete(change.id);
		else listed.set(change.id, change.session);
		[...listeners].forEach(listener => listener(change));
	};
	/** A change the desktop's list has but no listener heard, as one that happened before the listener was attached. */
	const quietly = (change: TerminalChange) => {
		if (change.session === null) listed.delete(change.id);
		else listed.set(change.id, change.session);
	};
	return { engine: engine as never, calls, opened, emit, quietly, listeners };
}

const input = { repository: repository.path, name: "x", tag: "review", start: { kind: "agent", name: "Codex" } as const, setup: true };
const waits: SetupWait = { agent: true, workflows: {} };

describe("Create worktree", () => {
	test("tags, runs setup beside an agent that does not wait, and starts the agent", async () => {
		const { engine, calls } = fake(succeeded());
		expect(await runNewWorktree(engine, input)).toEqual({ problem: null, changed: true, notes: [], waiting: null, made: made.path });
		expect(calls).toEqual(["new", "tag:review", "rule", "setup", "agent:Codex"]);
	});

	test("an agent that waits for setup is handed back, not waited for: the run ends at once with the wait", async () => {
		const { engine, calls, listeners } = fake(succeeded(), { rule: waits });
		const steps: string[] = [];
		const run = await runNewWorktree(engine, input, step => steps.push(step));
		expect(calls).toEqual(["new", "tag:review", "rule", "setup"]);
		expect(run).toMatchObject({ problem: null, changed: true, notes: [], waiting: { agent: "Codex", repository: repository.path, worktree: made.path, label: "new" } });
		expect(steps).toEqual(["creating", "tagging", "setup"]);
		expect(listeners.size).toBe(0);
	});

	test("an agent that waits and has no setup session starts at once", async () => {
		const refused = fake(succeeded(), { rule: waits, opened: request => request.timberWorktreeSetup !== undefined ? { outcome: "failed", message: "no terminal" } : undefined });
		const run = await runNewWorktree(refused.engine, input);
		expect(run.notes).toEqual(["Setup did not start: no terminal"]);
		expect(run.waiting).toBeNull();
		expect(refused.calls).toContain("agent:Codex");
	});

	test("setup off starts no setup, a shell starts without reading the rule, Work sets no tag, None starts nothing", async () => {
		const off = fake(succeeded());
		await runNewWorktree(off.engine, { ...input, setup: false, tag: "work" });
		expect(off.calls).toEqual(["new", "agent:Codex"]);
		const shell = fake(succeeded());
		await runNewWorktree(shell.engine, { ...input, start: { kind: "shell" } });
		expect(shell.calls).toEqual(["new", "tag:review", "setup", "shell"]);
		const none = fake(succeeded());
		await runNewWorktree(none.engine, { ...input, start: { kind: "none" } });
		expect(none.calls).toEqual(["new", "tag:review", "setup"]);
	});

	test("a worktree that was already there gets no tag, agent, or shell", async () => {
		const { engine, calls } = fake(succeeded({ created: false, setupSkipped: false }));
		expect(await runNewWorktree(engine, input)).toEqual({ problem: null, changed: true, notes: [], waiting: null, made: made.path });
		expect(calls).toEqual(["new"]);
	});

	test("a tag that was not saved is a note, and the agent still starts", async () => {
		const { engine, calls } = fake(succeeded({ setupSkipped: false }), { tag: "unknown" });
		const run = await runNewWorktree(engine, input);
		expect(run.problem).toBeNull();
		expect(run.notes[0]).toContain("Could not set the tag");
		expect(calls.at(-1)).toBe("agent:Codex");
	});

	test("a refusal shows Timber's words and changes nothing", async () => {
		const { engine, calls } = fake({ outcome: "failed", failure, worktree: null, created: false, setupSkipped: false });
		expect(await runNewWorktree(engine, input)).toEqual({ problem: "Timber said no.\nmore words", changed: false, notes: [], waiting: null, made: null });
		expect(calls).toEqual(["new"]);
		const cancelled = fake({ outcome: "cancelled" });
		expect((await runNewWorktree(cancelled.engine, input)).problem).toContain("cancelled");
	});

	test("a failure after the worktree was made tags it, starts nothing, and says so", async () => {
		const { engine, calls } = fake({ outcome: "failed", failure, worktree: made, created: true, setupSkipped: true });
		const run = await runNewWorktree(engine, input);
		expect(run.problem).toBe("Timber said no.\nmore words");
		expect(run.changed).toBe(true);
		expect(run.notes.at(-1)).toContain("The worktree was created");
		expect(calls).toEqual(["new", "tag:review"]);
	});

	test("no answer says what did not run, and reads the lists again", async () => {
		const { engine, calls } = fake(new Error("Timber did not say how it ended, so it may still have run on the desktop: closed"));
		const run = await runNewWorktree(engine, input);
		expect(run.problem).toContain("may still have run");
		expect(run.changed).toBe(true);
		expect(run.notes).toEqual(["Nothing was started or tagged after it."]);
		expect(calls).toEqual(["new"]);
	});
});

describe("Open worktree, for an existing branch (issue 821)", () => {
	const branchInput = { ...input, branch: "origin/foo" };

	test("the command is the desktop's timber open for the branch, and the request has no base, issue, or workflow", () => {
		for (const selector of ["feat", "origin/foo"]) {
			expect(openBranchCommand(repository.path, selector)).toBe(describeTimberCommand(openWorktreeArguments({ repository: repository.path, selector }, RESULT_FILE_PLACEHOLDER)));
			expect(phoneOpenRequest(repository.path, selector)).toEqual({ repository: repository.path, selector });
		}
		expect(openBranchCommand(repository.path, "origin/foo")).toContain("timber open");
	});

	test("a worktree it made is tagged, gets setup beside the agent, and the agent, as for a new one, and never goes through timber new", async () => {
		const { engine, calls, opened } = fake(succeeded());
		expect(await runNewWorktree(engine, branchInput)).toEqual({ problem: null, changed: true, notes: [], waiting: null, made: made.path });
		expect(calls).toEqual(["open", "tag:review", "rule", "setup", "agent:Codex"]);
		expect(opened).toEqual([{ repository: repository.path, selector: "origin/foo" }]);
	});

	test("setup runs only when Timber left it", async () => {
		const { engine, calls } = fake(succeeded({ setupSkipped: false }));
		await runNewWorktree(engine, branchInput);
		expect(calls).toEqual(["open", "tag:review", "agent:Codex"]);
	});

	test("a worktree that was already there is opened with a note, and gets no tag, agent, or shell", async () => {
		const { engine, calls } = fake(succeeded({ created: false, setupSkipped: false }));
		const run = await runNewWorktree(engine, branchInput);
		expect(run).toEqual({ problem: null, changed: true, notes: [ALREADY_THERE_NOTE], waiting: null, made: made.path });
		expect(ALREADY_THERE_NOTE).toContain("nothing was started in it");
		expect(calls).toEqual(["open"]);
	});

	test("a new worktree that was already there says nothing more, as before", async () => {
		const { engine } = fake(succeeded({ created: false, setupSkipped: false }));
		expect((await runNewWorktree(engine, input)).notes).toEqual([]);
	});

	test("cancelled says timber open was cancelled, and changes nothing", async () => {
		const { engine, calls } = fake({ outcome: "cancelled" });
		expect(await runNewWorktree(engine, branchInput)).toEqual({ problem: "timber open was cancelled before anything was changed.", changed: false, notes: [], waiting: null, made: null });
		expect(calls).toEqual(["open"]);
	});

	test("a refusal shows Timber's words, and a failure after the worktree was made tags it and starts nothing", async () => {
		const refused = fake({ outcome: "failed", failure, worktree: null, created: false, setupSkipped: false });
		expect(await runNewWorktree(refused.engine, branchInput)).toEqual({ problem: "Timber said no.\nmore words", changed: false, notes: [], waiting: null, made: null });
		const half = fake({ outcome: "failed", failure, worktree: made, created: true, setupSkipped: true });
		const run = await runNewWorktree(half.engine, branchInput);
		expect(run.changed).toBe(true);
		expect(run.notes.at(-1)).toContain("The worktree was created");
		expect(half.calls).toEqual(["open", "tag:review"]);
	});

	test("no answer says what did not run, and reads the lists again", async () => {
		const { engine } = fake(new Error("Timber did not say how it ended, so it may still have run on the desktop: closed"));
		const run = await runNewWorktree(engine, branchInput);
		expect(run).toMatchObject({ changed: true, notes: ["Nothing was started or tagged after it."] });
		expect(run.problem).toContain("may still have run");
	});
});

describe("watching a session and following setup", () => {
	const waitingFor = async (rule = waits) => {
		const desktop = fake(succeeded(), { rule });
		const run = await runNewWorktree(desktop.engine, input);
		const lines: string[][] = [];
		const drop = followSetup(desktop.engine, run.waiting!, said => lines.push(said));
		return { ...desktop, run, lines, drop };
	};
	const waitingWith = async () => {
		const desktop = fake(succeeded(), { rule: waits });
		const run = await runNewWorktree(desktop.engine, input);
		return { ...desktop, run, lines: [] as string[][] };
	};
	const exited = (code: number | null) => session("setup", { kind: "exited", exitCode: code, signal: null });

	test("an exited session answers at once, a closed one is null, and each ending stops listening", () => {
		const { engine, emit, listeners } = fake(succeeded());
		const ends: (number | null)[] = [];
		watchSession(engine, session("a", { kind: "exited", exitCode: 0, signal: null }), code => ends.push(code));
		watchSession(engine, session("b"), code => ends.push(code));
		emit({ id: "other", session: null });
		emit({ id: "b", session: session("b") });
		expect(listeners.size).toBe(1);
		emit({ id: "b", session: session("b", { kind: "exited", exitCode: null, signal: "SIGTERM" }) });
		expect(ends).toEqual([0, null]);
		expect(listeners.size).toBe(0);
	});

	test("the notice says the agent starts once setup succeeds, only while the page stays open and connected", async () => {
		const { run, lines } = await waitingFor();
		expect(lines[0]![0]).toBe(waitingNotice(run.waiting!));
		expect(lines[0]![0]).toContain("starts in new once setup succeeds");
		expect(lines[0]![0]).toContain("only while this page stays open and connected");
	});

	test("setup exiting 0 opens the agent and clears the notice", async () => {
		const { calls, emit, lines, listeners } = await waitingFor();
		emit({ id: "setup", session: exited(0) });
		await Bun.sleep(5);
		expect(calls.at(-1)).toBe("agent:Codex");
		expect(lines.at(-1)).toEqual([]);
		expect(listeners.size).toBe(0);
	});

	test("setup that went on as a shell ends the wait with its own code, and the shell's later changes do not (issue 885)", async () => {
		const shell = (exitCode: number) => ({ ...session("setup"), kind: "terminal", endedSetup: { command: "timber open --setup", exitCode, signal: null } } as TerminalSession);
		const passed = await waitingFor();
		passed.emit({ id: "setup", session: shell(0) });
		await Bun.sleep(5);
		expect(passed.calls.at(-1)).toBe("agent:Codex");
		expect(passed.listeners.size).toBe(0);
		const failed = await waitingFor();
		failed.emit({ id: "setup", session: shell(1) });
		expect(failed.lines.at(-1)).toEqual([describeAgentHeldBack("Codex", "new", "setup ended with exit code 1")]);
		expect(failed.calls).not.toContain("agent:Codex");
		// Setup that already went on as a shell when the watch starts answers at once.
		const { engine } = fake(succeeded());
		const ends: (number | null)[] = [];
		watchSession(engine, shell(2), code => ends.push(code));
		expect(ends).toEqual([2]);
	});

	test("setup exiting 1 or closed holds the agent back with the desktop's words", async () => {
		for (const [end, reason] of [[1, "setup ended with exit code 1"], [null, "setup was closed or stopped before it finished"]] as const) {
			const { calls, emit, lines, listeners } = await waitingFor();
			emit(end === null ? { id: "setup", session: null } : { id: "setup", session: exited(end) });
			expect(lines.at(-1)).toEqual([describeAgentHeldBack("Codex", "new", reason)]);
			expect(calls).not.toContain("agent:Codex");
			expect(listeners.size).toBe(0);
		}
	});

	test("a wait dropped, as when the engine is replaced, starts nothing, says so, stops listening, and ignores a later exit", async () => {
		const { run, calls, emit, lines, listeners, drop } = await waitingFor();
		drop();
		expect(lines.at(-1)).toEqual([waitDropped(run.waiting!)]);
		expect(lines.at(-1)![0]).toContain("connection to the desktop closed");
		expect(listeners.size).toBe(0);
		emit({ id: "setup", session: exited(0) });
		drop();
		expect(calls).not.toContain("agent:Codex");
		expect(lines).toHaveLength(2);
	});

	test("a setup that ended before the listener was attached still starts the agent after exit 0, and holds it back otherwise", async () => {
		for (const [code, starts] of [[0, true], [2, false]] as const) {
			const { engine, calls, quietly, lines, run } = await waitingWith();
			quietly({ id: "setup", session: exited(code) });
			followSetup(engine, run.waiting!, said => lines.push(said));
			await Bun.sleep(5);
			expect(calls.includes("agent:Codex")).toBe(starts);
			expect(lines.at(-1)).toEqual(starts ? [] : [describeAgentHeldBack("Codex", "new", `setup ended with exit code ${code}`)]);
		}
		const gone = await waitingWith();
		gone.quietly({ id: "setup", session: null });
		followSetup(gone.engine, gone.run.waiting!, said => gone.lines.push(said));
		await Bun.sleep(5);
		expect(gone.lines.at(-1)![0]).toContain("closed or stopped");
		expect(gone.listeners.size).toBe(0);
	});

	test("an agent that did not open says why", async () => {
		const desktop = fake(succeeded(), { rule: waits, opened: request => typeof request.agent === "string" ? { outcome: "failed", message: "not found" } : undefined });
		const run = await runNewWorktree(desktop.engine, input);
		const lines: string[][] = [];
		followSetup(desktop.engine, run.waiting!, said => lines.push(said));
		desktop.emit({ id: "setup", session: exited(0) });
		await Bun.sleep(5);
		expect(lines.at(-1)).toEqual(["Codex did not start in new: not found"]);
	});
});

describe("the start sheet's rows (issue 950) and the Branch sheet's rows (issue 807)", () => {
	const starts = { agents: [{ name: "Codex", program: "codex" as const }, { name: "Mine", program: null }], multiplexers: ["tmux"] };

	test("the start sheet has Terminal, Run setup apart, and Branch has Rebase, New branch, and Open pull request", () => {
		expect(startRows(assigned).map(row => [row.id, row.label, row.blocker, row.look])).toEqual([["shell", "Terminal", null, { kind: "shell" }]]);
		expect(setupRows(assigned)).toEqual([{ id: "setup", label: "Run setup", blocker: null }]);
		expect(setupRows({ ...assigned, primary: true })).toEqual([]);
		expect(branchSheetRows(assigned).map(row => [row.id, row.label, row.blocker])).toEqual([["rebase", "Rebase…", null], ["new-branch", "New branch from this one…", null], ["pull-request", "Open pull request…", null], ["done", "Done", null]]);
	});

	test("a local saved base is named by its branch in Onto, or by its full ref when the name could be read as a remote branch, and Timber gets its full ref", () => {
		const local = { ...assigned, base: { kind: "assigned" as const, ref: "refs/heads/main" } };
		const sheet = rebaseSheet("/work/timber", local, initialOnto(local.base, ["origin"]), undefined, ["origin"]);
		expect(initialOnto(local.base, ["origin"])).toEqual({ text: "main", local: "refs/heads/main" });
		expect(sheet.request.onto).toBe("refs/heads/main");
		expect(sheet.notes.join(" ")).toContain(" main");
		expect(sheet.notes.join(" ")).not.toContain("refs/heads/main");
		expect(initialOnto({ kind: "assigned", ref: "refs/heads/origin/main" }, ["origin"]).text).toBe("refs/heads/origin/main");
	});

	test("a new branch starts from the worktree's branch as a local ref, its commit on a detached HEAD, and Timber's base while it has no commit (issue 820)", () => {
		const head = "a".repeat(40);
		expect(startBaseOf({ branch: "feat/x", head })).toBe("refs/heads/feat/x");
		expect(startBaseOf({ branch: null, head })).toBe(head);
		expect(startBaseOf({ branch: "main", head: null })).toBe("");
	});

	test("Done is the last Branch row, in the error color with what it does, the primary checkout has none, and it says when phones may not (issue 458)", () => {
		expect(branchSheetRows(assigned).map(row => row.id)).toEqual(["rebase", "new-branch", "pull-request", "done"]);
		expect(branchSheetRows(assigned).at(-1)).toEqual({ id: "done", label: "Done", blocker: null, detail: "Remove this worktree through Timber", danger: true });
		expect(branchSheetRows({ ...assigned, primary: true }).map(row => row.id)).toEqual(["rebase", "new-branch", "pull-request"]);
		const allowed = { conflicts: true, edit: true, repositories: true, issues: true, removal: true, landings: true };
		expect([doneOff(null), doneOff(allowed)]).toEqual([null, null]);
		expect(branchSheetRows(assigned, doneOff({ ...allowed, removal: false, landings: false })).at(-1)).toMatchObject({ id: "done", blocker: PERMISSION_REFUSED.removal });
	});

	test("each found agent follows Terminal with its icon, in the order given, then each saved multiplexer, as the desktop's + lists them", () => {
		expect(startRows(assigned, starts).map(row => [row.id, row.label, row.blocker, row.look])).toEqual([
			["shell", "Terminal", null, { kind: "shell" }],
			["agent:Codex", "Codex", null, { kind: "agent", program: "codex" }],
			["agent:Mine", "Mine", null, { kind: "agent", program: null }],
			["multiplexer:tmux", "tmux", null, { kind: "multiplexer" }],
		]);
		expect(String(startRows(assigned, starts)[1]!.id)).toBe(startKey({ kind: "agent", name: "Codex" }));
		const gone = startRows({ ...assigned, pathExists: false }, starts);
		expect(gone.map(row => row.blocker)).toEqual(Array(4).fill("The worktree's folder is missing."));
		expect(NO_AGENT_FOUND).toBe("None of the agents saved on the desktop in Settings, Agents was found, so none can start here.");
	});

	test("a row starts what it names, an agent's name with a colon included", () => {
		expect(startOfRow("shell")).toEqual({ kind: "shell" });
		expect(startOfRow("agent:Codex")).toEqual({ kind: "agent", name: "Codex" });
		expect(startOfRow("agent:a:b")).toEqual({ kind: "agent", name: "a:b" });
		expect(startOfRow("multiplexer:tmux")).toEqual({ kind: "multiplexer", name: "tmux" });
	});

	test("startSession asks for each start at the phone's size and nothing more", async () => {
		const seen: unknown[] = [];
		const asked = { openTerminal: async (request: unknown) => (seen.push(request), { outcome: "not-listed" as const, message: "Not listed." }) };
		for (const start of [{ kind: "shell" }, { kind: "agent", name: "Codex" }, { kind: "multiplexer", name: "tmux" }, { kind: "command", text: "npm run dev" }] as const) await startSession(asked as never, "/r", "/w", start);
		const place = { repository: "/r", worktree: "/w", cols: 80, rows: 24 };
		expect(seen).toEqual([place, { ...place, agent: "Codex" }, { ...place, multiplexer: "tmux" }, { ...place, command: "npm run dev" }]);
	});

	test("startSession answers the session, and otherwise says what did not start, and why", async () => {
		const { engine, calls } = fake(succeeded());
		expect(await startSession(engine, repository.path, made.path, { kind: "shell" })).toHaveProperty("session");
		expect(await startSession(engine, repository.path, made.path, { kind: "agent", name: "Codex" })).toHaveProperty("session");
		expect(calls).toEqual(["shell", "agent:Codex"]);
		const broken = { openTerminal: async () => { throw new Error("No answer."); } };
		expect(await startSession(broken as never, "/r", "/w", { kind: "shell" })).toEqual({ problem: "No shell opened: No answer." });
		expect(await startSession(broken as never, "/r", "/w", { kind: "agent", name: "Codex" })).toEqual({ problem: "Codex did not start: No answer." });
		expect(await startSession(broken as never, "/r", "/w", { kind: "multiplexer", name: "tmux" })).toEqual({ problem: "tmux did not start: No answer." });
		const missing = { openTerminal: async () => ({ outcome: "not-found" as const, command: "tmux", executable: "tmux", message: "tmux was not found on the PATH." }) };
		expect(await startSession(missing as never, "/r", "/w", { kind: "multiplexer", name: "tmux" })).toEqual({ problem: "tmux did not start: tmux was not found on the PATH." });
		expect(await startSession(broken as never, "/r", "/w", { kind: "command", text: "ll" })).toEqual({ problem: "The command did not start: No answer." });
	});

	test("every row is off with the desktop's reason when the folder is missing", () => {
		const gone = { ...assigned, pathExists: false };
		expect(startRows(gone).map(row => row.blocker)).toEqual(["The worktree's folder is missing."]);
		expect(setupRows(gone)[0]!.blocker).toBe(RUN_SETUP_FOLDER_MISSING);
		expect(commandBlocker(gone)).toBe("The worktree's folder is missing.");
		expect(commandBlocker(assigned)).toBeNull();
		expect(branchSheetRows(gone).map(row => row.blocker)).toEqual([REBASE_FOLDER_MISSING, null, "The worktree's folder is missing.", null]);
	});

	test("Run setup shows its command and is off without the folder", () => {
		expect(setupSheet(assigned)).toMatchObject({ command: setupCommandFor(assigned.path), blocker: null });
		expect(setupSheet({ ...assigned, pathExists: false }).blocker).not.toBeNull();
	});
});

describe("Run just after a sheet drew (issue 807)", () => {
	test("a press in the first RUN_GUARD_MS is too soon, and one at or after it is not", () => {
		// A finger's double tap: its second tap comes within about 300ms of the first.
		expect(RUN_GUARD_MS).toBeGreaterThanOrEqual(300);
		expect(RUN_GUARD_MS).toBe(400);
		expect([runTooSoon(1000, 1000), runTooSoon(1000, 1000 + RUN_GUARD_MS - 1), runTooSoon(1000, 1000 + RUN_GUARD_MS), runTooSoon(1000, 5000)]).toEqual([true, true, false, false]);
	});
});

describe("the Rebase sheet", () => {
	const branches: BranchSuggestion[] = [{ kind: "local", selector: "main" }, { kind: "local", selector: assigned.branch! }, { kind: "remote", selector: "origin/main" }];
	const clean = { ...assigned, changes: { kind: "known", modified: [], untracked: [] } } as unknown as Worktree;

	test("Onto lists the desktop's bases, each in the form Timber takes, without the worktree's own branch (issue 820)", () => {
		const desktop = ontoBases(clean, rebaseBases(branches));
		expect(rebaseSheet(repository.path, clean, NO_BASE, branches).bases).toEqual(desktop);
		expect(desktop!.map(each => each.selector)).toEqual(["refs/heads/main", "origin/main"]);
		expect(rebaseSheet(repository.path, clean, NO_BASE, undefined).bases).toBeUndefined();
		expect(rebaseSheet(repository.path, clean, NO_BASE, null).bases).toBeNull();
	});

	test("the command is the desktop dialog's for the same Onto, and the request is what it shows (issue 820)", () => {
		for (const [typed, onto] of [["", null], ["  ", null], ["origin/main", "origin/main"], [" refs/heads/main ", "refs/heads/main"], ["a".repeat(40), "a".repeat(40)]] as const) {
			const sheet = rebaseSheet(repository.path, clean, typedBase(typed), branches);
			expect(sheet.command).toBe(rebaseResultCommandFor(clean.path, typedBase(typed)));
			expect(sheet.request).toEqual({ repository: repository.path, worktree: clean.path, onto });
		}
	});

	test("the title names the branch Run would rebase, and the one that was rebased while it runs and once it is over", () => {
		const ended = (tone: "done" | "refused" | "failed", shell = false) => ({ tone, title: null, text: "", files: [], link: null, shell });
		const shown = (running: boolean, outcome: Parameters<typeof shownRebaseTitle>[3]) => shownRebaseTitle("Rebase now", "Rebase at-run", running, outcome);
		// Another branch can be checked out under the open sheet, before Run and after a run that can be tried again.
		expect([shown(false, null), shown(false, ended("refused")), shown(false, ended("failed"))]).toEqual(["Rebase now", "Rebase now", "Rebase now"]);
		// A paused rebase detaches HEAD, so the worktree no longer has the branch's name.
		expect([shown(true, null), shown(false, ended("done")), shown(false, ended("failed", true))]).toEqual(["Rebase at-run", "Rebase at-run", "Rebase at-run"]);
	});

	test("the title names the worktree, the notes say what it does and warn, and the dirty note shows only with local changes", () => {
		const dirty = { ...assigned, changes: { kind: "known", modified: ["a"], untracked: [] } } as unknown as Worktree;
		expect(rebaseTitle(clean)).toBe(`Rebase ${clean.branch}`);
		// A local main picked from the list: shown as main, given to Timber as refs/heads/main (issue 855).
		const sheet = rebaseSheet(repository.path, clean, { text: "main", local: "refs/heads/main" }, branches);
		expect(sheet.request.onto).toBe("refs/heads/main");
		expect(sheet).toMatchObject({ notes: ["Moves this branch's commits on top of main."], blocker: null });
		expect(sheet.ontoNotes).toEqual(["Timber saves it as this worktree's base for next time.", REBASE_REWRITES]);
		expect(rebaseSheet(repository.path, dirty, NO_BASE, branches).notes[0]).toBe(describeDirty(dirty)!);
		expect(rebaseSheet(repository.path, { ...clean, base: { kind: "invalid", reason: "malformed" } } as Worktree, NO_BASE, branches).notes[0]).toContain("cannot use it");
		expect(rebaseSheet(repository.path, { ...clean, pathExists: false }, NO_BASE, branches).blocker).toBe(REBASE_FOLDER_MISSING);
	});

	const run = (result: RebaseResult | Error) => runRebase({ rebaseWorktree: async () => { if (result instanceof Error) throw result; return result; } }, assigned, { repository: repository.path, worktree: assigned.path, onto: null });

	test("rebased and up to date say so", async () => {
		expect(await run({ outcome: "rebased", base: "refs/remotes/origin/main", baseCommit: null, originalTip: null, baseSaved: true })).toMatchObject({ tone: "done", text: expect.stringContaining("Rebased") });
		expect(await run({ outcome: "up-to-date", base: null, baseCommit: null, baseSaved: true })).toMatchObject({ tone: "done", text: expect.stringContaining("up to date") });
	});

	test("conflicts say so, list the files, and offer a shell", async () => {
		const told = await run({ outcome: "conflicts", base: "refs/remotes/origin/main", baseCommit: null, originalTip: null, baseSaved: true, conflicts: ["a.ts", "b.ts"], failure });
		expect(told).toMatchObject({ tone: "failed", files: ["a.ts", "b.ts"], shell: true, title: expect.stringContaining("stopped on conflicts") });
		expect(told.text).toContain("origin/main");
		// What to do next, in the words of the desktop's dialog (issue 820).
		expect(told.text).toContain(RESOLVE_YOURSELF_STEPS);
	});

	test("a refusal, a failure, a run that never started, and no answer each say their own words", async () => {
		expect(await run({ outcome: "refused", failure })).toMatchObject({ tone: "refused", title: "Timber refused the rebase", text: expect.stringContaining("Timber said no.") });
		expect(await run({ outcome: "failed", ran: true, failure })).toMatchObject({ tone: "failed", title: "The rebase failed" });
		expect(await run({ outcome: "failed", ran: false, failure })).toMatchObject({ tone: "failed", title: "The rebase did not run" });
		expect(await run(new Error("closed"))).toMatchObject({ tone: "failed", text: "closed" });
	});
});

describe("the pull request sheet", () => {
	test("the title starts as the last commit's subject, else the branch, and the base only when saved as a remote branch", () => {
		expect(initialTitle("Fix the thing", assigned)).toBe("Fix the thing");
		expect(initialTitle(null, assigned)).toBe(assigned.branch ?? "");
		expect(pullRequestBase(assigned)).toBe("origin/main");
		expect(pullRequestBase({ ...assigned, base: { kind: "unassigned" } })).toBeNull();
	});

	test("Run is off when the request would not fit in one message, and without the folder", () => {
		const small = pullRequestRequest(repository.path, assigned, { title: "t", body: "b", draft: false });
		expect(pullRequestBlocker(assigned, small)).toBeNull();
		expect(pullRequestBlocker(assigned, { ...small, body: "x".repeat(2_000_000) })).toBe(PULL_REQUEST_TOO_LARGE);
		expect(pullRequestBlocker({ ...assigned, pathExists: false }, small)).not.toBeNull();
	});

	const request = pullRequestRequest(repository.path, assigned, { title: "t", body: "", draft: false });
	const run = (result: CreatePullRequestResult | Error) => runPullRequest({ createPullRequest: async () => { if (result instanceof Error) throw result; return result; } }, request);
	const reported = { number: 7, url: "https://github.com/o/r/pull/7", base: "main", published: true, reviewers: [] };

	test("created and already open link to the pull request", async () => {
		expect(await run({ outcome: "created", ...reported })).toMatchObject({ tone: "done", text: "Pull request #7 opened", link: { href: reported.url, label: "Open pull request #7" } });
		expect(await run({ outcome: "exists", ...reported })).toMatchObject({ tone: "done", link: { href: reported.url }, text: expect.stringContaining("already open") });
	});

	test("a refusal, a failure, and no answer say their own words", async () => {
		expect(await run({ outcome: "refused", failure })).toMatchObject({ tone: "refused", title: "Timber did not open the pull request", text: expect.stringContaining("Nothing was pushed") });
		expect(await run({ outcome: "failed", ran: true, published: false, failure })).toMatchObject({ tone: "failed", text: expect.stringContaining("Timber said no.") });
		expect(await run(new Error("closed"))).toMatchObject({ tone: "failed", text: "closed" });
	});
});
