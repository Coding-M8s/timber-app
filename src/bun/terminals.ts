import { accessSync, constants, realpathSync } from "node:fs";
import { type ArenaLaunch, isArenaName, isAttemptLabel } from "../shared/arenas";
import { homedir } from "node:os";
import { type AgentSetting, agentCommand, conversationsOf, expandConfigFolder, findAgent, rowAgent } from "../shared/agent";
import type { AgentLocation, AgentLookup } from "../shared/agent-lookup";
import { type AgentId, type ConversationStore, agentByExecutable, agentById } from "../shared/agent-registry";
import { type ResumableAgent, agentProgram, agentStartArguments, conversationMissingNote, resumableAgent, resumeCommand, typedShellNote } from "../shared/agent-resume";
import { describeCommandLine } from "../shared/command-line";
import type { TimberStatus, Worktree } from "../shared/model";
import {
	type EndedAgent, type OpenTerminalRequest, type OpenTerminalResult, type PasteModeScanner, type PasteResult, type PromptDelivery, type ResumeOffer, type Scrollback, type SessionNaming, type TerminalChange, type TerminalOutput, type TerminalSession,
	type TerminalSnapshot, TERMINAL_UNSUPPORTED_REASON, WORKTREE_SETUP_SESSION_NAME, clampTerminalSize, cleanSessionName, createScrollback, defaultSessionName, pickShell, sessionNameBase,
	pickWindowsShell, agentEndedNote, agentResumedNote, PASTE_NOT_READY, CHOP_NOT_TYPED, chopRunBytes, createPasteModeScanner, pasteProblem, promptBytes,
} from "../shared/terminal";
import { recordsForWindow } from "../shared/session-status";
import { PROMPT_BUSY_MILLISECONDS, PROMPT_ENTER_MILLISECONDS, PROMPT_QUIET_MILLISECONDS, PROMPT_STILL_STARTING, PROMPT_WAIT_MILLISECONDS, type DeliveredText, isReadyForPrompt, promptEndedMessage, promptNotReadyMessage, waitsForReport } from "../shared/agent-prompt";
import { PROBE_ANSWER, type StatusEvent, type StatusRecords, type StatusScanner, createStatusRecords, createStatusScanner } from "../shared/program-status";
import { HANDOFF_SETUP_VARIABLE, HANDOFF_VARIABLE, HANDOFF_VARIABLES } from "../shared/handoff";
import { STATUS_VARIABLE, type StatusLine, statusFromLine } from "../shared/status-hooks";
import { asWin32KeyEvents } from "../shared/win32-input";
import type { RestoreTag, SavedTyped } from "../shared/saved-sessions";
import type { Workflow, WorkflowList } from "../shared/workflows";
import { worktreeSetupArguments } from "../shared/worktree-commands";
import { type ConversationSearch, conversationExists, conversationFinders, conversationFolder } from "./agent-conversations";
import { endedKey, resolveConversations } from "./session-layout";
import { type ExecutableWords, findExecutable, isWindowsBatch, locateAgent } from "./find-executable";
import { type FindRepository, findListedWorktree } from "./listed-worktree";
import { killProcessTree, sessionMembers, signalEach, signalGroup } from "./process-session";
import { type PseudoTerminal, type StartPseudoTerminal, startPseudoTerminal } from "./pseudo-terminal";
import { messageOf } from "../shared/error-message";
import type { OpenRefusal } from "../shared/open-request";
import { type ChopInput, batchRefusal, checkOpenRequest, conversationPick, deliveredTextOf, lookupRefusal, nextPromptWait, notStartedWords, savedPartsOf, sessionBaseOf, setupRequestReadable } from "./terminals-parts";

/** How long a closed session's processes get to end after a hang-up, before they are killed. */
const CLOSE_MILLISECONDS = 2000;
/** Output is gathered this long before it is sent, so a busy program sends a few large parts, not many small ones. */
const FLUSH_MILLISECONDS = 4;
/** A part is sent at once when it reaches this many code units. */
export const PART_LIMIT = 64 * 1024;
/**
 * How much may be sent that the window has not drawn yet. Beyond it, output
 * is only kept, and once the window caught up it gets what is kept in one
 * part that starts the screen afresh. So a program that prints without end
 * cannot bury the window, and Ctrl+C still gets through.
 */
const UNDRAWN_LIMIT = 1024 * 1024;
/** The least time between two answers to the status probe of one session. */
const PROBE_INTERVAL_MILLISECONDS = 100;
/** After the shell ended, how long to wait for the last output still in the terminal. */
const DRAIN_MILLISECONDS = 250;
/**
 * The longest a chop's shell gets to turn on bracketed paste before the chop
 * is typed line by line instead, while it prints nothing. Long enough for
 * slow startup files, such as a version manager's.
 */
const CHOP_WAIT_MILLISECONDS = 5000;
/**
 * Once the shell printed something, such as its prompt, how long it must
 * stay quiet without turning on bracketed paste before the chop is typed
 * line by line. A shell that never turns it on, such as dash, or
 * PowerShell on Windows, waits about this long on each run, not the
 * longest wait.
 */
const CHOP_QUIET_MILLISECONDS = 300;

export interface TerminalDependencies {
	/** The repository in the app's list, read again (see ./listed-worktree.ts). Asked when the kept listing is not enough. */
	findRepository: FindRepository;
	/**
	 * The repository in the app's list, perhaps from its last listing (see
	 * `RepositoryList.findKnown`). Opening a session asks this first, except
	 * for a Timber command such as Setup, which reads again. Left out, every
	 * session reads again.
	 */
	findKnownRepository?: FindRepository;
	/**
	 * The agents as saved in Settings. An agent's command comes only from
	 * here, never from the interface. None when left out.
	 */
	agents?: () => Promise<readonly AgentSetting[]>;
	/**
	 * How new terminal and agent sessions are named, as saved in Settings.
	 * Plain when left out, or when it cannot be read.
	 */
	sessionNaming?: () => Promise<SessionNaming>;
	/** Where Timber is, for worktree setup sessions. Setup never starts while it is not ready. */
	timber?: () => Promise<TimberStatus>;
	/**
	 * What Timber says an arena attempt's agent runs (`timber __app-arena
	 * launch`, see ./arenas.ts). The only source of an attempt's command.
	 * Without it, no attempt starts.
	 */
	arenaLaunch?: (request: { repository: string; worktree: string; arena: string; attempt: string }) => Promise<ArenaLaunch>;
	/**
	 * A repository's workflows as Timber reports them now (see ./workflows.ts).
	 * A workflow's agent command comes only from here, never from the
	 * interface. Its arguments can hold tokens: never log them. Unreadable when
	 * left out.
	 */
	workflows?: (repository: string) => Promise<WorkflowList>;
	/** Hears every part of output, in order per session. */
	onOutput: (output: TerminalOutput) => void;
	/** Hears every session that started, ended, or is gone. */
	onChange: (change: TerminalChange) => void;
	/** The environment the app was started with. The shell gets it as `sessionEnvironment` changes it. */
	environment?: Record<string, string | undefined>;
	/**
	 * The folder where `timber new` typed in a session hands the app the
	 * worktree it created (see ./handoffs.ts), or null when there is none.
	 * Waited for before a session starts, so one opened while the app starts
	 * gets it too. Every session gets it as `TIMBER_APP_HANDOFF`, with
	 * `TIMBER_APP_HANDOFF_SETUP=1` beside it; one inherited from the app's
	 * own environment is never passed on.
	 */
	handoffFolder?: () => Promise<string | null>;
	/**
	 * The folder where status hooks leave what their agent did (see
	 * ./status-files.ts), or null when there is none. Each session gets a file
	 * of its own there, as `TIMBER_APP_STATUS`, made before it starts and
	 * deleted when it ends; one inherited from the app's own environment is
	 * never passed on. Lines come back through `TerminalSessions.hookLine`.
	 */
	statusFolder?: () => Promise<{ add(session: string): string | null; remove(session: string): void } | null>;
	/** The operating system, as `process.platform` names it. Tests pass another. */
	platform?: NodeJS.Platform;
	/**
	 * How a session's program starts in a pseudo terminal, or null where
	 * there is none: see `startPseudoTerminal` in ./pseudo-terminal.ts. Tests
	 * pass null to see the refusal, or another way to start.
	 */
	startTerminal?: StartPseudoTerminal | null;
	/**
	 * Whether an agent's own conversation is still there, in the folder the
	 * session's agent keeps them in, and a new id for one that starts fresh
	 * (see ./agent-conversations.ts). The folder is the row's config folder
	 * from Settings, else the one `environment` names, else the agent's
	 * folder in the home folder.
	 */
	conversations?: {
		exists: (store: ConversationStore, id: string, folder: string) => boolean;
		/**
		 * The search for the conversation of an agent whose id is not known
		 * when it starts, used when such an agent ends to tell whether it can
		 * be offered its conversation back. Null when none was found. The
		 * agent's own files are searched when left out.
		 */
		find?: (store: ConversationStore, search: ConversationSearch) => string | null;
		newId: () => string;
	};
	/**
	 * The agent typed into the saved Terminal chip a restore tag names, once
	 * (`SessionLayout.typedAt`, see ./session-layout.ts). A request for a
	 * shell with such a tag starts that agent in its conversation, from its
	 * row in Settings or by the name it was typed as, and opens a shell when
	 * it cannot: never a fresh agent. None when left out.
	 */
	typedAt?: (tag: unknown) => SavedTyped | null;
	/** The clock, for when a session started. */
	now?: () => number;
	/** Tests change the waits and the limit. */
	closeMilliseconds?: number;
	flushMilliseconds?: number;
	undrawnLimit?: number;
	chopWaitMilliseconds?: number;
	chopQuietMilliseconds?: number;
	promptWaitMilliseconds?: number;
	promptQuietMilliseconds?: number;
	promptEnterMilliseconds?: number;
	promptBusyMilliseconds?: number;
}

export type { ChopInput };

/** The main process side of terminal sessions. A worktree can have several. */
export interface TerminalSessions {
	/** Every session, running or exited, in the order they started. */
	list(): TerminalSession[];
	/**
	 * Start another shell, an agent from Settings, or a workflow's agent, in a
	 * listed worktree, beside the sessions it has. With `chop`, the shell
	 * starts named after the chop, and the chop's text is typed into it and
	 * run (`chopRunBytes` in ../shared/terminal.ts): as one bracketed paste
	 * and Enter as soon as the shell turns bracketed paste on, or line by line
	 * once its output is quiet without it. With a prompt chop, the request
	 * names an agent, which starts as usual with nothing added to its command
	 * line, and the prompt is sent to it once it is ready
	 * (`isReadyForPrompt`), as one paste and then Enter. The session's
	 * `prompt` says how that stands. Only the main process passes `chop`; the
	 * interface's `openTerminal` never does. A request's `review` is taken as
	 * a prompt pasted with no Enter, once the agent is ready in the same way.
	 * With `editor`, the saved terminal editor starts in place of the shell,
	 * as a session of kind "editor" that goes on as the shell when the editor quits. Only
	 * "Open in editor" passes it, and the request then names nothing else.
	 */
	open(request: OpenTerminalRequest, chop?: ChopInput, editor?: AgentLaunch): Promise<OpenTerminalResult>;
	/** Whether each saved agent's executable is there to start, looked for as `open` looks for it. Nothing starts. */
	locateAgents(): Promise<AgentLocation[]>;
	/** Whether one agent's executable is there to start, looked for as `open` looks for it, on the PATH the app was started with. Nothing starts. */
	locateAgent(agent: AgentSetting): AgentLookup;
	/**
	 * The agent of the registry each saved agent runs, in the order saved, as
	 * `open` would tell it: the one picked for its row, else the one its
	 * executable is by name. Nothing starts.
	 */
	savedPrograms(): Promise<{ name: string; agent: AgentId | null }[]>;
	/**
	 * A line a status hook left in a session's file (see ./status-files.ts).
	 * Taken as a report of the session's root record, with the state the
	 * registry gives the event, unless the session is gone or ended, runs
	 * another agent of the registry, or reports through its own stream.
	 */
	hookLine(id: string, line: StatusLine): void;
	/** Give a session another name. Null for a session that is gone, or a name with nothing in it. */
	rename(id: string, name: string): TerminalSession | null;
	/** The end of what a session printed. Null for a session that is gone. */
	read(id: string): TerminalSnapshot | null;
	/** The window drew a session's parts up to and including `seq`. */
	drawn(id: string, seq: number): void;
	/** Pass typed text on to a running session. Anything else is ignored. */
	write(id: string, data: string): void;
	/**
	 * Paste text into a running session, with no Enter (`pasteBytes` in
	 * ../shared/terminal.ts): one bracketed paste when its program asked for
	 * bracketed paste, a text of one line as it is when it did not. Nothing
	 * is written for a text with a line break the program cannot take as
	 * part of it, or one a paste must not hold (`pasteProblem`).
	 */
	paste(id: string, text: string): PasteResult;
	/**
	 * Send a prompt to a running agent session of the worktree at
	 * `worktreePath` in `repository` (its primary checkout), as typed input:
	 * the paste as `paste` writes it, then Enter a moment later. It goes at
	 * once, also while the agent is busy. Refused, with nothing written, as
	 * `paste` refuses, for a session that is not an agent's or is in another
	 * worktree or repository, and for an agent still waiting to be ready for
	 * a prompt of its own, which may be on a first-run screen.
	 */
	sendPrompt(id: string, repository: string, worktreePath: string, text: string): PasteResult;
	resize(id: string, cols: number, rows: number): void;
	/**
	 * End a session and forget it. Everything in the shell's session is hung
	 * up on, as when a terminal window closes, and whatever is still there
	 * after a moment is killed. Answers once the shell has ended. Safe to
	 * call again.
	 */
	close(id: string): Promise<void>;
	/** Close every session, for quitting once the person agreed. */
	closeAll(): Promise<void>;
	/** Kill everything in every session at once and forget them, for quitting with no time to wait. */
	killAll(): void;
	/** How many sessions still run. */
	liveCount(): number;
	/** Each running session's shell, which leads the session's processes, for looking up what they listen on. Read-only. */
	leaders(): SessionLeader[];
	/**
	 * Take an agent that ended by itself back into its conversation, in the
	 * same session, when its `endedAgent.resume` is ready: the shell that took
	 * the session over is ended as closing ends it, with what the agent left
	 * running, and the same agent starts again with the words that pick its
	 * conversation (`agentStartArguments`), as a restart does, so the quit save
	 * brings it back there too. The conversation is checked again first, and
	 * one that is gone is never replaced by a fresh start: the session's offer
	 * turns to "gone" and nothing is started. Refused, with nothing changed,
	 * for any session that is not a shell after an agent with a ready offer.
	 */
	resume(id: string): Promise<OpenTerminalResult>;
	/** Every running terminal and agent session in chip order, as the quit save needs them. */
	running(): RunningSession[];
	/** The agent rows in Settings as last read, for the quit save, which cannot wait. */
	knownAgents(): readonly AgentSetting[];
	/**
	 * When the last session of each agent of the registry ended or closed in
	 * each worktree in this run, for the quit save, keyed by `endedKey`.
	 */
	endedAgents(): ReadonlyMap<string, number>;
}

/** A running session and the process that leads its process session. */
export interface SessionLeader {
	id: string;
	name: string;
	/** The worktree's registered path. */
	path: string;
	pid: number;
}

/** A running terminal or agent session, as the quit save needs it (see ./session-layout.ts). */
export interface RunningSession {
	id: string;
	/** The worktree's id (`Worktree.id`). */
	worktree: string;
	/** The worktree's registered path, where the session started. */
	path: string;
	kind: "terminal" | "agent";
	/** The agent's name in Settings, for an agent. */
	agent: string | null;
	/** Whether, and how, the agent can go back to its conversation. */
	resumable: ResumableAgent | null;
	/**
	 * The agent of the registry it runs, however it was started: the one
	 * picked for its row in Settings, else the one its executable is by name.
	 * A Codex or Cursor CLI started as typed still counts when their conversations are told apart at quit.
	 */
	program: ResumableAgent | null;
	/** The agent's own conversation id, when it is known. */
	conversation: string | null;
	/** Where its agent keeps its conversations, as a full path, as it was when it started; null for an agent that keeps none the app reads. */
	conversationFolder: string | null;
	startedAt: number;
	/** The session's name, only when the person gave it one. */
	name: string | null;
	/** The saved session it opened again, when it did. */
	restored: RestoreTag | null;
	/** The process that leads the session: the shell, or the agent that runs in its place. */
	pid: number;
	/** The saved typed agent it runs, when it was started as one; null otherwise. */
	typed: TypedRun | null;
}

/** A typed agent the app started again: which agent, the row it started from, and the name it was typed as. */
export interface TypedRun {
	program: AgentId;
	row: string | null;
	executable: string;
}

interface Live {
	session: TerminalSession;
	process: PseudoTerminal;
	scrollback: Scrollback;
	pending: string;
	flushTimer: ReturnType<typeof setTimeout> | null;
	/** Parts sent and not drawn yet, oldest first. */
	undrawn: { seq: number; size: number }[];
	undrawnSize: number;
	/** Output is kept but not sent until the window catches up. */
	held: boolean;
	/**
	 * What was left in the shell's session right after the shell ended, or
	 * null while it runs. Once the session is empty its id is free for the
	 * system to give to another process, so after the shell ended only these
	 * are ever signalled.
	 */
	leftovers: number[] | null;
	/**
	 * For a session that went on as a shell after its agent ended: the agent's
	 * process and what it left running, which closing the session still
	 * signals. Null otherwise.
	 */
	former: { pid: number; leftovers: number[] } | null;
	ended: Promise<void>;
	/** What a new program in this session starts with: the environment before an arena attempt's own changes. */
	environment: Record<string, string | undefined>;
	/** The size the pane last asked for, for a shell that starts in place of an agent that ended. */
	cols: number;
	rows: number;
	/** What the session was launched as: the agent's name in Settings, the workflow's, or the attempt's label. */
	launchName: string;
	/** Reads OSC 7501 reports, OSC 133 prompts, and full resets out of the output. */
	scanner: StatusScanner;
	records: StatusRecords;
	/** Whether the program asked for bracketed paste (mode 2004), read from all of its output. */
	pasteMode: PasteModeScanner;
	/** When the last probe was answered. A flood of probes, such as from a file shown with `cat`, gets one answer at a time. */
	probedAt: number;
	/** A record, the root or a child, changed since the window was last told. Told with the next flush, so a stream of progress is one change per part. */
	statusChanged: boolean;
	/**
	 * The program in the session reported through its own stream since it
	 * started, or since the last new prompt or full reset. A status hook's
	 * line is dropped meanwhile: the agent reports natively.
	 */
	native: boolean;
	/** A chop's text still to type, and the timer that types it line by line if bracketed paste never comes. Null once typed, or for any other session. */
	chop: { text: string; timer: ReturnType<typeof setTimeout> | null; deadline: number } | null;
	/** The agent's name in Settings, or null for a shell or a Timber command. */
	agent: string | null;
	resumable: ResumableAgent | null;
	program: ResumableAgent | null;
	/** The agent's own conversation id, when it is known. */
	conversation: string | null;
	conversationFolder: string | null;
	/** The row's own config folder, with the variable that sets it, when the agent started with one from Settings. Kept to give the command that resumes it. */
	configFolder: { variable: string; path: string } | null;
	/** The agent from Settings this session started from, kept for starting it again in its conversation. Null for anything else. */
	launch: AgentLaunch | null;
	/** The shell is being ended so the agent can start again in its place: its own end changes nothing, and nothing is typed into it. */
	swapping: boolean;
	/** A resume of this session is under way, so a second one is refused. */
	resuming: boolean;
	startedAt: number;
	/** Whether the name is one the person gave, not a default. */
	renamed: boolean;
	/** What an agent's chip is called before it is numbered, for the name Resume gives back once the agent starts again. */
	agentBase: string;
	/** What a terminal of this worktree is called before it is numbered, for the name a chip takes once its agent ended and a shell went on. */
	terminalBase: string;
	restored: RestoreTag | null;
	/** The saved typed agent it runs, until it ends. */
	typed: TypedRun | null;
	/**
	 * A prompt chop's text, or a review, still to send to a new agent, with
	 * what tells when it is ready: whether it probed, and when it last
	 * printed. A review is pasted with no Enter. Null once sent or dropped,
	 * or for any other session.
	 */
	prompt: { text: string; what: DeliveredText; timer: ReturnType<typeof setTimeout> | null; deadline: number; probed: boolean; lastOutput: number; pasteOnSince: number | null } | null;
}

/**
 * An agent's executable and arguments, ready to be looked up on the PATH:
 * from Settings, from a workflow, or from an arena attempt. It also
 * carries a terminal editor started by Open in editor.
 */
export interface AgentLaunch {
	/** The session's base name, and the name in messages: the agent's name, the workflow's, the attempt's label, or the editor's executable. */
	name: string;
	executable: string;
	arguments: string[];
	/** For the messages when the executable is not found. */
	words: ExecutableWords;
	/** Where to change the command, for the batch-file message, such as "Settings, Agents". */
	section: string;
	/** Other names to look for when the executable is not on the PATH, such as `zeditor` for `zed`. */
	otherNames?: readonly string[];
	/** "editor" for the person's terminal editor: a session of that kind, not an agent. Only "Open in editor" starts one. */
	kind?: "editor";
	/** The session is named `name` as it is, not by the naming setting: an arena attempt, named by its label everywhere. */
	fixedName?: boolean;
	/** Set on top of the session's environment, and taken out of it, as Timber asks for an arena attempt. */
	environment?: Record<string, string>;
	unset?: string[];
	/** For an agent from Settings: the agent picked for its row, and its config folder as typed. */
	chosen?: AgentSetting["agent"];
	configFolder?: string;
	/** A typed agent started by the name it was typed as, not from a row: the name itself must be the agent. */
	typedName?: boolean;
}

/** An agent from Settings, its command split without a shell (`agentCommand` in ../shared/agent.ts). */
function launchOfSetting(agent: AgentSetting): { ok: true; launch: AgentLaunch } | { ok: false; result: OpenTerminalResult } {
	const built = agentCommand(agent);
	if (!built.ok) return { ok: false, result: { outcome: "failed", message: `${built.message} Change it in Settings, Agents. Nothing was started.` } };
	const section = "Settings, Agents";
	return {
		ok: true,
		launch: {
			name: agent.name, executable: built.executable, arguments: built.arguments, words: { what: agent.name, command: `The command of ${agent.name}`, section }, section,
			...(agent.agent !== undefined ? { chosen: agent.agent } : {}),
			...(agent.configFolder ? { configFolder: agent.configFolder } : {}),
		},
	};
}

/**
 * A workflow's agent, as Timber reports it: one executable and its arguments,
 * kept apart and never split again.
 */
function launchOfWorkflow(name: string, agent: Extract<Workflow["agent"], { kind: "command" }>): AgentLaunch {
	const section = "Timber's settings";
	return {
		name,
		executable: agent.command,
		arguments: [...agent.args],
		words: { what: `the agent of the ${name} workflow`, command: `The agent command of the ${name} workflow`, section },
		section,
	};
}

/** An arena attempt's agent, as Timber said to start it: its program and arguments as they are, and its environment. */
function launchOfAttempt(label: string, argv: readonly string[], environment: Record<string, string>, unset: string[]): AgentLaunch {
	const [program, ...rest] = argv;
	const section = "Timber's arena presets";
	return {
		name: label,
		executable: program ?? "",
		arguments: rest,
		words: { what: label, command: `The command Timber gives for ${label}`, section },
		section,
		fixedName: true,
		environment,
		unset,
	};
}

function isExecutable(path: string): boolean {
	try {
		accessSync(path, constants.X_OK);
		return true;
	} catch {
		return false;
	}
}

const wait = (milliseconds: number) => new Promise<void>(resolve => setTimeout(resolve, milliseconds));

/** An environment with `set` put on top and `unset` taken out, as Timber asks for an arena attempt. */
function withChanges(base: Record<string, string | undefined>, set: Record<string, string> = {}, unset: readonly string[] = []): Record<string, string | undefined> {
	const changed: Record<string, string | undefined> = { ...base, ...set };
	for (const name of unset) delete changed[name];
	return changed;
}

const running = (child: PseudoTerminal) => child.ended() === null;

/** The mark a prompt delivery carries when the text is a review. */
const reviewTag = (what: DeliveredText) => what === "review" ? { what: "review" as const } : {};

/** A request `open` turns down, with the answer it gives. */
const refused = (outcome: "failed" | "not-configured", message: string): OpenRefusal => ({ ok: false, result: { outcome, message } });

/**
 * The processes of a session that may be signalled now. While the shell runs
 * its session id is its own, so every member counts; after it ended, only
 * the ones left right then. Null where they cannot be listed.
 */
function members(live: Live): number[] | null {
	return membersOf({ pid: live.process.pid, leftovers: live.leftovers });
}

/** The members of one process's session that may be signalled now, given what was left when it ended (null while it runs). */
function membersOf(leader: { pid: number; leftovers: number[] | null }): number[] | null {
	const now = sessionMembers(leader.pid);
	if (now === null || leader.leftovers === null) return now;
	return now.filter(pid => leader.leftovers!.includes(pid));
}

/**
 * Signal everything in a session. Where members cannot be listed, the shell's
 * process group stands in, but only while the shell runs, because only then
 * is that group surely its own.
 */
function signalSession(live: Live, signal: NodeJS.Signals): void {
	// What an agent that ended left running goes on being signalled, though the session is a shell now.
	if (live.former !== null) signalEach(membersOf(live.former) ?? [], signal);
	const now = members(live);
	if (now !== null) signalEach(now, signal);
	else if (running(live.process)) signalGroup(live.process.pid, signal);
}

/**
 * Variables by which another terminal or multiplexer tells a program it runs
 * inside it, as they are when the app was started from there, such as `bun
 * run dev` in a tmux pane. The app's sessions are not in it, and with any one
 * of these Grok Build 1.0.92 takes a session for that terminal and never asks
 * whether it reads OSC 7501, so it reports no status (issue 355). Those that
 * did not stop it, such as kitty's, are passed on. So is VS Code's
 * `VSCODE_GIT_ASKPASS_MAIN`, which did, since Git asks for a password through
 * it (see docs/architecture.md, "Agent status").
 */
export const SILENCING_VARIABLES = [
	"ALACRITTY_SOCKET", "CURSOR_TRACE_ID", "HERDR_ENV", "STY", "TERMINAL_EMULATOR", "TERMINATOR_UUID", "TERM_SESSION_ID", "TMUX", "VTE_VERSION", "WT_SESSION", "ZELLIJ", "ZELLIJ_SESSION_NAME",
] as const;
/** What says nothing without one of those, or names the version of a `TERM_PROGRAM` that is replaced. None stopped Grok Build by itself. */
const COMPANION_VARIABLES = ["ALACRITTY_WINDOW_ID", "TERM_PROGRAM_VERSION", "TMUX_PANE", "ZELLIJ_PANE_ID"] as const;
/** What no session gets from the app's own environment. */
export const OTHER_TERMINAL_VARIABLES = [...SILENCING_VARIABLES, ...COMPANION_VARIABLES] as const;

/** What a session's program gets: the app's environment without `OTHER_TERMINAL_VARIABLES`, with the terminal's own variables, the handoff folder with `TIMBER_APP_HANDOFF_SETUP=1` beside it, and the session's status file. */
export function sessionEnvironment(environment: Record<string, string | undefined>, handoff: string | null, status: string | null = null): Record<string, string | undefined> {
	const env: Record<string, string | undefined> = { ...environment, TERM: "xterm-256color", COLORTERM: "truecolor", TERM_PROGRAM: "timber-app" };
	for (const name of OTHER_TERMINAL_VARIABLES) delete env[name];
	// A folder or file from the app's own environment, as when it was started from one of its terminals, belongs to another run or session.
	for (const name of HANDOFF_VARIABLES) delete env[name];
	delete env[STATUS_VARIABLE];
	if (handoff !== null) {
		env[HANDOFF_VARIABLE] = handoff;
		// The app runs the setup Timber leaves to it, in a Setup session in the new worktree.
		env[HANDOFF_SETUP_VARIABLE] = "1";
	}
	if (status !== null) env[STATUS_VARIABLE] = status;
	return env;
}

/**
 * Terminal sessions owned by the main process.
 *
 * - A session is the person's shell (`SHELL`, or `/bin/sh`) in a pseudo
 *   terminal (`Bun.Terminal`), started in the worktree's folder with the
 *   app's environment, without `OTHER_TERMINAL_VARIABLES`,
 *   `TERM=xterm-256color`, and the handoff folder in `TIMBER_APP_HANDOFF`
 *   with `TIMBER_APP_HANDOFF_SETUP=1` (see `sessionEnvironment`). The shell leads a session of processes of
 *   its own.
 * - An agent session starts an agent's command from the saved Settings in
 *   place of the shell, split without a shell, its executable found on the
 *   app's PATH. A request names the agent, never the command. An agent whose
 *   executable is not there starts nothing, and no session is kept. What an
 *   agent prints is handled as any terminal's output and never read.
 * - A workflow agent session starts the agent a named workflow sets, in
 *   place of the shell, read again from Timber when it opens (see
 *   ./workflows.ts). A request names the workflow, never the command. The
 *   executable and its arguments are used as Timber reports them, never
 *   split again, and found as an agent's are. A workflow that turns the
 *   agent off now starts nothing. Otherwise, unless Timber reports a command,
 *   the saved agent the request names with the workflow starts, as the
 *   dialog showed it; with none named, a workflow that is gone, that cannot
 *   be read, or that leaves the agent unset starts nothing. Its arguments
 *   can hold tokens, so nothing about it is logged.
 * - An editor session starts the person's terminal editor from Settings in
 *   place of the shell, in the worktree, found on the PATH as the editor
 *   launcher finds it (see ./editor.ts). Only "Open in editor" starts one,
 *   with the command it built, so the window's request cannot. When the
 *   editor quits, the session goes on as the person's shell, as an agent's
 *   does, with no `endedAgent` mark. It is not saved or started again after
 *   a restart as an editor; the shell it became is saved as any shell.
 * - Every session's output, shown or not, passes a scanner for the Program
 *   Status Protocol (OSC 7501, see ../shared/program-status.ts) before it is
 *   kept: a control sequence a program addresses to the terminal, like a
 *   title or a bell, never text on screen. A probe is answered on the
 *   session's input; a report sets the session's `status`. Nothing from a
 *   report is run or echoed back, and the output goes on unchanged.
 * - A worktree setup session runs `timber open --setup [--workflow <name>]
 *   --no-editor --no-agent -- <path>` for the worktree, in its folder
 *   (`worktreeSetupArguments` in ../shared/worktree-commands.ts), so setup
 *   scripts run where they can be watched and nothing waits for them. What
 *   they print is never read.
 * - Only a worktree Timber lists, in a repository in the app's list, with its
 *   folder there, gets one. Each request starts another, beside the ones the
 *   worktree has, named after the shell or the agent ("Terminal",
 *   "Terminal 2", "Codex", ...), or, as Settings says, after the worktree's
 *   branch or its issue key ("feature-login", "Codex: GH-122"). A setup
 *   session is always "Setup". The name is set once, when the session opens.
 * - A session opened again after a restart may bring the name the person
 *   gave it, and an agent the id of its own conversation. An agent of the
 *   registry with a `resume` goes back to it with its own words (Claude
 *   Code's `--resume <id>`, Codex's `resume <id>`, Pi's `--session-id <id>`), only when the
 *   conversation is still in the agent's own folder; otherwise the agent
 *   starts fresh and its terminal says so. A fresh agent that takes the id
 *   of a new conversation (Claude Code, Grok Build, Qwen Code, Pi) gets one, so its
 *   conversation is known from the start. The id is read only as a UUID,
 *   and only ever follows a flag the app adds itself (see
 *   ../shared/agent-resume.ts). A command that already picks a
 *   conversation, or any other agent, starts as typed.
 * - Output is kept, up to `SCROLLBACK_LIMIT`, so the interface can draw a
 *   session again, and is sent in numbered parts, never far ahead of what
 *   the window drew (`UNDRAWN_LIMIT`).
 * - When the shell ends by itself, what it left running is hung up on, as a
 *   terminal does when it closes. The session stays, with how it ended,
 *   until it is closed.
 * - When an agent's process ends by itself (not a Timber setup command, and
 *   not closed from the app), the same session goes on as the person's shell
 *   in the worktree's folder, so the chip stays usable. It keeps its id, and
 *   its name unless the person left it a default, which becomes a terminal's, and what the agent printed stays above, followed by a note. It
 *   becomes a terminal session: it counts as one, and a restart opens it as a
 *   terminal. What the agent ended with stays on the session as `endedAgent`.
 *   What the agent left running is still hung up on and still ended when the
 *   session is closed. The shell starts in the same step as the swap, so no
 *   typed text, and no Enter of a prompt that was waiting, reaches the wrong
 *   program. A shell that exits later stays exited, with no second shell. If
 *   the shell cannot start, the session ends as an agent's did before.
 * - On Windows the pseudo terminal is the ConPTY that node-pty ships, or
 *   Windows' own through `Bun.Terminal` where node-pty cannot be loaded (see
 *   ./pseudo-terminal.ts). The shell is PowerShell (see `pickWindowsShell`).
 *   There are no sessions or
 *   process groups to signal: closing the pseudo console hangs up everything
 *   attached to it, and what still runs after the wait is ended with the
 *   shell's whole process tree (`killProcessTree`). An agent whose executable
 *   is a `.cmd` or `.bat` file is refused (see `isWindowsBatch`). The probe
 *   answer is written as win32-input-mode key events (`asWin32KeyEvents`),
 *   since Windows' own ConPTY drops an OSC written as it is; node-pty's
 *   reads it as well. Where there is no pseudo terminal, nothing starts.
 */
export function createTerminalSessions(dependencies: TerminalDependencies): TerminalSessions {
	const {
		findRepository, findKnownRepository, onOutput, onChange, agents: readSavedAgents = async () => [], typedAt = () => null, sessionNaming = async (): Promise<SessionNaming> => "plain", timber = async (): Promise<TimberStatus> => ({ state: "not-found", source: "path", path: null }), environment = process.env, handoffFolder = async () => null, statusFolder = async () => null, platform = process.platform,
		arenaLaunch = async () => ({ outcome: "failed", message: "Arena attempts cannot start here. Nothing was started." }),
		workflows = async (): Promise<WorkflowList> => ({ ok: false, message: "Workflows cannot be read here." }),
		startTerminal = startPseudoTerminal(platform),
		closeMilliseconds = CLOSE_MILLISECONDS, flushMilliseconds = FLUSH_MILLISECONDS, undrawnLimit = UNDRAWN_LIMIT, chopWaitMilliseconds = CHOP_WAIT_MILLISECONDS, chopQuietMilliseconds = CHOP_QUIET_MILLISECONDS,
		now = Date.now,
		promptWaitMilliseconds = PROMPT_WAIT_MILLISECONDS, promptQuietMilliseconds = PROMPT_QUIET_MILLISECONDS, promptEnterMilliseconds = PROMPT_ENTER_MILLISECONDS, promptBusyMilliseconds = PROMPT_BUSY_MILLISECONDS,
	} = dependencies;
	const conversations = {
		exists: dependencies.conversations?.exists ?? ((store: ConversationStore, id: string, folder: string) => conversationExists[store](id, folder)),
		find: dependencies.conversations?.find ?? ((store: ConversationStore, search: ConversationSearch) => conversationFinders[store]?.(search) ?? null),
		newId: dependencies.conversations?.newId ?? (() => crypto.randomUUID()),
	};
	const windows = platform === "win32";
	/** ConPTY drops an OSC written as it is, so on Windows the answer goes in as typed keys. */
	const probeAnswer = windows ? asWin32KeyEvents(PROBE_ANSWER) : PROBE_ANSWER;
	const sessions = new Map<string, Live>();
	/** The agent rows in Settings as last read, for the quit save. Read once now, and again whenever a session needs them. */
	let lastAgents: readonly AgentSetting[] = [];
	async function agents(): Promise<readonly AgentSetting[]> {
		const read = await readSavedAgents();
		lastAgents = read;
		return read;
	}
	void agents().catch(() => undefined);

	/** Whether an agent can start, as `open` would find it: on the PATH the app was started with. */
	function lookAt(agent: AgentSetting): AgentLookup {
		return locateAgent(agent, environment.PATH ?? environment.Path ?? "", windows);
	}

	/** Hang up on what runs in a session. On Windows closing the pseudo console does that, and there is nothing to signal. */
	function hangUp(live: Live): void {
		if (!windows) signalSession(live, "SIGHUP");
	}

	/** The shell a terminal session starts. */
	function shellOf(): string {
		if (!windows) return pickShell(environment, isExecutable);
		const search = environment.PATH ?? environment.Path ?? "";
		return pickWindowsShell(environment, name => Bun.which(name, { PATH: search }), isExecutable);
	}

	const inWorktree = (worktreeId: string) => [...sessions.values()].filter(live => live.session.worktree === worktreeId);

	function send(live: Live, output: TerminalOutput): void {
		live.undrawn.push({ seq: output.seq, size: output.data.length });
		live.undrawnSize += output.data.length;
		if (live.undrawnSize > undrawnLimit) live.held = true;
		onOutput(output);
	}

	/**
	 * Take in printed text: read the status sequences out of it, answer a
	 * probe on the session's input, and keep the text to send. The text
	 * itself is not changed.
	 */
	function take(live: Live, text: string): void {
		live.pasteMode.scan(text);
		if (live.prompt !== null) live.prompt.lastOutput = Date.now();
		takeChop(live);
		for (const event of live.scanner.scan(text)) takeEvent(live, event);
		live.pending += text;
		if (live.prompt !== null) considerPrompt(live);
	}

	/** Type the chop still waiting in a session that printed, or wait a little more for it. */
	function takeChop(live: Live): void {
		if (live.chop === null) return;
		// The shell reads its command line now: the chop goes in whole.
		if (live.pasteMode.on() && live.session.state.kind === "running") typeChop(live);
		// The shell printed but has not asked: once it stays quiet, it is waiting at a prompt that takes no paste.
		else waitForChop(live, Math.min(chopQuietMilliseconds, live.chop.deadline - Date.now()));
	}

	/** Take one status sequence read out of a session's output: answer a probe, or apply a report, a prompt, or a reset. */
	function takeEvent(live: Live, event: StatusEvent): void {
		if (event.type === "probe") {
			answerProbe(live);
			return;
		}
		// A report from the stream says the program reports natively; a new prompt or a reset ends that, as it ends the records.
		if (event.type === "report" && event.report !== null) live.native = true;
		else if (event.type === "prompt" || event.type === "reset") live.native = false;
		if (live.records.apply(event)) live.statusChanged = true;
	}

	/** Answer a probe on the session's input, at most once a while. */
	function answerProbe(live: Live): void {
		if (live.prompt !== null) live.prompt.probed = true;
		const now = Date.now();
		if (live.session.state.kind === "running" && now - live.probedAt >= PROBE_INTERVAL_MILLISECONDS) {
			live.probedAt = now;
			live.process.write(probeAnswer);
		}
	}

	/**
	 * Write text into a running session as a paste, and with `enter`, Enter a
	 * moment later, once the program read the paste whole. The one way text
	 * goes to an agent: a review (with no Enter) and a prompt chop both come
	 * here. `onEntered` hears whether the Enter went, which it does not when
	 * the session ended or closed meanwhile.
	 */
	function deliver(live: Live, text: string, enter: boolean, onEntered?: (entered: boolean) => void): PasteResult {
		const problem = pasteProblem(text);
		if (problem !== null) return { outcome: "refused", message: problem };
		const bytes = promptBytes(text, live.pasteMode.on());
		if (bytes === null) return { outcome: "not-ready", message: PASTE_NOT_READY };
		live.process.write(bytes.paste);
		if (enter) {
			// The Enter belongs to the program that got the paste, not to a shell that took the session over.
			const target = live.process;
			setTimeout(() => {
				const still = sessions.get(live.session.id) === live && live.session.state.kind === "running" && live.process === target;
				if (still) live.process.write(bytes.enter);
				onEntered?.(still);
			}, promptEnterMilliseconds);
		}
		return { outcome: "pasted" };
	}

	/** Say how a session's prompt stands, unless the session is gone. */
	function promptChanged(live: Live, prompt: PromptDelivery): void {
		if (sessions.get(live.session.id) === live) changed(live, { ...live.session, prompt });
	}

	/** Whether the session's agent probes but reports nothing until its first input (Amp), from its row in the registry. */
	function silentUntilInput(live: Live): boolean {
		if (live.program === null) return false;
		const status = agentById(live.program).status;
		return status.source === "osc-7501" && "silentUntilInput" in status && status.silentUntilInput === true;
	}

	/**
	 * Send a new agent its prompt if it is ready (`isReadyForPrompt`),
	 * otherwise look again once it may be: after the quiet it needs, or at
	 * the deadline, when the prompt is dropped and the session says why.
	 */
	function considerPrompt(live: Live): void {
		const prompt = live.prompt;
		if (prompt === null) return;
		if (prompt.timer !== null) clearTimeout(prompt.timer);
		prompt.timer = null;
		if (sessions.get(live.session.id) !== live || live.session.state.kind !== "running") return;
		const now = Date.now();
		const quiet = now - prompt.lastOutput;
		const pasteOn = live.pasteMode.on();
		if (!pasteOn) prompt.pasteOnSince = null;
		else prompt.pasteOnSince ??= now;
		const pasteOnFor = prompt.pasteOnSince === null ? 0 : now - prompt.pasteOnSince;
		const reported = { probed: prompt.probed, status: live.records.root(), silentUntilInput: silentUntilInput(live) };
		const ready = isReadyForPrompt({ ...reported, pasteOn, quietMilliseconds: quiet, pasteOnMilliseconds: pasteOnFor }, promptQuietMilliseconds, promptBusyMilliseconds);
		if (ready && sendPrompt(live, prompt)) return;
		const left = prompt.deadline - now;
		if (left <= 0) {
			live.prompt = null;
			promptChanged(live, { state: "not-sent", message: promptNotReadyMessage(live.session.name, promptWaitMilliseconds, prompt.what), ...reviewTag(prompt.what) });
			return;
		}
		// An agent that never probed is looked at again once it may have gone quiet, or been on long enough.
		const next = nextPromptWait({ left, waitsForReport: waitsForReport(reported), pasteOn, quietWait: promptQuietMilliseconds - quiet, busyWait: promptBusyMilliseconds - pasteOnFor });
		prompt.timer = setTimeout(() => considerPrompt(live), next);
	}

	/** Paste a ready agent's prompt, or its review. False when the paste could not go yet. */
	function sendPrompt(live: Live, prompt: NonNullable<Live["prompt"]>): boolean {
		const review = prompt.what === "review";
		// A review is pasted with no Enter: it is sent once the paste is written.
		const sent = deliver(live, prompt.text, !review, entered => promptChanged(live, entered ? { state: "sent" } : { state: "not-sent", message: promptEndedMessage(live.session.name) }));
		// A prompt with a line break waits for bracketed paste, until the deadline.
		if (sent.outcome !== "pasted") return false;
		live.prompt = null;
		if (review) promptChanged(live, { state: "sent", ...reviewTag(prompt.what) });
		return true;
	}

	/**
	 * Type the chop still waiting in a session, once: as a bracketed paste
	 * while the shell asked for one, otherwise line by line. A text the shell
	 * would mangle without one is not typed, and the session says why.
	 */
	function typeChop(live: Live): void {
		const chop = live.chop;
		if (chop === null) return;
		if (chop.timer !== null) clearTimeout(chop.timer);
		live.chop = null;
		const bytes = chopRunBytes(chop.text, live.pasteMode.on());
		if (bytes !== null) {
			live.process.write(bytes);
			return;
		}
		live.pending += `\r\n\x1b[2m${CHOP_NOT_TYPED}\x1b[0m\r\n`;
		live.flushTimer ??= setTimeout(() => flush(live), flushMilliseconds);
	}

	/** Type the waiting chop after `milliseconds`, line by line unless the shell asked for bracketed paste meanwhile. */
	function waitForChop(live: Live, milliseconds: number): void {
		const chop = live.chop;
		if (chop === null) return;
		if (chop.timer !== null) clearTimeout(chop.timer);
		chop.timer = setTimeout(() => {
			if (sessions.get(live.session.id) === live && live.session.state.kind === "running") typeChop(live);
		}, Math.max(0, milliseconds));
	}

	/** Forget a chop not typed yet, or a prompt not sent yet, for a session that ended or closed. */
	function dropChop(live: Live): void {
		if (live.chop?.timer) clearTimeout(live.chop.timer);
		live.chop = null;
		if (live.prompt?.timer) clearTimeout(live.prompt.timer);
		live.prompt = null;
	}

	function flush(live: Live): void {
		if (live.flushTimer !== null) clearTimeout(live.flushTimer);
		live.flushTimer = null;
		if (live.statusChanged) {
			live.statusChanged = false;
			// A session closed meanwhile is already gone and stays gone.
			if (sessions.get(live.session.id) === live) changed(live, { ...live.session, ...recordsForWindow(live.records) });
		}
		if (live.pending === "") return;
		const data = live.pending;
		live.pending = "";
		const seq = live.scrollback.append(data);
		if (!live.held) send(live, { id: live.session.id, seq, data });
	}

	function changed(live: Live, session: TerminalSession | null): void {
		if (session) live.session = session;
		onChange({ id: live.session.id, session: session ? { ...session } : null });
	}

	/** What a session starts with: the shell, or an agent's executable as found on the PATH, with its arguments. */
	type Start =
		| {
			ok: true; kind: TerminalSession["kind"]; base: string; argv: string[]; command: string; environment?: Record<string, string>; unset?: string[];
			resumable: ResumableAgent | null; conversation: string | null;
			/** The agent of the registry it runs, however it was started: the one picked in Settings, else the one its executable is by name. */
			program: ResumableAgent | null;
			/** Where that agent keeps its conversations, as a full path, or null. */
			conversationFolder: string | null;
			/** The row's own config folder and its variable, for an agent from Settings that has one. */
			configFolder: { variable: string; path: string } | null;
			/** A conversation was asked for and could not be gone back to. */
			missing: boolean;
			/** A typed agent could not come back, so the shell starts in its place. */
			shellInstead?: boolean;
		}
		| { ok: false; result: OpenTerminalResult };

	const plain = { resumable: null, conversation: null, missing: false, program: null, conversationFolder: null, configFolder: null } as const;

	/**
	 * What a session starts with. `resume` is a saved conversation, and
	 * `settings` says the launch is an agent from Settings: only such an agent
	 * gets the words that pick its conversation, never a workflow's own agent
	 * or an arena attempt, whose commands come from Timber.
	 */
	function startOf(launch: AgentLaunch | null, run: TimberRun | null, resume: string | null, settings: boolean, typed: AgentId | null = null): Start {
		if (typed === null) return startOfLaunch(launch, run, resume, settings, null);
		const start = startOfLaunch(launch, run, resume, settings, typed);
		// A typed agent comes back in its conversation or not at all: in its place, the shell, with a note.
		if (start.ok && start.kind === "agent" && start.program === typed && start.conversation === resume && resume !== null) return start;
		return { ...startOfLaunch(null, null, null, false, null), shellInstead: true } as Start;
	}

	function startOfLaunch(launch: AgentLaunch | null, run: TimberRun | null, resume: string | null, settings: boolean, typed: AgentId | null): Start {
		if (run !== null) {
			const argv = [run.timber, ...run.arguments];
			return { ok: true, kind: "timber", base: run.name, argv, command: describeCommandLine(argv), ...plain };
		}
		if (launch === null) {
			const shell = shellOf();
			return { ok: true, kind: "terminal", base: "Terminal", argv: [shell], command: describeCommandLine([shell]), ...plain };
		}
		return launchStartOf(launch, resume, settings, typed);
	}

	/** What an agent or a terminal editor starts with: its executable as found on the PATH, with its arguments. */
	function launchStartOf(launch: AgentLaunch, resume: string | null, settings: boolean, typed: AgentId | null): Start {
		const command = describeCommandLine([launch.executable, ...launch.arguments]);
		const lookup = findExecutable(launch.executable, environment.PATH ?? environment.Path ?? "", launch.words, launch.otherNames);
		if (!lookup.ok) return { ok: false, result: lookupRefusal(lookup, command, launch.executable) };
		const argv = [lookup.path, ...launch.arguments];
		if (windows && isWindowsBatch(lookup.path)) return { ok: false, result: batchRefusal(lookup.path, argv, launch.name, launch.section) };
		if (launch.kind === "editor") return { ok: true, kind: "editor", base: launch.name, argv, command: describeCommandLine(argv), ...plain };
		return agentStartOf(launch, lookup.path, resume, settings, typed);
	}

	/** What an agent found at `path` starts with, and where it keeps its conversations. */
	function agentStartOf(launch: AgentLaunch, path: string, resume: string | null, settings: boolean, typed: AgentId | null): Start {
		const argv = [path, ...launch.arguments];
		// What the found file leads to tells a name other programs install too, such as `agent`. The agent still starts as found, since some read the name they were started as.
		const real = realPathOf(path);
		// A typed agent started by its name must be that agent by its name; one from its row, the row's agent.
		if (typed !== null && !isTypedAgent(launch, real, typed)) return { ok: true, kind: "terminal", base: "Terminal", argv: [], command: "", ...plain };
		// An agent picked for the row in Settings takes the place of the name.
		const program = agentProgram(launch.executable, real, settings ? launch.chosen : null);
		const kept = conversationsOf(program === null ? null : agentById(program));
		const { folder, own } = agentFolders(launch, kept, settings);
		const environmentSet = own !== null && kept !== null ? { ...launch.environment, [kept.folderVariable]: own } : launch.environment;
		const extra = { ...(environmentSet ? { environment: environmentSet } : {}), ...(launch.unset ? { unset: launch.unset } : {}) };
		if (!settings) return { ok: true, kind: "agent", base: launch.name, argv, command: describeCommandLine(argv), ...extra, ...plain, program, conversationFolder: folder };
		const configFolder = own !== null && kept !== null ? { variable: kept.folderVariable, path: own } : null;
		return { ok: true, kind: "agent", base: launch.name, ...settingsConversation(launch, path, real, resume, folder, typed === null), ...extra, program, conversationFolder: folder, configFolder };
	}

	/** The arguments and the conversation of an agent from Settings: the saved one when it is still there, else a fresh one when the agent takes a new id. */
	function settingsConversation(launch: AgentLaunch, path: string, real: string | null, resume: string | null, folder: string | null, fresh: boolean) {
		// The conversation is only ever checked in the agent's own folder, and only a UUID gets that far.
		const resumable = resumableAgent(launch.executable, launch.arguments, real, launch.chosen);
		const recipe = resumable === null ? null : agentById(resumable).resume;
		const exists = (id: string, place: string) => recipe !== null && conversations.exists(recipe.conversations.store, id, place);
		const pick = conversationPick({ recipe, resume, folder, exists, newId: () => conversations.newId(), fresh });
		const started = [path, ...agentStartArguments(resumable, launch.arguments, pick)];
		const conversation = pick === null ? null : "resume" in pick ? pick.resume : pick.fresh;
		return { argv: started, command: describeCommandLine(started), resumable, conversation, missing: resume !== null && conversation !== resume };
	}

	/** Whether a launch is the typed agent `typed`: by the name it was typed as, or as the agent of its row. */
	function isTypedAgent(launch: AgentLaunch, real: string | null, typed: AgentId): boolean {
		if (resumableAgent(launch.executable, launch.arguments, real, launch.chosen) !== typed) return false;
		return launch.typedName !== true || agentByExecutable(launch.executable, real)?.id === typed;
	}

	/** The file a path leads to with every link followed, or null when that cannot be read. */
	function realPathOf(path: string): string | null {
		try {
			return realpathSync(path);
		} catch {
			return null;
		}
	}

	/** A Timber command to run in place of the shell: a worktree's setup, with the Timber the app found. */
	interface TimberRun {
		timber: string;
		arguments: string[];
		name: string;
		what: string;
	}

	/** What a session that may open is made of, once every lookup and wait is done. */
	interface OpenPlan {
		request: OpenTerminalRequest;
		/** The chop to start with: a review from the request is a prompt chop. */
		chop: ChopInput | undefined;
		editor: AgentLaunch | undefined;
		/** An arena attempt's launch, as Timber says to run it. */
		attempt: AgentLaunch | null;
		/** The agent from Settings that starts, asked for by name or picked for a workflow. */
		agent: AgentSetting | null;
		run: TimberRun | null;
		workflowLaunch: AgentLaunch | null;
		/** The agent typed into the saved Terminal chip this shell opens again, from the saved file only, never from the request. */
		typedSaved: SavedTyped | null;
		/** The agent rows in Settings, read only when the typed agent names one. */
		typedRows: readonly AgentSetting[];
		naming: SessionNaming;
		handoff: string | null;
		folder: Awaited<ReturnType<NonNullable<TerminalDependencies["statusFolder"]>>>;
		worktree: Worktree;
	}

	/** Ask Timber what the attempt runs. Null with a result when nothing may start. */
	async function attemptOf(request: OpenTerminalRequest): Promise<{ launch: AgentLaunch | null; refused: OpenTerminalResult | null }> {
		const wanted = request.arenaAttempt;
		if (wanted === undefined) return { launch: null, refused: null };
		if (request.agent !== undefined || request.timberWorktreeSetup !== undefined || request.workflowAgent !== undefined || typeof wanted !== "object" || wanted === null || !isArenaName(wanted.arena) || !isAttemptLabel(wanted.attempt)) {
			return { launch: null, refused: { outcome: "failed", message: "The request for an arena attempt cannot be read. Nothing was started." } };
		}
		let launch: ArenaLaunch;
		try {
			launch = await arenaLaunch({ repository: request.repository, worktree: request.worktree, arena: wanted.arena, attempt: wanted.attempt });
		} catch (error) {
			return { launch: null, refused: { outcome: "failed", message: `Could not ask Timber how to start ${wanted.attempt}: ${messageOf(error)}. Nothing was started.` } };
		}
		if (launch.outcome === "failed") return { launch: null, refused: { outcome: "failed", message: launch.message } };
		if (launch.outcome === "no-agent") return { launch: null, refused: { outcome: "not-configured", message: `${wanted.attempt} is a manual attempt, so it has no agent to start. Open a terminal in it instead. Nothing was started.` } };
		// Timber names the folder; it must be the worktree the request is for, or the agent would work somewhere else.
		if (launch.cwd !== request.worktree) {
			return { launch: null, refused: { outcome: "failed", message: `Timber gives ${launch.cwd} as the folder of ${wanted.attempt}, not ${request.worktree}. Nothing was started.` } };
		}
		return { launch: launchOfAttempt(wanted.attempt, launch.argv, launch.environment, launch.unset), refused: null };
	}

	/** An agent saved in Settings, by name. */
	async function savedAgent(name: string): Promise<{ ok: true; agent: AgentSetting } | { ok: false; result: OpenTerminalResult }> {
		let saved: readonly AgentSetting[];
		try {
			saved = await agents();
		} catch (error) {
			return { ok: false, result: { outcome: "failed", message: `Could not read the agents in Settings: ${messageOf(error)}. Nothing was started.` } };
		}
		const agent = findAgent(saved, name);
		if (agent === null) return { ok: false, result: { outcome: "not-configured", message: `No agent called "${name}" is set in Settings, Agents. Nothing was started.` } };
		return { ok: true, agent };
	}

	/** A program started in a pseudo terminal, and the promise of its end having been taken care of. */
	interface StartedChild {
		child: PseudoTerminal;
		ended: Promise<void>;
	}

	/**
	 * Start a program for a session and watch it end. `owner` gives the
	 * session's record, which is not there yet while the first program of a
	 * session starts. Output of a program that is no longer the session's
	 * current one is ignored, so an agent that ended never mixes with the
	 * shell that took its place. Throws when it cannot start.
	 */
	function startChild(options: { argv: string[]; cwd: string; env: Record<string, string | undefined>; cols: number; rows: number }, owner: () => Live | undefined): StartedChild {
		if (startTerminal === null) throw new Error(TERMINAL_UNSUPPORTED_REASON);
		const child: PseudoTerminal = startTerminal({
			...options,
			data: text => {
				const live = owner();
				if (!live || live.process !== child) return;
				take(live, text);
				if (live.pending.length >= PART_LIMIT) flush(live);
				else live.flushTimer ??= setTimeout(() => flush(live), flushMilliseconds);
			},
		});
		const ended = child.exited.then(async () => {
			// Output can still be on its way after the shell ended. A program left in the background can hold the terminal open, so do not wait for long.
			await Promise.race([child.drained, wait(DRAIN_MILLISECONDS)]);
			child.close();
			const live = owner();
			if (!live || live.process !== child) return;
			// What the shell left running is hung up on, as when a terminal closes. A program started with nohup goes on; closing the session ends it too.
			// On Windows closing the pseudo console above already hung up on what was attached to it.
			hangUp(live);
			live.leftovers = sessionMembers(child.pid) ?? [];
			// A shell ended so the agent can start again in its session: that is told by the resume, not by this.
			if (live.swapping) return;
			// The exit is told in one change with the status: working and blocked end with the process.
			live.records.exited();
			live.native = false;
			live.statusChanged = false;
			flush(live);
			// A session closed meanwhile is already gone and stays gone.
			if (sessions.get(live.session.id) !== live) return;
			const end = child.ended() ?? { exitCode: null, signal: null };
			const unsent = live.prompt;
			const notSent = unsent ? { prompt: { state: "not-sent" as const, message: promptEndedMessage(live.session.name, unsent.what), ...reviewTag(unsent.what) } } : {};
			dropChop(live);
			// Before the end is noted: otherwise this session's own end would count as another session of the agent having ended here.
			const resume = resumeOffer(live);
			noteEnded(live);
			// An agent or a terminal editor goes on as the person's shell. Everything else, a shell and a Timber command, stays ended.
			if ((live.session.kind === "agent" || live.session.kind === "editor") && continueAsShell(live, child, end, notSent, resume)) return;
			live.pasteMode.reset();
			releaseStatusFile(live);
			changed(live, { ...live.session, state: { kind: "exited", ...end }, ...recordsForWindow(live.records), ...notSent });
		});
		return { child, ended };
	}

	/** Every running terminal and agent session in chip order, as the quit save needs them. */
	function runningSessions(): RunningSession[] {
		return [...sessions.values()].flatMap((live): RunningSession[] => {
			const { session } = live;
			if (session.state.kind !== "running" || (session.kind !== "terminal" && session.kind !== "agent")) return [];
			return [{
				id: session.id, worktree: session.worktree, path: session.path, kind: session.kind, agent: live.agent,
				// A typed agent the app started again is told apart at quit by its own process, never as an agent of a row (see ./session-layout.ts).
				resumable: live.typed === null ? live.resumable : null, program: live.typed === null ? live.program : null,
				conversation: live.conversation, conversationFolder: live.conversationFolder, startedAt: live.startedAt, name: live.renamed ? session.name : null, restored: live.restored,
				pid: live.process.pid, typed: live.typed,
			}];
		});
	}

	/**
	 * Whether an agent that just ended can go back to its conversation, read
	 * from the agent's own files as the quit save reads them, while the
	 * session still counts as a running agent. Null when it is not offered at
	 * all. A session that cannot be told is "not-known", never a guess.
	 */
	function resumeOffer(live: Live): ResumeOffer | null {
		if (live.session.kind !== "agent" || live.agent === null || live.resumable === null || live.launch === null) return null;
		const recipe = agentById(live.resumable).resume;
		if (recipe === null) return null;
		const unknown: ResumeOffer = { state: "unavailable", reason: "not-known" };
		try {
			const entry = resolveConversations(runningSessions(), { exists: conversations.exists, find: conversations.find, endedAgents: new Map(agentsEnded), now, only: live.session.id }).find(session => session.id === live.session.id);
			// A conversation found is kept on the session; none found leaves the id the app gave, so `endedAgent` still says what the agent started with.
			const id = entry?.conversation ?? null;
			if (id !== null) live.conversation = id;
			if (id === null) return { state: "unavailable", reason: recipe.fresh !== null ? "never-saved" : "not-known" };
			if (live.conversationFolder === null) return unknown;
			if (!conversations.exists(recipe.conversations.store, id, live.conversationFolder)) return { state: "unavailable", reason: "gone" };
			const command = resumeCommand({ agent: live.resumable, executable: live.launch.executable, arguments: live.launch.arguments, conversation: id, configFolder: live.configFolder, windows });
			return { state: "ready", conversation: id, command };
		} catch {
			return unknown;
		}
	}

	/**
	 * Put the person's shell in place of an agent or a terminal editor that
	 * ended by itself, in the same session. Nothing waits between the start
	 * and the swap. Returns false, and changes nothing, when the shell cannot
	 * start. Only an agent leaves `endedAgent` behind: an editor that quit is
	 * not a crash or a stop to mark, so its shell is a plain one.
	 */
	function continueAsShell(live: Live, old: PseudoTerminal, end: { exitCode: number | null; signal: string | null }, notSent: { prompt?: PromptDelivery }, resume: ResumeOffer | null): boolean {
		const shell = shellOf();
		let started: StartedChild;
		try {
			started = startChild({ argv: [shell], cwd: live.session.path, env: live.environment, cols: live.cols, rows: live.rows }, () => live);
		} catch {
			return false;
		}
		const endedAgent: EndedAgent = {
			name: live.launchName, agent: live.agent, program: live.program, resumable: live.resumable, conversation: live.conversation,
			command: live.session.command, exitCode: end.exitCode, signal: end.signal, resume,
		};
		// What the agent left running is still signalled when the session closes. On Windows there is nothing to follow.
		live.former = live.leftovers !== null && live.leftovers.length > 0 ? { pid: old.pid, leftovers: live.leftovers } : null;
		restartLive(live, started);
		live.agent = null;
		live.resumable = null;
		live.program = null;
		live.conversation = null;
		live.conversationFolder = null;
		live.typed = null;
		// The note goes after what the agent printed and is kept with it, so drawing the session again shows it too.
		live.pending += agentEndedNote(live.launchName, endedAgent, live.session.path);
		flush(live);
		// The agent's own program goes with it: rows keep its mark through `endedAgent`.
		const { program: _agentProgram, ...shellSession } = live.session;
		const mark = live.session.kind === "agent" ? { endedAgent } : {};
		// A chip shows what runs in it now: an agent's chip is a numbered terminal's, unless the person renamed it. The name was taken by no other session.
		const name = live.session.kind === "agent" && !live.renamed
			? defaultSessionName(live.terminalBase, inWorktree(live.session.worktree).filter(other => other !== live).map(other => other.session.name))
			: live.session.name;
		changed(live, { ...shellSession, name, kind: "terminal", shell, command: describeCommandLine([shell]), state: { kind: "running" }, status: null, children: [], ...mark, ...notSent });
		return true;
	}

	async function open(request: OpenTerminalRequest, chop?: ChopInput, editor?: AgentLaunch): Promise<OpenTerminalResult> {
		if (startTerminal === null) return { outcome: "unsupported", message: TERMINAL_UNSUPPORTED_REASON };
		const looked = await lookUp(request, chop, editor);
		if (!looked.ok) return looked.result;
		const prepared = await place(looked.plan);
		if (!prepared.ok) return prepared.result;
		// From here to the new session being kept nothing waits, so two sessions that start at once get different names.
		return startSession(prepared.plan);
	}

	/**
	 * Check a request and look up what it starts, in order: the arena attempt
	 * from Timber, the agent from Settings, Timber for a worktree's setup, and
	 * a workflow's agent.
	 */
	async function lookUp(request: OpenTerminalRequest, chop: ChopInput | undefined, editor: AgentLaunch | undefined): Promise<{ ok: true; plan: Omit<OpenPlan, "naming" | "handoff" | "folder" | "worktree"> } | OpenRefusal> {
		const checked = checkOpenRequest(request, chop, editor);
		if (!checked.ok) return checked;
		// Timber is asked first, since nothing may wait between finding the worktree and keeping the session.
		const attempt = await attemptOf(request);
		if (attempt.refused) return { ok: false, result: attempt.refused };
		const asked = await requestedAgent(request);
		if (!asked.ok) return asked;
		const setup = await setupRunOf(request, asked.agent);
		if (!setup.ok) return setup;
		const workflow = await workflowOf(request, asked.agent);
		if (!workflow.ok) return workflow;
		// A shell restored from a Terminal chip an agent was typed into: that agent, in its conversation, from the saved file only, never from the request.
		const typedSaved = setup.run === null && attempt.launch === null && editor === undefined && workflow.agent === null && request.workflowAgent === undefined && checked.chop === undefined && request.resume === undefined
			? typedAt(request.restore) : null;
		const typedRows = typedSaved?.row !== undefined ? await agents().catch((): readonly AgentSetting[] => []) : [];
		return { ok: true, plan: { request, chop: checked.chop, editor, attempt: attempt.launch, agent: workflow.agent, run: setup.run, workflowLaunch: workflow.launch, typedSaved, typedRows } };
	}

	/** Read the session's naming and folders, and find the worktree in the app's list, the last wait before the session starts. */
	async function place(plan: Omit<OpenPlan, "naming" | "handoff" | "folder" | "worktree">): Promise<{ ok: true; plan: OpenPlan } | OpenRefusal> {
		const { request, chop, run, attempt, agent } = plan;
		// Naming is a convenience: when it cannot be read, the session is named as it always was.
		const naming = run === null && chop?.kind !== "command" ? await sessionNaming().catch((): SessionNaming => "plain") : "plain";
		const handoff = await handoffFolder().catch(() => null);
		const folder = await statusFolder().catch(() => null);
		const consequence = notStartedWords({
			attempt: attempt?.name ?? null, agent: agent?.name ?? null, workflow: request.workflowAgent?.workflow ?? null, editor: plan.editor !== undefined, setup: run?.what ?? null, chop,
		});
		// Only a session that runs a Timber command, which may change the repository, waits for Timber to list it again.
		const finders = run === null && findKnownRepository !== undefined ? { known: findKnownRepository, fresh: findRepository } : findRepository;
		const listed = await findListedWorktree(finders, request.repository, request.worktree, consequence);
		if (!listed.ok) return { ok: false, result: { outcome: "not-listed", message: listed.message } };
		return { ok: true, plan: { ...plan, naming, handoff, folder, worktree: listed.worktree } };
	}

	/** The agent from Settings the request names, or null when it names none. A request for one never falls back to a shell. */
	async function requestedAgent(request: OpenTerminalRequest): Promise<{ ok: true; agent: AgentSetting | null } | OpenRefusal> {
		if (request.agent === undefined) return { ok: true, agent: null };
		if (typeof request.agent !== "string") return refused("not-configured", "The request names no agent. Nothing was started.");
		return savedAgent(request.agent);
	}

	/** A worktree's setup runs the Timber the app found, and only that one. Null when the request asks for no setup. */
	async function setupRunOf(request: OpenTerminalRequest, agent: AgentSetting | null): Promise<{ ok: true; run: TimberRun | null } | OpenRefusal> {
		const worktreeSetup = request.timberWorktreeSetup;
		if (worktreeSetup === undefined) return { ok: true, run: null };
		// A workflow is only ever a workflow name, so it can never read as an option. Whether it exists is Timber's to say.
		if (!setupRequestReadable(worktreeSetup, agent !== null)) return refused("failed", "The request for Timber setup cannot be read. Nothing was started.");
		let status: TimberStatus;
		try {
			status = await timber();
		} catch (error) {
			return refused("failed", `Could not find Timber: ${messageOf(error)}. Nothing was started.`);
		}
		if (status.state !== "ready") return refused("not-configured", "No usable Timber was found, so setup cannot start. Nothing was started.");
		return { ok: true, run: { timber: status.path, arguments: worktreeSetupArguments(request.worktree, worktreeSetup.workflow), name: WORKTREE_SETUP_SESSION_NAME, what: "Setup" } };
	}

	/**
	 * A workflow's agent is what Timber reports now, never what the window saw
	 * when it was picked: the command Timber gives, else the agent the person
	 * picked. `agent` is the one asked for already, kept when the request names
	 * no workflow.
	 */
	async function workflowOf(request: OpenTerminalRequest, agent: AgentSetting | null): Promise<{ ok: true; launch: AgentLaunch | null; agent: AgentSetting | null } | OpenRefusal> {
		const workflowAgent = request.workflowAgent;
		if (workflowAgent === undefined) return { ok: true, launch: null, agent };
		const name = workflowAgent.workflow;
		const list = await workflows(request.repository).catch((error): WorkflowList => ({ ok: false, message: `${messageOf(error)}.` }));
		const workflow = list.ok ? list.workflows.find(candidate => candidate.name === name) : undefined;
		if (workflow?.agent.kind === "command") return { ok: true, launch: launchOfWorkflow(name, workflow.agent), agent };
		if (workflow?.agent.kind === "none") return refused("not-configured", `The ${name} workflow now starts no agent (agent = false). Nothing was started.`);
		if (workflowAgent.agent !== undefined) {
			// Timber does not say the workflow sets an agent: the one the person picked starts, as the dialog showed it.
			const found = await savedAgent(workflowAgent.agent);
			return found.ok ? { ok: true, launch: null, agent: found.agent } : found;
		}
		if (!list.ok) return refused("failed", `Could not read the agent of the ${name} workflow: ${list.message} Nothing was started.`);
		if (workflow === undefined) return refused("not-configured", `Timber lists no workflow called "${name}" for ${request.repository} now. Nothing was started.`);
		return refused("not-configured", `The ${name} workflow no longer sets an agent. Nothing was started. Start one from the "+" menu.`);
	}

	/** What the session launches: an attempt's, a workflow's, or an editor's command, or the agent's from Settings. Null for a shell or a Timber command. */
	function launchFor(plan: OpenPlan): { ok: true; launch: AgentLaunch | null } | OpenRefusal {
		if (plan.agent !== null) return launchOfSetting(plan.agent);
		return { ok: true, launch: plan.attempt ?? plan.workflowLaunch ?? plan.editor ?? null };
	}

	/** Start the session the plan is for and keep it. Nothing here waits. */
	function startSession(plan: OpenPlan): OpenTerminalResult {
		const { request, chop, agent, run } = plan;
		const launched = launchFor(plan);
		if (!launched.ok) return launched.result;
		// Only an agent from Settings or a shell gets what was saved before a restart, never a Timber command, an arena attempt, or a workflow's own agent.
		const ownLaunch = run === null && plan.attempt === null && plan.editor === undefined && (agent !== null || plan.workflowLaunch === null);
		const saved = savedPartsOf(request, ownLaunch, agent !== null, chop);
		const { launch, start, typed } = typedOrPlanned(plan, launched.launch, saved.resume);
		if (!start.ok) return start.result;
		if (chop?.kind === "prompt" && start.kind !== "agent") return { outcome: "failed", message: "A prompt goes to an agent only. Nothing was started." };
		const base = sessionBaseOf({ chop, savedName: saved.name, timberRun: run !== null, launched: launch !== null, fixedName: launch?.fixedName === true, naming: plan.naming, base: start.base, branch: plan.worktree.branch });
		const name = defaultSessionName(base, inWorktree(plan.worktree.id).map(live => live.session.name));
		return spawn(plan, start, name, { ...saved, typed, launch: agent !== null ? launch : null, base });
	}

	/** What starts: the plan's launch with the saved conversation, or, for a shell restored from a chip an agent was typed into, that agent in its own. */
	function typedOrPlanned(plan: OpenPlan, planned: AgentLaunch | null, resume: string | null): { launch: AgentLaunch | null; start: Start; typed: TypedRun | null } {
		const { typedSaved } = plan;
		if (typedSaved === null) return { launch: planned, start: startOf(planned, plan.run, resume, plan.agent !== null), typed: null };
		const typedLaunch = typedLaunchOf(typedSaved, plan.typedRows);
		const start = startOf(typedLaunch.launch, plan.run, typedSaved.conversation, true, typedSaved.program);
		return { launch: typedLaunch.launch, start, typed: start.ok && !start.shellInstead ? typedLaunch.typed : null };
	}

	/**
	 * What a typed agent starts as: from its row in Settings when that row
	 * runs it with nothing after its executable, so nothing the person never
	 * typed is added; else by the name it was typed as.
	 */
	function typedLaunchOf(typedSaved: SavedTyped, rows: readonly AgentSetting[]): { launch: AgentLaunch; typed: TypedRun } {
		const row = typedSaved.row === undefined ? null : findAgent(rows, typedSaved.row);
		const command = row === null ? null : agentCommand(row);
		if (row !== null && command?.ok && command.arguments.length === 0 && rowAgent(row, command.executable)?.id === typedSaved.program && resumableAgent(command.executable, command.arguments, null, row.agent) === typedSaved.program) {
			const setting = launchOfSetting(row);
			if (setting.ok) return { launch: setting.launch, typed: { program: typedSaved.program, row: row.name, executable: typedSaved.executable } };
		}
		const definition = agentById(typedSaved.program);
		const section = "the terminal it was typed into";
		return {
			launch: { name: definition.name, executable: typedSaved.executable, arguments: [], words: { what: definition.name, command: `The name ${definition.name} was typed as`, section }, section, chosen: typedSaved.program, typedName: true },
			typed: { program: typedSaved.program, row: null, executable: typedSaved.executable },
		};
	}

	/** Start the session's program, then make and keep its record. */
	function spawn(plan: OpenPlan, start: Extract<Start, { ok: true }>, name: string, saved: { name: string | null; restored: RestoreTag | null; typed: TypedRun | null; launch: AgentLaunch | null; base: string }): OpenTerminalResult {
		const { request, folder } = plan;
		const shell = start.argv[0]!;
		const { cols, rows } = clampTerminalSize(request.cols, request.rows);
		// The id comes first, so the session's status file is there before its program starts.
		const id = crypto.randomUUID();
		const statusFile = folder === null ? null : folder.add(id);
		// The shell that may take over from an agent gets the same environment, and so the same file.
		const baseEnvironment = sessionEnvironment(environment, plan.handoff, statusFile);
		let live: Live | undefined;
		let started: StartedChild;
		try {
			started = startChild({ argv: start.argv, cwd: request.worktree, env: withChanges(baseEnvironment, start.environment, start.unset), cols, rows }, () => live);
		} catch (error) {
			if (statusFile !== null) folder?.remove(id);
			return { outcome: "failed", command: start.command, message: `Could not start ${shell} in ${request.worktree}: ${messageOf(error)}` };
		}
		const session = sessionRecord(plan, start, id, name, shell, saved.restored);
		live = {
			session, process: started.child, scrollback: createScrollback(), pending: "", flushTimer: null, undrawn: [], undrawnSize: 0, held: false, leftovers: null, former: null, ended: started.ended,
			environment: baseEnvironment, cols, rows, launchName: start.base,
			scanner: createStatusScanner(), records: createStatusRecords(), pasteMode: createPasteModeScanner(), statusChanged: false, native: false, probedAt: Number.NEGATIVE_INFINITY, chop: null, prompt: null,
			agent: plan.agent?.name ?? null, resumable: start.resumable, program: start.program, conversation: start.conversation, conversationFolder: start.conversationFolder, configFolder: start.configFolder,
			launch: saved.launch, swapping: false, resuming: false, agentBase: saved.base, startedAt: now(), renamed: saved.name !== null, terminalBase: sessionNameBase(plan.naming, "Terminal", plan.worktree.branch, false), restored: saved.restored, typed: saved.typed,
		};
		keep(live, plan, start.missing, start.shellInstead === true);
		return { outcome: "opened", session: { ...session } };
	}

	/** A new session's record, as the window first sees it. */
	function sessionRecord(plan: OpenPlan, start: Extract<Start, { ok: true }>, id: string, name: string, shell: string, restored: RestoreTag | null): TerminalSession {
		const { request, chop } = plan;
		return {
			id,
			kind: start.kind,
			name,
			repository: request.repository,
			worktree: plan.worktree.id,
			path: request.worktree,
			shell,
			command: start.command,
			state: { kind: "running" },
			status: null,
			children: [],
			...(restored === null ? {} : { restored }),
			...(start.program !== null ? { program: start.program } : {}),
			...(chop?.kind === "prompt" ? { prompt: { state: "pending" as const, ...(chop.review ? { what: "review" as const } : {}) } } : {}),
		};
	}

	/** Keep a session that started: set its chop or prompt waiting, tell the window, and note a conversation that could not be gone back to. */
	function keep(live: Live, plan: OpenPlan, missing: boolean, shellInstead: boolean): void {
		const { chop, agent } = plan;
		if (chop?.kind === "command") {
			live.chop = { text: chop.text, timer: null, deadline: Date.now() + chopWaitMilliseconds };
			waitForChop(live, chopWaitMilliseconds);
		}
		if (chop?.kind === "prompt") {
			const now = Date.now();
			live.prompt = { text: chop.text, what: deliveredTextOf(chop), timer: null, deadline: now + promptWaitMilliseconds, probed: false, lastOutput: now, pasteOnSince: null };
		}
		sessions.set(live.session.id, live);
		changed(live, live.session);
		// The note goes before anything the agent printed, and is kept with it, so drawing the session again shows it too.
		if (missing && agent !== null) {
			live.pending = conversationMissingNote(agent.name) + live.pending;
			flush(live);
		}
		if (shellInstead && plan.typedSaved !== null) {
			live.pending = typedShellNote(agentById(plan.typedSaved.program).name) + live.pending;
			flush(live);
		}
		considerPrompt(live);
	}

	/** Delete a session's status file, once it ended for good or closed. Safe to call again. */
	function releaseStatusFile(live: Live): void {
		void statusFolder().then(folder => folder?.remove(live.session.id), () => undefined);
	}

	/**
	 * Take a status hook's line as a report of a session's root record (see
	 * `TerminalSessions.hookLine`). A line is read when the folder's watch
	 * fires, or by the poll up to two seconds later where the watch misses
	 * it, so a late `stop` can still set Done after a new prompt ended the
	 * records; the next prompt or event sets it right.
	 */
	function hookLine(id: string, line: StatusLine): void {
		const live = sessions.get(id);
		if (!live || live.session.state.kind !== "running" || live.native) return;
		// Another agent's hook can run where that agent's settings are shared, as Grok Build runs Cursor's.
		if (live.program !== null && live.program !== line.agent) return;
		const report = statusFromLine(line);
		if (report === null) return;
		if (live.records.apply({ type: "report", report: { id: null, ...report } })) {
			live.statusChanged = true;
			live.flushTimer ??= setTimeout(() => flush(live), flushMilliseconds);
		}
	}

	/** Kill the shell, if it still runs, and what is left in its session. */
	function killLeftovers(live: Live): void {
		// Windows has no session to signal. Its process tree is followed by parent ids, so it is reachable only while the shell runs.
		if (windows) {
			if (running(live.process)) killProcessTree(live.process.pid, environment);
		} else signalSession(live, "SIGKILL");
		if (running(live.process)) live.process.kill();
	}

	/** Whether the shell ended and nothing is left in its session that may be signalled. */
	const settled = (live: Live) => !running(live.process) && (members(live)?.length ?? 0) === 0 && (live.former === null || (membersOf(live.former)?.length ?? 0) === 0);

	/** When the last session of each agent of the registry stopped running in each worktree (see `endedAgents`). */
	const agentsEnded = new Map<string, number>();

	function noteEnded(live: Live): void {
		if (live.program !== null && live.session.state.kind === "running") agentsEnded.set(endedKey(live.program, live.session.worktree), now());
	}

	async function close(id: string): Promise<void> {
		const live = sessions.get(id);
		if (!live) return;
		noteEnded(live);
		sessions.delete(id);
		releaseStatusFile(live);
		dropChop(live);
		if (live.flushTimer !== null) clearTimeout(live.flushTimer);
		await endShell(live);
		changed(live, null);
	}

	/** End a session's shell: hung up, given a moment with what it left running, then killed. */
	async function endShell(live: Live): Promise<void> {
		// Hanging up the terminal sends SIGHUP to the shell and what runs in front; the rest of its session gets it too.
		// On Windows it closes the pseudo console, and every process attached to it is told to close.
		live.process.close();
		hangUp(live);
		// Everything gets the same time to clean up, not only the shell.
		const deadline = Date.now() + closeMilliseconds;
		while (!settled(live) && Date.now() < deadline) await wait(Math.min(50, closeMilliseconds));
		killLeftovers(live);
		await live.process.exited;
		await live.ended;
	}

	/** A refusal of a resume, with the line every refusal ends on. */
	const notResumed = (message: string): OpenTerminalResult => ({ outcome: "failed", message: `${message} Nothing was started.` });

	/** Point a session at a child just started in its place, with the status reading begun again. */
	function restartLive(live: Live, started: StartedChild): void {
		live.process = started.child;
		live.ended = started.ended;
		live.leftovers = null;
		live.scanner = createStatusScanner();
		live.records = createStatusRecords();
		live.native = false;
		live.pasteMode.reset();
		live.probedAt = Number.NEGATIVE_INFINITY;
		live.statusChanged = false;
	}

	/** Where an agent keeps its conversations, and the row's own config folder when the agent starts with its variable set to one. */
	function agentFolders(launch: AgentLaunch, kept: ReturnType<typeof conversationsOf>, settings: boolean): { folder: string | null; own: string | null } {
		if (kept === null) return { folder: null, own: null };
		const home = environment.HOME || homedir();
		// The row's config folder, for an agent that keeps its conversations in one: the agent is looked for there.
		const own = settings ? expandConfigFolder(launch.configFolder, home) : null;
		return { folder: own ?? conversationFolder(kept, environment, home), own };
	}

	/** Why a session cannot be resumed, or null when it is a shell an agent ended in with its conversation to go back to. */
	function resumeRefusal(live: Live | undefined, offer: ResumeOffer | null | undefined): OpenTerminalResult | null {
		if (!live || live.session.state.kind !== "running" || live.session.kind !== "terminal" || offer?.state !== "ready" || live.launch === null || live.swapping || live.resuming) {
			return notResumed("That session is not a shell that an agent ended in, with its conversation to go back to.");
		}
		return null;
	}

	/** The start of the agent's conversation looked at again now, or the refusal: the conversation may be gone since the agent ended, and a fresh start is never the answer. */
	function resumeStartOf(live: Live, launch: AgentLaunch, conversation: string): { start: Extract<Start, { ok: true }> } | { refusal: OpenTerminalResult } {
		const start = startOf(launch, null, conversation, true);
		if (!start.ok) return { refusal: start.result };
		if (!start.missing && start.resumable !== null && start.conversation === conversation) return { start };
		const ended = live.session.endedAgent!;
		if (sessions.get(live.session.id) === live) changed(live, { ...live.session, endedAgent: { ...ended, resume: { state: "unavailable", reason: "gone" } } });
		return { refusal: notResumed(`The conversation of ${live.launchName} is no longer in its folder, so it was not resumed.`) };
	}

	/** The session ended for good, as when a shell exits, because the agent could not start in the shell's place. */
	function resumeFailed(live: Live, start: Extract<Start, { ok: true }>, error: unknown): OpenTerminalResult {
		live.swapping = false;
		live.pasteMode.reset();
		live.records.exited();
		live.native = false;
		// Its status file goes.
		releaseStatusFile(live);
		changed(live, { ...live.session, state: { kind: "exited", exitCode: null, signal: null }, ...recordsForWindow(live.records) });
		return { outcome: "failed", command: start.command, message: `Could not start ${start.argv[0]!} in ${live.session.path}: ${messageOf(error)}` };
	}

	/** Put the agent in the session in place of the shell, with the chip showing the agent again. */
	function swapToAgent(live: Live, ended: EndedAgent, start: Extract<Start, { ok: true }>, started: StartedChild): void {
		// The note goes after what the shell printed and is kept with it, so drawing the session again shows it too.
		live.pending += agentResumedNote(live.launchName);
		flush(live);
		live.former = null;
		restartLive(live, started);
		live.prompt = null;
		live.chop = null;
		live.agent = ended.agent;
		live.resumable = start.resumable;
		live.program = start.program;
		live.conversation = start.conversation;
		live.conversationFolder = start.conversationFolder;
		live.configFolder = start.configFolder;
		live.startedAt = now();
		live.swapping = false;
		const { endedAgent: _endedAgent, prompt: _prompt, ...rest } = live.session;
		// The chip shows the agent again: its own name back, unless the person renamed it, as the first free one of the worktree.
		const name = live.renamed ? live.session.name : defaultSessionName(live.agentBase, inWorktree(live.session.worktree).filter(other => other !== live).map(other => other.session.name));
		changed(live, {
			...rest, name, kind: "agent", shell: start.argv[0]!, command: start.command, state: { kind: "running" }, status: null, children: [],
			...(start.program !== null ? { program: start.program } : {}),
		});
	}

	async function resume(id: string): Promise<OpenTerminalResult> {
		const live = sessions.get(id);
		const offer = live?.session.endedAgent?.resume;
		const refused = resumeRefusal(live, offer);
		if (refused !== null) return refused;
		if (!live || offer?.state !== "ready" || live.launch === null) return notResumed("The session is gone.");
		const ended = live.session.endedAgent!;
		live.resuming = true;
		try {
			const looked = resumeStartOf(live, live.launch, offer.conversation);
			if ("refusal" in looked) return looked.refusal;
			const start = looked.start;
			const listed = await findListedWorktree(findRepository, live.session.repository, live.session.path, `${live.launchName} was not resumed.`);
			if (!listed.ok) return { outcome: "not-listed", message: listed.message };
			if (sessions.get(id) !== live) return notResumed("The session was closed.");
			if (live.session.state.kind !== "running") return notResumed("The shell has exited.");
			// The shell goes as closing ends it, with what the agent left running.
			live.swapping = true;
			dropChop(live);
			await endShell(live);
			if (sessions.get(id) !== live) return notResumed("The session was closed.");
			let started: StartedChild;
			try {
				started = startChild({ argv: start.argv, cwd: live.session.path, env: withChanges(live.environment, start.environment, start.unset), cols: live.cols, rows: live.rows }, () => live);
			} catch (error) {
				return resumeFailed(live, start, error);
			}
			swapToAgent(live, ended, start, started);
			return { outcome: "opened", session: { ...live.session } };
		} finally {
			live.resuming = false;
		}
	}

	return {
		list: () => [...sessions.values()].map(live => ({ ...live.session })),
		open,
		async locateAgents() {
			return (await agents()).map(agent => ({ name: agent.name, command: agent.command, lookup: lookAt(agent) }));
		},
		locateAgent: agent => lookAt(agent),
		hookLine,
		async savedPrograms() {
			return (await agents()).map(agent => {
				const built = agentCommand(agent);
				if (!built.ok) return { name: agent.name, agent: agent.agent ?? null };
				const lookup = lookAt(agent);
				const real = lookup.state === "found" ? realPathOf(lookup.path) : null;
				return { name: agent.name, agent: agentProgram(built.executable, real, agent.agent ?? null) };
			});
		},
		rename(id, name) {
			const live = sessions.get(id);
			const clean = cleanSessionName(name);
			if (!live || clean === null) return null;
			live.renamed = true;
			if (clean !== live.session.name) changed(live, { ...live.session, name: clean });
			return { ...live.session };
		},
		read(id) {
			const live = sessions.get(id);
			if (!live) return null;
			flush(live);
			return live.scrollback.snapshot();
		},
		drawn(id, seq) {
			const live = sessions.get(id);
			if (!live || !Number.isInteger(seq)) return;
			while (live.undrawn.length > 0 && live.undrawn[0]!.seq <= seq) live.undrawnSize -= live.undrawn.shift()!.size;
			if (!live.held || live.undrawn.length > 0) return;
			// Caught up: what was kept meanwhile, up to now, replaces the screen in one part.
			flush(live);
			live.held = false;
			const snapshot = live.scrollback.snapshot();
			send(live, { id, seq: snapshot.seq, data: snapshot.data, reset: true });
		},
		write(id, data) {
			const live = sessions.get(id);
			if (!live || live.swapping || live.session.state.kind !== "running" || typeof data !== "string" || data === "") return;
			live.process.write(data);
		},
		paste(id, text) {
			const live = sessions.get(id);
			if (!live || live.session.state.kind !== "running") return { outcome: "gone", message: "The session has ended." };
			if (live.swapping) return { outcome: "not-ready", message: PASTE_NOT_READY };
			// An agent still waiting for the text it was started with may be on a first-run screen.
			if (live.prompt !== null) return { outcome: "not-ready", message: PROMPT_STILL_STARTING };
			return deliver(live, text, false);
		},
		sendPrompt(id, repository, worktreePath, text) {
			const live = sessions.get(id);
			if (!live || live.session.state.kind !== "running") return { outcome: "gone", message: "The session has ended." };
			if (live.session.kind !== "agent" || live.session.path !== worktreePath || live.session.repository !== repository) return { outcome: "not-agent", message: "That session is not an agent of this worktree." };
			if (live.swapping) return { outcome: "not-ready", message: PASTE_NOT_READY };
			if (live.prompt !== null) return { outcome: "not-ready", message: PROMPT_STILL_STARTING };
			return deliver(live, text, true);
		},
		resize(id, cols, rows) {
			const live = sessions.get(id);
			if (!live || live.session.state.kind !== "running") return;
			const size = clampTerminalSize(cols, rows);
			live.cols = size.cols;
			live.rows = size.rows;
			// While the shell is swapped for the agent there is no process to resize; the agent starts at the size kept here.
			if (!live.swapping) live.process.resize(size.cols, size.rows);
		},
		close,
		async closeAll() {
			await Promise.all([...sessions.keys()].map(close));
		},
		killAll() {
			for (const live of sessions.values()) {
				dropChop(live);
				// Killed first: on Windows the process tree is found through the shell, which closing the pseudo console may end first.
				killLeftovers(live);
				live.process.close();
			}
			sessions.clear();
		},
		liveCount: () => [...sessions.values()].filter(live => live.session.state.kind === "running").length,
		leaders: () => [...sessions.values()]
			.filter(live => live.session.state.kind === "running")
			.map(live => ({ id: live.session.id, name: live.session.name, path: live.session.path, pid: live.process.pid })),
		resume,
		running: runningSessions,
		knownAgents: () => lastAgents,
		endedAgents: () => new Map(agentsEnded),
	};
}
