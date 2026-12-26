import { RECORDING_GONE, RECORDING_OFF } from "../../shared/terminal-recording";
import { ANSWER_GONE, NOTHING_TYPED, type TypedState, whyNoAnswer } from "../../shared/terminal-answer";
import { type AgentReviewSetting, agentReviewVariables, defaultAgentReviewSetting } from "../../shared/agent-review-setting";
import { SLEEP_REFUSALS, type SessionsSlept, type SleepOutcome, readsAsTyped, workflowSleepRefusal } from "../../shared/sleep";
import { agentWrappedPath, currentFolderReport, terminalSample, testFailures } from "../terminal-sample";
import { MOCK_SCREENSHOT } from "./mock-worktree-files";
import { type AgentSetting, agentCommand, rowAgent } from "../../shared/agent";
import { type MultiplexerSetting, findMultiplexer, multiplexerCommand, multiplexerSessionName } from "../../shared/multiplexer";
import type { ArenaLaunch } from "../../shared/arenas";
import type { AgentLookup } from "../../shared/agent-lookup";
import { type ModelChoice, applyModelChoice, choiceOf, hasChoice } from "../../shared/agent-model";
import { type ResumableAgent, agentProgram, agentStartArguments, conversationMissingNote, resumableAgent, typedShellNote } from "../../shared/agent-resume";
import { agentWordsOf, startsWithEnv } from "../../shared/env-command";
import type { Attention } from "../../shared/attention";
import { describeCommandLine } from "../../shared/command-line";
import type { Engine } from "../../shared/engine";
import type { EmitEngineEvent } from "../../shared/engine-events";
import type { TimberStatus, Worktree } from "../../shared/model";
import {
	type EndedAgent, type OpenTerminalResult, type PromptDelivery, type QuitRequest, type Scrollback, type TerminalChange, type TerminalSession, type TypedMark, cleanSessionName, createScrollback,
	agentEndedNote, timberEndedNote, defaultSessionName, isWebLink, type SessionNaming, sessionNameBase, REBASE_RESOLVE_SESSION_NAME, WORKTREE_SETUP_SESSION_NAME, type PasteModeScanner, PASTE_NOT_READY, CHOP_NOT_TYPED,
	type OpenTerminalRequest, type PasteResult, chopRunBytes, createPasteModeScanner, pasteProblem, promptBytes, quitGroupsOf, withPhoneColumns,
} from "../../shared/terminal";
import { type ShownStatusKind, recordsForWindow, withRecordChange, withSeen } from "../../shared/session-status";
import { type AgentId, agentByExecutable, agentById } from "../../shared/agent-registry";
import { typedAgent, typedRowOf } from "../../shared/typed-agent";
import { PROMPT_STILL_STARTING, promptEndedMessage } from "../../shared/agent-prompt";
import { PROBE_ANSWER, type StatusRecords, type StatusScanner, createStatusRecords, createStatusScanner } from "../../shared/program-status";
import {
	type LiveSession, type RestoreTag, type SavedSessions, type SavedTyped, buildSavedSessions, createSavedCarry, isConversationId, isRestoreTag, isSavedAgent, parseSavedSessions, savedSessionOf, savedSessionsText,
} from "../../shared/saved-sessions";
import { notFoundOnPath } from "../../shared/search-path";
import type { WorkflowList } from "../../shared/workflows";
import {
	type ChopInput, type OpenRefusal, attemptLaunchOf, checkOpenRequest, noPausedRebase, notStartedWords, overridesWorkflow, requestedAgentName, requestedAttemptOf, requestedResolveOf, requestedSetupOf, requestedSignInOf, resolveCommandOf, savedAgentCalled, setupCommandOf, signInLaunchOf, workflowAgentOf,
} from "../../shared/open-request";
import { createSessionWakes } from "../../shared/session-wakes";
import { NEW_CONVERSATION_ID, type StartGate, type StartPreview } from "../../shared/sleeping-sessions";
import { mockHash } from "./mock-history";
import { type MockSessionStorage, memorySessionStorage } from "./mock-session-storage";
import { createPaneReports } from "../../shared/pane-reports";
import type { AgentRuleChoices } from "../../shared/agent-rules";
import { ORCHESTRATOR_NAME, type PlanResult, type PlanSessionRequest, checkPlanSession, isRunningOrchestrator, orchestratorMark, orchestratorPrompt, orchestratorStart, plannedRecord, readPlan, whyNotOrchestrator } from "../../shared/orchestrator";

/** The part of the engine about terminals, and how they are acted out. */
export type TerminalCapabilities = Pick<Engine,
	| "listTerminals" | "openTerminal" | "renameTerminal" | "readTerminal" | "saveTerminalRecording" | "drawnTerminal" | "writeTerminal" | "answerTerminal" | "pasteTerminal" | "planWithOrchestrator" | "resizeTerminal" | "closeTerminal"
	| "onQuitRequested" | "confirmQuit" | "keptSessionsPlan" | "stopKeptSessions" | "writeClipboard" | "readClipboard" | "openLink" | "takeSavedSessions"
	| "forgetSavedSessions" | "dropSavedSession" | "locateAgents" | "sleepable" | "sleepSessions" | "setSnoozed" | "reportPanes" | "moveSavedSessions"
	| "listSleepingAgents" | "listSleepingSessions" | "wakeSession" | "onPickAsked" | "savedSessionsElsewhere"
>;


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
	openChopTerminal(request: OpenTerminalRequest, chop: ChopInput): Promise<OpenTerminalResult>;
	/** Start the saved terminal editor in a session, as "Open in editor" does in the main process. */
	openEditorTerminal(request: OpenTerminalRequest, editor: MockEditorLaunch): Promise<OpenTerminalResult>;
	sendPrompt(id: string, repository: string, worktreePath: string, text: string): PasteResult;
	sessionById(id: string): TerminalSession | null;
}

export interface TerminalControls {
	/**
	 * Act out the person quitting the app or closing its window. As the main
	 * process does, the interface is asked only while a terminal runs or a
	 * file has unsaved edits (or review text or a decision is not saved yet,
	 * counted with them).
	 * Answers whether the app quit right away.
	 */
	requestQuit(): boolean;
	/** Whether the app was told to quit, after the person agreed. */
	quitConfirmed(): boolean;
	/** Act out the shell of a session ending by itself, with this exit code. */
	endTerminal(id: string, exitCode: number): void;
	/** Everything typed into a session, in order. */
	typedInto(id: string): string;
	/** The size a session's pretend pseudo terminal has: the window's last size, with the columns a phone lends if they are more. */
	terminalSize(id: string): { cols: number; rows: number } | null;
	/** The last size the window gave a session, never the lent columns. */
	windowSize(id: string): { cols: number; rows: number } | null;
	/**
	 * Act out a phone turned sideways lending a running session `cols` columns (issue 862), or with null giving them
	 * back. The session's record carries `phoneColumns` while they are more than the window's own, and is announced
	 * when that changes. With `fits` the session is exactly that wide (issue 1161). Nothing for a session that is not running.
	 */
	widenTerminal(id: string, cols: number | null, fits?: boolean): void;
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
	/**
	 * Act out the person seeing a session on the desktop or a phone (issue 815), as the main process's `see` does: the
	 * record gets `seen` when it shows Done, Error, or crashed (and `kind` when given), and is announced once, only
	 * when it differs. A session that is gone is ignored.
	 */
	see(id: string, kind?: ShownStatusKind): void;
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
	/**
	 * Make every later pretend `timber rebase --resolve` end by itself with
	 * this exit code, or keep running when null (at first). A nonzero code
	 * prints Timber's message about the rebase still being paused first, as
	 * Timber does when its agent ends early (issue 1004).
	 */
	endRebaseResolves(exitCode: number | null): void;
	/** Act out the save at quit without quitting. */
	saveSessionsNow(): void;
	/**
	 * Act out the session host going away with every kept session (issue
	 * 953): each kept agent that knows its conversation is put to sleep and
	 * told with what happened, as the main process does; the others end.
	 */
	loseSessionHost(): void;
	/**
	 * Act out another running copy of the app owning the saved sessions
	 * (issue 903): with `saved`, that copy quit and this one took them over,
	 * so `takeSavedSessions` answers them once more and the window is told.
	 */
	savedSessionsOwnedElsewhere(saved: SavedSessions | null): void;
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
	/** Whether the sessions are recorded, as the `recordTerminals` preference says. */
	recordTerminals?: () => boolean;
	/** Tells the engine's events (sessions, output, sleep, hand-over). Told to nobody when left out. */
	emit?: EmitEngineEvent;
	/** A saved session may have stopped sleeping with none opening: it was closed, forgotten, moved, or could not start. */
	sleepingLetGo?: () => void;
	/** Where the open sessions are kept between runs. A second engine made with the same storage is the app after a restart. Memory of its own when left out. */
	savedSessions?: MockSessionStorage;
	/** How long an acted openTerminal takes. None by default. */
	terminalMilliseconds?: number;
	/** How many files the window last said it holds unsaved edits of. Quitting asks while there are any, as in the main process. */
	unsavedFiles?: () => number;
	/**
	 * Whether new terminal and agent sessions are kept running when the app
	 * quits (the keepSessions preference), read as each session opens. Never
	 * kept when left out.
	 */
	keepSessions?: () => boolean;
	/**
	 * `gh pr create` typed into an agent session: open a pull request for its
	 * worktree on the pretend host, as an agent's own `gh` would, changing no
	 * local ref. Answers the pull request's link, or null when none opened.
	 */
	openPullRequest?: (repository: string, worktree: string) => string | null;
	/** The multiplexers saved in Settings, which a request can start by name as it starts an agent. None when left out. */
	multiplexers?: () => readonly MultiplexerSetting[];
	/** Whether a pretend rebase is paused in a worktree now, as Git would say before `timber rebase --resolve` starts. None when left out. */
	rebasePaused?: (worktree: string) => boolean;
	/** A pretend `timber rebase --resolve` started: Timber has made its recovery backup of the worktree. */
	resolveStarted?: (repository: string, worktree: string) => void;
	/** How agents in sessions review, as saved in Settings (issue 775), read as each session starts. The defaults when left out. */
	agentReviews?: () => AgentReviewSetting;
	/** The provider rule choices in Settings, for an orchestrator (issue 1229). */
	agentRules?: () => AgentRuleChoices;
}

/** The folder a pretend `cd` goes to: below the session's own folder, or that folder itself. */
const folderOf = (top: string, folder: string | undefined) => folder === undefined || folder === "" ? top : `${top}/${folder.replace(/^\.\/|\/+$/g, "")}`;

/** What the mock shell prints for a command that only prints, from the session and the command's arguments. */
const PRINTED: Record<string, (acted: Pick<Acted, "session" | "size" | "environment">, args: readonly string[]) => string> = {
	pwd: acted => `${acted.session.path}\r\n`,
	sample: () => terminalSample(),
	// A screenshot's long path, broken over rows as Claude Code breaks it, to click whole.
	screenshot: acted => agentWrappedPath("Screenshot saved at", MOCK_SCREENSHOT, acted.size.cols),
	// Test failures by file name alone, and a pretend `cd` that reports the folder through OSC 7, for terminal links (issue 535).
	tests: () => testFailures(),
	cd: (acted, args) => currentFolderReport(folderOf(acted.session.path, args[0])),
	// The variables the app told the session as it started (issue 775): all of them, or the one named, as printenv prints them.
	printenv: (acted, args) => printedEnvironment(acted.environment, args[0]),
};

/** What `printenv` prints of the variables a pretend session was given: `NAME=value` lines, or the named one's value alone. */
function printedEnvironment(environment: Readonly<Record<string, string>>, name: string | undefined): string {
	if (name !== undefined) return Object.hasOwn(environment, name) ? `${environment[name]}\r\n` : "";
	return Object.entries(environment).map(([key, value]) => `${key}=${value}\r\n`).join("");
}

interface Acted {
	session: TerminalSession;
	scrollback: Scrollback;
	line: string;
	typed: string;
	/** What was typed last, and the question answered last, as the main process keeps them (issue 1163). */
	typedLast: TypedState;
	answered: string | null;
	/** The size the window last asked for. */
	size: { cols: number; rows: number };
	/** The columns a phone lends, or null. */
	lent: number | null;
	/** The session is exactly as wide as `lent` (issue 1161). */
	fits: boolean;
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
	/** The model and effort an agent from Settings was started with (issue 1226). */
	choice: ModelChoice;
	/** What the session was launched as: the agent's name, the workflow's, the attempt's label, or "Setup" for a worktree's setup. */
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
	/** The workflow whose own agent command it runs (issue 640), until it ends; null for any other session. */
	workflow: string | null;
	/** The agent typed into this Terminal chip, or the saved typed one it was started as (issue 1195), until that ends; null for any other session. */
	typedRun: MockTypedRun | null;
	/** The variables the app told it as it started, as the main process sets them (`sessionEnvironment`): how agents review. */
	environment: Readonly<Record<string, string>>;
}

/** An agent typed into a Terminal chip, as it is saved: which agent, its row in Settings, and the name it was typed as. */
interface MockTypedRun {
	program: AgentId;
	row: string | null;
	executable: string;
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

/** What a pretend Timber prints when its agent ended and the rebase is still paused, as Timber 0.5.3 does (issue 1004). */
export const MOCK_RESOLVE_FAILURE = "The assistant exited with status 1.\r\nerror: The rebase is still paused with unmerged paths:\r\n  \"src/app.ts\"\r\nResolve and stage them, or rerun timber rebase --resolve to ask the assistant again.\r\n";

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

/** The arena attempt a request asks for, from Timber's pretend answer, decided as the main process decides it (`requestedAttemptOf`, `attemptLaunchOf`). Null when the request asks for none. */
export function attemptOf(
	request: OpenTerminalRequest,
	arenaLaunch: (repository: string, worktree: string, arena: string, attempt: string) => ArenaLaunch,
): { ok: true; attempt: MockAttempt | null } | OpenRefusal {
	const wanted = requestedAttemptOf(request);
	if (!wanted.ok || wanted.attempt === null) return wanted.ok ? { ok: true, attempt: null } : wanted;
	const { arena, attempt } = wanted.attempt;
	const started = attemptLaunchOf(attempt, request.worktree, arenaLaunch(request.repository, request.worktree, arena, attempt));
	return started.ok ? { ok: true, attempt: { label: attempt, argv: started.launch.argv } } : started;
}

/** The agent from Settings the request names, or null when it names none, decided as the main process decides it (`requestedAgentName`, `savedAgentCalled`). */
export function agentOf(request: OpenTerminalRequest, agents: () => readonly AgentSetting[]): { ok: true; agent: AgentSetting | null } | OpenRefusal {
	const asked = requestedAgentName(request);
	if (!asked.ok || asked.name === null) return asked.ok ? { ok: true, agent: null } : asked;
	return savedAgentCalled(agents(), asked.name);
}

/**
 * The login Sign in asks for (issue 348), decided as the main process
 * decides it (`requestedSignInOf`, `signInLaunchOf`), or null when it asks
 * for none. No file is followed in the browser: the executable's own name
 * says whether it is the agent's, and one acted out as `missing` is not found.
 */
export function signInOf(
	request: OpenTerminalRequest, chop: ChopInput | undefined, editor: unknown, agents: () => readonly AgentSetting[], missing: readonly string[],
): { ok: true; launch: MockLaunch | null } | OpenRefusal {
	const asked = requestedSignInOf(request, chop, editor);
	if (!asked.ok || asked.signIn === null) return asked.ok ? { ok: true, launch: null } : asked;
	const saved = savedAgentCalled(agents(), asked.signIn.agent);
	if (!saved.ok) return saved;
	const { agent } = saved;
	const built = agentCommand(agent);
	const known = built.ok && !missing.includes(built.executable) ? rowAgent(agent, built.executable) : null;
	const row = built.ok && known !== null ? { executable: built.executable, agent: known, own: agentByExecutable(built.executable)?.id === known.id } : null;
	const login = signInLaunchOf(agent.name, row, asked.signIn.shown);
	if (!login.ok) return login;
	return { ok: true, launch: { name: `Sign in to ${agent.name}`, executable: login.executable, arguments: login.arguments, command: `The command of ${agent.name}`, section: "Settings, Agents" } };
}

/** The multiplexer from Settings the request names, or null when it names none, decided as the main process decides it. */
export function multiplexerOf(request: OpenTerminalRequest, agent: AgentSetting | null, multiplexers: () => readonly MultiplexerSetting[]): { ok: true; multiplexer: MultiplexerSetting | null } | OpenRefusal {
	if (request.multiplexer === undefined) return { ok: true, multiplexer: null };
	if (typeof request.multiplexer !== "string" || agent !== null || request.agent !== undefined) {
		return refusal("not-configured", "The request names no multiplexer, or an agent as well. Nothing was started.");
	}
	if (request.timberWorktreeSetup !== undefined || request.timberRebaseResolve !== undefined) return refusal("failed", "A multiplexer cannot start together with a Timber command. Nothing was started.");
	const found = findMultiplexer(multiplexers(), request.multiplexer);
	return found === null ? refusal("not-configured", `No multiplexer called "${request.multiplexer}" is set in Settings, Multiplexers. Nothing was started.`) : { ok: true, multiplexer: found };
}

/** The multiplexer the request names, then the Timber setup it asks for, which an agent or the multiplexer may not be started with (`multiplexerOf`, `setupOf`). */
export function multiplexerSetupOf(
	request: OpenTerminalRequest, agent: AgentSetting | null, multiplexers: () => readonly MultiplexerSetting[], timber: () => TimberStatus,
	chop?: ChopInput, paused: (worktree: string) => boolean = () => false,
): { ok: true; multiplexer: MultiplexerSetting | null; setup: string[] | null } | OpenRefusal {
	const mux = multiplexerOf(request, agent, multiplexers);
	if (!mux.ok) return mux;
	const setup = setupOf(request, agent ?? mux.multiplexer, timber, chop, paused);
	return setup.ok ? { ok: true, multiplexer: mux.multiplexer, setup: setup.setup } : setup;
}

/**
 * The Timber command the request asks for, from the Timber found now, or null
 * when it asks for none, decided as the main process decides it
 * (`timberRunOf`): a worktree's setup, or resolving its paused rebase, only
 * while one is paused there (`paused`).
 */
export function setupOf(
	request: OpenTerminalRequest, agent: AgentSetting | null, timber: () => TimberStatus, chop?: ChopInput, paused: (worktree: string) => boolean = () => false,
): { ok: true; setup: string[] | null } | OpenRefusal {
	const resolve = requestedResolveOf(request, chop);
	if (!resolve.ok) return resolve;
	const asked = requestedSetupOf(request, agent !== null);
	if (!asked.ok) return asked;
	if (resolve.resolve !== null) {
		const command = resolveCommandOf(timber(), request.worktree, resolve.resolve);
		if (!command.ok) return command;
		return paused(request.worktree) ? { ok: true, setup: [command.timber, ...command.arguments] } : noPausedRebase(request.worktree);
	}
	if (asked.setup === null) return { ok: true, setup: null };
	const command = setupCommandOf(timber(), request.worktree, asked.setup);
	return command.ok ? { ok: true, setup: [command.timber, ...command.arguments] } : command;
}

/**
 * The agent a workflow's agent request starts: what the workflow sets now,
 * never what the window saw, or else the one the person picked, decided as
 * the main process decides it (`workflowAgentOf`). Answers the agent from
 * Settings to start, which is `agent` unless the pick is used.
 */
export async function workflowLaunchOf(
	request: OpenTerminalRequest & { workflowAgent: NonNullable<OpenTerminalRequest["workflowAgent"]> },
	agents: () => readonly AgentSetting[],
	workflows: (repository: string) => Promise<WorkflowList>,
): Promise<{ ok: true; launch: MockLaunch | null; agent: AgentSetting | null } | OpenRefusal> {
	const { workflowAgent } = request;
	const name = workflowAgent.workflow;
	// An override (issue 769) starts the picked agent, and the workflow is not read.
	const list = overridesWorkflow(workflowAgent) ? null : await workflows(request.repository).catch((error): WorkflowList => ({ ok: false, message: `${error instanceof Error ? error.message : String(error)}.` }));
	const chosen = workflowAgentOf(request, list);
	if (!chosen.ok) return chosen;
	if (chosen.command !== null) {
		const launch = { name, executable: chosen.command.command, arguments: [...chosen.command.args], command: `The agent command of the ${name} workflow`, section: "Timber's settings" };
		return { ok: true, launch, agent: null };
	}
	const picked = savedAgentCalled(agents(), chosen.picked);
	return picked.ok ? { ok: true, launch: null, agent: picked.agent } : picked;
}


/** What did not start, for the answer that the worktree is not listed, in the main process's words (`notStartedWords`). */
export function notStartedOf(
	request: OpenTerminalRequest,
	started: { chop: ChopInput | undefined; editor: MockEditorLaunch | undefined; attempt: MockAttempt | null; agent: AgentSetting | null; setup: string[] | null },
): string {
	const { chop, editor, attempt, agent, setup } = started;
	return notStartedWords({
		attempt: attempt?.label ?? null, agent: agent?.name ?? null, workflow: request.workflowAgent?.workflow ?? null, editor: editor !== undefined, setup: setup === null ? null : request.timberRebaseResolve !== undefined ? "Resolve" : "Setup", chop,
	});
}

/**
 * As the main process reads them: a conversation only as a UUID and for an
 * agent from Settings, a name only cleaned, and neither for a Timber command,
 * an arena attempt, a workflow's own agent, an editor, or a login (`other`).
 */
export function restoredNamesOf(
	request: OpenTerminalRequest, chop: ChopInput | undefined, agent: AgentSetting | null, setup: string[] | null, attempt: MockAttempt | null, other = false,
): { resume: string | null; savedName: string | null; restored: RestoreTag | null } {
	const resume = agent !== null && isConversationId(request.resume) ? request.resume : null;
	const ownNamed = !other && setup === null && attempt === null && (agent !== null || request.workflowAgent === undefined);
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

/** A multiplexer's launch, with `{session}` replaced by the worktree's session name. */
export function multiplexerLaunchOf(multiplexer: MultiplexerSetting, sessionName: string): { ok: true; launch: MockLaunch } | OpenRefusal {
	const built = multiplexerCommand(multiplexer, sessionName);
	if (!built.ok) return refusal("failed", `${built.message} Change it in Settings, Multiplexers. Nothing was started.`);
	return { ok: true, launch: { name: multiplexer.name, executable: built.executable, arguments: built.arguments, command: `The command of ${multiplexer.name}`, section: "Settings, Multiplexers" } };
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
	const words = mockAgentWords(launch.executable, args, agent.agent);
	// An `env` command not read through (`env -i claude`) starts as typed, as in the main process.
	const resumable = startsWithEnv(words.executable) ? null : resumableAgent(words.executable, words.arguments, null, agent.agent);
	if (resumable === null) return { resumable, conversation: null, args };
	// What the app adds goes right after the agent's own executable: after `env` and its variables, when it starts the agent (issue 659).
	const before = words.env === null ? [] : [...words.env.assignments, words.env.program];
	if (resume !== null && !gone.includes(resume)) return { resumable, conversation: resume, args: [...before, ...agentStartArguments(resumable, words.arguments, { resume })] };
	// A fresh Codex or Cursor CLI has no id of the app's choosing; this one stands in for what the main process reads from its files at quit.
	const conversation = conversationId();
	return { resumable, conversation, args: [...before, ...agentStartArguments(resumable, words.arguments, { fresh: conversation })] };
}

/** A command read through `env` when its program is an agent, by the agent picked for the row or by its name, as in the main process. */
function mockAgentWords(executable: string, args: readonly string[], chosen: AgentSetting["agent"] | null) {
	return agentWordsOf(executable, args, program => agentProgram(program, null, chosen) !== null);
}

/** What opening a saved Terminal chip an agent was typed into starts: that agent (`launch`) in its conversation, or a shell in its place when `launch` is null. */
export interface MockTypedStart {
	run: MockTypedRun;
	conversation: string;
	launch: MockLaunch | null;
}

/**
 * How a saved typed agent starts again, as the main process decides it: from
 * its row in Settings while that still runs it alone, else by the name it was
 * typed as; and a shell when its conversation or its executable is gone.
 */
export function typedStartOf(saved: SavedTyped, rows: readonly AgentSetting[], missing: readonly string[], gone: readonly string[]): MockTypedStart {
	const { program, conversation } = saved;
	const row = typedRowOf(saved, rows);
	// Such a row is its executable alone.
	const built = row === null ? null : agentCommand(row);
	const executable = built?.ok ? built.executable : saved.executable;
	const run = { program, row: row === null ? null : row.name, executable: saved.executable };
	const name = run.row ?? agentById(program).name;
	const back = !gone.includes(conversation) && !missing.includes(executable);
	return {
		run, conversation,
		launch: back ? { name, executable, arguments: [], command: `The name ${name} was typed as`, section: "the terminal it was typed into" } : null,
	};
}

/**
 * The arguments and conversation of an agent from Timber's own command, a
 * workflow's or an arena attempt's, as the main process starts it (issue
 * 1043): the id of a new conversation first, when the agent it is by its
 * name takes one and the arguments leave room; else as Timber gave it.
 */
export function ownStartOf(executable: string, args: string[]): { resumable: ResumableAgent | null; conversation: string | null; args: string[] } {
	const resumable = resumableAgent(executable, args);
	if (resumable === null || agentById(resumable).resume!.fresh === null) return { resumable: null, conversation: null, args };
	const conversation = conversationId();
	return { resumable, conversation, args: agentStartArguments(resumable, args, { fresh: conversation }) };
}

/** What a saved typed agent starts as: its executable with the words that go back to its conversation. */
function typedStartedOf({ run: { program }, conversation }: MockTypedStart, { shell, args }: { shell: string; args: string[] }): ReturnType<typeof startedOf> {
	return { started: { resumable: program, conversation }, shell, args: agentStartArguments(program, args, { resume: conversation }) };
}

/**
 * What a session starts as, and the conversation its agent is in: a saved
 * typed agent's own (issue 1195), else an agent from Settings's, else a
 * workflow's own agent's or an attempt's, which gets only a new one, else
 * none, for an editor, a multiplexer, setup, or a shell.
 */
export function startedOf(
	parts: { agent: AgentSetting | null; launch: MockLaunch | null; editor: MockEditorLaunch | undefined; multiplexer: MultiplexerSetting | null; setup: string[] | null; attempt: MockAttempt | null; signIn?: boolean; typed?: MockTypedStart | null },
	shelled: { shell: string; args: string[] }, resume: string | null, gone: readonly string[],
): { started: { resumable: ResumableAgent | null; conversation: string | null }; shell: string; args: string[] } {
	const { agent, launch, setup, attempt } = parts;
	if (parts.typed && launch !== null) return typedStartedOf(parts.typed, shelled);
	if (agent !== null) {
		const started = agentStartOf(agent, launch!, shelled.args, resume, gone);
		return { started, ...commandOf({ shell: shelled.shell, args: started.args }, setup, attempt) };
	}
	const commanded = commandOf(shelled, setup, attempt);
	// A login runs as the registry gives it, with no conversation added.
	const own = parts.editor === undefined && parts.multiplexer === null && parts.signIn !== true && setup === null && (attempt !== null || launch !== null);
	const started = own ? ownStartOf(commanded.shell, commanded.args) : { resumable: null, conversation: null, args: commanded.args };
	return { started, shell: commanded.shell, args: started.args };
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

/**
 * The launch with the model and effort the request chose (issue 1226), as
 * `withChosenModel` in ../../bun/terminals.ts has it, and the shell and
 * arguments it starts as (`launchedShell`), or why it cannot start.
 */
export function chosenShellOf(
	request: OpenTerminalRequest, launch: MockLaunch | null, editor: MockEditorLaunch | undefined, agent: AgentSetting | null, starter: AgentSetting | MultiplexerSetting | null, missing: readonly string[],
): { ok: true; launch: MockLaunch | null; shell: string; args: string[] } | { ok: false; result: OpenTerminalResult } {
	let chosen = launch;
	if (launch !== null && hasChoice(request)) {
		const applied = applyModelChoice(launch.executable, launch.arguments, agent?.agent, request);
		if (applied.problem !== null && request.restore === undefined) return refusal("failed", `${launch.name} cannot start as chosen: ${applied.problem}. Nothing was started.`);
		chosen = { ...launch, arguments: applied.arguments };
	}
	const shelled = launchedShell(chosen, editor, starter as AgentSetting | null, missing);
	return shelled.ok ? { ...shelled, launch: chosen } : shelled;
}

/** What a new session is made from, once the request is read. */
export interface MockSessionParts {
	chop: ChopInput | undefined;
	editor: MockEditorLaunch | undefined;
	launch: MockLaunch | null;
	attempt: MockAttempt | null;
	agent: AgentSetting | null;
	/** The multiplexer that starts, whose launch is `launch`. */
	multiplexer?: MultiplexerSetting | null;
	/** Whether `launch` is an agent's own login, which Sign in starts (issue 348). */
	signIn?: boolean;
	/** The saved typed agent this starts again, or opens a shell in place of. */
	typed?: MockTypedStart | null;
	setup: string[] | null;
	savedName: string | null;
	shell: string;
	args: string[];
	/** It starts as the repository's orchestrator (issue 1229). */
	orchestrator?: boolean;
}

/** The kind of session the parts start. */
export function sessionKindOf(parts: Pick<MockSessionParts, "editor" | "launch" | "attempt" | "setup" | "multiplexer" | "signIn">): TerminalSession["kind"] {
	if (parts.signIn) return "sign-in";
	if (parts.editor) return "editor";
	if (parts.multiplexer) return "multiplexer";
	if (parts.launch || parts.attempt) return "agent";
	return parts.setup ? "timber" : "terminal";
}

/** The name a new session is given before it is made unique: the chop's, the attempt's, setup's, or as the preferences name it. */
export function sessionBaseNameOf(request: OpenTerminalRequest, parts: MockSessionParts, branch: string | null, naming: () => SessionNaming): string {
	const { chop, attempt, launch } = parts;
	if (chop?.kind === "command") return chop.name;
	if (attempt) return attempt.label;
	if (request.timberWorktreeSetup) return WORKTREE_SETUP_SESSION_NAME;
	if (request.timberRebaseResolve) return REBASE_RESOLVE_SESSION_NAME;
	// A login is named as it is, not by the naming setting, as the main process names it.
	if (parts.signIn && launch) return launch.name;
	if (parts.orchestrator) return ORCHESTRATOR_NAME;
	return sessionNameBase(naming(), launch ? launch.name : "Terminal", branch, launch !== null);
}

/** A new running session in `worktree`, named apart from the names `taken` there, or as it was named before. */
export function sessionOf(id: string, request: OpenTerminalRequest, worktree: Worktree, parts: MockSessionParts, taken: string[], naming: () => SessionNaming): TerminalSession {
	const { chop, shell, args } = parts;
	// No file is followed in the browser: the pretend executable's own name gives its agent, and through `env`, the program it runs, which also names the chip's shell.
	// Only a row from Settings is read through env, as in the main process.
	// A login is no agent session: it has no program of its own.
	const launched = (parts.launch !== null || parts.attempt !== null) && parts.signIn !== true;
	const words = launched && parts.agent !== null && parts.attempt === null ? mockAgentWords(shell, args, parts.agent.agent ?? null) : null;
	const program = launched ? agentProgram(words?.executable ?? shell, null, parts.typed?.run.program ?? parts.agent?.agent) : null;
	return {
		id,
		kind: sessionKindOf(parts),
		name: parts.savedName ?? defaultSessionName(sessionBaseNameOf(request, parts, worktree.branch, naming), taken),
		repository: request.repository,
		worktree: worktree.id,
		path: worktree.path,
		shell: words?.env ? onPath(words.executable) : shell,
		command: describeCommandLine([shell, ...args]),
		state: { kind: "running" },
		status: null,
		children: [],
		...(program !== null ? { program } : {}),
		...(chop?.kind === "prompt" ? { prompt: { state: "pending" as const, ...(chop.review ? { what: "review" as const } : {}) } } : {}),
		...(parts.orchestrator ? { orchestrator: true as const } : {}),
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
	session: TerminalSession, request: OpenTerminalRequest, parts: Pick<MockSessionParts, "chop" | "launch" | "attempt" | "agent" | "savedName" | "typed">,
	started: { resumable: ResumableAgent | null; conversation: string | null }, restored: RestoreTag | null, terminalBase: string,
	reviews: AgentReviewSetting = defaultAgentReviewSetting(),
): Acted {
	const { chop, launch, attempt } = parts;
	return {
		session: restored === null ? session : { ...session, restored }, scrollback: createScrollback(), line: "", typed: "", typedLast: NOTHING_TYPED, answered: null, size: { cols: request.cols, rows: request.rows }, lent: null, fits: false, drawn: 0,
		scanner: createStatusScanner(), records: createStatusRecords(), answers: [], pasteMode: createPasteModeScanner(), pasted: [], prompts: [],
		agent: parts.agent?.name ?? null, choice: parts.agent === null ? {} : choiceOf(request), launchName: attempt ? attempt.label : launch ? launch.name : request.timberWorktreeSetup ? WORKTREE_SETUP_SESSION_NAME : "", resumable: started.resumable, conversation: started.conversation,
		renamed: parts.savedName !== null, terminalBase, restored,
		waiting: chop?.kind === "prompt" ? { text: chop.text, review: chop.review === true } : null,
		attempt: attempt != null && session.kind === "agent",
		typedRun: launch === null ? null : parts.typed?.run ?? null,
		// A workflow's own command, as the main process marks it: no agent from Settings or attempt started; an editor is no agent.
		workflow: request.workflowAgent !== undefined && launch !== null && parts.agent === null && attempt == null && session.kind === "agent" ? request.workflowAgent.workflow : null,
		environment: { ...agentReviewVariables(reviews) },
	};
}

/** Where the mock says a saved recording is. Nothing is written. */
const MOCK_RECORDING_PATH = "/home/dev/.config/timber-app/terminal-recordings/2026-01-05T09-00-00-000Z.cast";

/** What the pretend start is, as the main process shows it before it runs. A new conversation's id is masked, since every look makes another. */
function previewOf({ parts, started, resume }: { parts: MockSessionParts; started: { resumable: ResumableAgent | null; conversation: string | null }; resume: string | null }): StartPreview {
	const line = describeCommandLine([parts.shell, ...parts.args]);
	const fresh = started.conversation !== null && started.conversation !== resume ? started.conversation : null;
	const command = fresh === null ? line : line.replaceAll(fresh, NEW_CONVERSATION_ID);
	const loss = parts.typed && parts.launch === null ? "shell" : resume !== null && fresh !== null ? "lost" : null;
	return { command, program: started.resumable, loss, identity: command };
}

export function createMockTerminals(
	findWorktree: (repository: string, path: string) => Worktree | null,
	agents: () => readonly AgentSetting[] = () => [],
	timber: () => TimberStatus = () => ({ state: "not-found", source: "path", path: null }),
	sessionNaming: () => SessionNaming = () => "plain",
	arenaLaunch: (repository: string, worktree: string, arena: string, attempt: string) => ArenaLaunch = () => ({ outcome: "failed", message: "Arena attempts cannot start here. Nothing was started." }),
	workflows: (repository: string) => Promise<WorkflowList> = async () => ({ ok: false, message: "Workflows cannot be read here." }),
	options: MockTerminalOptions = {},
): TerminalCapabilities & TerminalControls & ChopTerminals & { attendSessions(attention: Attention): void; orchestratorAgents(): string[]; openSessions(): TerminalSession[]; sleepingAgents(): string[] } {
	const sessions = new Map<string, Acted>();
	const emit: EmitEngineEvent = options.emit ?? (() => {});
	const quitListeners = new Set<(request: QuitRequest) => void>();
	/** Another copy owns the saved sessions (`savedSessionsOwnedElsewhere`). */
	let elsewhere = false;
	let failing: Exclude<OpenTerminalResult, { outcome: "opened" }> | null = null;
	let missing: readonly string[] = [];
	let confirmed = false;
	let worktreeSetupExit: number | null = 0;
	let rebaseResolveExit: number | null = null;
	let clipboard = "";
	const links: string[] = [];
	const storage = options.savedSessions ?? memorySessionStorage();
	const multiplexers = options.multiplexers ?? (() => []);
	const agentReviews = options.agentReviews ?? defaultAgentReviewSetting;
	const agentRules = options.agentRules ?? (() => ({ agentFollowUpsOff: [], agentSignInKinds: {} }));
	// What the last run saved, read once, as the main process reads sessions.json at launch.
	let saved: SavedSessions | null = (() => {
		const text = storage.read();
		const read = text === null ? null : parseSavedSessions(text);
		return read?.ok && Object.keys(read.saved.worktrees).length > 0 ? read.saved : null;
	})();
	// What became of those in this run, so the save keeps what did not open again, as the main process does.
	const carry = createSavedCarry(saved);
	// Each worktree's pane layout, as the window reported it or the last run saved it (issue 840).
	const panes = createPaneReports();
	panes.seed(saved);
	let goneConversations: readonly string[] = [];
	// The shown chip of each worktree and the selected worktree, from what the window attends to.
	const shown: Record<string, string> = {};
	let selectedId: string | null = null;
	let opening = 0;
	let mostOpening = 0;
	let holdAgents = false;
	const unsaved = new Set<string>();

	/** A running terminal, agent, or multiplexer session as the save keeps it, or null for any other. */
	function liveOf(acted: Acted): LiveSession | null {
		const { session } = acted;
		if (session.state.kind !== "running" || (session.kind !== "terminal" && session.kind !== "agent" && session.kind !== "multiplexer")) return null;
		// A workflow's own agent keeps its chip's name when it sleeps as typed, as the main process has it.
		const name = acted.renamed || acted.workflow !== null ? session.name : null;
		const live: LiveSession = { ...orchestratorMark(session.orchestrator), id: session.id, worktree: session.worktree, kind: session.kind, agent: acted.agent, ...acted.choice, conversation: acted.conversation, name, restored: acted.restored, ...(session.kind === "multiplexer" ? { multiplexer: acted.launchName } : {}) };
		return acted.typedRun === null ? live : typedLiveOf(live, acted.typedRun);
	}

	/** A session that runs a typed agent as the save keeps it: that agent while its conversation is there, else a shell. */
	function typedLiveOf(live: LiveSession, run: MockTypedRun): LiveSession {
		const there = live.conversation !== null && !goneConversations.includes(live.conversation);
		return { ...live, kind: "terminal", agent: null, conversation: there ? live.conversation : null, typed: there ? run : null };
	}

	function saveSessions(): void {
		// One left out of saves still sleeps as any other does; only the save skips it. A workflow's own agent and an arena attempt's are saved as they would sleep, as the main process reads them at quit (issue 791).
		const running = [...sessions.values()].filter(acted => !unsaved.has(acted.session.id)).flatMap(acted => savedAtQuit(acted) ?? []);
		storage.write(savedSessionsText(buildSavedSessions(running, shown, selectedId, carry, panes.all())));
	}

	/** A session as the save at quit keeps it: as it would sleep, and an arena attempt's agent read as typed under its chip's name, its label, as the main process saves it (issue 791). */
	function savedAtQuit(acted: Acted): LiveSession | null {
		const live = sleepingOf(acted, true);
		return live !== null && acted.attempt && live.typed != null && live.name === null ? { ...live, name: acted.session.name } : live;
	}

	/**
	 * A session as it would sleep. A workflow's own agent, and with `attempts` an arena attempt's, sleeps as its agent
	 * typed into a Terminal chip, in the conversation Timber gave it (issue 1043), else one the pretend agent began, as
	 * the main process finds it in the agent's own files (`readsAsTyped`). The pretend agent writes its conversation at
	 * once, so one Timber gave an id is never refused for not having written it yet, as the main process may.
	 */
	function sleepingOf(acted: Acted, attempts: boolean): LiveSession | null {
		const live = liveOf(acted);
		const program = acted.session.program ?? null;
		const own = { kind: acted.session.kind, program, attempt: acted.attempt, workflow: acted.workflow };
		if (live === null || program === null || !readsAsTyped(own, { attempts, workflows: true })) return live;
		acted.conversation ??= conversationId();
		return { ...live, kind: "terminal", agent: null, conversation: acted.conversation, typed: { program, row: null, executable: program } };
	}

	/** Why a session that runs a typed agent could not sleep, or null when it is found in its conversation: one the app started again says that it is not, and one in a Terminal chip is a program that would be lost. */
	function typedRefusal(acted: Acted, live: LiveSession): string | null {
		if (live.typed) return null;
		return acted.session.kind === "agent" ? SLEEP_REFUSALS.conversation : SLEEP_REFUSALS.program;
	}

	/** Why a session could not be put to sleep now, as the main process tells it: an agent must know its conversation. */
	function sleepRefusal(id: string, attempts = false): string | null {
		const acted = sessions.get(id);
		const live = acted === undefined ? null : sleepingOf(acted, attempts);
		if (live === null) return SLEEP_REFUSALS.notRunning;
		if (live.kind === "multiplexer") return SLEEP_REFUSALS.multiplexer;
		if (acted!.typedRun !== null) return typedRefusal(acted!, live);
		if (live.kind !== "agent" || live.conversation !== null) return null;
		return acted!.workflow !== null ? workflowSleepRefusal(acted!.workflow) : SLEEP_REFUSALS.conversation;
	}

	/** Keep one session as asleep in the carry, as the main process does, or say why not. */
	function putAsleep(id: string, refusal: string | null, attempts: boolean): SleepOutcome {
		const live = refusal === null ? sleepingOf(sessions.get(id)!, attempts) : null;
		if (live === null) return { id, outcome: "kept", reason: refusal ?? SLEEP_REFUSALS.notRunning };
		const saved = { ...savedSessionOf(live), asleep: true as const };
		const tag = carry.put(live.worktree, saved, live.restored ?? null);
		if (tag === null) return { id, outcome: "kept", reason: SLEEP_REFUSALS.full };
		panes.slept(id, tag);
		return { id, outcome: "asleep", tag, saved };
	}

	/** Tell the window which sessions were put to sleep, before they close, as the main process does, then forget them. */
	function tellAsleep(outcomes: readonly SleepOutcome[], more: Omit<SessionsSlept, "slept">): void {
		const slept = outcomes.flatMap(outcome => outcome.outcome === "asleep" ? [{ id: outcome.id, tag: outcome.tag, saved: outcome.saved }] : []);
		const told: SessionsSlept = structuredClone({ slept, ...more });
		emit("sessionsSlept", told);
		for (const { id } of slept) {
			sessions.delete(id);
			announce({ id, session: null });
		}
	}

	/** `loseSessionHost`: each kept agent found in its conversation sleeps, one typed into a Terminal chip too, and every other kept session ends. */
	function loseHost(): void {
		const lost = [...sessions.values()].filter(acted => acted.session.state.kind === "running" && acted.session.kept === true);
		const agents = lost.filter(acted => acted.session.kind === "agent" || acted.typedRun !== null);
		const outcomes = agents.map(acted => putAsleep(acted.session.id, sleepRefusal(acted.session.id), false));
		const resumable = outcomes.filter(outcome => outcome.outcome === "asleep").length;
		// A Terminal chip whose typed agent was not found ends as a shell does: only an agent session counts as unknown.
		const unknown = agents.filter((acted, index) => acted.session.kind === "agent" && outcomes[index]!.outcome === "kept").length;
		if (resumable + unknown > 0) tellAsleep(outcomes, { snoozed: null, lost: { cause: "host", resumable, unknown } });
		for (const acted of lost) {
			if (!sessions.has(acted.session.id)) continue;
			acted.session = withRecordChange(null, { ...acted.session, state: { kind: "exited", exitCode: null, signal: null } }, Date.now());
			announce({ id: acted.session.id, session: acted.session });
		}
	}

	const later = (task: () => void) => void Promise.resolve().then(task);
	/** Running sessions the app itself runs, which end when it quits. */
	const live = () => [...sessions.values()].filter(acted => acted.session.state.kind === "running" && acted.session.kept !== true).length;
	/** Running kept sessions, which go on when the app quits. */
	const kept = () => [...sessions.values()].filter(acted => acted.session.state.kind === "running" && acted.session.kept === true).length;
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
			acted.session = withRecordChange(null, { ...acted.session, ...recordsForWindow(acted.records) }, Date.now());
			announce({ id: acted.session.id, session: acted.session });
		}
		acted.typedLast = { ...acted.typedLast, heard: true };
		if (acted.records.root()?.state !== "blocked") acted.answered = null;
		const seq = acted.scrollback.append(data);
		const part = { id: acted.session.id, seq, data };
		later(() => {
			emit("terminalOutput", part);
		});
	}

	function announce(change: TerminalChange): void {
		const copy = structuredClone(change);
		later(() => {
			emit("terminalChanged", copy);
		});
	}

	/** The pretend pseudo terminal's size: the window's, widened to the columns a phone lends. */
	function ptySize(acted: Acted): { cols: number; rows: number } {
		const cols = acted.fits && acted.lent !== null ? acted.lent : Math.max(acted.size.cols, acted.lent ?? 0);
		return { cols, rows: acted.size.rows };
	}

	/** Keep the record's `phoneColumns` in step with the lent columns, and announce it when it changes. */
	function noteLent(acted: Acted): void {
		const next = withPhoneColumns(acted.session, { lent: acted.lent, fits: acted.fits, own: acted.size.cols });
		if (next === acted.session) return;
		acted.session = next;
		announce({ id: acted.session.id, session: acted.session });
	}

	function end(acted: Acted, exitCode: number): void {
		if (acted.session.state.kind !== "running") return;
		acted.records.exited();
		acted.pasteMode.reset();
		const unsent = acted.waiting;
		acted.waiting = null;
		const dropped = unsent === null ? {} : { prompt: { state: "not-sent" as const, message: promptEndedMessage(acted.session.name, unsent.review ? "review" : "prompt"), ...(unsent.review ? { what: "review" as const } : {}) } };
		// An agent, a terminal editor, or a worktree's setup goes on as the person's shell in the same session, as the main process has it do.
		if (acted.session.kind === "agent" || acted.session.kind === "editor" || runsSetup(acted)) {
			goOnAsShell(acted, exitCode, dropped);
			return;
		}
		// A Timber command that stays ended says how it ended below its message, as the main process has it do.
		if (acted.session.kind === "timber") print(acted, timberEndedNote({ exitCode, signal: null }));
		// What nobody runs cannot be lent columns.
		acted.lent = null;
		acted.fits = false;
		const { typed: _typedMark, phoneColumns: _lent, phoneFits: _fits, ...ending } = acted.session;
		acted.session = withRecordChange(null, { ...ending, state: { kind: "exited", exitCode, signal: null }, ...recordsForWindow(acted.records), ...dropped }, Date.now());
		announce({ id: acted.session.id, session: acted.session });
	}

	/** Whether a session runs a worktree's setup, told as the main process tells it (`runsSetup` in src/bun/terminals.ts). */
	function runsSetup(acted: Acted): boolean {
		return acted.session.kind === "timber" && acted.launchName === WORKTREE_SETUP_SESSION_NAME;
	}

	/** Put the pretend shell in place of the program that ended, with a note, as `swapToShell` in the main process does. */
	function goOnAsShell(acted: Acted, exitCode: number, dropped: { prompt?: PromptDelivery }): void {
		const endedAgent: EndedAgent = {
			name: acted.launchName, agent: acted.agent, program: acted.session.program ?? null, resumable: acted.resumable, conversation: acted.conversation,
			command: acted.session.command, exitCode, signal: null,
		};
		// Only an agent leaves its mark on the shell, and setup how it ended; an editor that quit leaves a plain shell.
		const mark = acted.session.kind === "agent" ? { endedAgent } : runsSetup(acted) ? { endedSetup: { command: acted.session.command, exitCode, signal: null } } : {};
		acted.records = createStatusRecords();
		acted.scanner = createStatusScanner();
		acted.agent = null;
		acted.workflow = null;
		acted.typedRun = null;
		acted.resumable = null;
		acted.conversation = null;
		acted.line = "";
		const shell = "/bin/mock-shell";
		print(acted, agentEndedNote(acted.launchName, endedAgent, acted.session.path));
		const { program: _agentProgram, ...shellSession } = acted.session;
		// A chip shows what runs in it now: an agent's chip is a numbered terminal's, unless the person renamed it.
		const taken = [...sessions.values()].filter(other => other !== acted && other.session.worktree === acted.session.worktree).map(other => other.session.name);
		const name = acted.session.kind === "agent" && !acted.renamed ? defaultSessionName(acted.terminalBase, taken) : acted.session.name;
		acted.session = withRecordChange(null, { ...shellSession, name, kind: "terminal", shell, command: describeCommandLine([shell]), state: { kind: "running" }, status: null, children: [], ...mark, ...dropped }, Date.now());
		announce({ id: acted.session.id, session: acted.session });
		print(acted, prompt(acted));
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
	function agentTyped(acted: Acted, command: string): MockTypedRun | null {
		const argv = command.trim().split(/\s+/).filter(Boolean);
		if (argv.length === 0) return null;
		const process = { pid: 1, parent: 0, argv, realPath: null, cwd: acted.session.path, environment: null, startedAt: null, startTicks: null };
		const found = typedAgent([process], agents());
		return found === null ? null : { program: found.program, row: found.row, executable: found.executable };
	}

	/**
	 * A line typed to the pretend agent: exit or /exit leaves it, and the
	 * shell goes on with what the agent was doing ended, as the main process
	 * ends it (issue 693). done finishes its turn; any other line starts one,
	 * which it reports as Working until done or exit.
	 */
	function typeToAgent(acted: Acted, typed: TypedMark, name: string | undefined): void {
		if (name === "exit" || name === "/exit") {
			acted.records.apply({ type: "prompt" });
			acted.typedRun = null;
			acted.conversation = null;
			const { typed: _left, ...shell } = acted.session;
			acted.session = withRecordChange(acted.session, { ...shell, ...recordsForWindow(acted.records) }, Date.now());
			announce({ id: acted.session.id, session: acted.session });
			print(acted, `\r\n${prompt(acted)}`);
			return;
		}
		const agent = agentById(typed.program).name;
		if (name === "done") print(acted, `\r\n${osc7501("state=done")}A pretend ${agent} finished. Type exit to leave it.\r\n`);
		else print(acted, `\r\n${osc7501(`state=working:msg=${base64("Working on it")}`)}A pretend ${agent} is working on that. Type done to finish, or exit to leave it.\r\n`);
	}

	/** Starts the pretend agent a Terminal chip's command names, if it names one. True when it did. */
	function startTyped(acted: Acted, command: string): boolean {
		if (acted.session.kind !== "terminal" || acted.session.state.kind !== "running") return false;
		const typedRun = agentTyped(acted, command);
		if (typedRun === null) return false;
		const typed: TypedMark = { program: typedRun.program, executable: typedRun.executable };
		acted.typedRun = typedRun;
		// The pretend agent writes its conversation at once, when it is one that can go back to it.
		acted.conversation = agentById(typed.program).resume === null ? null : conversationId();
		// What ran before ends, as the main process ends it when the mark comes (issue 693).
		acted.records.apply({ type: "prompt" });
		acted.session = withRecordChange(acted.session, { ...acted.session, ...recordsForWindow(acted.records), typed }, Date.now());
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

	/** As the main process does: only terminal and agent sessions are kept, and only while the preference is on. */
	function keptIfWanted(opened: TerminalSession): TerminalSession {
		return (opened.kind === "terminal" || opened.kind === "agent") && options.keepSessions?.() === true ? { ...opened, kept: true } : opened;
	}

	/** What a request would start, or why it cannot. Starts nothing. Waits only for a workflow's agent, so any other session is there as soon as it was asked for. */
	function look(request: OpenTerminalRequest, chop?: ChopInput, editor?: MockEditorLaunch) {
		const refuse = (result: OpenTerminalResult): OpenRefusal => ({ ok: false, result });
		if (failing) return refuse(structuredClone(failing));
		const checked = checkOpenRequest(request, chop, editor);
		if (!checked.ok) return checked;
		chop = checked.chop;
		const arena = attemptOf(request, arenaLaunch);
		if (!arena.ok) return refuse(arena.result);
		const picked = agentOf(request, agents);
		if (!picked.ok) return refuse(picked.result);
		const setupRead = multiplexerSetupOf(request, picked.agent, multiplexers, timber, chop, options.rebasePaused);
		if (!setupRead.ok) return refuse(setupRead.result);
		// The agent to start: from Settings, or what the workflow sets now, never what the window saw. Timber is asked only for a workflow's agent.
		const { workflowAgent } = request;
		const chosen = workflowAgent === undefined ? { ok: true as const, launch: null, agent: picked.agent } : workflowLaunchOf({ ...request, workflowAgent }, agents, workflows);
		const picks = { chop, editor, attempt: arena.attempt, setup: setupRead.setup, multiplexer: setupRead.multiplexer };
		return chosen instanceof Promise ? chosen.then(found => lookChosen(request, found, picks)) : lookChosen(request, chosen, picks);
	}

	/** How the agent typed into the saved Terminal chip a request opens again starts, from the saved sessions only, never from the request, as the main process has it. Null for any other request. */
	function typedStartFor({ restore, resume }: OpenTerminalRequest): MockTypedStart | null {
		if (!isRestoreTag(restore) || resume !== undefined) return null;
		const session = carry.pending().get(restore.worktree)?.find(entry => entry.index === restore.index)?.session;
		return session?.kind === "terminal" && session.typed !== undefined ? typedStartOf(session.typed, agents(), missing, goneConversations) : null;
	}

	/** The rest of `look`, once the agent to start is known. */
	function lookChosen(request: OpenTerminalRequest, chosen: Awaited<ReturnType<typeof workflowLaunchOf>>, { chop, editor, attempt, setup, multiplexer }: Pick<MockSessionParts, "chop" | "editor" | "attempt" | "setup"> & { multiplexer: MultiplexerSetting | null }) {
		const refuse = (result: OpenTerminalResult): OpenRefusal => ({ ok: false, result });
		if (!chosen.ok) return refuse(chosen.result);
		const { agent } = chosen;
		const signIn = signInOf(request, chop, editor, agents, missing);
		if (!signIn.ok) return refuse(signIn.result);
		const starter = agent ?? multiplexer;
		const worktree = findWorktree(request.repository, request.worktree);
		if (!worktree) return refuse({ outcome: "not-listed", message: `Timber lists no worktree at ${request.worktree} in ${request.repository}. ${notStartedOf(request, { chop, editor, attempt, agent: starter, setup })} Refresh the list.` });
		const { resume, savedName, restored } = restoredNamesOf(request, chop, agent, setup, attempt, editor !== undefined || signIn.launch !== null);
		const launched = multiplexer ? multiplexerLaunchOf(multiplexer, multiplexerSessionName(request.repository, worktree.branch, request.worktree))
			: signIn.launch !== null ? { ok: true as const, launch: signIn.launch } : launchOf(editor, agent, chosen.launch);
		if (!launched.ok) return refuse(launched.result);
		// Only what would be a plain shell.
		const typed = [launched.launch, attempt, setup, chop ?? null].every(part => part === null) ? typedStartFor(request) : null;
		const shelled = chosenShellOf(request, typed === null ? launched.launch : typed.launch, editor, agent, starter, missing);
		if (!shelled.ok) return refuse(shelled.result);
		const { launch } = shelled;
		const { started, shell, args } = startedOf({ agent, launch, editor, multiplexer, setup, attempt, signIn: signIn.launch !== null, typed }, shelled, resume, goneConversations);
		const parts: MockSessionParts = { chop, editor, launch, attempt, agent, multiplexer, signIn: signIn.launch !== null, typed, setup, savedName, shell, args };
		return { ok: true as const, worktree, parts, started, resume: typed?.conversation ?? resume, restored };
	}

	/** What a request would start, as the main process's `preview` answers it. */
	async function preview(request: OpenTerminalRequest): Promise<{ ok: true; start: StartPreview } | OpenRefusal> {
		const looked = await look(request);
		return looked.ok ? { ok: true, start: previewOf(looked) } : looked;
	}

	/** Start a session as the main process would. With `chop`, a pretend shell named after the chop, with the chop's text typed in. `gate` is asked right before. */
	async function open(request: OpenTerminalRequest, chop?: ChopInput, editor?: MockEditorLaunch, gate?: StartGate): Promise<OpenTerminalResult> {
		const looking = look(request, chop, editor);
		const looked = looking instanceof Promise ? await looking : looking;
		if (!looked.ok) return looked.result;
		const refusal = gate?.(previewOf(looked)) ?? null;
		if (refusal !== null) return { outcome: "failed", message: refusal };
		const { worktree, started, resume, restored } = looked;
		const orchestrated = asOrchestrator(request, looked.parts);
		if (!orchestrated.ok) return orchestrated.result;
		const { parts } = orchestrated;
		const { agent } = parts;
		const taken = [...sessions.values()].filter(acted => acted.session.worktree === worktree.id).map(acted => acted.session.name);
		const opened = sessionOf(`mock-terminal-${++lastId}`, request, worktree, parts, taken, sessionNaming);
		const session = keptIfWanted(opened);
		const acted = actedOf(session, request, parts, started, restored, sessionNameBase(sessionNaming(), "Terminal", worktree.branch, false), agentReviews());
		sessions.set(session.id, acted);
		announce({ id: session.id, session: acted.session });
		const shellInstead = parts.typed && parts.launch === null;
		greet(acted, request, parts, shellInstead ? typedShellNote(agentById(parts.typed!.run.program).name) : resumeNoteOf(agent, resume, started.conversation));
		return { outcome: "opened", session: structuredClone(acted.session) };
	}

	/** Whether a repository has an orchestrator running, other than the session `except`. */
	function orchestratorRuns(repository: string, except?: string): boolean {
		return [...sessions.values()].some(({ session }) => session.id !== except && isRunningOrchestrator(session) && session.repository === repository);
	}

	/** What a request starts as the orchestrator it asks to be, as the main process decides it (`orchestratorStart`, issue 1229). */
	function asOrchestrator(request: OpenTerminalRequest, parts: MockSessionParts): { ok: true; parts: MockSessionParts } | OpenRefusal {
		const { agent } = parts;
		if (request.orchestrator === undefined || agent === null) return { ok: true, parts };
		const start = orchestratorStart(request, orchestratorRuns(request.repository), () => whyNotOrchestrator(agentProgram(parts.shell, null, agent.agent), agent.name, agentRules()));
		if (!start.ok) return start;
		const chop = start.prompt === null ? {} : { chop: { kind: "prompt" as const, text: start.prompt, orchestrator: true as const } };
		return { ok: true, parts: { ...parts, orchestrator: start.marked, ...chop } };
	}

	/** Send a plan to a running session, as the main process does (`TerminalSessions.plan`). */
	async function planWithOrchestrator(request: PlanSessionRequest): Promise<PlanResult> {
		const read = readPlan(request);
		if (!read.ok) return { outcome: "refused", message: read.message };
		const acted = sessions.get(request.session);
		if (!acted || acted.session.state.kind !== "running") return { outcome: "gone", message: "The session has ended." };
		if (acted.waiting !== null) return { outcome: "not-ready", message: PROMPT_STILL_STARTING };
		const asking = acted.records.root()?.state === "blocked";
		const checked = checkPlanSession({ session: acted.session, program: acted.session.program ?? null, name: acted.launchName, otherRuns: orchestratorRuns(request.repository, request.session), asking }, request.repository, agentRules());
		if (!checked.ok) return checked.refusal;
		const sent = deliver(acted, orchestratorPrompt(read.plan), !checked.typed);
		if (sent.outcome !== "pasted") return sent;
		recordPlanned(acted, checked.typed);
		return checked.typed ? { outcome: "pasted", waitsForEnter: true } : { outcome: "pasted" };
	}

	/** The record after a plan arrived (`plannedRecord`). */
	function recordPlanned(acted: Acted, typed: boolean): void {
		const record = plannedRecord(acted.session, typed);
		if (record === acted.session) return;
		acted.session = record;
		announce({ id: record.id, session: record });
	}

	/** The saved agents of the orchestrators that run or sleep, as the main process answers Dispatch (issue 1230). */
	const orchestratorAgents = (): string[] => [
		...[...sessions.values()].flatMap(({ session, agent }) => isRunningOrchestrator(session) && agent !== null ? [agent] : []),
		...[...carry.pending().values()].flat().flatMap(({ session }) => session.kind === "agent" && session.orchestrator ? [session.agent] : []),
	];

	async function closeTerminal(id: string): Promise<void> {
		if (!sessions.delete(id)) return;
		announce({ id, session: null });
	}

	// Saved sessions start through the main process's own rules, so one never starts twice here either (issue 1164).
	const wakes = createSessionWakes({
		saved: {
			sleepingIn: worktree => (carry.pending().get(worktree) ?? []).map(entry => ({ ...entry, snoozed: carry.snoozed().has(worktree) })),
			// What came of opening a saved session tells the save whether to keep the saved one.
			restored(tag, outcome) {
				if (!isRestoreTag(tag)) return;
				if (outcome === "opened" || outcome === "not-configured") carry.settle(tag);
				else carry.miss(tag);
				// A miss too can be the last one, which drops it.
				options.sleepingLetGo?.();
			},
			giveBack: () => {},
			snooze: (worktree, snoozed) => carry.snooze(worktree, snoozed),
		},
		terminals: { list: () => [...sessions.values()].map(acted => acted.session), close: closeTerminal },
		start: (request, gate) => open(request, undefined, undefined, gate),
		preview,
		find: async ({ repository, worktree }) => {
			const found = findWorktree(repository, worktree);
			return found === null ? { ok: false, message: `Timber lists no worktree at ${worktree} in ${repository}. Nothing was started. Refresh the list.` } : { ok: true, worktree: found };
		},
		// As long as the main process's own, which the phone bridge takes only whole.
		digest: text => (mockHash(text) + mockHash(`${text}#`)).slice(0, 64),
	});

	/** What a new session prints first, and the chop it starts with, as the main process starts them. */
	function greet(acted: Acted, request: OpenTerminalRequest, parts: MockSessionParts, note: string): void {
		const { session } = acted;
		if (request.timberWorktreeSetup) {
			const exitCode = worktreeSetupExit;
			print(acted, `A pretend setup in ${session.path}, started as ${session.command}. Nothing runs in the browser.\r\n${exitCode ? MOCK_SETUP_FAILURE : ""}`);
			if (exitCode !== null) later(() => end(acted, exitCode));
			return;
		}
		if (request.timberRebaseResolve) {
			// Timber backs the worktree up before its agent starts, so the backup is listed from now on.
			options.resolveStarted?.(session.repository, session.path);
			// What Timber prints before its backup of a paused rebase, which holds no ignored files.
			print(acted, `Backing up ${session.path}, tracked and untracked files (ignored files are not included)...\r\n`);
			const exitCode = rebaseResolveExit;
			print(acted, `A pretend Timber resolving the paused rebase in ${session.path}, started as ${session.command}. Timber made a recovery backup of the worktree, and would start its agent here and ask before continuing. Nothing runs in the browser.\r\n${exitCode ? MOCK_RESOLVE_FAILURE : ""}`);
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
	function startChop(acted: Acted, chop: ChopInput | undefined): void {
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

	const openSessions = () => [...sessions.values()].map(acted => structuredClone(acted.session));

	/** The worktrees with a saved agent not started again yet, as the main process answers (issue 920). */
	const sleepingAgents = (): string[] => [...carry.pending()].flatMap(([worktree, entries]) => entries.some(({ session }) => isSavedAgent(session)) ? [worktree] : []).sort();

	return {
		openSessions,
		sleepingAgents,
		listTerminals: async () => openSessions(),
		async forgetSavedSessions(worktrees) {
			carry.forget(worktrees);
			panes.forget(worktrees);
			options.sleepingLetGo?.();
		},
		async dropSavedSession(tag) {
			if (!isRestoreTag(tag)) return;
			carry.free(tag);
			panes.dropped(tag);
			options.sleepingLetGo?.();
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
			const outcomes = refusals.map(({ id, refusal }) => putAsleep(id, refusal, attempts));
			const all = outcomes.every(outcome => outcome.outcome === "asleep");
			if (request.snooze !== undefined && all) carry.snooze(request.snooze, true);
			tellAsleep(outcomes, { snoozed: all ? request.snooze ?? null : null });
			return outcomes;
		},
		listSleepingSessions: request => wakes.list(request),
		wakeSession: request => wakes.wake(request, () => null),
		async setSnoozed(worktree, snoozed) {
			carry.snooze(worktree, snoozed);
		},
		async reportPanes(worktree, reported) {
			panes.report(worktree, reported);
		},
		async moveSavedSessions(from, to) {
			const moved = carry.move(from, to);
			if (moved) {
				panes.move(from, to);
				options.sleepingLetGo?.();
			}
			return moved;
		},
		async takeSavedSessions() {
			const taken = saved;
			saved = null;
			return taken === null ? null : structuredClone(taken);
		},
		savedSessionsElsewhere: async () => elsewhere,
		savedSessionsOwnedElsewhere(next) {
			if (next === null) {
				elsewhere = true;
				return;
			}
			elsewhere = false;
			saved = structuredClone(next);
			emit("savedSessionsHandedOver");
		},
		orchestratorAgents,
		attendSessions(attention) {
			if (attention.selected === null) return;
			selectedId = attention.selected.id;
			if (attention.session !== null) shown[attention.selected.id] = attention.session;
		},
		saveSessionsNow: () => saveSessions(),
		loseSessionHost: () => loseHost(),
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
					return await wakes.open(request);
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
		readTerminal: async id => {
			const acted = sessions.get(id);
			return acted ? { ...acted.scrollback.snapshot(), ...ptySize(acted) } : null;
		},
		async saveTerminalRecording(id) {
			if (options.recordTerminals?.() !== true) return { outcome: "failed", message: RECORDING_OFF };
			return sessions.has(id) ? { outcome: "saved", path: MOCK_RECORDING_PATH } : { outcome: "failed", message: RECORDING_GONE };
		},
		drawnTerminal(id, seq) {
			const acted = sessions.get(id);
			if (acted) acted.drawn = Math.max(acted.drawn, seq);
		},
		drawnUpTo: id => sessions.get(id)?.drawn ?? 0,
		endWorktreeSetups(exitCode) {
			worktreeSetupExit = exitCode;
		},
		endRebaseResolves(exitCode) {
			rebaseResolveExit = exitCode;
		},
		writeTerminal(id, data) {
			const acted = sessions.get(id);
			if (!acted || acted.session.state.kind !== "running") return;
			acted.typedLast = { at: Date.now(), heard: false };
			type(acted, data);
		},
		async answerTerminal(request) {
			const acted = sessions.get(request.id);
			if (!acted) return { outcome: "gone", message: ANSWER_GONE };
			const refused = whyNoAnswer({
				running: acted.session.state.kind === "running", blocked: acted.records.root()?.state === "blocked", expectsText: acted.waiting !== null,
				seq: acted.scrollback.snapshot().seq, typed: acted.typedLast, answered: acted.answered, now: Date.now(),
			}, request);
			if (refused !== null) return refused;
			acted.answered = request.question;
			acted.typed += request.key;
			acted.typedLast = { at: Date.now(), heard: false };
			// The pretend agent goes on, as a real one does.
			print(acted, `\x1b[2J\x1b[H${osc7501(`state=working:msg=${base64("Going on")}`)}Answered with ${request.key}.\r\n`);
			return { outcome: "sent" };
		},
		planWithOrchestrator,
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
			if (!acted || acted.session.state.kind !== "running") return;
			acted.size = { cols, rows };
			noteLent(acted);
		},
		closeTerminal,
		listSleepingAgents: async () => sleepingAgents(),
		onPickAsked() {
			// A pick asked by a phone reaches the window only through the desktop's bridge.
			return () => undefined;
		},
		onQuitRequested(listener) {
			quitListeners.add(listener);
			return () => void quitListeners.delete(listener);
		},
		async confirmQuit(quitOptions) {
			// As the main process does: the sessions are saved while they still run, then the app's own are ended, and the kept ones too only when asked.
			if (!confirmed) saveSessions();
			confirmed = true;
			for (const [id, acted] of [...sessions]) {
				if (acted.session.kept === true && quitOptions?.stopKept !== true) continue;
				sessions.delete(id);
				announce({ id, session: null });
			}
		},
		keptSessionsPlan: async () => ({ available: true, reason: null, kept: [...sessions.values()].filter(acted => acted.session.kept === true).length, foreign: 0 }),
		async stopKeptSessions() {
			const ids = [...sessions].filter(([, acted]) => acted.session.kept === true).map(([id]) => id);
			for (const id of ids) {
				sessions.delete(id);
				announce({ id, session: null });
			}
			return { outcome: "stopped" as const, count: ids.length };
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
			// Only kept sessions run: the app quits at once, and they go on.
			if (confirmed || (count === 0 && (options.unsavedFiles?.() ?? 0) === 0)) {
				// Quitting at once saves what runs, which is nothing, so closed sessions stay closed.
				if (!confirmed) saveSessions();
				confirmed = true;
				return true;
			}
			for (const listener of [...quitListeners]) listener({ live: count, kept: kept(), ...quitGroupsOf([...sessions.values()].map(acted => acted.session)) });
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
			return acted ? ptySize(acted) : null;
		},
		windowSize: id => {
			const acted = sessions.get(id);
			return acted ? { ...acted.size } : null;
		},
		widenTerminal(id, cols, fits = false) {
			const acted = sessions.get(id);
			if (!acted || acted.session.state.kind !== "running") return;
			acted.lent = cols;
			acted.fits = fits && cols !== null;
			noteLent(acted);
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
		see(id, kind) {
			const acted = sessions.get(id);
			if (!acted) return;
			const next = withSeen(acted.session, kind);
			if (next === acted.session) return;
			acted.session = next;
			announce({ id, session: acted.session });
		},
		probeAnswers: id => [...(sessions.get(id)?.answers ?? [])],
	};
}
