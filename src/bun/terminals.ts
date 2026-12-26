import type { IdleCandidate } from "../shared/idle-sleep";
import { accessSync, constants, realpathSync } from "node:fs";
import { join } from "node:path";
import type { ArenaLaunch } from "../shared/arenas";
import { homedir } from "node:os";
import { type AgentSetting, agentCommand, conversationsOf, expandConfigFolder } from "../shared/agent";
import { type ModelChoice, applyModelChoice, choiceOf, hasChoice } from "../shared/agent-model";
import type { AgentLocation, AgentLookup } from "../shared/agent-lookup";
import { type AgentId, type ConversationStore, agentByExecutable, agentById } from "../shared/agent-registry";
import { type ResumableAgent, agentProgram, agentStartArguments, conversationMissingNote, resumableAgent, typedShellNote } from "../shared/agent-resume";
import { typedRowOf } from "../shared/typed-agent";
import { describeCommandLine } from "../shared/command-line";
import { type MultiplexerSetting, findMultiplexer, multiplexerCommand, multiplexerSessionName } from "../shared/multiplexer";
import { type EnvCommand, readEnvCommand, startsWithEnv } from "../shared/env-command";
import type { TimberStatus, Worktree } from "../shared/model";
import {
	type EndedAgent, type OpenTerminalRequest, type OpenTerminalResult, type PasteModeScanner, type PasteResult, type PromptDelivery, type Scrollback, type SessionNaming, type TerminalChange, type TerminalOutput, type TerminalSession,
	type StopKeptResult, type TerminalReading, type TypedMark, REBASE_RESOLVE_SESSION_NAME, TERMINAL_UNSUPPORTED_REASON, WORKTREE_SETUP_SESSION_NAME, SCROLLBACK_LIMIT, clampTerminalSize, withPhoneColumns, cleanSessionName, createScrollback, defaultSessionName, pickShell, sessionNameBase,
	pickWindowsShell, agentEndedNote, timberEndedNote, PASTE_NOT_READY, CHOP_NOT_TYPED, chopRunBytes, createPasteModeScanner, pasteProblem, promptBytes, sameTypedMark, bracketedPaste, pasteBytes,
} from "../shared/terminal";
import { ANSWER_GONE, type AnswerTerminalRequest, type AnswerTerminalResult, NOTHING_TYPED, type TypedState, onlyReports, whyNoAnswer } from "../shared/terminal-answer";
import { type PaneSizes, createPaneSizes, redrawsAfter } from "../shared/terminal-redraw";
import { shellQuote } from "../shared/shell-quote";
import { type ShownStatusKind, recordsForWindow, shownStatus, withRecordChange, withSeen } from "../shared/session-status";
import { PROMPT_BUSY_MILLISECONDS, PROMPT_ENTER_MILLISECONDS, PROMPT_QUIET_MILLISECONDS, PROMPT_STILL_STARTING, PROMPT_WAIT_MILLISECONDS, type DeliveredText, isReadyForPrompt, promptEndedMessage, promptQuitMessage, promptNotReadyMessage, waitsForReport } from "../shared/agent-prompt";
import type { AgentRuleChoices } from "../shared/agent-rules";
import { ORCHESTRATOR_NAME, type PlanResult, type PlanSessionRequest, checkPlanSession, isRunningOrchestrator, orchestratorPrompt, orchestratorStart, plannedRecord, readPlan, whyNotOrchestrator, withoutLostPlan } from "../shared/orchestrator";
import { PROBE_ANSWER, type StatusEvent, type StatusRecords, type StatusScanner, createStatusRecords, createStatusScanner } from "../shared/program-status";
import { type AgentReviewSetting, AGENT_REVIEWS_VARIABLE, REVIEW_PUBLISH_VARIABLE, agentReviewVariables, defaultAgentReviewSetting } from "../shared/agent-review-setting";
import { HANDOFF_SETUP_VARIABLE, HANDOFF_VARIABLE, HANDOFF_VARIABLES } from "../shared/handoff";
import { STATUS_VARIABLE, type StatusLine, statusFromLine } from "../shared/status-hooks";
import { CREW_VARIABLE } from "../shared/crew";
import type { CrewAsks } from "./crew";
import { type StatusFileLine, applyTaskLine, isTaskLine } from "../shared/task-lines";
import { asWin32KeyEvents } from "../shared/win32-input";
import { NEW_CONVERSATION_ID, type StartGate, type StartPreview } from "../shared/sleeping-sessions";
import { type RestoreTag, type SavedTyped, isRestoreTag } from "../shared/saved-sessions";
import type { Workflow, WorkflowList } from "../shared/workflows";
import { type SessionTimber, TIMBER_CLI_VARIABLE, searchPathKey, sessionTimberOf, withFolderFirst } from "./timber";
import { conversationExists, conversationFolder } from "./agent-conversations";
import { type AdoptedSession, endedKey } from "./session-layout";
import { withKnownAgents } from "./kept-agents";
import type { HostPort, KeptData, KeptSession, KeptTerminal } from "./kept-sessions";
import type { HostStatus, KeptCarry } from "../shared/host-protocol";
import { type ExecutableWords, findExecutable, isWindowsBatch, locateAgent } from "./find-executable";
import { type FindRepository, findListedWorktree } from "./listed-worktree";
import { rebasePausedIn } from "./read-git";
import { killProcessTree, membersOf, sessionMembers, signalEach, signalGroup } from "./process-session";
import { type PseudoTerminal, type StartPseudoTerminal, startPseudoTerminal } from "./pseudo-terminal";
import { subfolderIn } from "./worktree-subfolder";
import { findRowAgent } from "./agent-ask";
import { messageOf } from "../shared/error-message";
import {
	type ChopInput, type OpenRefusal, attemptLaunchOf, checkOpenRequest, noPausedRebase, notStartedWords, overridesWorkflow, requestedAgentName, requestedAttemptOf, requestedResolveOf, requestedSetupOf, requestedSignInOf, resolveCommandOf, savedAgentCalled, setupCommandOf, signInLaunchOf, workflowAgentOf,
} from "../shared/open-request";
import { type SessionStarts, sessionStartsOf } from "../shared/session-starts";
import { batchRefusal, conversationPick, deliveredTextOf, lookupRefusal, nextPromptWait, savedPartsOf, sessionBaseOf } from "./terminals-parts";

/** How long a closed session's processes get to end after a hang-up, before they are killed. */
const CLOSE_MILLISECONDS = 2000;
/**
 * Output is gathered this long before it is sent, so a busy program sends a
 * few large parts, not many small ones: one a frame at most, so a typed key
 * still echoes within a frame.
 */
const FLUSH_MILLISECONDS = 16;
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

/** What a kept session prints when its host is gone. */
const HOST_LOST_NOTE = "\r\n\x1b[2mThe session host went away, so this session ended.\x1b[0m\r\n";
/** Signals a person sends to end a program on purpose (Ctrl+C, hanging up, `kill`, Ctrl+\\): an agent ended by one does not come back as killed (issue 953). */
const DELIBERATE_SIGNALS: ReadonlySet<string> = new Set(["SIGINT", "SIGHUP", "SIGTERM", "SIGQUIT"]);
/** A typed agent's subfolder is gone (issue 953): it starts in the worktree, where its conversation may not be found. */
function typedFolderGoneNote(subfolder: string): string {
	return `\x1b[2mThe folder ${subfolder.replace(/[\x00-\x1f\x7f]/g, "")} this agent ran in is gone, so it started in the worktree.\x1b[0m\r\n`;
}
/** The same for an agent whose conversation Timber did not know, so it could not be put to sleep in it (issue 953). */
const HOST_LOST_AGENT_NOTE = "\r\n\x1b[2mThe session host went away, so this session ended. Timber did not know the agent's conversation, so it cannot be resumed.\x1b[0m\r\n";
/** What a kept session prints when another Timber window took the sessions over: they run on there. */
const HOST_TAKEN_NOTE = "\r\n\x1b[2mAnother Timber window took over these sessions, which run on there. This window is closing.\x1b[0m\r\n";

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
	/** The multiplexers as saved in Settings. Their command comes only from here, as an agent's does. None when left out. */
	multiplexers?: () => Promise<readonly MultiplexerSetting[]>;
	/**
	 * How new terminal and agent sessions are named, as saved in Settings.
	 * Plain when left out, or when it cannot be read.
	 */
	sessionNaming?: () => Promise<SessionNaming>;
	/**
	 * How agents in sessions review, as saved in Settings (issue 775), told to
	 * each new session in variables. The defaults when left out, or when it
	 * cannot be read.
	 */
	agentReviews?: () => Promise<AgentReviewSetting>;
	/** The provider rule choices in Settings, read as an orchestrator starts or is sent a plan (issue 1229). */
	agentRules?: () => Promise<AgentRuleChoices>;
	/** Where Timber is, for worktree setup sessions. Setup never starts while it is not ready. */
	timber?: () => Promise<TimberStatus>;
	/**
	 * Whether Git says a rebase is paused in a worktree now, read only, before
	 * `timber rebase --resolve` starts there: on a worktree with no paused
	 * rebase Timber would start a new one. Asks Git itself when left out.
	 */
	rebasePaused?: (worktree: string) => Promise<boolean>;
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
	/** Hears every part of output the window is sent, in order per session. Stops while the window is held behind. */
	onOutput: (output: TerminalOutput) => void;
	/**
	 * Hears every part appended to a session's scrollback, in order, whether
	 * the window is held or not: the phone bridge's tap (see
	 * ./phone-bridge.ts), which keeps its own back-pressure per phone. It
	 * never moves what the window has left to draw.
	 */
	onPart?: (output: TerminalOutput) => void;
	/** Hears every size a session's pseudo terminal gets after it started, for the recordings (see ./terminal-recordings.ts). */
	onSize?: (id: string, cols: number, rows: number) => void;
	/** Hears every session that started, ended, or is gone. */
	onChange: (change: TerminalChange) => void;
	/**
	 * Hears a bell a live session's program rang (a BEL outside any sequence), for the phone push (issue 825). Not heard
	 * for output read again from what a kept session held, which is old, nor for a session that is gone.
	 */
	onBell?: (session: TerminalSession) => void;
	/**
	 * Hears a running session that printed something or was typed into, and
	 * one taken over from the session host: the session activity the Terminal
	 * chips' foreground checks follow (see ./typed-watch.ts). Heard for every
	 * part of output, so it must be cheap.
	 */
	onActive?: (session: TerminalSession) => void;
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
	/**
	 * The sessions' crew folders (see ./crew.ts): each session is told its own
	 * as `TIMBER_APP_CREW`, so `timber crew ask` there reaches the app.
	 */
	crew?: Pick<CrewAsks, "add" | "keep" | "adopt" | "remove" | "release" | "abandon" | "agentEnded">;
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
		newId: () => string;
	};
	/**
	 * The agent typed into the saved Terminal chip a restore tag names, once
	 * (`SessionLayout.typedAt`, see ./session-layout.ts). A request for a
	 * shell with such a tag starts that agent in its conversation, from its
	 * row in Settings or by the name it was typed as, and opens a shell when
	 * it cannot: never a fresh agent. With `peek` it is only looked at. None when left out.
	 */
	typedAt?: (tag: unknown, peek?: boolean) => SavedTyped | null;
	/**
	 * The session host kept sessions run in (issue 171,
	 * docs/decision-kept-sessions.md). Never touched while `keepSessions`
	 * answers false: a session then runs in the app, as it always did.
	 */
	host?: HostPort | null;
	/** Another app attached to the host and took its sessions, which run on there. Called once the note is shown; the app is then to quit without ending them. */
	onHostTaken?: () => void;
	/**
	 * These sessions' programs died (issue 953): the session host went away
	 * (`host`), or one agent was killed by a signal (`killed`). Called while
	 * they are still listed as running. Answers the ids put to sleep instead
	 * (see ./session-sleep.ts), which are then forgotten here as a session put
	 * to sleep is; the others end as before. None when left out.
	 */
	asleepInstead?: (ids: readonly string[], cause: "host" | "killed") => ReadonlySet<string>;
	/** Whether new terminal and agent sessions are kept running when the app quits (the keepSessions preference). Read as each session opens. False when left out. */
	keepSessions?: () => Promise<boolean>;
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
	open(request: OpenTerminalRequest, chop?: ChopInput, editor?: AgentLaunch, gate?: StartGate): Promise<OpenTerminalResult>;
	/** What `open` would start for a saved session's request, worked out as `open` does. Starts nothing, takes nothing, and never touches the session host. */
	preview(request: OpenTerminalRequest): Promise<{ ok: true; start: StartPreview } | OpenRefusal>;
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
	/** The saved agents of the orchestrators that run, in every repository (issue 1230). */
	orchestratorAgents(): string[];
	/** The agent of the registry a command runs, `chosen` being the one picked for its row: through `env`, and the file the executable leads to. */
	commandProgram(executable: string, args: readonly string[], chosen: AgentId | null): AgentId | null;
	/**
	 * What a new session can start with besides a shell, by name only
	 * (`Engine.listSessionStarts`): the saved agents `locateAgents` finds,
	 * each with its registry agent, and the saved multiplexers. Nothing starts.
	 */
	sessionStarts(): Promise<SessionStarts>;
	/**
	 * A line a status hook or a task's wrapper left in a session's file (see
	 * ./status-files.ts), dropped when the session is gone or ended. A hook's
	 * line is taken as a report of the session's root record, with the state
	 * the registry gives the event, unless the session runs another agent of
	 * the registry or reports through its own stream. A task line is taken as
	 * a report of its task, whatever the session runs (../shared/task-lines.ts).
	 */
	hookLine(id: string, line: StatusFileLine): void;
	/** Give a session another name. Null for a session that is gone, or a name with nothing in it. */
	rename(id: string, name: string): TerminalSession | null;
	/**
	 * The person saw a session, on the desktop or a phone (issue 815): its
	 * record gets `seen` when it shows Done, Error, or crashed, and with `kind`
	 * only when it shows that one. Announced once, and only when the record
	 * differs. A session that is gone is ignored.
	 */
	see(id: string, kind?: ShownStatusKind): void;
	/** The end of what a session printed, with its size now. Null for a session that is gone. */
	read(id: string): TerminalReading | null;
	/** The window drew a session's parts up to and including `seq`. Only the window's acknowledgements come here. */
	drawn(id: string, seq: number): void;
	/** The size a session's pseudo terminal has now. Null for a session that is gone. */
	size(id: string): { cols: number; rows: number } | null;
	/** Why no session can start here, or null where terminals run. */
	unsupported(): string | null;
	/** Pass typed text on to a running session. Anything else is ignored. */
	write(id: string, data: string): void;
	/** Answer the question a session's agent waits on with one key, unless `whyNoAnswer` (../shared/terminal-answer.ts) says why not. */
	answer(request: AnswerTerminalRequest): AnswerTerminalResult;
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
	/**
	 * Send the orchestrator's prompt and a plan to a running agent of the
	 * main checkout (issue 1229), and mark it as the orchestrator. It is sent
	 * with Enter, except to an agent typed into a terminal, which the person
	 * sends. Nothing is written while the agent asks something, or waits for
	 * the text it was started with.
	 */
	plan(request: PlanSessionRequest): Promise<PlanResult>;
	/**
	 * Type the paths of files a phone attached, and its text, into a running
	 * session (issue 866). Everything is checked before anything is written,
	 * so a refusal writes nothing: the session is gone, still waiting for the
	 * text it was started with, the text cannot be pasted (`pasteProblem`; a
	 * blank text is fine), or an agent has not asked for bracketed paste.
	 * An agent gets each path, quoted for a shell with a space after it, as a
	 * bracketed paste of its own, then the text as one when it is not blank,
	 * then Enter a moment later, as `sendPrompt` does: an agent opens a file
	 * only when its path stands alone. Any other session gets one line, the
	 * text and then the paths, and Enter, so `cat` and a file works.
	 * With `enter` false (issue 949) nothing is submitted: each path goes in
	 * alone at the cursor of whatever program runs there, an agent a person
	 * typed into a shell included, and the text after them.
	 */
	sendAttachments(id: string, paths: string[], text: string, enter?: boolean): PasteResult;
	resize(id: string, cols: number, rows: number): void;
	/**
	 * A phone turned sideways lends a running session `cols` columns (issue 862), or with null gives them back. The
	 * pseudo terminal is as wide as the window's pane or the lent columns, whichever is more, and never taller or shorter
	 * than the window's rows. The record carries `phoneColumns` while they are more than the pane's own. Nothing for a
	 * session that is not running. With `fits` the pseudo terminal has exactly these columns, also where the window's
	 * pane has more (issue 1161), and the record carries `phoneFits`.
	 */
	lend(id: string, cols: number | null, fits?: boolean): void;
	/**
	 * Have a full-screen program draw its whole screen again, for a phone that got the session's kept text (issue 1123):
	 * that text may start in the middle of the output. The pseudo terminal is one row smaller for a moment, as when the
	 * window reads a session afresh (`createPaneSizes` in src/shared/terminal-redraw.ts), and `size` does not say so.
	 * No key is written. Nothing for a shell at its prompt, a session that is not running, or while one is under way.
	 */
	redraw(id: string): void;
	/**
	 * End a session and forget it. Everything in the shell's session is hung
	 * up on, as when a terminal window closes, and whatever is still there
	 * after a moment is killed. Answers once the shell has ended. Safe to
	 * call again.
	 */
	close(id: string): Promise<void>;
	/**
	 * Close every session the app runs, for quitting once the person agreed.
	 * Kept sessions are let go, not closed: they run on in the session host.
	 */
	closeAll(): Promise<void>;
	/** Close every session, kept ones too: the host ends them. */
	stopAll(): Promise<void>;
	/**
	 * End the kept sessions and the host, whatever version it is, and forget
	 * the kept sessions the app listed. The sessions the app runs go on. Counts
	 * what ended; failed with a reason when the host did not end them in time.
	 */
	stopKept(): Promise<StopKeptResult>;
	/** Kill everything in every session the app runs at once and forget them, for quitting with no time to wait. Kept sessions are let go. */
	killAll(): void;
	/** How many sessions still run, kept ones too. */
	liveCount(): number;
	/** How many of those run in the session host. */
	keptCount(): number;
	/**
	 * Take over the sessions a session host still held when the app started
	 * (`HostClient.attach`), each with the output it kept, nothing typed, and
	 * its status as the host read it. `match` finds the saved session each is,
	 * so it takes that chip's place. Returns the sessions it took over.
	 */
	adopt(attached: readonly KeptSession[], match?: (session: { id: string; worktree: string; kind: "terminal" | "agent"; conversation: string | null }) => AdoptedSession | null): TerminalSession[];
	/** Each running session's shell, which leads the session's processes, for looking up what they listen on. Read-only. */
	leaders(): SessionLeader[];
	/** Every running terminal and agent session in chip order, as the quit save needs them. */
	running(): RunningSession[];
	/** What the idle timer reads of every running terminal and agent session (see ../shared/idle-sleep.ts), apart from whether it is on screen. */
	activity(): Omit<IdleCandidate, "onScreen">[];
	/** The agent rows in Settings as last read, for the quit save, which cannot wait. */
	knownAgents(): readonly AgentSetting[];
	/**
	 * Say which agent the person typed into a running Terminal chip, or null
	 * once none runs (see ./typed-watch.ts). Does nothing for any other session
	 * or one that ended, and announces only a change. A change ends what the
	 * program before reported doing, as a new prompt does (issue 693).
	 */
	markTyped(id: string, typed: TypedMark | null): void;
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

/** A running terminal, agent, or multiplexer session, as the quit save needs it (see ./session-layout.ts). */
export interface RunningSession extends ModelChoice {
	id: string;
	/** The worktree's id (`Worktree.id`). */
	worktree: string;
	/** The worktree's registered path, where the session started. */
	path: string;
	kind: "terminal" | "agent" | "multiplexer";
	/** The agent's name in Settings, for an agent. */
	agent: string | null;
	/** The multiplexer's name in Settings, left out for any other session. */
	multiplexer?: string;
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
	/** The session's name, only when the person gave it one, or the chip's name of a workflow's own agent, which keeps it when it sleeps. */
	name: string | null;
	/** The saved session it opened again, when it did. */
	restored: RestoreTag | null;
	/** The process that leads the session: the shell, or the agent that runs in its place. */
	pid: number;
	/** The saved typed agent it runs, when it was started as one; null otherwise. */
	typed: TypedRun | null;
	/** The session's id at the session host, left out for a session the app runs, so a launch finds it again (`SavedSession.kept`). */
	kept?: string;
	/** It runs the agent of an arena attempt, as Timber started it (`OpenTerminalRequest.arenaAttempt`), which begins a new conversation. */
	attempt: boolean;
	/** The chip's name of an arena attempt's agent, such as codex-1, which it is saved under at quit (issue 791); null for any other session. Sleeping it does not keep it. */
	label: string | null;
	/** The workflow whose own agent command it runs, as Timber reported it (issue 640); null for any other session, a workflow's Settings agent included. */
	workflow: string | null;
	/** It is the repository's orchestrator (`TerminalSession.orchestrator`). */
	orchestrator?: true;
}

/** A typed agent the app started again: which agent, the row it started from, the name it was typed as, and its own conversation folder (`SavedTyped.folder`). `cwd` only in what a save read (`SavedTyped.cwd`). */
export interface TypedRun {
	program: AgentId;
	row: string | null;
	executable: string;
	folder?: string;
	cwd?: string;
}

interface Live {
	session: TerminalSession;
	process: PseudoTerminal;
	/** The model and effort an agent from Settings was started with (issue 1226), for its saved session. */
	choice: ModelChoice;
	/** The session runs in the session host: `process` is then a `KeptTerminal`, and what the app does to the program goes through the host. */
	kept: boolean;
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
	/** The size the window's pane last asked for. The pseudo terminal is `ptyCols` wide, never fewer than this. */
	cols: number;
	rows: number;
	/** The columns phones turned sideways lend the session (issue 862), or null. */
	lent: number | null;
	/** The session is exactly as wide as `lent`, for a phone that uses it at its own width (issue 1161). */
	fits: boolean;
	/** Makes the program draw its whole screen again for a phone (issue 1123). Null until a phone first needs it. */
	redraws: PaneSizes | null;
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
	 * line is dropped meanwhile: the agent reports natively. A task line is
	 * still taken, and never sets this.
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
	startedAt: number;
	/** When it last printed something or was typed into, for putting idle agents to sleep (issue 533). */
	lastActive: number;
	/** What was typed into it last, by the window, a phone, or the app (issue 1163). */
	typedLast: TypedState;
	/** The question a phone answered, until the agent says it goes on. */
	answered: string | null;
	/** Whether the name is one the person gave, not a default. */
	renamed: boolean;
	/** What a terminal of this worktree is called before it is numbered, for the name a chip takes once its agent ended and a shell went on. */
	terminalBase: string;
	restored: RestoreTag | null;
	/** The saved typed agent it runs, until it ends. */
	typed: TypedRun | null;
	/** It runs an arena attempt's agent, until it ends. */
	attempt: boolean;
	/** The workflow whose own agent command it runs, until it ends. */
	workflow: string | null;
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
	/** "editor" for the person's terminal editor: a session of that kind, not an agent. Only "Open in editor" starts one. "multiplexer" for a multiplexer from Settings. "sign-in" for an agent's own login, which only Sign in starts. */
	kind?: "editor" | "multiplexer" | "sign-in";
	/** The session is named `name` as it is, not by the naming setting: an arena attempt, named by its label everywhere. */
	fixedName?: boolean;
	/** Set on top of the session's environment, and taken out of it, as Timber asks for an arena attempt. */
	environment?: Record<string, string>;
	unset?: string[];
	/** For an agent from Settings: the agent picked for its row, and its config folder as typed. For a typed agent started by its name: the folder it kept its conversations in, when not the app's. */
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

/** A multiplexer from Settings, started as an agent is, with `{session}` in its command replaced by `sessionName`. */
function launchOfMultiplexer(multiplexer: MultiplexerSetting, sessionName: string): { ok: true; launch: AgentLaunch } | { ok: false; result: OpenTerminalResult } {
	const built = multiplexerCommand(multiplexer, sessionName);
	const section = "Settings, Multiplexers";
	if (!built.ok) return { ok: false, result: { outcome: "failed", message: `${built.message} Change it in ${section}. Nothing was started.` } };
	return {
		ok: true,
		launch: { name: multiplexer.name, executable: built.executable, arguments: built.arguments, words: { what: multiplexer.name, command: `The command of ${multiplexer.name}`, section }, section, kind: "multiplexer" },
	};
}

/**
 * An agent's own login from Settings (issue 348): the executable found for
 * the saved row, which must be named as the agent's own, with only the
 * registry's login arguments, and the row's config folder as the agent's
 * folder variable. Nothing else of the row runs, and nothing of the request.
 */
function launchOfSignIn(agent: AgentSetting, shown: string, place: { searchPath: string; home: string; windows: boolean }): { ok: true; launch: AgentLaunch } | { ok: false; result: OpenTerminalResult } {
	const section = "Settings, Agents";
	const words = { what: agent.name, command: `The command of ${agent.name}`, section };
	const row = findRowAgent(agent, setting => locateAgent(setting, place.searchPath, place.windows));
	const login = signInLaunchOf(agent.name, row, shown);
	if (!login.ok) return login;
	const kept = conversationsOf(row!.agent);
	const own = kept === null ? null : expandConfigFolder(agent.configFolder, place.home);
	return {
		ok: true,
		launch: {
			name: `Sign in to ${agent.name}`, executable: login.executable, arguments: login.arguments, words, section, kind: "sign-in", fixedName: true,
			...(kept !== null && own !== null ? { environment: { [kept.folderVariable]: own } } : {}),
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

/** The rule choices while Settings says none. */
const NO_RULE_CHOICES: AgentRuleChoices = { agentFollowUpsOff: [], agentSignInKinds: {} };
/** Said when the choices the provider rules read cannot be: nothing is allowed on a guess. */
const RULES_UNREAD = "The provider rules could not be read from Settings.";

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

/**
 * What a session's program gets: the app's environment without
 * `OTHER_TERMINAL_VARIABLES`, with the terminal's own variables, the handoff
 * folder with `TIMBER_APP_HANDOFF_SETUP=1` beside it, the session's status
 * file, and the Timber the app runs (`sessionTimberOf` in ./timber.ts): its
 * folder first on the search path, so `timber` in the session is the app's,
 * and its path in `TIMBER_CLI`, where Timber's agent skill looks first. And
 * how agents review (issue 775): `TIMBER_AGENT_REVIEWS=on|off` and
 * `TIMBER_REVIEW_PUBLISH=auto|ask`, which Timber's review guide reads.
 */
export function sessionEnvironment(
	environment: Record<string, string | undefined>,
	handoff: string | null,
	status: string | null = null,
	timber: SessionTimber | null = null,
	platform: NodeJS.Platform = process.platform,
	reviews: AgentReviewSetting = defaultAgentReviewSetting(),
	crew: string | null = null,
): Record<string, string | undefined> {
	const env: Record<string, string | undefined> = { ...environment, TERM: "xterm-256color", COLORTERM: "truecolor", TERM_PROGRAM: "timber-app" };
	for (const name of OTHER_TERMINAL_VARIABLES) delete env[name];
	// A folder or file from the app's own environment, as when it was started from one of its terminals, belongs to another run or session.
	for (const name of HANDOFF_VARIABLES) delete env[name];
	delete env[STATUS_VARIABLE];
	delete env[CREW_VARIABLE];
	// So does the Timber another run of the app named, and how it told agents to review.
	delete env[TIMBER_CLI_VARIABLE];
	delete env[AGENT_REVIEWS_VARIABLE];
	delete env[REVIEW_PUBLISH_VARIABLE];
	Object.assign(env, agentReviewVariables(reviews));
	if (handoff !== null) {
		env[HANDOFF_VARIABLE] = handoff;
		// The app runs the setup Timber leaves to it, in a Setup session in the new worktree.
		env[HANDOFF_SETUP_VARIABLE] = "1";
	}
	if (status !== null) env[STATUS_VARIABLE] = status;
	if (crew !== null) env[CREW_VARIABLE] = crew;
	if (timber !== null) {
		env[TIMBER_CLI_VARIABLE] = timber.cli;
		if (timber.folder !== null) {
			const key = searchPathKey(env);
			env[key] = withFolderFirst(timber.folder, env[key], platform === "win32" ? ";" : ":");
		}
	}
	return env;
}

/**
 * What a session's program is started with: Codex, which can be set to trim
 * its shell's environment, is also given the crew folder by name (Timber's
 * docs/ide-contract.md). Added at the start only, never to the command the
 * session shows or saves, after the agent's own arguments and before a `--`.
 */
function crewArguments(start: { argv: string[]; program: ResumableAgent | null; crewAt?: number | null }, folder: string | null): string[] {
	if (folder === null || start.program !== "codex" || start.crewAt === undefined || start.crewAt === null) return start.argv;
	const dashes = start.argv.indexOf("--", start.crewAt);
	const at = dashes < 0 ? start.argv.length : dashes;
	return [...start.argv.slice(0, at), "-c", `shell_environment_policy.set.${CREW_VARIABLE}=${JSON.stringify(folder)}`, ...start.argv.slice(at)];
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
 * - a multiplexer session starts like an agent's, from the saved
 *   multiplexers (`multiplexer` in the request names it), with `{session}` in
 *   its command replaced by a name made from the repository and the worktree
 *   (`multiplexerSessionName`). Its kind is "multiplexer". Closing the chip
 *   hangs up on the client only; the multiplexer's server keeps its sessions.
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
 *   they print is never read. When setup ends by itself, the session goes on
 *   as the person's shell in the worktree's folder, as an ended agent's
 *   does (below, issue 885): what setup printed stays above, with a note of
 *   how it ended, the chip keeps the name "Setup" until a restart brings it
 *   back as a Terminal, and how setup ended stays on the session as
 *   `endedSetup`, so an agent that waits for setup still hears it. Setup
 *   never runs in the session host, so neither does the shell after it.
 *   Resolving a paused rebase, the other Timber command, stays ended.
 * - Only a worktree Timber lists, in a repository in the app's list, with its
 *   folder there, gets one. Each request starts another, beside the ones the
 *   worktree has, named after the shell or the agent ("Terminal",
 *   "Terminal 2", "Codex", ...), or, as Settings says, after the worktree's
 *   branch or its issue key ("feature-login", "Codex: GH-122"). A setup
 *   session is always "Setup", numbered beside another ("Setup 2"). The name is set once, when the session opens.
 * - A session opened again after a restart may bring the name the person
 *   gave it, and an agent the id of its own conversation. An agent of the
 *   registry with a `resume` goes back to it with its own words (Claude
 *   Code's `--resume <id>`, Codex's `resume <id>`, Pi's `--session-id <id>`), only when the
 *   conversation is still in the agent's own folder; otherwise the agent
 *   starts fresh and its terminal says so. A fresh agent that takes the id
 *   of a new conversation (Claude Code, Grok Build, Qwen Code, Pi) gets one, so its
 *   conversation is known from the start, and so does such an agent run by
 *   a workflow's own command or an arena attempt, by its name (issue 1043).
 *   The id is read only as a UUID,
 *   and only ever follows a flag the app adds itself (see
 *   ../shared/agent-resume.ts). A command that already picks a
 *   conversation, or any other agent, starts as typed.
 * - Output is kept, up to `SCROLLBACK_LIMIT`, so the interface can draw a
 *   session again, and is sent in numbered parts, never far ahead of what
 *   the window drew (`UNDRAWN_LIMIT`).
 * - When the shell ends by itself, what it left running is hung up on, as a
 *   terminal does when it closes. The session stays, with how it ended,
 *   until it is closed.
 * - When an agent's process ends by itself (not closed from the app), the same session goes on as the person's shell
 *   in the worktree's folder, so the chip stays usable. It keeps its id, and
 *   its name unless the person left it a default, which becomes a terminal's, and what the agent printed stays above, followed by a note. It
 *   becomes a terminal session: it counts as one, and a restart opens it as a
 *   terminal. What the agent ended with stays on the session as `endedAgent`.
 *   What the agent left running is still hung up on and still ended when the
 *   session is closed. The shell starts in the same step as the swap, so no
 *   typed text, and no Enter of a prompt that was waiting, reaches the wrong
 *   program. A shell that exits later stays exited, with no second shell. If
 *   the shell cannot start, the session ends as an agent's did before. An
 *   agent killed by a signal that the last save found in its conversation
 *   sleeps instead, and one whose session host went away too (issue 953,
 *   `asleepInstead`): its chip becomes a sleeping chip, to come back in
 *   that conversation when it is opened.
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
		findRepository, findKnownRepository, multiplexers = async () => [], onOutput, onPart, onSize, onChange, onBell, onActive, agents: readSavedAgents = async () => [], typedAt = () => null, sessionNaming = async (): Promise<SessionNaming> => "plain", agentReviews = async () => defaultAgentReviewSetting(), agentRules = async () => NO_RULE_CHOICES, timber = async (): Promise<TimberStatus> => ({ state: "not-found", source: "path", path: null }), rebasePaused = rebasePausedIn, environment = process.env, handoffFolder = async () => null, statusFolder = async () => null, crew, platform = process.platform,
		arenaLaunch = async () => ({ outcome: "failed", message: "Arena attempts cannot start here. Nothing was started." }),
		workflows = async (): Promise<WorkflowList> => ({ ok: false, message: "Workflows cannot be read here." }),
		startTerminal = startPseudoTerminal(platform),
		closeMilliseconds = CLOSE_MILLISECONDS, flushMilliseconds = FLUSH_MILLISECONDS, undrawnLimit = UNDRAWN_LIMIT, chopWaitMilliseconds = CHOP_WAIT_MILLISECONDS, chopQuietMilliseconds = CHOP_QUIET_MILLISECONDS,
		now = Date.now, host = null, onHostTaken, asleepInstead = () => new Set<string>(), keepSessions = async () => false,
		promptWaitMilliseconds = PROMPT_WAIT_MILLISECONDS, promptQuietMilliseconds = PROMPT_QUIET_MILLISECONDS, promptEnterMilliseconds = PROMPT_ENTER_MILLISECONDS, promptBusyMilliseconds = PROMPT_BUSY_MILLISECONDS,
	} = dependencies;
	const conversations = dependencies.conversations ?? {
		exists: (store: ConversationStore, id: string, folder: string) => conversationExists[store](id, folder),
		newId: () => crypto.randomUUID(),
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

	/** Kept sessions that wait for the host to start them: their names are taken already, so two that open at once are named apart. */
	const starting = new Set<{ worktree: string; name: string; orchestrator: string | null }>();
	/** The names a new session of a worktree must differ from: its sessions' and the ones starting. */
	const namesIn = (worktreeId: string) => [...inWorktree(worktreeId).map(live => live.session.name), ...[...starting].filter(entry => entry.worktree === worktreeId).map(entry => entry.name)];

	/** The kept session behind a live session. Only for one with `kept` set. */
	const keptOf = (live: Live) => live.process as KeptTerminal;
	const isKept = (child: PseudoTerminal): child is KeptTerminal => "closeAndWait" in child;

	/** An environment as the host takes it: text only. */
	function textOnly(env: Record<string, string | undefined>): Record<string, string> {
		const text: Record<string, string> = {};
		for (const [name, value] of Object.entries(env)) if (value !== undefined) text[name] = value;
		return text;
	}

	function send(live: Live, output: TerminalOutput): void {
		live.undrawn.push({ seq: output.seq, size: output.data.length });
		live.undrawnSize += output.data.length;
		if (live.undrawnSize > undrawnLimit) live.held = true;
		onOutput(output);
	}

	/** The session printed something or was typed into: for idle sleep (issue 533) and the Terminal chips' foreground checks (issue 732). */
	function touch(live: Live): void {
		live.lastActive = now();
		onActive?.(live.session);
	}

	/**
	 * Take in printed text: read the status sequences out of it, answer a
	 * probe on the session's input, and keep the text to send. The text
	 * itself is not changed.
	 */
	function take(live: Live, text: string): void {
		if (text !== "") {
			touch(live);
			live.typedLast = { ...live.typedLast, heard: true };
		}
		if (live.redraws?.holding()) live.redraws.heard(text);
		live.pasteMode.scan(text);
		if (live.prompt !== null) live.prompt.lastOutput = Date.now();
		takeChop(live);
		for (const event of live.scanner.scan(text)) takeEvent(live, event, true);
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

	/**
	 * Take one status sequence read out of a session's output: answer a probe, or apply a report, a prompt, or a reset.
	 * A bell is no status: it touches no record, and rings only when `printed` is true, output as it printed, never when
	 * the output is read again from what a kept session held.
	 */
	function takeEvent(live: Live, event: StatusEvent, printed: boolean): void {
		if (event.type === "probe") {
			answerProbe(live);
			return;
		}
		if (event.type === "bell") {
			if (printed && sessions.get(live.session.id) === live) onBell?.({ ...live.session });
			return;
		}
		// A report from the stream says the program reports natively; a new prompt or a reset ends that, as it ends the records.
		if (event.type === "report" && event.report !== null) live.native = true;
		else if (event.type === "prompt" || event.type === "reset") live.native = false;
		if (live.records.apply(event)) {
			live.statusChanged = true;
			forgetSeen(live);
		}
		forgetAnswered(live);
	}

	/**
	 * A seen mark goes with the report that leaves its state. A turn can come
	 * and go within one flush, as in output the host held while the app was
	 * starting, and the change then told would show the state it was seen in.
	 */
	function forgetSeen(live: Live): void {
		if (live.session.seen === undefined) return;
		if (shownStatus({ ...live.session, ...recordsForWindow(live.records) }).kind === live.session.seen) return;
		const { seen: _gone, ...rest } = live.session;
		live.session = rest;
	}

	/** Whether the session's program says that it waits for the person. */
	const asks = (live: Live) => live.records.root()?.state === "blocked";
	/** An agent that goes on may ask the same question again later. */
	function forgetAnswered(live: Live): void {
		if (!asks(live)) live.answered = null;
	}

	/** Write what a person or the app types. An answer to a question waits until what came of it is drawn. */
	function typeInto(live: Live, bytes: string): void {
		live.typedLast = { at: now(), heard: false };
		live.process.write(bytes);
	}

	/** Answer a probe on the session's input, at most once a while. */
	function answerProbe(live: Live): void {
		if (live.prompt !== null) live.prompt.probed = true;
		// The host answers every probe of a session it keeps, whether the app is attached or not.
		if (live.kept) return;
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
		touch(live);
		typeInto(live, bytes.paste);
		if (enter) {
			// The Enter belongs to the program that got the paste, not to a shell that took the session over.
			const target = live.process;
			setTimeout(() => {
				const still = sessions.get(live.session.id) === live && live.session.state.kind === "running" && live.process === target;
				if (still) typeInto(live, bytes.enter);
				onEntered?.(still);
			}, promptEnterMilliseconds);
		}
		return { outcome: "pasted" };
	}

	/** The running session that can take text now, or why it cannot. An agent still waiting for the text it was started with may be on a first-run screen. */
	function takingText(id: string): Live | Exclude<PasteResult, { outcome: "pasted" }> {
		const live = sessions.get(id);
		if (!live || live.session.state.kind !== "running") return { outcome: "gone", message: "The session has ended." };
		return live.prompt === null ? live : { outcome: "not-ready", message: PROMPT_STILL_STARTING };
	}

	/** The text typed with a phone's files and each path's paste, or why nothing can be typed. Writes nothing. */
	function attachmentPastes(paths: string[], text: string): { pastes: string[] } | { refused: string } {
		const blank = text.trim() === "";
		const problem = blank ? null : pasteProblem(text);
		if (problem !== null) return { refused: problem };
		const pastes = paths.map(path => `${shellQuote(path)} `);
		for (const paste of pastes) {
			const refused = pasteProblem(paste);
			if (refused !== null) return { refused };
		}
		return { pastes: blank ? pastes : [...pastes, text] };
	}

	/** Type each paste at the cursor, with no Enter. An agent that has not asked for bracketed paste is on a screen of its own, not at its prompt. */
	function insertPastes(live: Live, pastes: string[]): PasteResult {
		const asked = live.pasteMode.on();
		const runsAgent = live.session.kind === "agent" && live.session.endedAgent === undefined;
		const writes = pastes.map(paste => pasteBytes(paste, asked));
		if ((runsAgent && !asked) || writes.includes(null)) return { outcome: "not-ready", message: PASTE_NOT_READY };
		touch(live);
		for (const bytes of writes) if (bytes !== null) typeInto(live, bytes);
		return { outcome: "pasted" };
	}

	/** Type a phone's files into a running session (`sendAttachments`). */
	function attach(live: Live, paths: string[], text: string, enter: boolean): PasteResult {
		const typed = attachmentPastes(paths, text);
		if ("refused" in typed) return { outcome: "refused", message: typed.refused };
		if (!enter) return insertPastes(live, typed.pastes);
		if (live.session.kind !== "agent") {
			const line = [...(text.trim() === "" ? [] : [text]), ...paths.map(shellQuote)].join(" ");
			return deliver(live, line, true);
		}
		if (!live.pasteMode.on()) return { outcome: "not-ready", message: PASTE_NOT_READY };
		touch(live);
		for (const paste of typed.pastes) typeInto(live, bracketedPaste(paste));
		// The Enter belongs to the program that got the pastes, not to a shell that took the session over.
		const target = live.process;
		setTimeout(() => {
			if (sessions.get(live.session.id) === live && live.session.state.kind === "running" && live.process === target) typeInto(live, "\r");
		}, promptEnterMilliseconds);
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
			typeInto(live, bytes);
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
		onPart?.({ id: live.session.id, seq, data });
	}

	/** What the host keeps of a session beside its record, for the app that takes it over. */
	function carryOf(live: Live): KeptCarry {
		const { typed } = live;
		return {
			agent: live.agent, resumable: live.resumable, conversation: live.conversation, conversationFolder: live.conversationFolder,
			typed: typed === null ? null : { program: typed.program, row: typed.row, executable: typed.executable, ...(typed.folder === undefined ? {} : { folder: typed.folder }) },
			startedAt: live.startedAt, attempt: live.attempt, workflow: live.workflow, terminalBase: live.terminalBase, renamed: live.renamed,
		};
	}

	/** The pseudo terminal's columns: the window's own, or more while phones lend them, or a phone's own while it uses the session at that width. */
	function ptyCols(live: Live): number {
		if (live.fits && live.lent !== null) return live.lent;
		return Math.max(live.cols, live.lent ?? 0);
	}

	/** Give the pseudo terminal of a session, or the one about to be its own, the size the session has now. */
	function sizeTo(live: Live, child: PseudoTerminal = live.process): void {
		child.resize(ptyCols(live), live.rows);
		onSize?.(live.session.id, ptyCols(live), live.rows);
	}

	/** What changes a session's size for a moment so its program draws its whole screen again. Only `nudge` is used: the window paces the sizes of its own pane. */
	function redrawsOf(live: Live): PaneSizes {
		return createPaneSizes({
			size: () => ({ cols: ptyCols(live), rows: live.rows }),
			resize(cols, rows) {
				live.process.resize(cols, rows);
				onSize?.(live.session.id, cols, rows);
			},
			wholeScreen: () => true,
			later(milliseconds, run) {
				const timer = setTimeout(run, milliseconds);
				return () => clearTimeout(timer);
			},
			now: () => performance.now(),
		});
	}

	/** Forget a redraw under way: its program ended, or the app lets go of the session. Answers whether the pseudo terminal still had the smaller size. */
	function dropRedraw(live: Live): boolean {
		const holding = live.redraws?.holding() ?? false;
		live.redraws?.dispose();
		live.redraws = null;
		return holding;
	}

	/** A record with no lent columns, for what outlives them: the session host's copy. */
	function withoutLentColumns(session: TerminalSession): TerminalSession {
		const { phoneColumns: _lent, phoneFits: _fits, ...rest } = session;
		return rest;
	}

	/** Tell the window and the phones when the lent columns, more than the window's own or a phone's own width, differ from the record's. */
	function noteLent(live: Live): void {
		const next = withPhoneColumns(live.session, { lent: live.lent, fits: live.fits, own: live.cols });
		if (next !== live.session) changed(live, next);
	}

	/** The session's record as it ends: no lent columns, and nothing is lent any more. A shell that takes the place of its agent keeps them instead. */
	function endedRecord(live: Live): Omit<TerminalSession, "typed" | "phoneColumns" | "phoneFits"> {
		live.lent = null;
		live.fits = false;
		const { typed: _typedMark, phoneColumns: _lent, phoneFits: _fits, ...ending } = live.session;
		return ending;
	}

	function changed(live: Live, session: TerminalSession | null): void {
		// When it became Working is stamped here, the one place a session changes, so the window can tell how long it has worked. A seen mark does not outlive the state it was seen in.
		if (session) live.session = withRecordChange(live.session, session, now());
		// The host keeps what the app knows of the session, for the notices it shows while the app is away.
		// The lent width is the app's own: the host keeps the session at the window's width, and a crash must not bring a lent width back. The seen mark goes with the record, for the host to keep while the app is away (issue 1206).
		if (session && live.kept) keptOf(live).meta({ ...withoutLentColumns(live.session) }, carryOf(live));
		onChange({ id: live.session.id, session: session ? { ...live.session } : null });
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
			/** For an agent: where its own arguments begin in `argv`, or null when nothing may be added among them. */
			crewAt?: number | null;
			/** A conversation was asked for and could not be gone back to. */
			missing: boolean;
			/** A typed agent could not come back, so the shell starts in its place. */
			shellInstead?: boolean;
			/** The agent's own executable, for the session's `shell`, when `env` starts it (issue 659); else argv's first word is. */
			shell?: string;
		}
		| { ok: false; result: OpenTerminalResult };

	const plain = { resumable: null, conversation: null, missing: false, program: null, conversationFolder: null } as const;

	/**
	 * What a session starts with. `resume` is a saved conversation, and
	 * `settings` says the launch is an agent from Settings: only such an agent
	 * goes back to a conversation. A workflow's own agent or an arena
	 * attempt, whose commands come from Timber, only ever gets the id of a
	 * new one (issue 1043).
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
			// A batch file would hand the note to cmd.exe, which reads it: only a Timber executable gets it.
			if (windows && run.name === REBASE_RESOLVE_SESSION_NAME && isWindowsBatch(run.timber)) {
				return { ok: false, result: { outcome: "failed", message: `Timber at ${run.timber} is a batch file, which would pass the note through cmd.exe, so the rebase was not handed to its agent. Nothing was started.` } };
			}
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
		if (launch.kind === "multiplexer") return { ok: true, kind: "multiplexer", base: launch.name, argv, command: describeCommandLine(argv), ...plain };
		// A login runs as the registry gives it: no conversation, resume, or status hook is added.
		if (launch.kind === "sign-in") return { ok: true, kind: "sign-in", base: launch.name, argv, command: describeCommandLine(argv), ...(launch.environment ? { environment: launch.environment } : {}), ...plain };
		return agentStartOf(launch, lookup.path, resume, settings, typed);
	}

	/** What an agent found at `path` starts with, and where it keeps its conversations. */
	function agentStartOf(launch: AgentLaunch, path: string, resume: string | null, settings: boolean, typed: AgentId | null): Start {
		const chosen = settings ? launch.chosen : null;
		// Only a row from Settings is read through `env`: a workflow's agent and an arena attempt run as Timber gives them, and a typed agent is a row with nothing after its executable, or a bare name, so never `env`.
		const words = settings && typed === null ? launchWordsOf(launch, path, chosen) : plainWords(launch, path);
		// What the found file leads to tells a name other programs install too, such as `agent`. The agent still starts as found, since some read the name they were started as.
		const { real } = words;
		// A typed agent started by its name must be that agent by its name; one from its row, the row's agent.
		if (typed !== null && !isTypedAgent(launch, real, typed)) return { ok: true, kind: "terminal", base: "Terminal", argv: [], command: "", ...plain };
		// An agent picked for the row in Settings takes the place of the name.
		const program = agentProgram(words.executable, real, chosen);
		const kept = conversationsOf(program === null ? null : agentById(program));
		// The row's config folder, for an agent that keeps its conversations in one: the agent starts with its variable set to it, and is looked for there.
		const own = settings && kept !== null ? expandConfigFolder(launch.configFolder, environment.HOME || homedir()) : null;
		const folder = kept === null ? null : folderOf(kept, own, words.variables);
		const extra = { ...changesOf(launch, kept === null ? null : own, kept), ...(words.shell === path ? {} : { shell: words.shell }) };
		// Where the agent's own arguments begin, for what is added at the start only. An `env` command not read through takes none.
		const crewAt = startsWithEnv(words.executable) ? null : words.head.length;
		if (!settings) return { ok: true, kind: "agent", base: launch.name, ...ownConversation(words, program), ...extra, program, conversationFolder: folder, crewAt };
		return { ok: true, kind: "agent", base: launch.name, ...settingsConversation(words, chosen ?? undefined, resume, folder, typed === null), ...extra, program, conversationFolder: folder, crewAt };
	}

	/** What an agent's environment gets and loses: the launch's own changes, and the row's config folder as the agent's folder variable. */
	function changesOf(launch: AgentLaunch, own: string | null, kept: ReturnType<typeof conversationsOf>): { environment?: Record<string, string>; unset?: string[] } {
		const environmentSet = own !== null && kept !== null ? { ...launch.environment, [kept.folderVariable]: own } : launch.environment;
		return { ...(environmentSet ? { environment: environmentSet } : {}), ...(launch.unset ? { unset: launch.unset } : {}) };
	}

	/**
	 * Where an agent keeps its conversations: the row's config folder, unless
	 * the command's own `env` sets the folder variable, which then wins, as it
	 * does when the agent runs; else the folder the environment names, with
	 * the command's `env` variables on top of the app's (issue 659).
	 */
	function folderOf(kept: NonNullable<ReturnType<typeof conversationsOf>>, own: string | null, variables: Record<string, string>): string {
		if (own !== null && !Object.hasOwn(variables, kept.folderVariable)) return own;
		const merged = { ...environment, ...variables };
		return conversationFolder(kept, merged, merged.HOME || homedir());
	}

	/**
	 * The arguments and the conversation of an agent from Timber's own
	 * command, a workflow's or an arena attempt's (issue 1043): a new one,
	 * with the id first, when the agent it is by its name takes a new id and
	 * the arguments leave room for it; else as Timber gave it, with none.
	 */
	function ownConversation(words: AgentWords, program: ResumableAgent | null) {
		const resumable = program === null ? null : resumableAgent(words.executable, words.arguments, words.real);
		const fresh = resumable === null || agentById(resumable).resume!.fresh === null ? null : conversations.newId();
		const started = [...words.head, ...agentStartArguments(resumable, words.arguments, fresh === null ? null : { fresh })];
		return { argv: started, command: describeCommandLine(started), resumable: fresh === null ? null : resumable, conversation: fresh, missing: false };
	}

	/** The arguments and the conversation of an agent from Settings: the saved one when it is still there, else a fresh one when the agent takes a new id. */
	function settingsConversation(words: AgentWords, chosen: AgentSetting["agent"], resume: string | null, folder: string | null, fresh: boolean) {
		// The conversation is only ever checked in the agent's own folder, and only a UUID gets that far.
		// An `env` command not read through (`env -i claude`) starts as typed, so nothing lands among env's own words.
		const resumable = startsWithEnv(words.executable) ? null : resumableAgent(words.executable, words.arguments, words.real, chosen);
		const recipe = resumable === null ? null : agentById(resumable).resume;
		const exists = (id: string, place: string) => recipe !== null && conversations.exists(recipe.conversations.store, id, place);
		const pick = conversationPick({ recipe, resume, folder, exists, newId: () => conversations.newId(), fresh });
		// What the app adds goes right after the agent's own executable: after `env` and its variables, when it starts the agent.
		const started = [...words.head, ...agentStartArguments(resumable, words.arguments, pick)];
		const conversation = pick === null ? null : "resume" in pick ? pick.resume : pick.fresh;
		return { argv: started, command: describeCommandLine(started), resumable, conversation, missing: resume !== null && conversation !== resume };
	}

	/**
	 * A launch's words as the agent rules read them. `executable` names the
	 * agent and `arguments` are its own; `head` is what runs up to and with
	 * the agent's executable, so the app's own words go right after it.
	 */
	interface AgentWords {
		executable: string;
		arguments: string[];
		/** The file the agent's executable leads to with every link followed, or null. */
		real: string | null;
		head: string[];
		/** The agent's executable, as found, for the session's `shell`. */
		shell: string;
		/** What `env` sets before the agent starts. */
		variables: Record<string, string>;
	}

	function plainWords(launch: AgentLaunch, path: string): AgentWords {
		return { executable: launch.executable, arguments: launch.arguments, real: realPathOf(path), head: [path], shell: path, variables: {} };
	}

	/**
	 * A launch read through `env` when it starts with `env NAME=value ...` and
	 * the program after it is an agent (issue 659): by the agent picked for the
	 * row, else by the program's name. The program stays as typed, so `env`
	 * looks it up with its own variables, as it always did; it is looked up
	 * here too only for the file it leads to and the chip. Anything else is
	 * read as it is, and runs as before.
	 */
	function launchWordsOf(launch: AgentLaunch, path: string, chosen: AgentSetting["agent"] | null): AgentWords {
		const through = programThroughEnv(launch.executable, launch.arguments, launch.words);
		if (through === null || agentProgram(through.read.program, through.real, chosen) === null) return plainWords(launch, path);
		const { read } = through;
		return { executable: read.program, arguments: read.arguments, real: through.real, head: [path, ...read.assignments, read.program], shell: through.path ?? read.program, variables: read.variables };
	}

	/** A command read through `env`, with its program looked up as `env` would, on the PATH it sets or the app's; null when it does not start with `env`. */
	function programThroughEnv(executable: string, args: readonly string[], words: ExecutableWords): { read: EnvCommand; path: string | null; real: string | null } | null {
		const read = readEnvCommand(executable, args);
		if (read === null) return null;
		const found = findExecutable(read.program, read.variables.PATH ?? environment.PATH ?? environment.Path ?? "", words);
		return { read, path: found.ok ? found.path : null, real: found.ok ? realPathOf(found.path) : null };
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

	/** A Timber command to run in place of the shell: a worktree's setup, or resolving its paused rebase, with the Timber the app found. */
	interface TimberRun {
		timber: string;
		arguments: string[];
		name: string;
		what: string;
	}

	/** What decides what a request starts: enough to look at it, as `preview` does. */
	interface StartPlan {
		request: OpenTerminalRequest;
		/** The chop to start with: a review from the request is a prompt chop. */
		chop: ChopInput | undefined;
		editor: AgentLaunch | undefined;
		/** An arena attempt's launch, as Timber says to run it. */
		attempt: AgentLaunch | null;
		/** The agent from Settings that starts, asked for by name or picked for a workflow. */
		agent: AgentSetting | null;
		/** The multiplexer from Settings that starts, asked for by name. */
		multiplexer: MultiplexerSetting | null;
		/** An agent's own login from Settings, which Sign in starts (issue 348). */
		signIn: AgentLaunch | null;
		run: TimberRun | null;
		workflowLaunch: AgentLaunch | null;
		/** The agent typed into the saved Terminal chip this shell opens again, from the saved file only, never from the request. */
		typedSaved: SavedTyped | null;
		/** The agent rows in Settings, read only when the typed agent names one. */
		typedRows: readonly AgentSetting[];
		worktree: Worktree;
	}

	/** What a session that may open is made of, once every lookup and wait is done: a plan with what the session itself is given as it starts. */
	interface OpenPlan extends StartPlan {
		/** It starts as the repository's orchestrator (issue 1229). */
		orchestrator?: boolean;
		/** The provider rule choices, read for the orchestrator only. Null when Settings could not be read. */
		rules: AgentRuleChoices | null;
		naming: SessionNaming;
		/** Whether a terminal or agent session starts in the session host. */
		keep: boolean;
		/** How agents in the session review, read as it starts (see `sessionEnvironment`). */
		reviews: AgentReviewSetting;
		handoff: string | null;
		/** The Timber the app runs, as the session learns of it, or null while there is none (see `sessionEnvironment`). */
		timberOfSession: SessionTimber | null;
		folder: Awaited<ReturnType<NonNullable<TerminalDependencies["statusFolder"]>>>;
	}

	/** Ask Timber what the attempt runs, decided as in the mock (`requestedAttemptOf`, `attemptLaunchOf`). Null with a result when nothing may start. */
	async function attemptOf(request: OpenTerminalRequest): Promise<{ launch: AgentLaunch | null; refused: OpenTerminalResult | null }> {
		const wanted = requestedAttemptOf(request);
		if (!wanted.ok) return { launch: null, refused: wanted.result };
		if (wanted.attempt === null) return { launch: null, refused: null };
		const { arena, attempt } = wanted.attempt;
		let answer: ArenaLaunch;
		try {
			answer = await arenaLaunch({ repository: request.repository, worktree: request.worktree, arena, attempt });
		} catch (error) {
			return { launch: null, refused: { outcome: "failed", message: `Could not ask Timber how to start ${attempt}: ${messageOf(error)}. Nothing was started.` } };
		}
		const started = attemptLaunchOf(attempt, request.worktree, answer);
		if (!started.ok) return { launch: null, refused: started.result };
		return { launch: launchOfAttempt(attempt, started.launch.argv, started.launch.environment, started.launch.unset), refused: null };
	}

	/** An agent saved in Settings, by name. */
	async function savedAgent(name: string): Promise<{ ok: true; agent: AgentSetting } | { ok: false; result: OpenTerminalResult }> {
		let saved: readonly AgentSetting[];
		try {
			saved = await agents();
		} catch (error) {
			return { ok: false, result: { outcome: "failed", message: `Could not read the agents in Settings: ${messageOf(error)}. Nothing was started.` } };
		}
		return savedAgentCalled(saved, name);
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
				receive(live, text);
			},
		});
		return { child, ended: watch(child, owner) };
	}

	/** Take in what a session's program printed, and send it on in a part once enough is gathered or a frame passed. */
	function receive(live: Live, text: string): void {
		take(live, text);
		if (live.pending.length >= PART_LIMIT) flush(live);
		else live.flushTimer ??= setTimeout(() => flush(live), flushMilliseconds);
	}

	/**
	 * An agent, a terminal editor, or a worktree's setup goes on as the
	 * person's shell. Everything else, a shell and another Timber command such
	 * as resolving a rebase, stays ended, as does any kept session while they
	 * are being stopped: the host is going away. Setup never runs in the host.
	 */
	async function goesOnAsShell(live: Live, child: PseudoTerminal, keptChild: KeptTerminal | null, end: { exitCode: number | null; signal: string | null }, notSent: { prompt?: PromptDelivery }): Promise<boolean> {
		if (live.session.kind !== "agent" && live.session.kind !== "editor" && !runsSetup(live)) return false;
		if (keptChild === null) return continueAsShell(live, child, end, notSent);
		return !stoppingKept && await continueKeptAsShell(live, keptChild, end, notSent);
	}

	/** Whether a session runs a worktree's setup: a Timber command started under setup's name, which `timberRunOf` gives it. */
	function runsSetup(live: Live): boolean {
		return live.session.kind === "timber" && live.launchName === WORKTREE_SETUP_SESSION_NAME;
	}

	/**
	 * Watch a program end, and deal with how: the session's records, an agent
	 * that goes on as a shell, the exit shown. For a program in the session
	 * host, which hung up on what it left and listed it already, the host's
	 * word is taken instead.
	 */
	/** What the end of a session's program changes before the window is told: what it left, and the status. */
	function recordExit(live: Live, child: PseudoTerminal, keptChild: KeptTerminal | null): void {
		// What the shell left running is hung up on, as when a terminal closes. A program started with nohup goes on; closing the session ends it too.
		// On Windows closing the pseudo console already hung up on what was attached to it.
		if (keptChild === null) hangUp(live);
		live.leftovers = keptChild === null ? sessionMembers(child.pid) ?? [] : keptChild.leftovers() ?? [];
		// The exit is told in one change with the status: working and blocked end with the process.
		live.records.exited();
		live.native = false;
		live.statusChanged = false;
		dropRedraw(live);
		flush(live);
	}

	function watch(child: PseudoTerminal, owner: () => Live | undefined): Promise<void> {
		const keptChild = isKept(child) ? child : null;
		return child.exited.then(async () => {
			// Output can still be on its way after the shell ended. A program left in the background can hold the terminal open, so do not wait for long.
			await Promise.race([child.drained, wait(DRAIN_MILLISECONDS)]);
			if (keptChild === null) child.close();
			const live = owner();
			if (!live || live.process !== child) return;
			recordExit(live, child, keptChild);
			// A session closed meanwhile is already gone and stays gone.
			if (sessions.get(live.session.id) !== live) return;
			const end = child.ended() ?? { exitCode: null, signal: null };
			const unsent = live.prompt;
			const notSent = unsent ? { prompt: { state: "not-sent" as const, message: promptEndedMessage(live.session.name, unsent.what), ...reviewTag(unsent.what) } } : {};
			if (sleptWhenKilled(live, end)) return;
			dropChop(live);
			noteEnded(live);
			if (await goesOnAsShell(live, child, keptChild, end, notSent)) return;
			if (sessions.get(live.session.id) !== live) return;
			noteTimberEnded(live, end);
			live.pasteMode.reset();
			releaseSessionFiles(live);
			const ending = endedRecord(live);
			changed(live, { ...ending, state: { kind: "exited", ...end }, ...recordsForWindow(live.records), ...notSent });
		});
	}

	/**
	 * An agent the app started that was killed by a signal, by the system or a
	 * person, sleeps in its conversation instead of going on as a shell (issue
	 * 953), when it can come back whole. Not one stopped with the host. Answers
	 * whether it was put to sleep, and then forgotten.
	 */
	function sleptWhenKilled(live: Live, end: { exitCode: number | null; signal: string | null }): boolean {
		if (live.session.kind !== "agent" || end.signal === null || DELIBERATE_SIGNALS.has(end.signal) || stopAsked.has(live)) return false;
		if (!asleepInstead([live.session.id], "killed").has(live.session.id)) return false;
		forgetAsleep(live);
		// The host still holds the ended session: it is let go, or the next launch would take it over in place of the sleeping chip.
		if (live.kept) keptOf(live).dismiss();
		// What the agent left that ignored the hang-up is ended after the same time a close gives it.
		else setTimeout(() => killLeftovers(live), closeMilliseconds);
		return true;
	}

	/** A Timber command that stays ended, such as resolving a rebase, says how it ended below its own message (issue 1004). */
	function noteTimberEnded(live: Live, end: { exitCode: number | null; signal: string | null }): void {
		if (live.session.kind !== "timber") return;
		live.pending += timberEndedNote(end);
		flush(live);
	}

	/**
	 * Put the person's shell in place of an agent, a terminal editor, or a
	 * worktree's setup that ended by itself, in the same session. Nothing
	 * waits between the start and the swap. Returns false, and changes
	 * nothing, when the shell cannot start. An agent leaves `endedAgent`
	 * behind and setup `endedSetup`: an editor that quit is not a crash or a
	 * stop to mark, so its shell is a plain one.
	 */
	function continueAsShell(live: Live, old: PseudoTerminal, end: { exitCode: number | null; signal: string | null }, notSent: { prompt?: PromptDelivery }): boolean {
		const shell = shellOf();
		let started: StartedChild;
		try {
			started = startChild({ argv: [shell], cwd: live.session.path, env: live.environment, cols: ptyCols(live), rows: live.rows }, () => live);
		} catch {
			return false;
		}
		swapToShell(live, old, end, notSent, shell, started);
		return true;
	}

	/**
	 * `continueAsShell` for a session in the session host: the host starts the
	 * shell in the same session, keeping its output. Until it answers, what is
	 * typed goes to the ended program and is dropped. False when the host
	 * cannot start it, and the session then ends as an agent's did before.
	 */
	async function continueKeptAsShell(live: Live, old: KeptTerminal, end: { exitCode: number | null; signal: string | null }, notSent: { prompt?: PromptDelivery }): Promise<boolean> {
		const shell = shellOf();
		const sink = keptSink(() => live);
		const asked = { cols: ptyCols(live), rows: live.rows };
		let child: KeptTerminal;
		try {
			child = await host!.start({
				id: live.session.id, argv: [shell], cwd: live.session.path, env: textOnly(live.environment), ...asked,
				session: { ...live.session, kept: true }, statusFile: live.environment[STATUS_VARIABLE] !== undefined, replaces: live.session.id,
			}, sink.data);
		} catch {
			return false;
		}
		// Closed while the host started it: the new shell goes with it.
		if (sessions.get(live.session.id) !== live) {
			child.close();
			return true;
		}
		swapToShell(live, old, end, notSent, shell, { child, ended: watch(child, () => live) });
		sink.bind(child);
		// Sized meanwhile, by the window or a phone: that went to the program that ended.
		if (ptyCols(live) !== asked.cols || live.rows !== asked.rows) sizeTo(live, child);
		return true;
	}

	/** Put the shell that `started` in the place of the program that ended, in the same session. Nothing waits. */
	function swapToShell(live: Live, old: PseudoTerminal, end: { exitCode: number | null; signal: string | null }, notSent: { prompt?: PromptDelivery }, shell: string, started: StartedChild): void {
		const endedAgent: EndedAgent = {
			name: live.launchName, agent: live.agent, program: live.program, resumable: live.resumable, conversation: live.conversation,
			command: live.session.command, exitCode: end.exitCode, signal: end.signal,
		};
		// What the agent left running is still signalled when the session closes. On Windows there is nothing to follow.
		live.former = live.leftovers !== null && live.leftovers.length > 0 ? { pid: old.pid, leftovers: live.leftovers } : null;
		dropRedraw(live);
		if (live.session.kind === "agent") crew?.agentEnded(live.session.id);
		live.process = started.child;
		live.ended = started.ended;
		live.leftovers = null;
		live.scanner = createStatusScanner();
		live.records = createStatusRecords();
		live.native = false;
		live.pasteMode.reset();
		live.probedAt = Number.NEGATIVE_INFINITY;
		live.statusChanged = false;
		live.agent = null;
		live.resumable = null;
		live.program = null;
		live.conversation = null;
		live.conversationFolder = null;
		live.typed = null;
		live.attempt = false;
		live.workflow = null;
		// The note goes after what the agent printed and is kept with it, so drawing the session again shows it too.
		live.pending += agentEndedNote(live.launchName, endedAgent, live.session.path);
		flush(live);
		// The agent's own program goes with it: rows keep its mark through `endedAgent`, and setup's end stays in `endedSetup`.
		const { program: _agentProgram, ...shellSession } = live.session;
		const mark = live.session.kind === "agent" ? { endedAgent } : runsSetup(live) ? { endedSetup: { command: live.session.command, exitCode: end.exitCode, signal: end.signal } } : {};
		// A chip shows what runs in it now: an agent's chip is a numbered terminal's, unless the person renamed it. The name was taken by no other session.
		const name = live.session.kind === "agent" && !live.renamed
			? defaultSessionName(live.terminalBase, inWorktree(live.session.worktree).filter(other => other !== live).map(other => other.session.name))
			: live.session.name;
		changed(live, { ...shellSession, name, kind: "terminal", shell, command: describeCommandLine([shell]), state: { kind: "running" }, status: null, children: [], ...mark, ...notSent });
	}

	async function open(request: OpenTerminalRequest, chop?: ChopInput, editor?: AgentLaunch, gate?: StartGate): Promise<OpenTerminalResult> {
		if (startTerminal === null) return { outcome: "unsupported", message: TERMINAL_UNSUPPORTED_REASON };
		// A saved session the host kept was taken over at launch: its chip is that session, so nothing starts again.
		const taken = keptHolding(request.restore);
		if (taken !== null) return withoutLostPlan(request, { outcome: "opened", session: { ...taken.session } });
		const looked = await lookUp(request, chop, editor);
		if (!looked.ok) return looked.result;
		const prepared = await place(looked.plan);
		if (!prepared.ok) return prepared.result;
		// A host that missed the launch attach can answer while the request waited, its sessions taken over meanwhile: asked again, so none starts twice.
		const takenSince = keptHolding(request.restore);
		if (takenSince !== null) return withoutLostPlan(request, { outcome: "opened", session: { ...takenSince.session } });
		// From here to the new session being kept nothing waits, so two sessions that start at once get different names.
		return startSession(prepared.plan, gate);
	}

	async function preview(request: OpenTerminalRequest): Promise<{ ok: true; start: StartPreview } | OpenRefusal> {
		if (startTerminal === null) return { ok: false, result: { outcome: "unsupported", message: TERMINAL_UNSUPPORTED_REASON } };
		const looked = await lookUp(request, undefined, undefined, tag => typedAt(tag, true));
		if (!looked.ok) return looked;
		const listed = await listedPlace(looked.plan);
		if (!listed.ok) return listed;
		const plan = { ...looked.plan, worktree: listed.worktree };
		const planned = plannedStart(plan);
		return planned.ok ? { ok: true, start: previewOf(plan, planned.start, planned.saved.resume) } : planned;
	}

	/** A start as `StartGate` and a phone's list see it: with a new conversation's id, which every look makes anew, masked. */
	function previewOf(plan: StartPlan, start: Extract<Start, { ok: true }>, resume: string | null): StartPreview {
		const fresh = start.conversation !== null && start.conversation !== (plan.typedSaved?.conversation ?? resume) ? start.conversation : null;
		const masked = (text: string) => fresh === null ? text : text.replaceAll(fresh, NEW_CONVERSATION_ID);
		return {
			command: masked(start.command), program: start.program, loss: start.shellInstead === true ? "shell" : start.missing ? "lost" : null,
			identity: masked(JSON.stringify([start.argv, start.environment ?? {}, start.unset ?? [], startFolder(plan, start).cwd])),
		};
	}

	/**
	 * Check a request and look up what it starts, in order: the arena attempt
	 * from Timber, the agent from Settings, Timber for a worktree's setup, and
	 * a workflow's agent.
	 */
	async function lookUp(request: OpenTerminalRequest, chop: ChopInput | undefined, editor: AgentLaunch | undefined, typedOf: NonNullable<TerminalDependencies["typedAt"]> = typedAt): Promise<{ ok: true; plan: Omit<StartPlan, "worktree"> } | OpenRefusal> {
		const checked = checkOpenRequest(request, chop, editor);
		if (!checked.ok) return checked;
		// Timber is asked first, since nothing may wait between finding the worktree and keeping the session.
		const attempt = await attemptOf(request);
		if (attempt.refused) return { ok: false, result: attempt.refused };
		const asked = await requestedAgent(request);
		if (!asked.ok) return asked;
		const multiplexer = await requestedMultiplexer(request, asked.agent);
		if (!multiplexer.ok) return multiplexer;
		const setup = await timberRunOf(request, asked.agent ?? multiplexer.multiplexer, checked.chop);
		if (!setup.ok) return setup;
		const workflow = await workflowOf(request, asked.agent);
		if (!workflow.ok) return workflow;
		const signIn = await signInOf(request, checked.chop, editor);
		if (!signIn.ok) return signIn;
		// A shell restored from a Terminal chip an agent was typed into: that agent, in its conversation, from the saved file only, never from the request.
		const otherStart = startsBesideShell(request, { editor, chop: checked.chop, attempt: attempt.launch, agent: workflow.agent, signIn: signIn.launch });
		const typedSaved = setup.run === null && multiplexer.multiplexer === null && !otherStart && request.resume === undefined
			? typedOf(request.restore) : null;
		if (multiplexer.multiplexer !== null && otherStart) return refused("failed", "A multiplexer cannot start together with an agent, a workflow, an arena attempt, an editor, or a chop. Nothing was started.");
		const typedRows = typedSaved?.row !== undefined ? await agents().catch((): readonly AgentSetting[] => []) : [];
		return { ok: true, plan: { request, chop: checked.chop, editor, attempt: attempt.launch, agent: workflow.agent, multiplexer: multiplexer.multiplexer, signIn: signIn.launch, run: setup.run, workflowLaunch: workflow.launch, typedSaved, typedRows } };
	}

	/** Whether a request starts something other than a shell or a multiplexer: an arena attempt, an editor, an agent or a workflow's, a chop, or a login. */
	function startsBesideShell(request: OpenTerminalRequest, found: { editor: AgentLaunch | undefined; chop: ChopInput | undefined; attempt: AgentLaunch | null; agent: AgentSetting | null; signIn: AgentLaunch | null }): boolean {
		return found.attempt !== null || found.editor !== undefined || found.agent !== null || request.workflowAgent !== undefined || found.chop !== undefined || found.signIn !== null;
	}

	/** Whether a new session starts in the host. Asked only where a host can run, so with the setting off the host is never touched. */
	async function keepsInHost(): Promise<boolean> {
		if (host === null || platform !== "linux") return false;
		return await keepSessions().catch(() => false) && await hostUsable();
	}

	/**
	 * Whether a new session can start in the host. A host of another version is
	 * no place for one (it cannot be attached to): the session then runs in the
	 * app. Any other trouble is left for the start to report.
	 */
	async function hostUsable(): Promise<boolean> {
		try {
			await host!.ensure();
		} catch {
			return !host!.otherVersion();
		}
		return true;
	}

	/** Read the session's naming and folders, and find the worktree in the app's list, the last wait before the session starts. */
	async function place(plan: Omit<StartPlan, "worktree">): Promise<{ ok: true; plan: OpenPlan } | OpenRefusal> {
		const { chop, run } = plan;
		// Naming is a convenience: when it cannot be read, the session is named as it always was.
		const naming = run === null && chop?.kind !== "command" ? await sessionNaming().catch((): SessionNaming => "plain") : "plain";
		const keep = await keepsInHost();
		// So is how agents review: when it cannot be read, the session gets the defaults, which never publish without asking.
		const reviews = await agentReviews().catch(defaultAgentReviewSetting);
		const handoff = await handoffFolder().catch(() => null);
		// The locator keeps its last answer, so this does not ask Timber again.
		const timberOfSession = await timber().then(sessionTimberOf, () => null);
		const folder = await statusFolder().catch(() => null);
		const rules = plan.request.orchestrator === undefined ? NO_RULE_CHOICES : await agentRules().catch(() => null);
		const listed = await listedPlace(plan);
		if (!listed.ok) return listed;
		return { ok: true, plan: { ...plan, naming, keep, reviews, handoff, timberOfSession, folder, rules, worktree: listed.worktree } };
	}

	/** The worktree of a plan in the app's list, or why nothing may start there. */
	async function listedPlace(plan: Omit<StartPlan, "worktree">): Promise<{ ok: true; worktree: Worktree } | OpenRefusal> {
		const { request, chop, run, attempt, agent } = plan;
		const consequence = notStartedWords({
			attempt: attempt?.name ?? null, agent: (agent ?? plan.multiplexer ?? plan.signIn)?.name ?? null, workflow: request.workflowAgent?.workflow ?? null, editor: plan.editor !== undefined, setup: run?.what ?? null, chop,
		});
		// Only a session that runs a Timber command, which may change the repository, waits for Timber to list it again.
		const finders = run === null && findKnownRepository !== undefined ? { known: findKnownRepository, fresh: findRepository } : findRepository;
		const listed = await findListedWorktree(finders, request.repository, request.worktree, consequence);
		return listed.ok ? listed : { ok: false, result: { outcome: "not-listed", message: listed.message } };
	}

	/** The login Sign in asks for, decided as in the mock (`requestedSignInOf`, `signInLaunchOf`), or null when it asks for none. Never falls back to a shell. */
	async function signInOf(request: OpenTerminalRequest, chop: ChopInput | undefined, editor: AgentLaunch | undefined): Promise<{ ok: true; launch: AgentLaunch | null } | OpenRefusal> {
		const asked = requestedSignInOf(request, chop, editor);
		if (!asked.ok || asked.signIn === null) return asked.ok ? { ok: true, launch: null } : asked;
		const found = await savedAgent(asked.signIn.agent);
		if (!found.ok) return found;
		return launchOfSignIn(found.agent, asked.signIn.shown, { searchPath: environment.PATH ?? environment.Path ?? "", home: environment.HOME || homedir(), windows });
	}

	/** The agent from Settings the request names, or null when it names none. A request for one never falls back to a shell. */
	async function requestedAgent(request: OpenTerminalRequest): Promise<{ ok: true; agent: AgentSetting | null } | OpenRefusal> {
		const asked = requestedAgentName(request);
		if (!asked.ok || asked.name === null) return asked.ok ? { ok: true, agent: null } : asked;
		return savedAgent(asked.name);
	}

	/** The multiplexer from Settings the request names, or null when it names none. Never together with an agent, and never falls back to a shell. */
	async function requestedMultiplexer(request: OpenTerminalRequest, agent: AgentSetting | null): Promise<{ ok: true; multiplexer: MultiplexerSetting | null } | OpenRefusal> {
		if (request.multiplexer === undefined) return { ok: true, multiplexer: null };
		if (typeof request.multiplexer !== "string" || agent !== null || request.agent !== undefined) {
			return refused("not-configured", "The request names no multiplexer, or an agent as well. Nothing was started.");
		}
		if (request.timberWorktreeSetup !== undefined || request.timberRebaseResolve !== undefined) return refused("failed", "A multiplexer cannot start together with a Timber command. Nothing was started.");
		let saved: readonly MultiplexerSetting[];
		try {
			saved = await multiplexers();
		} catch (error) {
			return refused("failed", `Could not read the multiplexers in Settings: ${messageOf(error)}. Nothing was started.`);
		}
		const found = findMultiplexer(saved, request.multiplexer);
		if (found === null) return refused("not-configured", `No multiplexer called "${request.multiplexer}" is set in Settings, Multiplexers. Nothing was started.`);
		return { ok: true, multiplexer: found };
	}

	/**
	 * The Timber command a session runs in place of the shell, with the Timber
	 * the app found and only that one: a worktree's setup, or resolving its
	 * paused rebase, only while Git says one is paused there. Null when the
	 * request asks for neither.
	 */
	async function timberRunOf(request: OpenTerminalRequest, agent: AgentSetting | null, chop: ChopInput | undefined): Promise<{ ok: true; run: TimberRun | null } | OpenRefusal> {
		const resolve = requestedResolveOf(request, chop);
		if (!resolve.ok) return resolve;
		const setup = requestedSetupOf(request, agent !== null);
		if (!setup.ok) return setup;
		if (resolve.resolve === null && setup.setup === null) return { ok: true, run: null };
		let status: TimberStatus;
		try {
			status = await timber();
		} catch (error) {
			return refused("failed", `Could not find Timber: ${messageOf(error)}. Nothing was started.`);
		}
		if (setup.setup !== null) {
			const command = setupCommandOf(status, request.worktree, setup.setup);
			return command.ok ? { ok: true, run: { timber: command.timber, arguments: command.arguments, name: WORKTREE_SETUP_SESSION_NAME, what: "Setup" } } : command;
		}
		const command = resolveCommandOf(status, request.worktree, resolve.resolve!);
		if (!command.ok) return command;
		if (!await rebasePaused(request.worktree).catch(() => false)) return noPausedRebase(request.worktree);
		return { ok: true, run: { timber: command.timber, arguments: command.arguments, name: REBASE_RESOLVE_SESSION_NAME, what: "Resolve" } };
	}

	/**
	 * A workflow's agent is what Timber reports now, never what the window saw
	 * when it was picked: the command Timber gives, else the agent the person
	 * picked. An override (issue 769) starts the picked agent and reads no
	 * workflow. `agent` is the one asked for already, kept when the request
	 * names no workflow.
	 */
	async function workflowOf(request: OpenTerminalRequest, agent: AgentSetting | null): Promise<{ ok: true; launch: AgentLaunch | null; agent: AgentSetting | null } | OpenRefusal> {
		const workflowAgent = request.workflowAgent;
		if (workflowAgent === undefined) return { ok: true, launch: null, agent };
		const list = overridesWorkflow(workflowAgent) ? null : await workflows(request.repository).catch((error): WorkflowList => ({ ok: false, message: `${messageOf(error)}.` }));
		const chosen = workflowAgentOf({ repository: request.repository, workflowAgent }, list);
		if (!chosen.ok) return chosen;
		if (chosen.command !== null) return { ok: true, launch: launchOfWorkflow(workflowAgent.workflow, chosen.command), agent };
		const found = await savedAgent(chosen.picked);
		return found.ok ? { ok: true, launch: null, agent: found.agent } : found;
	}

	/** The workflow whose own agent command a session starts, as `launchFor` picks it: no agent from Settings, attempt, or editor goes first. */
	function workflowOfLaunch(plan: OpenPlan, start: { kind: string }): string | null {
		if (plan.agent !== null || plan.attempt !== null || plan.editor !== undefined || plan.workflowLaunch === null || start.kind !== "agent") return null;
		return plan.request.workflowAgent?.workflow ?? null;
	}

	/** What the session launches: an attempt's, a workflow's, or an editor's command, or the agent's from Settings. Null for a shell or a Timber command. */
	function launchFor(plan: StartPlan): { ok: true; launch: AgentLaunch | null } | OpenRefusal {
		if (plan.agent !== null) return withChosenModel(plan.request, launchOfSetting(plan.agent));
		if (plan.multiplexer !== null) return launchOfMultiplexer(plan.multiplexer, multiplexerSessionName(plan.request.repository, plan.worktree.branch, plan.request.worktree));
		if (plan.signIn !== null) return { ok: true, launch: plan.signIn };
		// A model goes only with an agent from Settings or a workflow's (`checkOpenRequest`), so with a choice this is the latter's.
		return withChosenModel(plan.request, { ok: true, launch: plan.attempt ?? plan.workflowLaunch ?? plan.editor ?? null });
	}

	/** The launch with the model and effort the request chose (issue 1226). One that does not fit starts nothing, but a saved session comes back with what does. */
	function withChosenModel(request: OpenTerminalRequest, found: { ok: true; launch: AgentLaunch | null } | { ok: false; result: OpenTerminalResult }): { ok: true; launch: AgentLaunch | null } | OpenRefusal {
		if (!found.ok || found.launch === null || !hasChoice(request)) return found;
		const { launch } = found;
		const applied = applyModelChoice(launch.executable, launch.arguments, launch.chosen, request);
		if (applied.problem !== null && request.restore === undefined) return refused("failed", `${launch.name} cannot start as chosen: ${applied.problem}. Nothing was started.`);
		return { ok: true, launch: { ...launch, arguments: applied.arguments, unset: [...launch.unset ?? [], ...applied.unset] } };
	}

	/** Start the session the plan is for and keep it. A session in the app starts at once; one in the host waits for it, with its name taken meanwhile. */
	function startSession(plan: OpenPlan, gate?: StartGate): OpenTerminalResult | Promise<OpenTerminalResult> {
		const { run } = plan;
		const planned = plannedStart(plan);
		if (!planned.ok) return planned.result;
		const { launch, start, typed, saved } = planned;
		// After the plan, so a chop added here never drops the saved name.
		const orchestrated = asOrchestrator(plan, start.program);
		if (!orchestrated.ok) return orchestrated.result;
		const ready = orchestrated.plan;
		const { chop } = ready;
		if (chop?.kind === "prompt" && start.kind !== "agent") return { outcome: "failed", message: "A prompt goes to an agent only. Nothing was started." };
		// Asked once, right before the program starts, so a start it let through is this one's own: here in the app, where nothing waits from here on, and after the wait for the host in `spawnKept`.
		const ask = gate === undefined ? () => null : () => gate(previewOf(plan, start, saved.resume));
		const inHost = plan.keep && (start.kind === "terminal" || start.kind === "agent");
		const refusal = inHost ? null : ask();
		if (refusal !== null) return { outcome: "failed", message: refusal };
		// A name saved from before comes back as it was, never numbered: names may repeat.
		const base = ready.orchestrator ? ORCHESTRATOR_NAME : sessionBaseOf({ chop, timberRun: run !== null, launched: launch !== null, fixedName: launch?.fixedName === true, naming: plan.naming, base: start.base, branch: plan.worktree.branch });
		const name = saved.name ?? defaultSessionName(base, namesIn(plan.worktree.id));
		if (inHost) return spawnKept(ready, start, name, { ...saved, typed }, ask);
		return spawn(ready, start, name, { ...saved, typed });
	}

	/** What a plan starts, and what it takes along from before a restart. */
	function plannedStart(plan: StartPlan): { ok: true; launch: AgentLaunch | null; start: Extract<Start, { ok: true }>; typed: TypedRun | null; saved: ReturnType<typeof savedPartsOf> } | OpenRefusal {
		const { request, chop, agent, run } = plan;
		const launched = launchFor(plan);
		if (!launched.ok) return launched;
		// Only an agent or a multiplexer from Settings or a shell gets what was saved before a restart, never a Timber command, an arena attempt, or a workflow's own agent.
		const ownLaunch = run === null && plan.attempt === null && plan.editor === undefined && (agent !== null || plan.workflowLaunch === null) && plan.signIn === null;
		const saved = savedPartsOf(request, ownLaunch, agent !== null, chop);
		const { launch, start, typed } = typedOrPlanned(plan, launched.launch, saved.resume);
		return start.ok ? { ok: true, launch, start, typed, saved } : { ok: false, result: start.result };
	}

	/** What starts: the plan's launch with the saved conversation, or, for a shell restored from a chip an agent was typed into, that agent in its own. */
	function typedOrPlanned(plan: StartPlan, planned: AgentLaunch | null, resume: string | null): { launch: AgentLaunch | null; start: Start; typed: TypedRun | null } {
		const { typedSaved } = plan;
		if (typedSaved === null) return { launch: planned, start: startOf(planned, plan.run, resume, plan.agent !== null), typed: null };
		const typedLaunch = typedLaunchOf(typedSaved, plan.typedRows);
		const start = startOf(typedLaunch.launch, plan.run, typedSaved.conversation, true, typedSaved.program);
		return { launch: typedLaunch.launch, start, typed: start.ok && !start.shellInstead ? typedLaunch.typed : null };
	}

	/**
	 * What a typed agent starts as: from its row in Settings when that row
	 * runs it with nothing after its executable, so nothing the person never
	 * typed is added; else by the name it was typed as, with its folder
	 * variable set to the folder it kept its conversations in when that was
	 * not the app's, as a wrapper script such as `claude-personal` sets it.
	 */
	function typedLaunchOf(typedSaved: SavedTyped, rows: readonly AgentSetting[]): { launch: AgentLaunch; typed: TypedRun } {
		const row = typedRowOf(typedSaved, rows);
		if (row !== null) {
			const setting = launchOfSetting(row);
			if (setting.ok) return { launch: setting.launch, typed: { program: typedSaved.program, row: row.name, executable: typedSaved.executable } };
		}
		const definition = agentById(typedSaved.program);
		const section = "the terminal it was typed into";
		return {
			launch: { name: definition.name, executable: typedSaved.executable, arguments: [], words: { what: definition.name, command: `The name ${definition.name} was typed as`, section }, section, chosen: typedSaved.program, typedName: true, ...(typedSaved.folder === undefined ? {} : { configFolder: typedSaved.folder }) },
			typed: { program: typedSaved.program, row: null, executable: typedSaved.executable, ...(typedSaved.folder === undefined ? {} : { folder: typedSaved.folder }) },
		};
	}

	/**
	 * Where a session starts: the worktree, or for an agent typed into a
	 * Terminal chip, the subfolder it ran in (issue 953) while that is still a
	 * folder inside the worktree. `gone` names a subfolder that is not.
	 */
	function startFolder(plan: StartPlan, start: Extract<Start, { ok: true }>): { cwd: string; gone: string | null } {
		const subfolder = plan.typedSaved?.cwd;
		if (subfolder === undefined || start.shellInstead === true) return { cwd: plan.request.worktree, gone: null };
		const inside = subfolderIn(plan.request.worktree, subfolder);
		return inside === null ? { cwd: plan.request.worktree, gone: subfolder } : { cwd: inside, gone: null };
	}

	/** Say that a typed agent's subfolder is gone, so it started in the worktree, before anything it prints. */
	function noteFolderGone(live: Live, gone: string | null): void {
		if (gone === null) return;
		live.pending = typedFolderGoneNote(gone) + live.pending;
		flush(live);
	}

	/** Start the session's program, then make and keep its record. */
	function spawn(plan: OpenPlan, start: Extract<Start, { ok: true }>, name: string, saved: { name: string | null; restored: RestoreTag | null; typed: TypedRun | null }): OpenTerminalResult {
		const { request, folder } = plan;
		const shell = start.argv[0]!;
		const { cols, rows } = clampTerminalSize(request.cols, request.rows);
		// The id comes first, so the session's status file is there before its program starts.
		const id = crypto.randomUUID();
		const statusFile = folder === null ? null : folder.add(id);
		const crewFolder = crew?.add(id) ?? null;
		// The shell that may take over from an agent gets the same environment, and so the same file and folder.
		const baseEnvironment = sessionEnvironment(environment, plan.handoff, statusFile, plan.timberOfSession, platform, plan.reviews, crewFolder);
		let live: Live | undefined;
		let started: StartedChild;
		const place = startFolder(plan, start);
		try {
			started = startChild({ argv: crewArguments(start, crewFolder), cwd: place.cwd, env: withChanges(baseEnvironment, start.environment, start.unset), cols, rows }, () => live);
		} catch (error) {
			if (statusFile !== null) folder?.remove(id);
			crew?.remove(id);
			return { outcome: "failed", command: start.command, message: `Could not start ${shell} in ${request.worktree}: ${messageOf(error)}` };
		}
		const session = sessionRecord(plan, start, id, name, start.shell ?? shell, saved.restored);
		live = liveOf(plan, start, saved, { session, child: started.child, ended: started.ended, environment: baseEnvironment, cols, rows, kept: false });
		keep(live, plan, start.missing, start.shellInstead === true);
		noteFolderGone(live, place.gone);
		return { outcome: "opened", session: { ...session } };
	}

	/** The record of a session that just started: nothing printed, nothing reported, its program and the conversation it runs as the start gave them. */
	function liveOf(
		plan: OpenPlan, start: Extract<Start, { ok: true }>, saved: { name: string | null; restored: RestoreTag | null; typed: TypedRun | null },
		made: { session: TerminalSession; child: PseudoTerminal; ended: Promise<void>; environment: Record<string, string | undefined>; cols: number; rows: number; kept: boolean },
	): Live {
		return {
			session: made.session, process: made.child, kept: made.kept, scrollback: createScrollback(), pending: "", flushTimer: null, undrawn: [], undrawnSize: 0, held: false, leftovers: null, former: null, ended: made.ended,
			environment: made.environment, cols: made.cols, rows: made.rows, lent: null, fits: false, redraws: null, launchName: start.base,
			scanner: createStatusScanner(), records: createStatusRecords(), pasteMode: createPasteModeScanner(), statusChanged: false, native: false, probedAt: Number.NEGATIVE_INFINITY, chop: null, prompt: null,
			agent: plan.agent?.name ?? null, choice: plan.agent === null ? {} : choiceOf(plan.request), resumable: start.resumable, program: start.program, conversation: start.conversation, conversationFolder: start.conversationFolder, startedAt: now(), lastActive: now(), typedLast: NOTHING_TYPED, answered: null, renamed: saved.name !== null, terminalBase: sessionNameBase(plan.naming, "Terminal", plan.worktree.branch, false), restored: saved.restored, typed: saved.typed,
			attempt: plan.attempt !== null && start.kind === "agent",
			workflow: workflowOfLaunch(plan, start),
		};
	}

	/**
	 * `spawn` for a session that runs in the session host. The host starts the
	 * program, so this waits for its process id; the name is taken meanwhile.
	 * What the program prints before the session is kept waits until it is.
	 */
	async function spawnKept(plan: OpenPlan, start: Extract<Start, { ok: true }>, name: string, saved: { name: string | null; restored: RestoreTag | null; typed: TypedRun | null }, ask: () => string | null): Promise<OpenTerminalResult> {
		const { request } = plan;
		const port = host!;
		const shell = start.argv[0]!;
		const reservation = { worktree: plan.worktree.id, name, orchestrator: plan.orchestrator ? request.repository : null };
		starting.add(reservation);
		try {
			try {
				await port.ensure();
			} catch (error) {
				return { outcome: "failed", command: start.command, message: messageOf(error) };
			}
			// This connect can be the one the host answers, its sessions taken over meanwhile: the saved chip may be one of them.
			const taken = keptHolding(request.restore);
			if (taken !== null) return withoutLostPlan(request, { outcome: "opened", session: { ...taken.session } });
			const refusal = ask();
			if (refusal !== null) return { outcome: "failed", message: refusal };
			const { cols, rows } = clampTerminalSize(request.cols, request.rows);
			const id = crypto.randomUUID();
			const folders = port.folders();
			// The host makes the session's status file in its own folder, and its handoff folder is the one `timber new` hands to.
			const statusFile = folders.status === null ? null : join(folders.status, id);
			// The app makes the crew folder, not the host, so a host of any version passes it on.
			const crewFolder = crew?.add(id) ?? null;
			// A kept session is told how agents review as one in the app is (issue 775).
			const baseEnvironment = sessionEnvironment(environment, folders.handoff, statusFile, null, platform, plan.reviews, crewFolder);
			const session = sessionRecord(plan, start, id, name, start.shell ?? shell, saved.restored, true);
			let live: Live | undefined;
			const sink = keptSink(() => live);
			let child: KeptTerminal;
			const place = startFolder(plan, start);
			try {
				child = await port.start({
					id, argv: crewArguments(start, crewFolder), cwd: place.cwd, env: textOnly(withChanges(baseEnvironment, start.environment, start.unset)), cols, rows, session, statusFile: statusFile !== null,
				}, sink.data);
			} catch (error) {
				crew?.remove(id);
				return { outcome: "failed", command: start.command, message: `Could not start ${shell} in ${request.worktree}: ${messageOf(error)}` };
			}
			crew?.keep(id);
			wire();
			live = liveOf(plan, start, saved, { session, child, ended: watch(child, () => live), environment: baseEnvironment, cols, rows, kept: true });
			keep(live, plan, start.missing, start.shellInstead === true);
			noteFolderGone(live, place.gone);
			sink.bind(child);
			return { outcome: "opened", session: { ...session } };
		} finally {
			starting.delete(reservation);
		}
	}

	/** Gets the output of a program in the host, held until the session it belongs to is made, then handed to it in order. */
	function keptSink(owner: () => Live | undefined): { data: KeptData; bind: (child: KeptTerminal) => void } {
		let bound: KeptTerminal | null = null;
		const early: { text: string; resync: boolean; status: HostStatus | undefined }[] = [];
		const deliver = (child: KeptTerminal, text: string, resync: boolean, status: HostStatus | undefined) => {
			const live = owner();
			if (live && live.process === child) receiveKept(live, text, resync, status);
		};
		return {
			data: (text, resync = false, status = undefined) => {
				if (bound === null) early.push({ text, resync, status });
				else deliver(bound, text, resync, status);
			},
			bind(child) {
				bound = child;
				for (const part of early.splice(0)) deliver(child, part.text, part.resync, part.status);
			},
		};
	}

	/**
	 * The status of a session the app fell behind on. The host read all of it,
	 * so its word is taken: the report that an agent works, sent once at the
	 * start of a turn, can be older than the output kept, and a hook's or a
	 * task's line is never in it (issue 897). The text is scanned all the same,
	 * for a sequence cut at its end and for a probe. A host before version 4
	 * says no status, so it is read again from what is kept.
	 */
	function readKeptStatus(live: Live, text: string, status: HostStatus | undefined): void {
		live.scanner = createStatusScanner();
		live.records = createStatusRecords(status);
		live.native = status?.native ?? false;
		for (const event of live.scanner.scan(text)) if (status === undefined || event.type === "probe") takeEvent(live, event, false);
		if (status !== undefined) live.statusChanged = true;
	}

	/** Take in what a program in the host printed. After the app fell behind, the host sends what it kept in one part, which replaces what this session has. */
	function receiveKept(live: Live, text: string, resync: boolean, status: HostStatus | undefined): void {
		if (!resync) {
			receive(live, text);
			return;
		}
		if (live.flushTimer !== null) clearTimeout(live.flushTimer);
		live.flushTimer = null;
		live.pending = "";
		live.scrollback = createScrollback(SCROLLBACK_LIMIT, live.scrollback.snapshot().seq);
		live.pasteMode.reset();
		live.pasteMode.scan(text);
		readKeptStatus(live, text, status);
		const seq = live.scrollback.append(text);
		live.undrawn = [];
		live.undrawnSize = 0;
		live.held = false;
		const output: TerminalOutput = { id: live.session.id, seq, data: text, reset: true };
		send(live, output);
		onPart?.(output);
		flush(live);
	}

	/** Kept sessions are being stopped: one that ends then is not given a shell by the host that is going away. */
	let stoppingKept = false;
	/** Sessions a Stop all ended, or tried to: never put to sleep as killed, even when their end is heard after it returned. */
	const stopAsked = new WeakSet<Live>();
	let wired = false;
	/** Listen to the host, once, when the first session is kept. With the setting off nothing ever asks it anything. */
	function wire(): void {
		if (wired || host === null) return;
		wired = true;
		host.onHook((id, line) => hookLine(id, line));
		host.onLost(reason => reason === "taken" ? hostTaken() : hostLost());
	}

	/**
	 * The host went away: its sessions are gone with their programs. Each
	 * agent found in its conversation is put to sleep instead (issue 953), to
	 * come back from its sleeping chip; the others end with a note.
	 */
	function hostLost(): void {
		const lost = [...sessions.values()].filter(live => live.kept && live.session.state.kind === "running");
		const asleep = lost.length === 0 ? new Set<string>() : asleepInstead(lost.map(live => live.session.id), "host");
		for (const live of lost) {
			if (asleep.has(live.session.id)) {
				forgetAsleep(live);
				continue;
			}
			dropChop(live);
			dropRedraw(live);
			// Its agent ended here, so a later session's search never takes its conversation.
			noteEnded(live);
			live.pending += live.session.kind === "agent" ? HOST_LOST_AGENT_NOTE : HOST_LOST_NOTE;
			live.records.exited();
			live.native = false;
			live.statusChanged = false;
			flush(live);
			if (sessions.get(live.session.id) !== live) continue;
			releaseSessionFiles(live);
			const ending = endedRecord(live);
			changed(live, { ...ending, state: { kind: "exited", exitCode: null, signal: null }, ...recordsForWindow(live.records) });
		}
	}

	/** Forget a session put to sleep because its program died (issue 953), as closing it would, with no process left to end. The window was told already. */
	function forgetAsleep(live: Live): void {
		noteEnded(live);
		sessions.delete(live.session.id);
		releaseSessionFiles(live);
		dropChop(live);
		dropRedraw(live);
		if (live.flushTimer !== null) clearTimeout(live.flushTimer);
		changed(live, null);
	}

	/**
	 * Another app took the host's sessions: they run on there, so they are not
	 * ended here and nothing is said to them. The note says why this window
	 * closes, and the app is asked to quit without ending them.
	 */
	function hostTaken(): void {
		for (const live of sessions.values()) {
			// The other app answers what these ask from now on.
			if (live.kept) crew?.abandon(live.session.id);
			if (!live.kept || live.session.state.kind !== "running") continue;
			live.pending += HOST_TAKEN_NOTE;
			flush(live);
		}
		onHostTaken?.();
	}

	/** Whether a repository has an orchestrator running or starting, other than the session `except`. */
	function orchestratorRuns(repository: string, except?: string): boolean {
		if ([...starting].some(reservation => reservation.orchestrator === repository)) return true;
		return [...sessions.values()].some(({ session }) => session.id !== except && isRunningOrchestrator(session) && session.repository === repository);
	}

	/** A plan to start, as the orchestrator it asks to be (issue 1229, `orchestratorStart`): its prompt goes as a chop's does. */
	function asOrchestrator(plan: OpenPlan, program: ResumableAgent | null): { ok: true; plan: OpenPlan } | OpenRefusal {
		const { request, agent, rules } = plan;
		if (request.orchestrator === undefined || agent === null) return { ok: true, plan };
		const start = orchestratorStart(request, orchestratorRuns(request.repository), () => rules === null ? RULES_UNREAD : whyNotOrchestrator(program, agent.name, rules));
		if (!start.ok) return start;
		const chop = start.prompt === null ? {} : { chop: { kind: "prompt" as const, text: start.prompt, orchestrator: true as const } };
		return { ok: true, plan: { ...plan, orchestrator: start.marked, ...chop } };
	}

	/** Send a plan to a running session (`TerminalSessions.plan`). */
	async function sendPlan(request: PlanSessionRequest): Promise<PlanResult> {
		const read = readPlan(request);
		if (!read.ok) return { outcome: "refused", message: read.message };
		const choices = await agentRules().catch(() => null);
		if (choices === null) return { outcome: "refused", message: RULES_UNREAD };
		// From here to the paste nothing waits.
		const live = takingText(request.session);
		if ("outcome" in live) return live;
		const checked = checkPlanSession({ session: live.session, program: live.program, name: live.launchName, otherRuns: orchestratorRuns(request.repository, request.session), asking: asks(live) }, request.repository, choices);
		if (!checked.ok) return checked.refusal;
		// An agent typed into a shell may have just ended: with no Enter, nothing of the plan can run there.
		const sent = deliver(live, orchestratorPrompt(read.plan), !checked.typed);
		if (sent.outcome !== "pasted") return sent;
		const record = plannedRecord(live.session, checked.typed);
		if (record !== live.session) changed(live, record);
		return checked.typed ? { outcome: "pasted", waitsForEnter: true } : { outcome: "pasted" };
	}

	/** The kept session a saved session's restore tag was taken over by, or null. */
	function keptHolding(tag: unknown): Live | null {
		if (!isRestoreTag(tag)) return null;
		return [...sessions.values()].find(live => live.kept && live.restored?.worktree === tag.worktree && live.restored.index === tag.index) ?? null;
	}

	/** A new session's record, as the window first sees it. */
	function sessionRecord(plan: OpenPlan, start: Extract<Start, { ok: true }>, id: string, name: string, shell: string, restored: RestoreTag | null, kept = false): TerminalSession {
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
			...(plan.orchestrator ? { orchestrator: true as const } : {}),
			...(kept ? { kept: true as const } : {}),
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

	/** Delete a session's status file and crew folder, once it ended for good or closed. Safe to call again. */
	function releaseSessionFiles(live: Live): void {
		crew?.remove(live.session.id);
		// The host made the file of a kept session, and removes it when the session ends.
		if (live.kept) return;
		void statusFolder().then(folder => folder?.remove(live.session.id), () => undefined);
	}

	/**
	 * Take a status hook's line as a report of a session's root record, and a
	 * task line as a report of its task (see `TerminalSessions.hookLine`). A
	 * line is read when the folder's watch fires, or by the poll up to two
	 * seconds later where the watch misses it, so a late `stop` can still set Done after a new prompt ended the
	 * records; the next prompt or event sets it right.
	 */
	function hookLine(id: string, line: StatusFileLine): void {
		const live = sessions.get(id);
		if (!live || live.session.state.kind !== "running") return;
		if (isTaskLine(line) ? applyTaskLine(live.records, line.task) : hookReport(live, line)) {
			forgetSeen(live);
			live.statusChanged = true;
			live.flushTimer ??= setTimeout(() => flush(live), flushMilliseconds);
		}
	}

	/** A status hook's line as a report of the root record. True when a record changed. */
	function hookReport(live: Live, line: StatusLine): boolean {
		if (live.native) return false;
		// Another agent's hook can run where that agent's settings are shared, as Grok Build runs Cursor's.
		if (live.program !== null && live.program !== line.agent) return false;
		const report = statusFromLine(line);
		return report !== null && live.records.apply({ type: "report", report: { id: null, ...report } });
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

	/**
	 * Let go of the kept sessions, which run on in the host: ended ones are
	 * dismissed first, or the host would hold them for good. Nothing else is
	 * said to the host, so with none kept it is not touched.
	 */
	function letGo(): void {
		const kept = [...sessions.values()].filter(live => live.kept);
		if (kept.length === 0) return;
		for (const live of kept) {
			dropChop(live);
			if (live.flushTimer !== null) clearTimeout(live.flushTimer);
			const smaller = dropRedraw(live);
			if (live.process.ended() !== null) {
				keptOf(live).dismiss();
				crew?.remove(live.session.id);
			} else crew?.release(live.session.id);
			// It runs on without the app, so no phone can give these back later, and no redraw under way its row.
			if (live.process.ended() === null && (smaller || ptyCols(live) !== live.cols)) live.process.resize(live.cols, live.rows);
			sessions.delete(live.session.id);
		}
		host!.detach();
	}

	/** What an adopted session knows of what it runs: the saved session's word first, then what the host carried, with what a carry from an older app left out read as its default. */
	function adoptedAgent(item: KeptSession, from: AdoptedSession | null): Pick<Live, "agent" | "resumable" | "conversation" | "conversationFolder" | "typed" | "startedAt" | "attempt" | "workflow" | "terminalBase"> {
		const carry = item.carry ?? { agent: null, resumable: null, conversation: null, conversationFolder: null, typed: null, startedAt: now() };
		return {
			agent: from?.agent ?? carry.agent, resumable: carry.resumable, conversation: from?.conversation ?? carry.conversation, conversationFolder: carry.conversationFolder,
			typed: carry.typed, startedAt: carry.startedAt, attempt: carry.attempt ?? false, workflow: carry.workflow ?? null, terminalBase: carry.terminalBase ?? "Terminal",
		};
	}

	/**
	 * The window's record of an adopted session: the host's, kept, and the
	 * saved session's place. Seen is only what the host vouches for (`seen`
	 * beside the record): a host before version 6 gives back the record's mark
	 * without ever having dropped it. With no saved session matched (after a crash),
	 * the place the host kept is from a file read at an earlier launch, so it
	 * is dropped: it would name another chip. The host hears a rename at once
	 * and the file seconds later, so its name is the one when its carry says
	 * whether the person named the session. A carry that does not say is from
	 * an older app, and the file's name goes first.
	 */
	function adoptedRecord({ session: record, carry, seen }: KeptSession, from: AdoptedSession | null): TerminalSession {
		const { restored: _earlier, phoneColumns: _lent, phoneFits: _fits, seen: _unvouched, ...rest } = record;
		const name = typeof carry?.renamed === "boolean" ? null : from?.name;
		return { ...rest, ...unsentAtQuit(rest), kept: true, ...(from === null ? {} : { restored: from.restored }), ...(name ? { name } : {}), ...(seen ? { seen } : {}) };
	}

	/** A prompt still waited for when the app quit was dropped with it, though the host's record says it waits: it was not sent. */
	function unsentAtQuit({ name, prompt }: TerminalSession): Pick<TerminalSession, "prompt"> {
		if (prompt?.state !== "pending") return {};
		return { prompt: { state: "not-sent", message: promptQuitMessage(name), ...(prompt.what === undefined ? {} : { what: prompt.what }) } };
	}

	/** The record of a session the host held, as far as the app knows it: what the host carried, and what the saved session it takes the place of knew. */
	function adoptedLive(item: KeptSession, from: AdoptedSession | null, made: { session: TerminalSession; child: KeptTerminal; ended: Promise<void>; environment: Record<string, string | undefined> }): Live {
		const { cols, rows } = clampTerminalSize(item.cols, item.rows);
		const scrollback = createScrollback();
		if (item.replay !== "") scrollback.append(item.replay);
		const known = adoptedAgent(item, from);
		return {
			session: made.session, process: made.child, kept: true, scrollback, pending: "", flushTimer: null, undrawn: [], undrawnSize: 0, held: false, leftovers: item.leftovers, former: null, ended: made.ended,
			environment: made.environment, cols, rows, lent: null, fits: false, redraws: null, launchName: known.agent ?? item.session.name,
			scanner: createStatusScanner(), records: createStatusRecords(item.status), pasteMode: createPasteModeScanner(item.pasteMode), statusChanged: false, native: item.status.native, probedAt: Number.NEGATIVE_INFINITY, chop: null, prompt: null,
			...known, choice: choiceOf(from ?? {}), program: item.session.program ?? null, lastActive: now(), typedLast: NOTHING_TYPED, answered: null,
			// The host's word first: a name the file holds may be a workflow's or an arena attempt's, which nobody typed.
			renamed: item.carry?.renamed ?? from?.name != null, restored: from?.restored ?? null,
		};
	}

	/** Take over one session the host held, and tell the window. */
	function adoptOne(kept: KeptSession, port: HostPort, match: Parameters<TerminalSessions["adopt"]>[1]): TerminalSession {
		// An agent an earlier version knew and this one dropped runs on with no agent and no mark (issue 1061).
		const item = withKnownAgents(kept);
		const { session: record } = item;
		const from = match?.({ id: record.id, worktree: record.worktree, kind: record.kind === "agent" ? "agent" : "terminal", conversation: item.carry?.conversation ?? null }) ?? null;
		const folders = port.folders();
		const statusFile = folders.status === null ? null : join(folders.status, record.id);
		const crewFolder = crew?.adopt(record.id) ?? null;
		let live: Live | undefined;
		const sink = keptSink(() => live);
		const child = port.adopt(item, sink.data);
		live = adoptedLive(item, from, { session: adoptedRecord(item, from), child, ended: watch(child, () => live), environment: sessionEnvironment(environment, folders.handoff, statusFile, null, platform, defaultAgentReviewSetting(), crewFolder) });
		sessions.set(record.id, live);
		changed(live, live.session);
		sink.bind(child);
		// What it ran in front of its shell printed before the app came, so its foreground is checked now, not at the next safety check.
		onActive?.(live.session);
		return { ...live.session };
	}

	/** Take over the sessions the host held at launch (see `TerminalSessions.adopt`). */
	function adopt(attached: readonly KeptSession[], match?: Parameters<TerminalSessions["adopt"]>[1]): TerminalSession[] {
		if (host === null) return [];
		const port = host;
		const adoptable = attached.filter(item => (item.session.kind === "terminal" || item.session.kind === "agent") && !sessions.has(item.session.id));
		if (adoptable.length > 0) wire();
		return adoptable.map(item => adoptOne(item, port, match));
	}

	async function stopKept(): Promise<StopKeptResult> {
		if (host === null) return { outcome: "stopped", count: 0 };
		stoppingKept = true;
		for (const live of sessions.values()) if (live.kept) stopAsked.add(live);
		try {
			const stopped = await host.stopAll();
			if (stopped.outcome === "failed") return stopped;
			for (const [id, live] of [...sessions]) {
				if (!live.kept) continue;
				dropChop(live);
				if (live.flushTimer !== null) clearTimeout(live.flushTimer);
				sessions.delete(id);
				releaseSessionFiles(live);
				changed(live, null);
			}
			return stopped;
		} finally {
			stoppingKept = false;
		}
	}

	async function close(id: string): Promise<void> {
		const live = sessions.get(id);
		if (!live) return;
		noteEnded(live);
		dropRedraw(live);
		sessions.delete(id);
		releaseSessionFiles(live);
		dropChop(live);
		if (live.flushTimer !== null) clearTimeout(live.flushTimer);
		if (live.kept) {
			// The host hangs up, waits, and kills, and says when it is done.
			await keptOf(live).closeAndWait();
			await live.ended;
			changed(live, null);
			return;
		}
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
		changed(live, null);
	}

	/** The agent of the registry each saved agent runs, in the order saved (`TerminalSessions.savedPrograms`), of `saved` when given, as read once by the caller. */
	async function savedPrograms(saved?: readonly AgentSetting[]): Promise<{ name: string; agent: AgentId | null }[]> {
		return (saved ?? await agents()).map(agent => {
			const built = agentCommand(agent);
			return { name: agent.name, agent: built.ok ? commandProgram(built.executable, built.arguments, agent.agent ?? null) : agent.agent ?? null };
		});
	}

	/** See `TerminalSessions.commandProgram`. */
	function commandProgram(executable: string, args: readonly string[], chosen: AgentId | null): AgentId | null {
		const words = { what: executable, command: "The agent's command", section: "Settings, Agents" };
		// A command that starts with `env` is the program it runs, as when it starts (issue 659).
		const through = programThroughEnv(executable, args, words);
		const program = through === null ? null : agentProgram(through.read.program, through.real, chosen);
		if (program !== null) return program;
		const found = findExecutable(executable, environment.PATH ?? environment.Path ?? "", words);
		return agentProgram(executable, found.ok ? realPathOf(found.path) : null, chosen);
	}

	return {
		list: () => [...sessions.values()].map(live => ({ ...live.session })),
		open,
		preview,
		async locateAgents() {
			return (await agents()).map(agent => ({ name: agent.name, command: agent.command, lookup: lookAt(agent) }));
		},
		locateAgent: agent => lookAt(agent),
		hookLine,
		savedPrograms: () => savedPrograms(),
		orchestratorAgents: () => [...sessions.values()].flatMap(({ session, agent }) => isRunningOrchestrator(session) && agent !== null ? [agent] : []),
		commandProgram,
		async sessionStarts() {
			// One read of the saved agents, so the names and their programs come from the same list.
			const saved = await agents();
			const found = saved.filter(agent => lookAt(agent).state === "found").map(agent => agent.name);
			return sessionStartsOf(found, await savedPrograms(saved), await multiplexers());
		},
		see(id, kind) {
			const live = sessions.get(id);
			if (!live) return;
			const next = withSeen(live.session, kind);
			if (next !== live.session) changed(live, next);
		},
		rename(id, name) {
			const live = sessions.get(id);
			const clean = cleanSessionName(name);
			if (!live || clean === null) return null;
			// The same name, newly the person's, is a change too: the host and the saved sessions hear it.
			if (!live.renamed || clean !== live.session.name) {
				live.renamed = true;
				changed(live, { ...live.session, name: clean });
			}
			return { ...live.session };
		},
		read(id) {
			const live = sessions.get(id);
			if (!live) return null;
			flush(live);
			return { ...live.scrollback.snapshot(), cols: ptyCols(live), rows: live.rows };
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
		unsupported: () => startTerminal === null ? TERMINAL_UNSUPPORTED_REASON : null,
		size(id) {
			const live = sessions.get(id);
			return live ? { cols: ptyCols(live), rows: live.rows } : null;
		},
		write(id, data) {
			const live = sessions.get(id);
			if (!live || live.session.state.kind !== "running" || typeof data !== "string" || data === "") return;
			touch(live);
			if (onlyReports(data)) live.process.write(data);
			else typeInto(live, data);
		},
		answer(request) {
			const live = sessions.get(request.id);
			if (!live) return { outcome: "gone", message: ANSWER_GONE };
			// What it printed and did not tell yet is newer than anything a phone saw.
			flush(live);
			const refused = whyNoAnswer({
				running: live.session.state.kind === "running", blocked: asks(live), expectsText: live.prompt !== null || live.chop !== null,
				seq: live.scrollback.snapshot().seq, typed: live.typedLast, answered: live.answered, now: now(),
			}, request);
			if (refused !== null) return refused;
			touch(live);
			live.answered = request.question;
			typeInto(live, request.key);
			return { outcome: "sent" };
		},
		paste(id, text) {
			const taking = takingText(id);
			return "outcome" in taking ? taking : deliver(taking, text, false);
		},
		plan: sendPlan,
		sendPrompt(id, repository, worktreePath, text) {
			const live = sessions.get(id);
			if (!live || live.session.state.kind !== "running") return { outcome: "gone", message: "The session has ended." };
			if (live.session.kind !== "agent" || live.session.path !== worktreePath || live.session.repository !== repository) return { outcome: "not-agent", message: "That session is not an agent of this worktree." };
			if (live.prompt !== null) return { outcome: "not-ready", message: PROMPT_STILL_STARTING };
			return deliver(live, text, true);
		},
		sendAttachments(id, paths, text, enter = true) {
			const taking = takingText(id);
			return "outcome" in taking ? taking : attach(taking, paths, text, enter);
		},
		resize(id, cols, rows) {
			const live = sessions.get(id);
			if (!live || live.session.state.kind !== "running") return;
			const size = clampTerminalSize(cols, rows);
			live.cols = size.cols;
			live.rows = size.rows;
			sizeTo(live);
			// A wider pane may take over the lent columns, or give them back to a window that is narrower again.
			noteLent(live);
		},
		lend(id, cols, fits = false) {
			const live = sessions.get(id);
			if (!live || live.session.state.kind !== "running") return;
			const before = ptyCols(live);
			live.lent = cols;
			live.fits = fits && cols !== null;
			if (ptyCols(live) !== before) sizeTo(live);
			noteLent(live);
		},
		redraw(id) {
			const live = sessions.get(id);
			if (!live) return;
			// What the program printed last may be what put it on the alternate screen.
			flush(live);
			if (!redrawsAfter({ data: live.scrollback.snapshot().data, reset: true }, live.session)) return;
			live.redraws ??= redrawsOf(live);
			live.redraws.nudge();
		},
		close,
		async closeAll() {
			const own = [...sessions].filter(([, live]) => !live.kept).map(([id]) => id);
			await Promise.all(own.map(close));
			letGo();
		},
		async stopAll() {
			await Promise.all([...sessions.keys()].filter(id => !sessions.get(id)!.kept).map(close));
			if ([...sessions.values()].some(live => live.kept)) await stopKept();
		},
		stopKept,
		killAll() {
			letGo();
			for (const live of sessions.values()) {
				dropRedraw(live);
				dropChop(live);
				// Killed first: on Windows the process tree is found through the shell, which closing the pseudo console may end first.
				killLeftovers(live);
				live.process.close();
				crew?.remove(live.session.id);
			}
			sessions.clear();
		},
		liveCount: () => [...sessions.values()].filter(live => live.session.state.kind === "running").length,
		keptCount: () => [...sessions.values()].filter(live => live.kept && live.session.state.kind === "running").length,
		adopt,
		leaders: () => [...sessions.values()]
			.filter(live => live.session.state.kind === "running")
			.map(live => ({ id: live.session.id, name: live.session.name, path: live.session.path, pid: live.process.pid })),
		running: () => [...sessions.values()].flatMap((live): RunningSession[] => {
			const { session } = live;
			if (session.state.kind !== "running" || (session.kind !== "terminal" && session.kind !== "agent" && session.kind !== "multiplexer")) return [];
			return [{
				id: session.id, worktree: session.worktree, path: session.path, kind: session.kind, agent: live.agent, ...live.choice,
				// A typed agent the app started again is told apart at quit by its own process, never as an agent of a row (see ./session-layout.ts).
				resumable: live.typed === null ? live.resumable : null, program: live.typed === null ? live.program : null,
				// A workflow's own agent keeps its chip's name when it sleeps as typed (issue 640).
				conversation: live.conversation, conversationFolder: live.conversationFolder, startedAt: live.startedAt, name: live.renamed || live.workflow !== null ? session.name : null, restored: live.restored,
				pid: live.process.pid, typed: live.typed, attempt: live.attempt, label: live.attempt ? session.name : null, workflow: live.workflow,
				...(live.kept ? { kept: session.id } : {}),
				...(session.orchestrator ? { orchestrator: true as const } : {}),
				// Launched under its name in Settings, whatever the chip is called now.
				...(session.kind === "multiplexer" ? { multiplexer: live.launchName } : {}),
			}];
		}),
		activity: () => [...sessions.values()].flatMap(live => {
			const { session } = live;
			if (session.kind !== "terminal" && session.kind !== "agent") return [];
			return [{ id: session.id, running: session.state.kind === "running", status: live.records.root(), children: live.records.children(), lastActive: live.lastActive }];
		}),
		knownAgents: () => lastAgents,
		markTyped(id, typed) {
			const live = sessions.get(id);
			if (!live || live.session.state.kind !== "running" || live.session.kind !== "terminal") return;
			if (sameTypedMark(live.session.typed, typed)) return;
			const { typed: _old, ...plain } = live.session;
			// What runs in front changed, as at a new prompt: what the program before said it was doing ends (working, needs you, idle), so neither the chip nor the working agents keep a turn it never finished, and an agent typed next starts with none (issue 693). Done and error stay, as they do at a prompt. An agent that hands the terminal to a program of its own, such as an editor, loses its Working until it reports again: the watch cannot tell that from leaving.
			live.records.apply({ type: "prompt" });
			live.native = false;
			changed(live, { ...plain, ...recordsForWindow(live.records), ...(typed === null ? {} : { typed }) });
		},
		endedAgents: () => new Map(agentsEnded),
	};
}
