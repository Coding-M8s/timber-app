import { messageOf } from "../shared/error-message";
import type { BranchSuggestion, NewWorktreeRequest, OpenWorktreeRequest, ReportedWorktree, Worktree } from "../shared/model";
import type { PhoneEngine } from "../shared/phone/methods";
import { PHONE_COLS, PHONE_ROWS } from "../shared/phone/action-params";
import { waitsForSetup, setupExitOf, setupThenAgent, afterSetup } from "../shared/setup-wait";
import type { OpenTerminalRequest, TerminalSession } from "../shared/terminal";
import type { AgentId } from "../shared/agent-registry";
import type { SessionStarts } from "../shared/session-starts";
import { RESULT_FILE_PLACEHOLDER, WORKTREE_PLACEHOLDER, describeTimberCommand } from "../shared/timber-result";
import { type CreatePullRequestRequest, initialPullRequestBase, prResultArguments } from "../shared/timber-pr";
import { type BaseEntry, type BaseSuggestion, baseArgument, rebaseBases } from "../shared/rebase-command";
import { type RebaseRequest, rebaseResultArguments } from "../shared/timber-rebase";
import type { MergeEntry } from "../mainview/merge-format";
import { workflowAgentLabel } from "../shared/workflows";
import { WORK_TAG_ID, describeTagsProblem } from "../shared/worktree-tags";
import { newWorktreeArguments, openWorktreeArguments, worktreeSetupArguments } from "../shared/worktree-commands";
import { worktreeLabel } from "../mainview/format";
import type { WorkflowStart } from "../mainview/workflow-start-format";
import { defaultPullRequestTitle, presentPullRequestCreation } from "../mainview/pull-request-create-format";
import { REBASE_FAILED_NOTE, REBASE_FAILED_TITLE, REBASE_FOLDER_MISSING, REBASE_NOT_RUN_TITLE, REBASE_REFUSED_NOTE, REBASE_REFUSED_TITLE, RESOLVE_YOURSELF_STEPS, describeConflictsAdvice, describeConflictsTitle, describeDirty, describeOnto, describeRewrites, describeUnusableBase, ontoBases, presentRebase, rebasePlan } from "../mainview/rebase-format";
import { RUN_SETUP_FOLDER_MISSING, RUN_SETUP_NOTE, describeAgentHeldBack, describeAgentWaiting, describeRunSetupTitle, setsUp } from "../mainview/setup-format";
import { fitsOneMessage } from "../shared/phone/protocol";
import { failureText } from "../shared/failure-text";

/**
 * The phone's actions of issue 455 (New worktree, Open a shell, Run setup,
 * Rebase, and Open pull request) as pure functions and small runners over the
 * phone's engine. Every command shown comes from the desktop's own builders
 * (`newWorktreeArguments`, `worktreeSetupArguments`, `rebaseResultArguments`,
 * `prResultArguments`) through `describeTimberCommand`: no command text is
 * written here. Nothing here imports the window's store or its modes, so the
 * page stays light.
 */

/** What starts in the new worktree: a saved agent by name, a shell, or nothing. */
export type StartChoice = { kind: "agent"; name: string } | { kind: "shell" } | { kind: "none" };

/** The part of a request that names a workflow: left out for none. */
const workflowPart = (workflow: string | undefined): { workflow?: string } => workflow === undefined ? {} : { workflow };

/** The Start chips: each startable agent, then Shell and None. */
export function startChoices(agents: readonly string[]): StartChoice[] {
	return [...agents.map((name): StartChoice => ({ kind: "agent", name })), { kind: "shell" }, { kind: "none" }];
}

/** The first startable agent, else a shell. */
export const defaultStart = (agents: readonly string[]): StartChoice => agents[0] === undefined ? { kind: "shell" } : { kind: "agent", name: agents[0] };

/** The chosen start while the agents are as `agents` say now: one that is still there stays, and one that is gone falls back to the default (null). */
export const keptStart = (chosen: StartChoice | null, agents: readonly string[]): StartChoice | null =>
	chosen !== null && startChoices(agents).some(choice => startKey(choice) === startKey(chosen)) ? chosen : null;

/** A chip's key, for choosing and for the page's own markers. */
export const startKey = (choice: StartChoice | WorkflowStart): string => choice.kind === "agent" ? `agent:${choice.name}` : choice.kind;

/** A chip's label. */
export const startLabel = (choice: StartChoice): string => choice.kind === "agent" ? choice.name : choice.kind === "shell" ? "Shell" : "None";

/**
 * The request the Name and Start from fields make: both without the spaces around them, and the workflow picked, if
 * any. An empty Start from is Timber's configured base (issue 820). `issueBranch` is the branch to make for the issue `name`
 * selects (issue 1469).
 */
export function phoneWorktreeRequest(repository: string, name: string, workflow?: string, base = "", issueBranch?: string): NewWorktreeRequest {
	const from = base.trim();
	return { repository, name: name.trim(), base: from === "" ? null : from, ...workflowPart(workflow), ...(issueBranch === undefined ? {} : { branch: issueBranch }) };
}

/** The `timber new` command for what is typed, as the desktop shows it. */
export function newWorktreeCommand(repository: string, name: string, workflow?: string, base = "", issueBranch?: string): string {
	return describeTimberCommand(newWorktreeArguments(phoneWorktreeRequest(repository, name, workflow, base, issueBranch), RESULT_FILE_PLACEHOLDER));
}

/** The request an existing branch makes: the branch as listed and the workflow picked, if any, with no base or issue. */
export const phoneOpenRequest = (repository: string, selector: string, workflow?: string): OpenWorktreeRequest => ({ repository, selector, ...workflowPart(workflow) });

/** The `timber open` command for a listed branch, as the desktop's Existing branch mode shows it. */
export function openBranchCommand(repository: string, selector: string, workflow?: string): string {
	return describeTimberCommand(openWorktreeArguments(phoneOpenRequest(repository, selector, workflow), RESULT_FILE_PLACEHOLDER));
}

/** Setup's command: `timber open --setup` for the worktree, or a placeholder while it is not made yet, with the workflow picked, if any. */
export function setupCommandFor(worktree: string | null, workflow?: string): string {
	return describeTimberCommand(worktreeSetupArguments(worktree ?? WORKTREE_PLACEHOLDER, workflow));
}

/** Above the setup command on the New worktree screen. */
export const SETUP_NOTE = "Then, if Timber left setup scripts to run, runs them in a terminal in the worktree:";

/** False while there is no name. Timber judges everything else about it. */
export const hasName = (name: string): boolean => name.trim() !== "";

/** What the screen says starts after the worktree, from the chip or the workflow. A saved agent has no command here: the desktop reads it itself. A workflow's own agent has its command shown under the note. */
export function startNote(choice: StartChoice | WorkflowStart, setup: boolean): string | null {
	if (choice.kind === "none") return null;
	const what = choice.kind === "agent" ? choice.name : choice.kind === "workflow" ? workflowAgentLabel(choice.workflow) : "a shell";
	return setup && choice.kind !== "shell" ? `Then starts ${what} in the new worktree, once setup succeeds if Timber's agent settings say wait_for_setup.` : `Then starts ${what} in the new worktree.`;
}

/** Where the phone's terminals start: the size it always asks for. */
const where = (repository: string, worktree: string) => ({ repository, worktree, cols: PHONE_COLS, rows: PHONE_ROWS });

/** A shell, or why none opened. */
export type ShellResult = { outcome: "opened"; session: TerminalSession } | { outcome: "not-opened"; message: string };

/**
 * What a new session starts with (issue 950): the person's shell, a saved agent or multiplexer by name, or a command
 * they typed, which the desktop types into a new shell of theirs so their aliases work.
 */
export type SessionStart = { kind: "shell" } | { kind: "agent"; name: string } | { kind: "multiplexer"; name: string } | { kind: "command"; text: string };

const SHELL: SessionStart = { kind: "shell" };

/** The part of the request that says what starts: nothing for the shell. */
function startFields(start: SessionStart): StartRequest {
	if (start.kind === "agent") return { agent: start.name };
	if (start.kind === "multiplexer") return { multiplexer: start.name };
	if (start.kind === "command") return { command: start.text };
	return {};
}

/** What did not start, at the head of the reason. */
function notStarted(start: SessionStart): string {
	if (start.kind === "shell") return "No shell opened";
	if (start.kind === "command") return "The command did not start";
	return `${start.name} did not start`;
}

/** What a press in the start sheet came to: the session, or why there is none, in words for the person. */
export async function startSession(engine: Pick<PhoneEngine, "openTerminal">, repository: string, worktree: string, start: SessionStart): Promise<{ session: TerminalSession } | { problem: string }> {
	const opened = await openTerminalIn(engine, repository, worktree, startFields(start));
	if (opened.outcome === "opened") return { session: opened.session };
	return { problem: `${notStarted(start)}: ${opened.message}` };
}

/** Starts setup (`timber open --setup`, with the workflow's scripts when one is named) in a terminal in the worktree, as `startSession` does a shell. */
export async function openSetup(engine: Pick<PhoneEngine, "openTerminal">, repository: string, worktree: string, workflow?: string): Promise<ShellResult> {
	try {
		const result = await engine.openTerminal({ ...where(repository, worktree), timberWorktreeSetup: workflowPart(workflow) });
		return result.outcome === "opened" ? { outcome: "opened", session: result.session } : { outcome: "not-opened", message: result.message };
	} catch (error) {
		return { outcome: "not-opened", message: messageOf(error) };
	}
}

/**
 * Hears how a session ends: `ended` gets its exit code, or null when a signal
 * stopped it or it was closed (gone from the list), once. Setup that went on
 * as a shell ended with its own code (`setupExitOf`, issue 885). The listener is
 * attached first, then the session's state is read again, from the snapshot
 * it was opened with and from the desktop's list, so a session that ended
 * before the listener was attached still ends the wait. Returns a function
 * that stops listening, which every ending calls too, so no listener is left
 * on the engine.
 */
export function watchSession(engine: Pick<PhoneEngine, "onTerminalChanged" | "listTerminals">, session: TerminalSession, ended: (code: number | null) => void): () => void {
	let over = false;
	const finish = (code: number | null) => {
		if (over) return;
		over = true;
		stop();
		ended(code);
	};
	const settled = (code: number | null | undefined) => {
		if (code !== undefined) finish(code);
	};
	const stop = engine.onTerminalChanged(change => {
		if (change.id !== session.id) return;
		settled(exitOf(change.session ?? undefined));
	});
	const now = setupExitOf(session);
	if (now !== undefined) finish(now);
	else void engine.listTerminals().then(listed => settled(exitOf(listed.find(each => each.id === session.id))), () => undefined);
	return stop;
}

/** How a session in the desktop's list stands: null for one gone (closed), the exit code for one that ended, also setup that went on as a shell, and undefined while it runs. */
function exitOf(session: TerminalSession | undefined): number | null | undefined {
	return session === undefined ? null : setupExitOf(session);
}

/** An agent that waits for the setup session of its new worktree, to start once setup succeeds. */
export interface WaitingAgent {
	/** What to call it in words: a saved agent's name, or a workflow's agent. */
	agent: string;
	/** What the desktop is asked to start, once setup succeeds. */
	start: StartRequest;
	repository: string;
	/** The worktree's path. */
	worktree: string;
	/** What to call the worktree in words. */
	label: string;
	setup: TerminalSession;
}

/** What Workspace says while an agent waits: the desktop's words, and that this page must stay open. */
export function waitingNotice(waiting: WaitingAgent): string {
	return `${describeAgentWaiting(waiting.agent, waiting.label)} This happens only while this page stays open and connected.`;
}

/** A name at the start of a sentence: a workflow's agent is named in a phrase, and a saved agent's name is kept as typed. */
const sentenceStart = (name: string): string => name.replace(/^the /, "The ");

/** What Workspace says when the wait was dropped because the connection to the desktop closed. */
export const waitDropped = (waiting: WaitingAgent): string =>
	`${sentenceStart(waiting.agent)} did not start in ${waiting.label}: the connection to the desktop closed while it waited for setup. Start it from the desktop.`;

/**
 * Keeps an agent's wait for setup in the background: `say` gets the notice
 * lines now, and again when the wait ends. Setup that exits 0 opens the agent
 * and clears the notice; any other end says why it did not start
 * (`describeAgentHeldBack`). The returned `drop` ends the wait without
 * starting anything, as when the engine is closed or replaced, and says so.
 * Every ending stops the listener.
 */
export function followSetup(engine: Pick<PhoneEngine, "onTerminalChanged" | "listTerminals" | "openTerminal">, waiting: WaitingAgent, say: (lines: string[], live: boolean) => void): () => void {
	say([waitingNotice(waiting)], true);
	let over = false;
	const stop = watchSession(engine, waiting.setup, code => {
		if (over) return;
		over = true;
		afterSetup(code, {
			heldBack: reason => say([describeAgentHeldBack(waiting.agent, waiting.label, reason)], false),
			start: () => void openTerminalIn(engine, waiting.repository, waiting.worktree, waiting.start).then(opened => say(opened.outcome === "opened" ? [] : [`${sentenceStart(waiting.agent)} did not start in ${waiting.label}: ${opened.message}`], false)),
		});
	});
	return () => {
		stop();
		if (over) return;
		over = true;
		say([waitDropped(waiting)], false);
	};
}

/** The words a Run setup sheet shows, from the desktop's own. */
export interface SetupSheet {
	title: string;
	note: string;
	command: string;
	/** Why Run is off, or null. */
	blocker: string | null;
}

/** The Run setup sheet of a worktree. */
export function setupSheet(worktree: Worktree): SetupSheet {
	return {
		title: describeRunSetupTitle(worktreeLabel(worktree)),
		note: RUN_SETUP_NOTE,
		command: setupCommandFor(worktree.path),
		blocker: worktree.pathExists ? null : RUN_SETUP_FOLDER_MISSING,
	};
}

/**
 * What a new worktree asks of the runner: what was typed and chosen. `name` is
 * what `timber new` gets (typed text, or `github:42` for a picked issue).
 * `issueBranch` is the branch to make for a picked issue, whose selector is then the name (issue 1469).
 * `base` is what Start from holds, left out for Timber's configured base.
 * `branch` is a listed branch to open with `timber open` instead; the name
 * and the base are then not used.
 */
export interface NewWorktreeInput {
	repository: string;
	name: string;
	issueBranch?: string;
	base?: string;
	branch?: string;
	/** The named workflow picked (issue 918). Left out for none. */
	workflow?: string;
	tag: string;
	start: StartChoice | WorkflowStart;
	setup: boolean;
}

/** What the runner reports as it goes, for the button's words. */
export type NewWorktreeProgress = "creating" | "tagging" | "setup" | "starting";

/**
 * How the Create worktree button ended. `problem` is why it stopped (under the
 * Name field), null when it came to its end. `changed` is whether the
 * desktop's worktrees may have changed, so the page reads them again.
 * `notes` say what did not start or save.
 */
export interface NewWorktreeRun {
	problem: string | null;
	changed: boolean;
	notes: string[];
	/** An agent that waits for setup: the page keeps the wait on, with `followSetup`. Null otherwise. */
	waiting: WaitingAgent | null;
	/** The path of the worktree this run made or opened, for Workspace to show its row. Null when it did not end well. */
	made: string | null;
}

/** What Timber said of a failure, as the sheets show it: its diagnostic, then what it printed. */
/** Said when an existing branch already had its worktree: Timber opened it, and no tag, agent, or shell goes into one that was already there. */
export const ALREADY_THERE_NOTE = "That branch already had a worktree, so it was opened and nothing was started in it.";

const NOT_TAGGED = "Nothing was started or tagged after it.";

/** Sets a new worktree's tag, as the desktop does: Work is every worktree's default and is not set. Returns a note when it was not saved. */
async function tagWorktree(engine: Pick<PhoneEngine, "setWorktreeTag">, input: NewWorktreeInput, made: ReportedWorktree, say: (step: NewWorktreeProgress) => void): Promise<string | null> {
	say("tagging");
	if (input.tag === WORK_TAG_ID) return null;
	try {
		const result = await engine.setWorktreeTag({ repository: input.repository, worktree: made.path, tag: input.tag });
		return result.outcome === "saved" ? null : describeTagsProblem(result, "the tag");
	} catch (error) {
		return `Could not set the tag: ${messageOf(error)}`;
	}
}

type Engine455 = Pick<PhoneEngine, "newWorktree" | "openWorktree" | "setWorktreeTag" | "openTerminal" | "readSetupWait" | "onTerminalChanged">;

/**
 * Runs Create worktree on the desktop. `timber new` first (or `timber open` for
 * a listed branch, `input.branch`, which says in a note when the branch already
 * had its worktree); when it made the
 * worktree, its tag; then setup if it is on and Timber left it to run; then
 * the agent or the shell, only in a worktree this run made. Setup that does
 * not start holds nothing back, and a note says so. An agent that waits for
 * setup (`wait_for_setup`, read with `readSetupWait`) is handed back to start
 * once the setup session has ended with exit code 0 (`followSetup`). `say`
 * hears the step it is on.
 */
export async function runNewWorktree(engine: Engine455, input: NewWorktreeInput, say: (step: NewWorktreeProgress) => void = () => {}): Promise<NewWorktreeRun> {
	say("creating");
	try {
		const opens = input.branch !== undefined;
		const result = await (opens ? engine.openWorktree(phoneOpenRequest(input.repository, input.branch!, input.workflow)) : engine.newWorktree(phoneWorktreeRequest(input.repository, input.name, input.workflow, input.base, input.issueBranch)));
		if (result.outcome === "cancelled") return { problem: `timber ${opens ? "open" : "new"} was cancelled before anything was changed.`, changed: false, notes: [], waiting: null, made: null };
		if (result.outcome === "failed") return afterFailedNew(engine, input, result, say);
		return await afterNew(engine, input, result, say);
	} catch (error) {
		// A write sent with no answer may still have run, so the lists are read again.
		return { problem: messageOf(error), changed: true, notes: [NOT_TAGGED], waiting: null, made: null };
	}
}

async function afterFailedNew(engine: Engine455, input: NewWorktreeInput, result: Extract<Awaited<ReturnType<PhoneEngine["newWorktree"]>>, { outcome: "failed" }>, say: (step: NewWorktreeProgress) => void): Promise<NewWorktreeRun> {
	const problem = failureText(result.failure);
	if (!result.created || result.worktree === null) return { problem, changed: false, notes: [], waiting: null, made: null };
	const notes = ["The worktree was created, but Timber stopped before it was done. No setup, agent, or shell was started."];
	const tagged = await tagWorktree(engine, input, result.worktree, say);
	return { problem, changed: true, notes: tagged === null ? notes : [tagged, ...notes], waiting: null, made: null };
}

async function afterNew(engine: Engine455, input: NewWorktreeInput, result: Extract<Awaited<ReturnType<PhoneEngine["newWorktree"]>>, { outcome: "succeeded" }>, say: (step: NewWorktreeProgress) => void): Promise<NewWorktreeRun> {
	const made = result.worktree;
	const notes: string[] = [];
	notes.push(...await tagOrExplain(engine, input, result, say));
	const started = await startSessions(engine, input, result, say);
	return { problem: null, changed: true, notes: [...notes, ...started.notes], waiting: started.waiting, made: made.path };
}

/** A new worktree gets its tag; one that was already there gets nothing, and a branch says so. Notes for what did not happen. */
async function tagOrExplain(engine: Engine455, input: NewWorktreeInput, result: Extract<Awaited<ReturnType<PhoneEngine["newWorktree"]>>, { outcome: "succeeded" }>, say: (step: NewWorktreeProgress) => void): Promise<string[]> {
	if (result.created) return noteOf(await tagWorktree(engine, input, result.worktree, say));
	return input.branch === undefined ? [] : [ALREADY_THERE_NOTE];
}

/** A note as a list of none or one, to add to the notes. */
const noteOf = (note: string | null): string[] => note === null ? [] : [note];

/** Setup, then the chosen agent or shell. Notes for what did not start, and an agent that waits for setup, handed back to wait and not started. */
async function startSessions(engine: Engine455, input: NewWorktreeInput, result: Extract<Awaited<ReturnType<PhoneEngine["newWorktree"]>>, { outcome: "succeeded" }>, say: (step: NewWorktreeProgress) => void): Promise<{ notes: string[]; waiting: WaitingAgent | null }> {
	const made = result.worktree;
	const notes: string[] = [];
	let waiting: WaitingAgent | null = null;
	// An agent or a shell starts only in a worktree this run made, as on the desktop.
	const { name, start } = result.created && input.start.kind !== "none" ? startOf(input.start, input.workflow) : { name: null, start: null };
	await setupThenAgent({
		openSetup: !(input.setup && result.setupSkipped) ? null : async () => {
			say("setup");
			const opened = await openSetup(engine, input.repository, made.path, input.workflow);
			if (opened.outcome === "opened") return opened.session;
			notes.push(`Setup did not start: ${opened.message}`);
			return null;
		},
		hold: name === null || start === null ? null : {
			waits: () => agentWaits(engine, input.repository, input.workflow),
			until: setup => {
				waiting = { agent: name, start, repository: input.repository, worktree: made.path, label: made.branch ?? made.path, setup };
			},
		},
		start: async () => {
			if (name === null) return;
			say("starting");
			const opened = await openTerminalIn(engine, input.repository, made.path, start ?? {});
			if (opened.outcome !== "opened") notes.push(`${sentenceStart(name)} did not start: ${opened.message}`);
		},
	});
	return { notes, waiting };
}

/** What a request asks the desktop to start in place of a shell: a saved agent or multiplexer, a typed command, or a workflow's agent. */
export type StartRequest = Pick<OpenTerminalRequest, "agent" | "multiplexer" | "command" | "workflowAgent">;

/**
 * What a choice starts, and what to call it. With a workflow the request says what the person was shown of it, its
 * command or that it sets none, so the desktop starts nothing once it sets something else. Null for a shell.
 */
export function startOf(choice: StartChoice | WorkflowStart, workflow?: string): { name: string; start: StartRequest | null } {
	if (choice.kind === "workflow") return { name: workflowAgentLabel(choice.workflow), start: { workflowAgent: { workflow: choice.workflow, shown: choice.command } } };
	if (choice.kind !== "agent") return { name: "The shell", start: null };
	return { name: choice.name, start: workflow === undefined ? { agent: choice.name } : { workflowAgent: { workflow, agent: choice.name, shown: null } } };
}

/** Opens a shell, or what `start` names, in a worktree. An error, such as no answer, is a message in its own words. */
export async function openTerminalIn(engine: Pick<PhoneEngine, "openTerminal">, repository: string, worktree: string, start: StartRequest): Promise<ShellResult> {
	try {
		const result = await engine.openTerminal({ ...where(repository, worktree), ...start });
		return result.outcome === "opened" ? { outcome: "opened", session: result.session } : { outcome: "not-opened", message: result.message };
	} catch (error) {
		return { outcome: "not-opened", message: messageOf(error) };
	}
}

/** Whether Timber's settings for the repository make an agent wait for setup, by the workflow's own rule when one is named. Unreadable settings say no, as the desktop does. */
export async function agentWaits(engine: Pick<PhoneEngine, "readSetupWait">, repository: string, workflow?: string): Promise<boolean> {
	try {
		const rule = await engine.readSetupWait(repository);
		return rule !== null && waitsForSetup(rule, workflow ?? null);
	} catch {
		return false;
	}
}

/** A row of the start sheet or the Branch sheet (issue 807). */
export interface ActionRow<Id extends string> {
	id: Id;
	label: string;
	/** Why the row does nothing, or null. */
	blocker: string | null;
	/** A line under the name while the row is on, such as what Done does (issue 458). */
	detail?: string;
	/** The row takes something away, so its name is in the error color (issue 458). */
	danger?: boolean;
}

/** What a start sheet row shows beside its name: the shell's mark, an agent's icon by the registry's agent, or a multiplexer's mark. */
export type StartLook = { kind: "shell" } | { kind: "agent"; program: AgentId | null } | { kind: "multiplexer" };

export type StartRow = ActionRow<"shell" | `agent:${string}` | `multiplexer:${string}`> & { look: StartLook };
export type SetupRow = ActionRow<"setup">;
export type BranchRow = ActionRow<"rebase" | "merge" | "new-branch" | "pull-request" | "done">;

/**
 * Where a new branch made from a worktree starts (issue 820), in the form Timber takes for `--base`: its branch as a
 * local ref, its commit on a detached HEAD, or nothing, which is Timber's configured base, while it has no commit.
 */
export function startBaseOf(worktree: Pick<Worktree, "branch" | "head">): string {
	if (worktree.head === null) return "";
	return worktree.branch === null ? worktree.head : `refs/heads/${worktree.branch}`;
}

/** Said in the start sheet when the desktop was read and none of its saved agents was found (issue 813). */
export const NO_AGENT_FOUND = "None of the agents saved on the desktop in Settings, Agents was found, so none can start here.";

/** Why nothing starts in a worktree whose folder is missing. */
const FOLDER_MISSING = "The worktree's folder is missing.";

/** Why the start sheet's command does nothing, or null. */
export const commandBlocker = (worktree: Worktree): string | null => worktree.pathExists ? null : FOLDER_MISSING;

/**
 * The start sheet's rows (issue 950), as the desktop's + lists them: Terminal, each saved agent that was found, in
 * the desktop's order, with its icon, then each saved multiplexer. Off with the desktop's reason when the folder is
 * missing. The agents and multiplexers are read after the sheet opens, so they come after Terminal and no row moves
 * under a finger.
 */
export function startRows(worktree: Worktree, starts: SessionStarts = { agents: [], multiplexers: [] }): StartRow[] {
	const blocker = worktree.pathExists ? null : FOLDER_MISSING;
	return [
		{ id: "shell", label: "Terminal", blocker, look: { kind: "shell" } },
		...starts.agents.map((agent): StartRow => ({ id: `agent:${agent.name}`, label: agent.name, blocker, look: { kind: "agent", program: agent.program } })),
		...starts.multiplexers.map((name): StartRow => ({ id: `multiplexer:${name}`, label: name, blocker, look: { kind: "multiplexer" } })),
	];
}

/** What a start row starts. */
export function startOfRow(id: StartRow["id"]): SessionStart {
	if (id.startsWith("agent:")) return { kind: "agent", name: id.slice("agent:".length) };
	if (id.startsWith("multiplexer:")) return { kind: "multiplexer", name: id.slice("multiplexer:".length) };
	return SHELL;
}

/** The start sheet's Run setup row, kept apart from what starts a session: it runs a Timber command, shown before it runs. None on a primary checkout. */
export const setupRows = (worktree: Worktree): SetupRow[] => setsUp(worktree) ? [{ id: "setup", label: "Run setup", blocker: worktree.pathExists ? null : RUN_SETUP_FOLDER_MISSING }] : [];

/** Under the Branch sheet's Done row (issue 458). */
export const DONE_ROW_DETAIL = "Remove this worktree through Timber";

/**
 * The Branch sheet's rows: rebase the branch, merge its base in (issue 1629, when `merge` is given, as
 * `mergeEntry` words it for the desktop's menus), start a new one from it, open its pull request, or, last, Done, which
 * Timber never offers for the primary checkout (issue 458). `doneOff` is why a phone may not run it, or null; a folder
 * that is missing does not turn it off, since Timber removes such a worktree too. Rebase is "Rebase…",
 * as on the desktop, since Onto is chosen in its sheet (issue 820). A new branch gets its own worktree, so it needs
 * nothing of this one's folder.
 */
export function branchSheetRows(worktree: Worktree, doneOff: string | null = null, merge?: MergeEntry): BranchRow[] {
	const rows: BranchRow[] = [
		{ id: "rebase", label: "Rebase…", blocker: worktree.pathExists ? null : REBASE_FOLDER_MISSING },
		...(merge === undefined ? [] : [{ id: "merge" as const, label: merge.label, blocker: merge.reason }]),
		{ id: "new-branch", label: "New branch from this one…", blocker: null },
		{ id: "pull-request", label: "Open pull request…", blocker: worktree.pathExists ? null : "The worktree's folder is missing." },
	];
	if (!worktree.primary) rows.push({ id: "done", label: "Done", blocker: doneOff, detail: DONE_ROW_DETAIL, danger: true });
	return rows;
}

/** How a sheet's action ended, as the sheet draws it. */
export interface ActionOutcome {
	tone: "done" | "refused" | "failed";
	/** A heading above the text, such as that a rebase stopped on conflicts. */
	title: string | null;
	text: string;
	/** Conflicted files, when a rebase stopped on them. */
	files: string[];
	/** A pull request's link. */
	link: { href: string; label: string } | null;
	/** Offer to open a shell in the worktree to finish what the action left. There is nothing to run again, so the sheet then shows only how it ended. */
	shell: boolean;
	/** The words of a button that opens the Changes tab, which continues or aborts a merge left in progress. */
	changes?: string;
	/** No answer came, so it may have run: there is no Run to press again. */
	unsure?: true;
}

export const outcome = (tone: ActionOutcome["tone"], text: string, rest: Partial<ActionOutcome> = {}): ActionOutcome => ({ tone, title: null, text, files: [], link: null, shell: false, ...rest });

/** Whether an action left something to finish in a shell, such as a rebase stopped on conflicts. Only how it ended shows then. */
export const leftToShell = (ended: ActionOutcome | null): boolean => ended?.shell === true;

/** Whether there is nothing to run again: the action worked, left the rest to a shell, or may have run, so it is not pressed again. */
export const isOver = (ended: ActionOutcome | null): boolean => leftToShell(ended) || ended?.tone === "done" || ended?.unsure === true;

/** The Rebase or Merge in sheet for what its base field holds: its words, command, why Run is off, and the request. */
export interface BaseUpdateSheet {
	/** Above Onto: what Timber would refuse, a saved base it cannot use, and what the rebase would do. */
	notes: string[];
	/** The branches Onto lists. Undefined while they are read, null when they could not be. */
	bases: readonly BaseSuggestion[] | null | undefined;
	/** Under Onto: what is in it, and the warning that commits are rewritten. */
	ontoNotes: string[];
	command: string;
	blocker: string | null;
	/** A rebase's request and a merge's are the same. */
	request: RebaseRequest;
}

/** The Rebase sheet's title. Onto is in the sheet, as in the desktop's dialog. */
export const rebaseTitle = (worktree: Worktree): string => `Rebase ${worktreeLabel(worktree)}`;

/**
 * The title the Rebase or Merge in sheet shows: `live`, the worktree as it is now, so that it names the branch Run would
 * change even when another one is checked out under the open sheet. While it runs, and once there is nothing to run
 * again, it is `atRun`, the title when Run was pressed, since a paused rebase detaches HEAD.
 */
export const shownUpdateTitle = (live: string, atRun: string, running: boolean, ended: ActionOutcome | null): string => running || isOver(ended) ? atRun : live;

/**
 * The Rebase sheet of a worktree for what Onto holds, with the words and the choices of the desktop's dialog.
 * `branches` is what `listBranches` answered, and `remotes` the repository's remote names, for naming bases.
 */
export function rebaseSheet(repository: string, worktree: Worktree, onto: BaseEntry, branches: readonly BranchSuggestion[] | null | undefined, remotes?: readonly string[]): BaseUpdateSheet {
	const { base } = worktree;
	const request: RebaseRequest = { repository, worktree: worktree.path, onto: baseArgument(onto) };
	const bases = ontoBases(worktree, branches && rebaseBases(branches, remotes));
	const plan = rebasePlan(worktree, onto);
	return {
		notes: [describeDirty(worktree), describeUnusableBase(base), plan.sentence].filter(note => note !== null),
		bases,
		ontoNotes: [describeOnto(base, onto, bases, remotes), describeRewrites(worktree.sync, plan)].filter(note => note !== null),
		command: describeTimberCommand(rebaseResultArguments(request, RESULT_FILE_PLACEHOLDER)),
		blocker: worktree.pathExists ? null : REBASE_FOLDER_MISSING,
		request,
	};
}

/** Runs a rebase and tells how it ended, in the desktop's words. An error, such as no answer, is a failure in its own words. */
export async function runRebase(engine: Pick<PhoneEngine, "rebaseWorktree">, worktree: Worktree, request: RebaseRequest, remotes?: readonly string[]): Promise<ActionOutcome> {
	const label = worktreeLabel(worktree);
	try {
		const result = await engine.rebaseWorktree(request);
		const shown = presentRebase(label, result, remotes);
		if (shown.outcome.ok) return outcome("done", shown.outcome.toast);
		const said = failureText(shown.outcome.failure);
		if (shown.conflicts !== null) {
			return outcome("failed", [describeConflictsAdvice(shown.conflicts.base, remotes), RESOLVE_YOURSELF_STEPS, said].filter(part => part !== "").join("\n"), { title: describeConflictsTitle(label), files: shown.conflicts.conflicts, shell: true });
		}
		if (shown.failureKind === "refused") return outcome("refused", `${said}\n${REBASE_REFUSED_NOTE}`, { title: REBASE_REFUSED_TITLE });
		if (shown.failureKind === "not-run") return outcome("failed", said, { title: REBASE_NOT_RUN_TITLE });
		return outcome("failed", `${said}\n${REBASE_FAILED_NOTE}`, { title: REBASE_FAILED_TITLE });
	} catch (error) {
		return outcome("failed", messageOf(error), { title: REBASE_FAILED_TITLE });
	}
}

/** What is typed in the pull request sheet. */
export interface PullRequestText {
	title: string;
	body: string;
	draft: boolean;
}

/** The title the sheet starts with: the last commit's subject, else the branch, else nothing. A phone never reads the issue link. */
export const initialTitle = (subject: string | null, worktree: Worktree): string => defaultPullRequestTitle(subject, worktree.branch, null);

/** The base the request names: the saved base as `<remote>/<branch>`, or null for the base Timber saved. */
export function pullRequestBase(worktree: Worktree): string | null {
	const base = initialPullRequestBase(worktree.base).trim();
	return base === "" ? null : base;
}

/** The request for what is typed. A phone asks for no reviewers. */
export function pullRequestRequest(repository: string, worktree: Worktree, fields: PullRequestText): CreatePullRequestRequest {
	return { repository, worktree: worktree.path, title: fields.title, body: fields.body, base: pullRequestBase(worktree), draft: fields.draft, reviewers: [] };
}

/** The `timber pr` command for what is typed, as the desktop shows it. */
export function pullRequestCommand(request: CreatePullRequestRequest): string {
	return describeTimberCommand(prResultArguments(request, RESULT_FILE_PLACEHOLDER));
}

/** Why Run is off: the request would not fit in one message to the desktop. */
export const PULL_REQUEST_TOO_LARGE = "The title and description are too long to send in one request. Shorten them, or open the pull request on the desktop.";

/** Why the sheet's Run is off, or null. */
export function pullRequestBlocker(worktree: Worktree, request: CreatePullRequestRequest): string | null {
	if (!worktree.pathExists) return "The worktree's folder is missing.";
	return fitsOneMessage(request) ? null : PULL_REQUEST_TOO_LARGE;
}

/** Runs the pull request and tells how it ended, in the desktop's words. An error, such as no answer, is a failure in its own words. */
export async function runPullRequest(engine: Pick<PhoneEngine, "createPullRequest">, request: CreatePullRequestRequest): Promise<ActionOutcome> {
	try {
		const result = await engine.createPullRequest(request);
		const shown = presentPullRequestCreation(result);
		if (shown.reported !== null) {
			const text = shown.reported.note ?? shown.toast ?? "";
			return outcome("done", text, { link: { href: shown.reported.url, label: `Open pull request #${shown.reported.number}` } });
		}
		const { failure } = shown;
		if (failure === null) return outcome("failed", "Timber did not say how it ended.");
		const said = [failure.note, failureText(failure.failure)].filter((part): part is string => part !== null && part !== "").join("\n");
		return outcome(result.outcome === "refused" ? "refused" : "failed", said, { title: failure.title });
	} catch (error) {
		return outcome("failed", messageOf(error), { title: "The pull request was not opened" });
	}
}
