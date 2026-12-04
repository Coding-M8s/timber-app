import { SLEEP_REFUSALS, type SessionsSlept, type SleepOutcome } from "../../shared/sleep";
import { agentWrappedPath, currentFolderReport, terminalSample, testFailures } from "../terminal-sample";
import { MOCK_SCREENSHOT } from "./mock-worktree-files";
import { type AgentSetting, agentCommand, findAgent } from "../../shared/agent";
import { type ArenaLaunch, isArenaName, isAttemptLabel } from "../../shared/arenas";
import type { AgentLookup } from "../../shared/agent-lookup";
import { type ResumableAgent, agentProgram, agentStartArguments, conversationMissingNote, resumableAgent } from "../../shared/agent-resume";
import type { Attention } from "../../shared/attention";
import { describeCommandLine } from "../../shared/command-line";
import type { Engine } from "../../shared/engine";
import type { TimberStatus, Worktree } from "../../shared/model";
import {
	type EndedAgent, type OpenTerminalResult, type Scrollback, type TerminalChange, type TerminalOutput, type TerminalSession, type TypedMark, cleanSessionName, createScrollback,
	agentEndedNote, defaultSessionName, isWebLink, type SessionNaming, sessionNameBase, WORKTREE_SETUP_SESSION_NAME, type PasteModeScanner, PASTE_NOT_READY, CHOP_NOT_TYPED,
	type OpenTerminalRequest, type PasteResult, chopRunBytes, createPasteModeScanner, pasteProblem, promptBytes,
} from "../../shared/terminal";
import { recordsForWindow, withWorkingSince } from "../../shared/session-status";
import { agentById } from "../../shared/agent-registry";
import { typedAgent } from "../../shared/typed-agent";
import { PROMPT_STILL_STARTING, promptEndedMessage } from "../../shared/agent-prompt";
import { PROBE_ANSWER, type StatusRecords, type StatusScanner, createStatusRecords, createStatusScanner } from "../../shared/program-status";
import {
	type LiveSession, type RestoreTag, type SavedSessions, buildSavedSessions, createSavedCarry, isConversationId, isRestoreTag, parseSavedSessions, savedSessionOf, serializeSavedSessions,
} from "../../shared/saved-sessions";
import { notFoundOnPath } from "../../shared/search-path";
import { type WorkflowList, isWorkflowName } from "../../shared/workflows";
import { worktreeSetupArguments } from "../../shared/worktree-commands";
import { type OpenRefusal, reviewChopOf, startsOther, workflowRequestReadable } from "../../shared/open-request";
import { type MockSessionStorage, memorySessionStorage } from "./mock-session-storage";

/** The part of the engine about terminals, and how they are acted out. */
export type TerminalCapabilities = Pick<Engine,
	| "listTerminals" | "openTerminal" | "renameTerminal" | "readTerminal" | "drawnTerminal" | "writeTerminal" | "pasteTerminal" | "resizeTerminal" | "closeTerminal"
	| "onTerminalOutput" | "onTerminalChanged" | "onQuitRequested" | "confirmQuit" | "writeClipboard" | "readClipboard" | "openLink" | "takeSavedSessions"
	| "forgetSavedSessions" | "dropSavedSession" | "locateAgents" | "sleepable" | "sleepSessions" | "setSnoozed" | "moveSavedSessions" | "onSessionsSlept"
>;

/** A chop to start a session with, as the main process's `ChopInput`. */
export type MockChopInput = { kind: "command"; name: string; text: string } | { kind: "prompt"; text: string; review?: boolean; rebase?: boolean };

/** A terminal editor to start in a session: its session name and command, as the main process's editor launch. */
export interface MockEditorLaunch {
	name: string;
	executable: string;
	arguments: string[];
}

/**
 * What `runChop` uses, as the main process's `TerminalSessions` does: start a
 * shell with a command chop typed into it, or an agent with a prompt to
 * send, and send a prompt to a running agent. Not part of the engine.
 */
export interface ChopTerminals {
	openChopTerminal(request: OpenTerminalRequest, chop: MockChopInput): Promise<OpenTerminalResult>;
	/** Start the saved terminal editor in a session, as "Open in editor" does in the main process. */
	openEditorTerminal(request: OpenTerminalRequest, editor: MockEditorLaunch): Promise<OpenTerminalResult>;
	sendPrompt(id: string, repository: string, worktreePath: string, text: string): PasteResult;
	sessionById(id: string): TerminalSession | null;
}

export interface TerminalControls {
	/**
	 * Act out the person quitting the app or closing its window. As the main
	 * process does, the interface is asked only while a terminal runs or a
	 * file has unsaved edits.
	 * Answers whether the app quit right away.
	 */
	requestQuit(): boolean;
	/** Whether the app was told to quit, after the person agreed. */
	quitConfirmed(): boolean;
	/** Act out the shell of a session ending by itself, with this exit code. */
	endTerminal(id: string, exitCode: number): void;
	/** Everything typed into a session, in order. */
	typedInto(id: string): string;
	/** The last size a session was given. */
	terminalSize(id: string): { cols: number; rows: number } | null;
	/** Make every later start of a terminal answer this way, or null to start them again. */
	failTerminals(result: Exclude<OpenTerminalResult, { outcome: "opened" }> | null): void;
	/** Act out these agent executables, by the name a command starts with, as not found on the PATH. Empty for all found. */
	missingExecutables(executables: readonly string[]): void;
	/** The links a terminal asked to open. */
	openedLinks(): string[];
	/** The last part of a session the window said it drew. */
	drawnUpTo(id: string): number;
	/**
	 * Act out the program in a session reporting its status through OSC 7501:
	 * `report` is what goes after `7501;`, such as
	 * `state=blocked:kind=permission:msg=YXBwcm92ZQ==`, or `?` for the probe.
	 * It is printed as the sequence and read as the main process reads it.
	 */
	agentStatus(id: string, report: string): void;
	/** Every text pasted into a session with `pasteTerminal`, or sent to it as a prompt, in order, exactly as given. */
	pastedInto(id: string): string[];
	/** Every prompt sent to a session, followed by Enter, in order, exactly as given. */
	promptsSentTo(id: string): string[];
	/** Act out the program in a session printing this, read as the main process reads it, such as `\x1b[?2004l` to turn bracketed paste off. */
	printInto(id: string, data: string): void;
	/** What was written into a session as the answer to a probe, in order. */
	probeAnswers(id: string): string[];
	/**
	 * Make every later pretend worktree setup (`timber open --setup`) end by
	 * itself with this exit code (0 at first), or keep running when null. A
	 * nonzero code prints a failing setup script first.
	 */
	endWorktreeSetups(exitCode: number | null): void;
	/** Act out the save at quit without quitting. */
	saveSessionsNow(): void;
	/** Leave this session out of every save at quit, as for the browser build's sample agents (./mock-sample-agents.ts). */
	leaveOutOfSave(id: string): void;
	/** Act out these conversations as gone from the agent's own storage. */
	missingConversations(ids: readonly string[]): void;
	/** The conversation each running agent session is in, by session id. */
	conversationOf(id: string): string | null;
	/** The most openTerminal requests that were being answered at once. */
	mostOpeningAtOnce(): number;
	/**
	 * Act out new agents that are not ready at once, such as on a first-run
	 * screen: while held, an agent started with a prompt chop or a review
	 * keeps it pending until `agentReady`. Not held at first.
	 */
	holdNewAgents(hold: boolean): void;
	/** Act out a held agent becoming ready: it gets its prompt or review now. */
	agentReady(id: string): void;
}

export interface MockTerminalOptions {
	/** Where the open sessions are kept between runs. A second engine made with the same storage is the app after a restart. Memory of its own when left out. */
	savedSessions?: MockSessionStorage;
	/** How long an acted openTerminal takes. None by default. */
	terminalMilliseconds?: number;
	/** How many files the window last said it holds unsaved edits of. Quitting asks while there are any, as in the main process. */
	unsavedFiles?: () => number;
	/**
	 * `gh pr create` typed into an agent session: open a pull request for its
	 * worktree on the pretend host, as an agent's own `gh` would, changing no
	 * local ref. Answers the pull request's link, or null when none opened.
	 */
	openPullRequest?: (repository: string, worktree: string) => string | null;
}

/** The folder a pretend `cd` goes to: below the session's own folder, or that folder itself. */
const folderOf = (top: string, folder: string | undefined) => folder === undefined || folder === "" ? top : `${top}/${folder.replace(/^\.\/|\/+$/g, "")}`;

/** What the mock shell prints for a command that only prints, from the session and the command's arguments. */
const PRINTED: Record<string, (acted: Pick<Acted, "session" | "size">, args: readonly string[]) => string> = {
	pwd: acted => `${acted.session.path}\r\n`,
	sample: () => terminalSample(),
	// A screenshot's long path, broken over rows as Claude Code breaks it, to click whole.
	screenshot: acted => agentWrappedPath("Screenshot saved at", MOCK_SCREENSHOT, acted.size.cols),
	// Test failures by file name alone, and a pretend `cd` that reports the folder through OSC 7, for terminal links (issue 535).
	tests: () => testFailures(),
	cd: (acted, args) => currentFolderReport(folderOf(acted.session.path, args[0])),
};

interface Acted {
	session: TerminalSession;
	scrollback: Scrollback;
	line: string;
	typed: string;
	size: { cols: number; rows: number };
	drawn: number;
	scanner: StatusScanner;
	records: StatusRecords;
	answers: string[];
	/** Whether the pretend program asked for bracketed paste, read from what it printed as the main process reads it. */
	pasteMode: PasteModeScanner;
	/** Every text pasted in, in order, as given. */
	pasted: string[];
	/** The agent's name in Settings, or null. */
	agent: string | null;
	/** What the session was launched as: the agent's name, the workflow's, or the attempt's label. */
	launchName: string;
	resumable: ResumableAgent | null;
	conversation: string | null;
	/** Whether the person gave the session its name. */
	renamed: boolean;
	/** What a terminal of its worktree is called before it is numbered. */
	terminalBase: string;
	/** The saved session it opened again, when it did. */
	restored: RestoreTag | null;
	/** Every prompt sent, with Enter after it, in order, as given. */
	prompts: string[];
	/** The prompt or review this agent was started with, while it waits to be ready. */
	waiting: { text: string; review: boolean } | null;
	/** It runs an arena attempt's agent, as Timber started it. */
	attempt: boolean;
}

/** A new id for a conversation. A phone's plain http page has no crypto.randomUUID, so the demo falls back to random bytes. */
function conversationId(): string {
	if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
	const bytes = crypto.getRandomValues(new Uint8Array(16));
	bytes[6] = (bytes[6]! & 0x0f) | 0x40;
	bytes[8] = (bytes[8]! & 0x3f) | 0x80;
	const hex = [...bytes].map(byte => byte.toString(16).padStart(2, "0")).join("");
	return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** What a pretend setup script prints when it fails. */
export const MOCK_SETUP_FAILURE = "bun install v1.4.2\r\nerror: lockfile had changes, but lockfile is frozen\r\nerror: Setup post_create step 1 failed (exit code 1).\r\n";

/** Session ids count across engines, so a second engine, the app after a restart, never gives out an id of the first, as the main process does not. */
let lastId = 0;

/** The PATH the mock acts out looking on. */
export const MOCK_PATH = "/usr/local/bin:/usr/bin:/bin";

/**
 * Terminals acted out in memory, for the browser build and tests. Each one is
 * a pretend shell that echoes what is typed and knows `pwd`, `clear`, and
 * `exit`. An agent session is the same pretend program, started from the
 * agents that `agents` answers, as the saved preferences, or from the agent
 * of a named workflow, read again from `workflows` as the main process reads
 * Timber's settings. New sessions
 * are named as `sessionNaming` answers, as the saved preferences. Output arrives
 * a moment later, as it would over the bridge. The sessions that run are
 * saved to `savedSessions` when quitting, as the main process saves them,
 * and handed out once by `takeSavedSessions`; agents go back to their
 * conversations as the main process has them do.
 */
const osc7501 = (pairs: string) => `\x1b]7501;${pairs}\x1b\\`;
const base64 = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text)));
/**
 * What `subagents` typed in a mock session prints: the program working, with
 * four tasks, one with a task of its own under it that needs the person.
 * Claude Code's own ids are flat; the nested one shows the tree.
 */
const SUBAGENT_REPORTS = [
	`state=working:msg=${base64("Running 4 tasks")}`,
	`state=working:progress=40:id=review:title=${base64("Review the diff")}`,
	`state=blocked:kind=permission:id=review/tests:title=${base64("Run the tests")}:msg=${base64("approve Bash: bun test")}`,
	`state=working:id=dev-server:title=${base64("bun run dev:web")}`,
	`state=done:id=docs:title=${base64("Update the docs")}`,
].map(osc7501).join("");
/** `subagents clear`: a clear without an id removes every record, the program's own too. */
const SUBAGENT_CLEAR = osc7501("state=clear");

const refusal = (outcome: "failed" | "not-configured", message: string): OpenRefusal => ({ ok: false, result: { outcome, message } });

/** The program a session is launched as, and the words for where it is set. */
export interface MockLaunch {
	name: string;
	executable: string;
	arguments: string[];
	command: string;
	section: string;
}

/** An arena attempt to start, as Timber says to run it. */
export interface MockAttempt {
	label: string;
	argv: string[];
}

/** A pretend executable's full path: as given when it is one, else as found on the pretend PATH. */
const onPath = (program: string) => program.startsWith("/") ? program : `/usr/local/bin/${program}`;

/** Why a session cannot start with this editor or chop, as the main process checks first, or null when it can. */
export function chopRequestProblem(request: OpenTerminalRequest, chop: MockChopInput | undefined, editor: MockEditorLaunch | undefined): string | null {
	// As the main process does: an editor starts as itself, with nothing else in the request.
	if (editor !== undefined && (chop !== undefined || request.agent !== undefined || startsOther(request)
		|| request.review !== undefined || request.resume !== undefined || request.restore !== undefined || request.name !== undefined)) {
		return "The editor starts on its own, not with an agent, setup, a workflow, an arena attempt, or a chop. The editor was not started.";
	}
	if (chop?.kind === "prompt" && (typeof request.agent !== "string" || startsOther(request))) return "A prompt goes to an agent from Settings only. Nothing was started.";
	if (chop?.kind === "command" && (request.agent !== undefined || startsOther(request))) {
		return "A chop runs in a shell, not with an agent, setup, a workflow, or an arena attempt. Nothing was started.";
	}
	return null;
}

export { reviewChopOf, workflowRequestReadable };

/** The checks of a request made before anything is looked up, in the main process's order. Answers the chop to start with. */
export function checkOpenRequest(request: OpenTerminalRequest, chop: MockChopInput | undefined, editor: MockEditorLaunch | undefined): { ok: true; chop: MockChopInput | undefined } | OpenRefusal {
	const problem = chopRequestProblem(request, chop, editor);
	if (problem !== null) return refusal("failed", problem);
	const reviewed = reviewChopOf(request, chop);
	if (!reviewed.ok) return reviewed;
	if (!workflowRequestReadable(request)) return refusal("failed", "The request for a workflow's agent cannot be read. Nothing was started.");
	return reviewed;
}

/** As the main process does: Timber says what an arena attempt runs, and the request never does. Null when the request asks for none. */
export function attemptOf(
	request: OpenTerminalRequest,
	arenaLaunch: (repository: string, worktree: string, arena: string, attempt: string) => ArenaLaunch,
): { ok: true; attempt: MockAttempt | null } | OpenRefusal {
	const wanted = request.arenaAttempt;
	if (wanted === undefined) return { ok: true, attempt: null };
	if (request.agent !== undefined || request.timberWorktreeSetup !== undefined || request.workflowAgent !== undefined || !isArenaName(wanted.arena) || !isAttemptLabel(wanted.attempt)) {
		return refusal("failed", "The request for an arena attempt cannot be read. Nothing was started.");
	}
	const launch = arenaLaunch(request.repository, request.worktree, wanted.arena, wanted.attempt);
	if (launch.outcome === "failed") return refusal("failed", launch.message);
	if (launch.outcome === "no-agent") return refusal("not-configured", `${wanted.attempt} is a manual attempt, so it has no agent to start. Open a terminal in it instead. Nothing was started.`);
	if (launch.cwd !== request.worktree) return refusal("failed", `Timber gives ${launch.cwd} as the folder of ${wanted.attempt}, not ${request.worktree}. Nothing was started.`);
	return { ok: true, attempt: { label: wanted.attempt, argv: launch.argv } };
}

/** The agent called `name` in Settings, Agents, or the answer that there is none. */
function agentCalled(agents: () => readonly AgentSetting[], name: string): { ok: true; agent: AgentSetting } | OpenRefusal {
	const agent = findAgent(agents(), name);
	if (agent === null) return refusal("not-configured", `No agent called "${name}" is set in Settings, Agents. Nothing was started.`);
	return { ok: true, agent };
}

/** The agent from Settings the request names, or null when it names none. */
export function agentOf(request: OpenTerminalRequest, agents: () => readonly AgentSetting[]): { ok: true; agent: AgentSetting | null } | OpenRefusal {
	if (request.agent === undefined) return { ok: true, agent: null };
	if (typeof request.agent !== "string") return refusal("not-configured", "The request names no agent. Nothing was started.");
	return agentCalled(agents, request.agent);
}

/** The command of a Timber setup the request asks for, from the Timber found now, or null when it asks for none. */
export function setupOf(request: OpenTerminalRequest, agent: AgentSetting | null, timber: () => TimberStatus): { ok: true; setup: string[] | null } | OpenRefusal {
	const worktreeSetup = request.timberWorktreeSetup;
	if (worktreeSetup === undefined) return { ok: true, setup: null };
	if (agent !== null || typeof worktreeSetup !== "object" || worktreeSetup === null
		|| (worktreeSetup.workflow !== undefined && !isWorkflowName(worktreeSetup.workflow))) return refusal("failed", "The request for Timber setup cannot be read. Nothing was started.");
	const status = timber();
	if (status.state !== "ready") return refusal("not-configured", "No usable Timber was found, so setup cannot start. Nothing was started.");
	return { ok: true, setup: [status.path, ...worktreeSetupArguments(request.worktree, worktreeSetup.workflow)] };
}

/**
 * The agent a workflow's agent request starts: what the workflow sets now,
 * never what the window saw, or else the one the person picked. Answers the
 * agent from Settings to start, which is `agent` unless the pick is used.
 */
export async function workflowLaunchOf(
	request: OpenTerminalRequest & { workflowAgent: { workflow: string; agent?: string } },
	agents: () => readonly AgentSetting[],
	workflows: (repository: string) => Promise<WorkflowList>,
): Promise<{ ok: true; launch: MockLaunch | null; agent: AgentSetting | null } | OpenRefusal> {
	const { workflowAgent } = request;
	const name = workflowAgent.workflow;
	const list = await workflows(request.repository).catch((error): WorkflowList => ({ ok: false, message: `${error instanceof Error ? error.message : String(error)}.` }));
	const workflow = list.ok ? list.workflows.find(candidate => candidate.name === name) : undefined;
	if (workflow?.agent.kind === "command") {
		const launch = { name, executable: workflow.agent.command, arguments: [...workflow.agent.args], command: `The agent command of the ${name} workflow`, section: "Timber's settings" };
		return { ok: true, launch, agent: null };
	}
	if (workflow?.agent.kind === "none") return refusal("not-configured", `The ${name} workflow now starts no agent (agent = false). Nothing was started.`);
	if (workflowAgent.agent !== undefined) {
		// Timber does not say the workflow sets an agent: the one the person picked starts, as the dialog showed it.
		const picked = agentCalled(agents, workflowAgent.agent);
		return picked.ok ? { ok: true, launch: null, agent: picked.agent } : picked;
	}
	if (!list.ok) return refusal("failed", `Could not read the agent of the ${name} workflow: ${list.message} Nothing was started.`);
	if (workflow === undefined) return refusal("not-configured", `Timber lists no workflow called "${name}" for ${request.repository} now. Nothing was started.`);
	return refusal("not-configured", `The ${name} workflow no longer sets an agent. Nothing was started. Start one from the "+" menu.`);
}

/** What did not start, for the answer that the worktree is not listed. */
export function notStartedWords(
	request: OpenTerminalRequest, chop: MockChopInput | undefined, editor: MockEditorLaunch | undefined, attempt: MockAttempt | null, agent: AgentSetting | null,
): string {
	if (editor) return "The editor was not started.";
	if (attempt) return `${attempt.label} was not started.`;
	if (agent) return `${agent.name} was not started.`;
	if (request.workflowAgent !== undefined) return `The agent of the ${request.workflowAgent.workflow} workflow was not started.`;
	if (request.timberWorktreeSetup) return "Setup was not started.";
	return chop?.kind === "command" ? `${chop.name} was not started.` : "No terminal was started.";
}

/**
 * As the main process reads them: a conversation only as a UUID and for an
 * agent from Settings, a name only cleaned, and neither for a Timber command,
 * an arena attempt, or a workflow's own agent.
 */
export function restoredNamesOf(
	request: OpenTerminalRequest, chop: MockChopInput | undefined, agent: AgentSetting | null, setup: string[] | null, attempt: MockAttempt | null,
): { resume: string | null; savedName: string | null; restored: RestoreTag | null } {
	const resume = agent !== null && isConversationId(request.resume) ? request.resume : null;
	const ownNamed = setup === null && attempt === null && (agent !== null || request.workflowAgent === undefined);
	const savedName = chop === undefined && ownNamed ? cleanSessionName(request.name) : null;
	const restored = ownNamed && isRestoreTag(request.restore) ? { worktree: request.restore.worktree, index: request.restore.index } : null;
	return { resume, savedName, restored };
}

/** The program to start: the agent from Settings, the editor, or else the workflow's own agent, or null for a shell. */
export function launchOf(editor: MockEditorLaunch | undefined, agent: AgentSetting | null, workflowLaunch: MockLaunch | null): { ok: true; launch: MockLaunch | null } | OpenRefusal {
	if (agent) {
		const built = agentCommand(agent);
		if (!built.ok) return refusal("failed", `${built.message} Change it in Settings, Agents. Nothing was started.`);
		return { ok: true, launch: { name: agent.name, executable: built.executable, arguments: built.arguments, command: `The command of ${agent.name}`, section: "Settings, Agents" } };
	}
	if (editor) return { ok: true, launch: { name: editor.name, executable: editor.executable, arguments: editor.arguments, command: "The editor command", section: "Settings, Editor" } };
	return { ok: true, launch: workflowLaunch };
}

/** How a launch is named when it cannot start: the editor, the agent from Settings, or the workflow's agent. */
export const launchWhat = (launch: MockLaunch, editor: MockEditorLaunch | undefined, agent: AgentSetting | null): string =>
	editor ? "the editor" : agent ? launch.name : `the agent of the ${launch.name} workflow`;

/**
 * The shell and arguments a launch starts as, or why it cannot start: a
 * relative path, or an executable acted out as `missing` from the PATH.
 * A plain pretend shell without a launch.
 */
export function launchedShell(
	launch: MockLaunch | null, editor: MockEditorLaunch | undefined, agent: AgentSetting | null, missing: readonly string[],
): { ok: true; shell: string; args: string[] } | { ok: false; result: OpenTerminalResult } {
	if (launch === null) return { ok: true, shell: "/bin/mock-shell", args: [] };
	const command = describeCommandLine([launch.executable, ...launch.arguments]);
	if (!launch.executable.startsWith("/") && /[\\/]/.test(launch.executable)) {
		return {
			ok: false,
			result: {
				outcome: "failed",
				command,
				message: `${launch.command} starts with the relative path ${launch.executable}. Use a command found on the PATH, or a full path, in ${launch.section}.`,
			},
		};
	}
	if (missing.includes(launch.executable)) {
		return {
			ok: false,
			result: {
				outcome: "not-found",
				command,
				executable: launch.executable,
				message: `Could not start ${launchWhat(launch, editor, agent)}. ${notFoundOnPath([launch.executable], MOCK_PATH, ":")} A change to PATH needs a restart of the app, or use the full path in ${launch.section}.`,
			},
		};
	}
	return { ok: true, shell: onPath(launch.executable), args: launch.arguments };
}

/**
 * The arguments an agent from Settings starts with, and the conversation it
 * is in: the one asked for, when it is still there, or a new one.
 */
export function agentStartOf(
	agent: AgentSetting, launch: MockLaunch, args: string[], resume: string | null, gone: readonly string[],
): { resumable: ResumableAgent | null; conversation: string | null; args: string[] } {
	// An agent picked for the row in Settings takes the place of the name, as in the main process. Its config folder changes nothing here: there are no folders in the browser.
	const resumable = resumableAgent(launch.executable, launch.arguments, null, agent.agent);
	if (resumable === null) return { resumable, conversation: null, args };
	if (resume !== null && !gone.includes(resume)) return { resumable, conversation: resume, args: agentStartArguments(resumable, args, { resume }) };
	// A fresh Codex or Cursor CLI has no id of the app's choosing; this one stands in for what the main process reads from its files at quit.
	const conversation = conversationId();
	return { resumable, conversation, args: agentStartArguments(resumable, args, { fresh: conversation }) };
}

/** The shell and arguments of a session: Timber's setup command or the arena attempt's take the place of the launch's. */
export function commandOf(launched: { shell: string; args: string[] }, setup: string[] | null, attempt: MockAttempt | null): { shell: string; args: string[] } {
	if (attempt) {
		const [program, ...rest] = attempt.argv as [string, ...string[]];
		return { shell: onPath(program), args: rest };
	}
	if (setup) {
		const [shell, ...args] = setup as [string, ...string[]];
		return { shell, args };
	}
	return launched;
}

/** What a new session is made from, once the request is read. */
export interface MockSessionParts {
	chop: MockChopInput | undefined;
	editor: MockEditorLaunch | undefined;
	launch: MockLaunch | null;
	attempt: MockAttempt | null;
	agent: AgentSetting | null;
	setup: string[] | null;
	savedName: string | null;
	shell: string;
	args: string[];
}

/** The kind of session the parts start. */
export function sessionKindOf(parts: Pick<MockSessionParts, "editor" | "launch" | "attempt" | "setup">): TerminalSession["kind"] {
	if (parts.editor) return "editor";
	if (parts.launch || parts.attempt) return "agent";
	return parts.setup ? "timber" : "terminal";
}

/** The name a new session is given before it is made unique: the chop's, the attempt's, setup's, the saved one, or as the preferences name it. */
export function sessionBaseNameOf(request: OpenTerminalRequest, parts: MockSessionParts, branch: string | null, naming: () => SessionNaming): string {
	const { chop, attempt, launch } = parts;
	if (chop?.kind === "command") return chop.name;
	if (attempt) return attempt.label;
	if (request.timberWorktreeSetup) return WORKTREE_SETUP_SESSION_NAME;
	return parts.savedName ?? sessionNameBase(naming(), launch ? launch.name : "Terminal", branch, launch !== null);
}

/** A new running session in `worktree`, named apart from the names `taken` there. */
export function sessionOf(id: string, request: OpenTerminalRequest, worktree: Worktree, parts: MockSessionParts, taken: string[], naming: () => SessionNaming): TerminalSession {
	const { chop, shell, args } = parts;
	// No file is followed in the browser: the pretend executable's own name gives its agent.
	const program = parts.launch || parts.attempt ? agentProgram(shell, null, parts.agent?.agent) : null;
	return {
		id,
		kind: sessionKindOf(parts),
		name: defaultSessionName(sessionBaseNameOf(request, parts, worktree.branch, naming), taken),
		repository: request.repository,
		worktree: worktree.id,
		path: worktree.path,
		shell,
		command: describeCommandLine([shell, ...args]),
		state: { kind: "running" },
		status: null,
		children: [],
		...(program !== null ? { program } : {}),
		...(chop?.kind === "prompt" ? { prompt: { state: "pending" as const, ...(chop.review ? { what: "review" as const } : {}) } } : {}),
	};
}

/** The note that the conversation asked for is gone, when an agent from Settings starts a new one instead. */
export const resumeNoteOf = (agent: AgentSetting | null, resume: string | null, conversation: string | null): string =>
	agent !== null && resume !== null && conversation !== resume ? conversationMissingNote(agent.name) : "";

/** What a new agent or shell session first prints, before its prompt. */
export function greetingOf(session: TerminalSession, parts: Pick<MockSessionParts, "launch" | "attempt">, note: string): string {
	const greeting = parts.launch || parts.attempt
		? `A pretend ${session.name} in ${session.path}, started as ${session.command}. Nothing runs in the browser. Try exit.\r\n`
		: `A pretend shell in ${session.path}. Try pwd, clear, or exit.\r\n`;
	// A pretend agent asks for bracketed paste, as Claude Code and Codex do, so a pasted review keeps its line breaks.
	return `${note}${greeting}${parts.launch ? "\x1b[?2004h" : ""}`;
}

/** The acted state of a new session, as it starts. */
export function actedOf(
	session: TerminalSession, request: OpenTerminalRequest, parts: Pick<MockSessionParts, "chop" | "launch" | "attempt" | "agent" | "savedName">,
	started: { resumable: ResumableAgent | null; conversation: string | null }, restored: RestoreTag | null, terminalBase: string,
): Acted {
	const { chop, launch, attempt } = parts;
	return {
		session: restored === null ? session : { ...session, restored }, scrollback: createScrollback(), line: "", typed: "", size: { cols: request.cols, rows: request.rows }, drawn: 0,
		scanner: createStatusScanner(), records: createStatusRecords(), answers: [], pasteMode: createPasteModeScanner(), pasted: [], prompts: [],
		agent: parts.agent?.name ?? null, launchName: attempt ? attempt.label : launch ? launch.name : "", resumable: started.resumable, conversation: started.conversation,
		renamed: parts.savedName !== null, terminalBase, restored,
		waiting: chop?.kind === "prompt" ? { text: chop.text, review: chop.review === true } : null,
		attempt: attempt != null && session.kind === "agent",
	};
}

export function createMockTerminals(
	findWorktree: (repository: string, path: string) => Worktree | null,
	agents: () => readonly AgentSetting[] = () => [],
	timber: () => TimberStatus = () => ({ state: "not-found", source: "path", path: null }),
	sessionNaming: () => SessionNaming = () => "plain",
	arenaLaunch: (repository: string, worktree: string, arena: string, attempt: string) => ArenaLaunch = () => ({ outcome: "failed", message: "Arena attempts cannot start here. Nothing was started." }),
	workflows: (repository: string) => Promise<WorkflowList> = async () => ({ ok: false, message: "Workflows cannot be read here." }),
	options: MockTerminalOptions = {},
): TerminalCapabilities & TerminalControls & ChopTerminals & { attendSessions(attention: Attention): void } {
	const sessions = new Map<string, Acted>();
	const output = new Set<(output: TerminalOutput) => void>();
	const changes = new Set<(change: TerminalChange) => void>();
	const quitListeners = new Set<(live: number) => void>();
	const sleepListeners = new Set<(slept: SessionsSlept) => void>();
	let failing: Exclude<OpenTerminalResult, { outcome: "opened" }> | null = null;
	let missing: readonly string[] = [];
	let confirmed = false;
	let worktreeSetupExit: number | null = 0;
	let clipboard = "";
	const links: string[] = [];
	const storage = options.savedSessions ?? memorySessionStorage();
	// What the last run saved, read once, as the main process reads sessions.json at launch.
	let saved: SavedSessions | null = (() => {
		const text = storage.read();
		const read = text === null ? null : parseSavedSessions(text);
		return read?.ok && Object.keys(read.saved.worktrees).length > 0 ? read.saved : null;
	})();
	// What became of those in this run, so the save keeps what did not open again, as the main process does.
	const carry = createSavedCarry(saved);
	let goneConversations: readonly string[] = [];
	// The shown chip of each worktree and the selected worktree, from what the window attends to.
	const shown: Record<string, string> = {};
	let selectedId: string | null = null;
	let opening = 0;
	let mostOpening = 0;
	let holdAgents = false;
	const unsaved = new Set<string>();

	/** A running terminal or agent session as the save keeps it, or null for any other. */
	function liveOf(acted: Acted): LiveSession | null {
		const { session } = acted;
		if (session.state.kind !== "running" || (session.kind !== "terminal" && session.kind !== "agent")) return null;
		return { id: session.id, worktree: session.worktree, kind: session.kind, agent: acted.agent, conversation: acted.conversation, name: acted.renamed ? session.name : null, restored: acted.restored };
	}

	function saveSessions(): void {
		// One left out of saves still sleeps as any other does; only the save skips it.
		const running = [...sessions.values()].filter(acted => !unsaved.has(acted.session.id)).flatMap(acted => liveOf(acted) ?? []);
		storage.write(serializeSavedSessions(buildSavedSessions(running, shown, selectedId, carry)));
	}

	/**
	 * A session as it would sleep. With `attempts`, an arena attempt's agent sleeps as its agent typed into a Terminal
	 * chip, in a conversation the pretend agent began, as the main process finds it in the agent's own files.
	 */
	function sleepingOf(acted: Acted, attempts: boolean): LiveSession | null {
		const live = liveOf(acted);
		const program = acted.session.program ?? null;
		if (live === null || !attempts || !acted.attempt || program === null) return live;
		acted.conversation ??= conversationId();
		return { ...live, kind: "terminal", agent: null, conversation: acted.conversation, typed: { program, row: null, executable: program } };
	}

	/** Why a session could not be put to sleep now, as the main process tells it: an agent must know its conversation. */
	function sleepRefusal(id: string, attempts = false): string | null {
		const acted = sessions.get(id);
		const live = acted === undefined ? null : sleepingOf(acted, attempts);
		if (live === null) return SLEEP_REFUSALS.notRunning;
		return live.kind === "agent" && live.conversation === null ? SLEEP_REFUSALS.conversation : null;
	}

	const later = (task: () => void) => void Promise.resolve().then(task);
	const live = () => [...sessions.values()].filter(acted => acted.session.state.kind === "running").length;
	const prompt = (acted: Acted) => acted.session.kind !== "terminal" ? "\x1b[35m>\x1b[0m " : `\x1b[32m${acted.session.path.split("/").at(-1)}\x1b[0m $ `;

	function print(acted: Acted, data: string): void {
		acted.pasteMode.scan(data);
		// What the program prints is read for status first, as the main process does.
		let statusChanged = false;
		for (const event of acted.scanner.scan(data)) {
			if (event.type === "probe") {
				if (acted.session.state.kind === "running") acted.answers.push(PROBE_ANSWER);
			} else if (acted.records.apply(event)) statusChanged = true;
		}
		if (statusChanged && acted.session.state.kind === "running") {
			// Stamped as the main process does: when it became Working, kept while it works, which the spread carries.
			acted.session = withWorkingSince(null, { ...acted.session, ...recordsForWindow(acted.records) }, Date.now());
			announce({ id: acted.session.id, session: acted.session });
		}
		const seq = acted.scrollback.append(data);
		const part = { id: acted.session.id, seq, data };
		later(() => {
			for (const listener of [...output]) listener(part);
		});
	}

	function announce(change: TerminalChange): void {
		const copy = structuredClone(change);
		later(() => {
			for (const listener of [...changes]) listener(copy);
		});
	}

	function end(acted: Acted, exitCode: number): void {
		if (acted.session.state.kind !== "running") return;
		acted.records.exited();
		acted.pasteMode.reset();
		const unsent = acted.waiting;
		acted.waiting = null;
		const dropped = unsent === null ? {} : { prompt: { state: "not-sent" as const, message: promptEndedMessage(acted.session.name, unsent.review ? "review" : "prompt"), ...(unsent.review ? { what: "review" as const } : {}) } };
		// An agent or a terminal editor goes on as the person's shell in the same session, as the main process has it do.
		if (acted.session.kind === "agent" || acted.session.kind === "editor") {
			const endedAgent: EndedAgent = {
				name: acted.launchName, agent: acted.agent, program: acted.session.program ?? null, resumable: acted.resumable, conversation: acted.conversation,
				command: acted.session.command, exitCode, signal: null,
			};
			acted.records = createStatusRecords();
			acted.scanner = createStatusScanner();
			acted.agent = null;
			acted.resumable = null;
			acted.conversation = null;
			acted.line = "";
			const shell = "/bin/mock-shell";
			print(acted, agentEndedNote(acted.launchName, endedAgent, acted.session.path));
			const { program: _agentProgram, ...shellSession } = acted.session;
			// Only an agent leaves its mark on the shell; an editor that quit leaves a plain shell.
			const mark = acted.session.kind === "agent" ? { endedAgent } : {};
			// A chip shows what runs in it now: an agent's chip is a numbered terminal's, unless the person renamed it.
			const taken = [...sessions.values()].filter(other => other !== acted && other.session.worktree === acted.session.worktree).map(other => other.session.name);
			const name = acted.session.kind === "agent" && !acted.renamed ? defaultSessionName(acted.terminalBase, taken) : acted.session.name;
			acted.session = withWorkingSince(null, { ...shellSession, name, kind: "terminal", shell, command: describeCommandLine([shell]), state: { kind: "running" }, status: null, children: [], ...mark, ...dropped }, Date.now());
			announce({ id: acted.session.id, session: acted.session });
			print(acted, prompt(acted));
			return;
		}
		const { typed: _typedMark, ...ending } = acted.session;
		acted.session = withWorkingSince(null, { ...ending, state: { kind: "exited", exitCode, signal: null }, ...recordsForWindow(acted.records), ...dropped }, Date.now());
		announce({ id: acted.session.id, session: acted.session });
	}

	/**
	 * An agent's turn that opens a pull request with `gh pr create`: it works,
	 * the pull request opens on the pretend host, and then it is done. Nothing
	 * local changes, so only the turn's end tells the window to look (issue 495).
	 */
	function actOutTurn(acted: Acted): void {
		print(acted, `\r\n${osc7501(`state=working:msg=${base64("Opening a pull request")}`)}`);
		later(() => {
			if (acted.session.state.kind !== "running") return;
			const link = options.openPullRequest?.(acted.session.repository, acted.session.path) ?? null;
			print(acted, `${link ?? "mock gh: no pull request was opened"}\r\n${osc7501("state=done")}`);
			print(acted, prompt(acted));
		});
	}

	/** The agent a command starts in a Terminal chip, found by the same rule as the real one, so agent rows count too. */
	function agentTyped(acted: Acted, command: string): TypedMark | null {
		const argv = command.trim().split(/\s+/).filter(Boolean);
		if (argv.length === 0) return null;
		const process = { pid: 1, parent: 0, argv, realPath: null, cwd: acted.session.path, environment: null, startedAt: null, startTicks: null };
		const found = typedAgent([process], agents());
		return found === null ? null : { program: found.program, executable: found.executable };
	}

	/** A line typed to the pretend agent: exit or /exit leaves it, and the shell goes on. */
	function typeToAgent(acted: Acted, typed: TypedMark, name: string | undefined): void {
		if (name === "exit" || name === "/exit") {
			const { typed: _left, ...shell } = acted.session;
			acted.session = shell;
			announce({ id: acted.session.id, session: acted.session });
			print(acted, `\r\n${prompt(acted)}`);
			return;
		}
		print(acted, `\r\nA pretend ${agentById(typed.program).name} heard that. Type exit to leave it.\r\n`);
	}

	/** Starts the pretend agent a Terminal chip's command names, if it names one. True when it did. */
	function startTyped(acted: Acted, command: string): boolean {
		if (acted.session.kind !== "terminal" || acted.session.state.kind !== "running") return false;
		const typed = agentTyped(acted, command);
		if (typed === null) return false;
		acted.session = { ...acted.session, typed };
		announce({ id: acted.session.id, session: acted.session });
		print(acted, `\r\nA pretend ${agentById(typed.program).name} typed in the browser. Type exit to leave it.\r\n`);
		return true;
	}

	function run(acted: Acted, command: string): void {
		const [name] = command.trim().split(/\s+/);
		if (acted.session.typed !== undefined) {
			typeToAgent(acted, acted.session.typed, name);
			return;
		}
		if (startTyped(acted, command)) return;
		if (name === "exit") {
			print(acted, "\r\n");
			end(acted, 0);
			return;
		}
		if (acted.session.kind === "agent" && command.trim().split(/\s+/).slice(0, 3).join(" ") === "gh pr create") {
			actOutTurn(acted);
			return;
		}
		if (name === "subagents" && command.trim().split(/\s+/)[1] === "clear") print(acted, `\r\n${SUBAGENT_CLEAR}cleared the tasks\r\n`);
		else if (name === "clear") print(acted, "\x1b[2J\x1b[H");
		else if (name !== undefined && Object.hasOwn(PRINTED, name)) print(acted, `\r\n${PRINTED[name]!(acted, command.trim().split(/\s+/).slice(1))}`);
		else if (name === "subagents") print(acted, `\r\n${SUBAGENT_REPORTS}acted out four tasks; type "subagents clear" to clear them\r\n`);
		else if (name) print(acted, `\r\nmock shell: ${name}: acted out in the browser, nothing runs\r\n`);
		else print(acted, "\r\n");
		print(acted, prompt(acted));
	}

	function type(acted: Acted, data: string): void {
		acted.typed += data;
		for (const character of data) {
			if (character === "\r") {
				run(acted, acted.line);
				acted.line = "";
				if (acted.session.state.kind !== "running") return;
			} else if (character === "\x7f") {
				if (acted.line.length > 0) {
					acted.line = acted.line.slice(0, -1);
					print(acted, "\b \b");
				}
			} else if (character >= " ") {
				acted.line += character;
				print(acted, character);
			}
		}
	}

	/** Start a session as the main process would. With `chop`, a pretend shell named after the chop, with the chop's text typed in. */
	async function open(request: OpenTerminalRequest, chop?: MockChopInput, editor?: MockEditorLaunch): Promise<OpenTerminalResult> {
		if (failing) return structuredClone(failing);
		const checked = checkOpenRequest(request, chop, editor);
		if (!checked.ok) return checked.result;
		chop = checked.chop;
		const arena = attemptOf(request, arenaLaunch);
		if (!arena.ok) return arena.result;
		const picked = agentOf(request, agents);
		if (!picked.ok) return picked.result;
		const setupRead = setupOf(request, picked.agent, timber);
		if (!setupRead.ok) return setupRead.result;
		// The agent to start: from Settings, or what the workflow sets now, never what the window saw. Timber is asked only for a workflow's agent.
		const { workflowAgent } = request;
		const chosen = workflowAgent === undefined ? { ok: true as const, launch: null, agent: picked.agent } : await workflowLaunchOf({ ...request, workflowAgent }, agents, workflows);
		if (!chosen.ok) return chosen.result;
		const { attempt } = arena;
		const { setup } = setupRead;
		const { agent } = chosen;
		const worktree = findWorktree(request.repository, request.worktree);
		if (!worktree) return { outcome: "not-listed", message: `Timber lists no worktree at ${request.worktree} in ${request.repository}. ${notStartedWords(request, chop, editor, attempt, agent)} Refresh the list.` };
		const { resume, savedName, restored } = restoredNamesOf(request, chop, agent, setup, attempt);
		const launched = launchOf(editor, agent, chosen.launch);
		if (!launched.ok) return launched.result;
		const { launch } = launched;
		const shelled = launchedShell(launch, editor, agent, missing);
		if (!shelled.ok) return shelled.result;
		const started = agent ? agentStartOf(agent, launch!, shelled.args, resume, goneConversations) : { resumable: null, conversation: null, args: shelled.args };
		const { shell, args } = commandOf({ shell: shelled.shell, args: started.args }, setup, attempt);
		const taken = [...sessions.values()].filter(acted => acted.session.worktree === worktree.id).map(acted => acted.session.name);
		const parts: MockSessionParts = { chop, editor, launch, attempt, agent, setup, savedName, shell, args };
		const session = sessionOf(`mock-terminal-${++lastId}`, request, worktree, parts, taken, sessionNaming);
		const acted = actedOf(session, request, parts, started, restored, sessionNameBase(sessionNaming(), "Terminal", worktree.branch, false));
		sessions.set(session.id, acted);
		announce({ id: session.id, session: acted.session });
		greet(acted, request, parts, resumeNoteOf(agent, resume, started.conversation));
		return { outcome: "opened", session: structuredClone(acted.session) };
	}

	/** What a new session prints first, and the chop it starts with, as the main process starts them. */
	function greet(acted: Acted, request: OpenTerminalRequest, parts: MockSessionParts, note: string): void {
		const { session } = acted;
		if (request.timberWorktreeSetup) {
			const exitCode = worktreeSetupExit;
			print(acted, `A pretend setup in ${session.path}, started as ${session.command}. Nothing runs in the browser.\r\n${exitCode ? MOCK_SETUP_FAILURE : ""}`);
			if (exitCode !== null) later(() => end(acted, exitCode));
			return;
		}
		if (parts.editor) {
			print(acted, `A pretend ${parts.editor.name} in ${session.path}, started as ${session.command}. Nothing runs in the browser. Try exit.\r\n`);
			return;
		}
		print(acted, `${greetingOf(session, parts, note)}${prompt(acted)}`);
		startChop(acted, parts.chop);
	}

	/** Start the chop a session was opened with. */
	function startChop(acted: Acted, chop: MockChopInput | undefined): void {
		// The pretend shell never asks for bracketed paste, so a chop is typed line by line, as into dash or PowerShell.
		// The pretend agent is ready at once, unless held: bracketed paste is on and nothing more is printed. The prompt goes a moment later.
		if (chop?.kind === "prompt" && !holdAgents) later(() => sendWaiting(acted));
		if (chop?.kind === "command") {
			const bytes = chopRunBytes(chop.text, acted.pasteMode.on());
			if (bytes === null) print(acted, `\r\n\x1b[2m${CHOP_NOT_TYPED}\x1b[0m\r\n`);
			else type(acted, bytes);
		}
	}

	/** Send an agent the prompt or review it waits for, as the main process does once it is ready: a review with no Enter. */
	function sendWaiting(acted: Acted): void {
		const waiting = acted.waiting;
		if (waiting === null || acted.session.state.kind !== "running" || !sessions.has(acted.session.id)) return;
		acted.waiting = null;
		const sent = deliver(acted, waiting.text, !waiting.review);
		const tag = waiting.review ? { what: "review" as const } : {};
		acted.session = { ...acted.session, prompt: sent.outcome === "pasted" ? { state: "sent", ...tag } : { state: "not-sent", message: sent.message, ...tag } };
		announce({ id: acted.session.id, session: acted.session });
	}

	/** Paste text in, as the main process's `deliver` does, and with `enter`, Enter after it. */
	function deliver(acted: Acted, text: string, enter: boolean): PasteResult {
		const problem = pasteProblem(text);
		if (problem !== null) return { outcome: "refused", message: problem };
		const bytes = promptBytes(text, acted.pasteMode.on());
		if (bytes === null) return { outcome: "not-ready", message: PASTE_NOT_READY };
		acted.pasted.push(text);
		acted.typed += bytes.paste;
		// Shown in the pretend input, line by line, and not run until Enter.
		acted.line += text;
		print(acted, text.replace(/\n/g, "\r\n"));
		if (enter) {
			acted.prompts.push(text);
			// The pretend program takes the whole paste as one line.
			acted.typed += bytes.enter;
			print(acted, "\r\n");
			acted.line = "";
			print(acted, prompt(acted));
		}
		return { outcome: "pasted" };
	}

	return {
		listTerminals: async () => [...sessions.values()].map(acted => structuredClone(acted.session)),
		async forgetSavedSessions(worktrees) {
			carry.forget(worktrees);
		},
		async dropSavedSession(tag) {
			if (isRestoreTag(tag)) carry.free(tag);
		},
		async sleepable(ids) {
			return Object.fromEntries(ids.map(id => [id, sleepRefusal(id)]));
		},
		async sleepSessions(request) {
			const attempts = request.attempts === true;
			const refusals = request.sessions.map(id => ({ id, refusal: sleepRefusal(id, attempts) }));
			if (request.snooze !== undefined) {
				const full = !carry.room(request.snooze, request.sessions.map(id => sessions.get(id)?.restored ?? null));
				if (full || refusals.some(item => item.refusal !== null)) {
					return refusals.map(({ id, refusal }) => ({ id, outcome: "kept" as const, reason: refusal ?? (full ? SLEEP_REFUSALS.full : SLEEP_REFUSALS.others) }));
				}
			}
			const outcomes: SleepOutcome[] = refusals.map(({ id, refusal }) => {
				const live = refusal === null ? sleepingOf(sessions.get(id)!, attempts) : null;
				if (live === null) return { id, outcome: "kept", reason: refusal ?? SLEEP_REFUSALS.notRunning };
				const saved = { ...savedSessionOf(live), asleep: true as const };
				const tag = carry.put(live.worktree, saved, live.restored ?? null);
				return tag === null ? { id, outcome: "kept", reason: SLEEP_REFUSALS.full } : { id, outcome: "asleep", tag, saved };
			});
			const all = outcomes.every(outcome => outcome.outcome === "asleep");
			if (request.snooze !== undefined && all) carry.snooze(request.snooze, true);
			const slept = outcomes.flatMap(outcome => outcome.outcome === "asleep" ? [{ id: outcome.id, tag: outcome.tag, saved: outcome.saved }] : []);
			const told: SessionsSlept = structuredClone({ slept, snoozed: all ? request.snooze ?? null : null });
			// Told before the sessions close, as the main process does.
			for (const listener of [...sleepListeners]) listener(told);
			for (const { id } of slept) {
				sessions.delete(id);
				announce({ id, session: null });
			}
			return outcomes;
		},
		async setSnoozed(worktree, snoozed) {
			carry.snooze(worktree, snoozed);
		},
		async moveSavedSessions(from, to) {
			return carry.move(from, to);
		},
		onSessionsSlept(listener) {
			sleepListeners.add(listener);
			return () => void sleepListeners.delete(listener);
		},
		async takeSavedSessions() {
			const taken = saved;
			saved = null;
			return taken === null ? null : structuredClone(taken);
		},
		attendSessions(attention) {
			if (attention.selected === null) return;
			selectedId = attention.selected.id;
			if (attention.session !== null) shown[attention.selected.id] = attention.session;
		},
		saveSessionsNow: () => saveSessions(),
		leaveOutOfSave(id) {
			unsaved.add(id);
		},
		missingConversations(ids) {
			goneConversations = [...ids];
		},
		conversationOf: id => sessions.get(id)?.conversation ?? null,
		mostOpeningAtOnce: () => mostOpening,
		holdNewAgents(hold) {
			holdAgents = hold;
		},
		agentReady(id) {
			const acted = sessions.get(id);
			if (acted) sendWaiting(acted);
		},
		openTerminal(request) {
			// Straight through when nothing is held back or counted, so a session starts as soon as it would without saved sessions.
			if (!options.terminalMilliseconds && !isRestoreTag(request.restore)) return open(request);
			return (async () => {
				opening += 1;
				mostOpening = Math.max(mostOpening, opening);
				try {
					if (options.terminalMilliseconds) await new Promise(resolve => setTimeout(resolve, options.terminalMilliseconds));
					// As the main process does: what came of opening a saved session tells the save whether to keep the saved one.
					let result: OpenTerminalResult;
					try {
						result = await open(request);
					} catch (error) {
						if (isRestoreTag(request.restore)) carry.miss(request.restore);
						throw error;
					}
					if (isRestoreTag(request.restore)) {
						if (result.outcome === "opened" || result.outcome === "not-configured") carry.settle(request.restore);
						else carry.miss(request.restore);
					}
					return result;
				} finally {
					opening -= 1;
				}
			})();
		},
		openChopTerminal: (request, chop) => open(request, chop),
		openEditorTerminal: (request, editor) => open(request, undefined, editor),
		sendPrompt(id, repository, worktreePath, text) {
			const acted = sessions.get(id);
			if (!acted || acted.session.state.kind !== "running") return { outcome: "gone", message: "The session has ended." };
			if (acted.session.kind !== "agent" || acted.session.path !== worktreePath || acted.session.repository !== repository) return { outcome: "not-agent", message: "That session is not an agent of this worktree." };
			if (acted.waiting !== null) return { outcome: "not-ready", message: PROMPT_STILL_STARTING };
			return deliver(acted, text, true);
		},
		sessionById: id => {
			const acted = sessions.get(id);
			return acted ? structuredClone(acted.session) : null;
		},
		promptsSentTo: id => [...(sessions.get(id)?.prompts ?? [])],
		async renameTerminal(id, name) {
			const acted = sessions.get(id);
			const clean = cleanSessionName(name);
			if (!acted || clean === null) return null;
			acted.renamed = true;
			if (clean !== acted.session.name) {
				acted.session = { ...acted.session, name: clean };
				announce({ id, session: acted.session });
			}
			return structuredClone(acted.session);
		},
		readTerminal: async id => sessions.get(id)?.scrollback.snapshot() ?? null,
		drawnTerminal(id, seq) {
			const acted = sessions.get(id);
			if (acted) acted.drawn = Math.max(acted.drawn, seq);
		},
		drawnUpTo: id => sessions.get(id)?.drawn ?? 0,
		endWorktreeSetups(exitCode) {
			worktreeSetupExit = exitCode;
		},
		writeTerminal(id, data) {
			const acted = sessions.get(id);
			if (acted && acted.session.state.kind === "running") type(acted, data);
		},
		async pasteTerminal(id, text) {
			const acted = sessions.get(id);
			if (!acted || acted.session.state.kind !== "running") return { outcome: "gone", message: "The session has ended." };
			// As the main process does: an agent still waiting for the text it was started with may be on a first-run screen.
			if (acted.waiting !== null) return { outcome: "not-ready", message: PROMPT_STILL_STARTING };
			return deliver(acted, text, false);
		},
		pastedInto: id => [...(sessions.get(id)?.pasted ?? [])],
		printInto(id, data) {
			const acted = sessions.get(id);
			if (acted && acted.session.state.kind === "running") print(acted, data);
		},
		resizeTerminal(id, cols, rows) {
			const acted = sessions.get(id);
			if (acted && acted.session.state.kind === "running") acted.size = { cols, rows };
		},
		async closeTerminal(id) {
			if (!sessions.delete(id)) return;
			announce({ id, session: null });
		},
		onTerminalOutput(listener) {
			output.add(listener);
			return () => void output.delete(listener);
		},
		onTerminalChanged(listener) {
			changes.add(listener);
			return () => void changes.delete(listener);
		},
		onQuitRequested(listener) {
			quitListeners.add(listener);
			return () => void quitListeners.delete(listener);
		},
		async confirmQuit() {
			// As the main process does: the sessions are saved while they still run, then ended.
			if (!confirmed) saveSessions();
			confirmed = true;
			for (const id of [...sessions.keys()]) {
				sessions.delete(id);
				announce({ id, session: null });
			}
		},
		// As the main process looks: a relative path cannot start, a missing executable is not found, the rest is on MOCK_PATH.
		locateAgents: async () => agents().map(agent => {
			const built = agentCommand(agent);
			const lookup: AgentLookup = !built.ok ? { state: "unusable", message: built.message }
				: !built.executable.startsWith("/") && /[\\/]/.test(built.executable)
					? { state: "unusable", message: `Starts with the relative path ${built.executable}, which the app does not start. Use a command found on the PATH, or a full path.` }
					: missing.includes(built.executable) ? { state: "not-found" }
					: { state: "found", path: built.executable.startsWith("/") ? built.executable : `/usr/local/bin/${built.executable}` };
			return { name: agent.name, command: agent.command, lookup };
		}),
		writeClipboard: async text => {
			clipboard = text;
		},
		readClipboard: async () => clipboard === "" ? null : clipboard,
		async openLink(url) {
			if (!isWebLink(url)) return false;
			links.push(url);
			return true;
		},
		requestQuit() {
			const count = live();
			if (confirmed || (count === 0 && (options.unsavedFiles?.() ?? 0) === 0)) {
				// Quitting at once saves what runs, which is nothing, so closed sessions stay closed.
				if (!confirmed) saveSessions();
				confirmed = true;
				return true;
			}
			for (const listener of [...quitListeners]) listener(count);
			return false;
		},
		quitConfirmed: () => confirmed,
		endTerminal(id, exitCode) {
			const acted = sessions.get(id);
			if (acted) end(acted, exitCode);
		},
		typedInto: id => sessions.get(id)?.typed ?? "",
		terminalSize: id => {
			const acted = sessions.get(id);
			return acted ? { ...acted.size } : null;
		},
		failTerminals(result) {
			failing = result;
		},
		missingExecutables(executables) {
			missing = [...executables];
		},
		openedLinks: () => [...links],
		agentStatus(id, report) {
			const acted = sessions.get(id);
			if (acted && acted.session.state.kind === "running") print(acted, `\x1b]7501;${report}\x1b\\`);
		},
		probeAnswers: id => [...(sessions.get(id)?.answers ?? [])],
	};
}
