import { RECORDING_GONE, RECORDING_OFF } from "../../shared/terminal-recording";
import { ANSWER_GONE } from "../../shared/terminal-answer";
import { type AgentReviewSetting, agentReviewVariables, defaultAgentReviewSetting } from "../../shared/agent-review-setting";
import { SLEEP_REFUSALS, type SessionsSlept, type SleepOutcome, readsAsTyped, workflowSleepRefusal } from "../../shared/sleep";
import { agentWrappedPath, currentFolderReport, terminalSample, testFailures } from "../terminal-sample";
import { MOCK_SCREENSHOT } from "./mock-worktree-files";
import { type AgentSetting, agentCommand, rowAgent } from "../../shared/agent";
import { type MultiplexerSetting } from "../../shared/multiplexer";
import type { ArenaLaunch } from "../../shared/arenas";
import { type ModelChoice, choiceOf } from "../../shared/agent-model";
import { type ResumableAgent, conversationMissingNote, typedShellNote } from "../../shared/agent-resume";
import type { Attention } from "../../shared/attention";
import { describeCommandLine } from "../../shared/command-line";
import type { Engine } from "../../shared/engine";
import type { EmitEngineEvent } from "../../shared/engine-events";
import type { ListedIn } from "../../shared/listed-worktree";
import type { TimberStatus, Worktree } from "../../shared/model";
import {
	type EndedAgent, type OpenTerminalResult, type PromptDelivery, type QuitRequest, type Scrollback, type SessionChop, type TerminalChange, type TerminalSession, type TypedMark, cleanSessionName, createScrollback, agentEndedNote, timberEndedNote, defaultSessionName, isWebLink, type SessionNaming, sessionNameBase, WORKTREE_SETUP_SESSION_NAME, type PasteModeScanner, CHOP_NOT_TYPED, type OpenTerminalRequest, type PasteResult, chopRunBytes, createPasteModeScanner, quitGroupsOf,
} from "../../shared/terminal";
import { type ShownStatusKind, recordsForWindow, withRecordChange, withSeen } from "../../shared/session-status";
import { chopAfterSave, withChopState } from "../../shared/session-chop";
import type { PersonalChop } from "../../shared/chops";
import { agentByExecutable, agentById } from "../../shared/agent-registry";
import { typedAgent } from "../../shared/typed-agent";
import { PROMPT_ENTER_MILLISECONDS, promptEndedMessage } from "../../shared/agent-prompt";
import { PROBE_ANSWER } from "../../shared/program-status";
import { type StatusTracker, createStatusTracker } from "../../shared/status-tracker";
import {
	type AgentTurn, type FollowUpSession, type FollowUpSettled, type FollowUpTyped,
} from "../../shared/follow-up";
import {
	type LiveSession, type RestoreTag, type SavedSessions, type SavedTyped, buildSavedSessions, createSavedCarry, isRestoreTag, isSavedAgent, parseSavedSessions, savedSessionOf, savedSessionsText,
} from "../../shared/saved-sessions";
import type { WorkflowList } from "../../shared/workflows";
import { type ChopInput, type OpenRefusal, overridesWorkflow } from "../../shared/open-request";
import { type InputKind, SESSION_GONE, type SessionInput, type SessionInputHost, createSessionInput } from "../../shared/session-input";
import { type Fact, type SessionStartPlan, type SignInRow, type StartFacts, type StartWants, readSessionStart, resolveSessionStart } from "../../shared/session-start-rules";
import { createSessionWakes } from "../../shared/session-wakes";
import { type StartGate, type StartPreview, asleepWorktrees, sleepingWorktrees } from "../../shared/sleeping-sessions";
import { mockHash } from "./mock-history";
import { type MockSessionStorage, memorySessionStorage } from "./mock-session-storage";
import { createPaneReports } from "../../shared/pane-reports";
import type { AgentRuleChoices } from "../../shared/agent-rules";
import { type LeadAnswer, type PlanResult, type PlanSessionRequest, briefedMark, checkPlanSession, isBriefed, isRunningOrchestrator, orchestratorMark, orchestratorOpen, planText, plannedRecord, readPlan, unmarked, whyNotOrchestrator, leadChat, losesMark, type LeadingChat } from "../../shared/orchestrator";
import type { AgentLaunch } from "../../shared/agent-launch";
import { locateAgentOn } from "../../shared/executable-lookup";
import { type LaunchComputer, type LaunchedStart, type TypedRun, launchSessionStart, sessionBaseOf, startPreviewOf } from "../../shared/session-launch";

/** The part of the engine about terminals, and how they are acted out. */
export type TerminalCapabilities = Pick<Engine,
	| "listTerminals" | "openTerminal" | "renameTerminal" | "readTerminal" | "saveTerminalRecording" | "drawnTerminal" | "writeTerminal" | "answerTerminal" | "pasteTerminal" | "planWithOrchestrator" | "resizeTerminal" | "closeTerminal"
	| "onQuitRequested" | "confirmQuit" | "keptSessionsPlan" | "stopKeptSessions" | "writeClipboard" | "readClipboard" | "openLink" | "takeSavedSessions"
	| "forgetSavedSessions" | "dropSavedSession" | "locateAgents" | "sleepable" | "sleepSessions" | "setSnoozed" | "reportPanes" | "moveSavedSessions"
	| "listSleepingAgents" | "listSleepingSessions" | "listSleepingWorktrees" | "readSleepingSaved" | "wakeSession" | "onPickAsked" | "savedSessionsElsewhere"
>;


/**
 * What `runChop` uses, as the main process's `TerminalSessions` does: start a
 * shell with a command chop typed into it, or an agent with a prompt to
 * send, and send a prompt to a running agent. Not part of the engine.
 */
export interface ChopTerminals {
	openChopTerminal(request: OpenTerminalRequest, chop: ChopInput): Promise<OpenTerminalResult>;
	/** Start the saved terminal editor in a session, as "Open in editor" does in the main process. */
	openEditorTerminal(request: OpenTerminalRequest, editor: AgentLaunch): Promise<OpenTerminalResult>;
	sendPrompt(id: string, repository: string, worktreePath: string, text: string, chop?: SessionChop): PasteResult;
	/** `openTerminal`, with `gate` asked right before the program starts, as a send of a review's decisions does. */
	openGatedTerminal(request: OpenTerminalRequest, gate: StartGate): Promise<OpenTerminalResult>;
	/** The person's chops were saved (`TerminalSessions.chopsSaved`). */
	chopsSaved(before: readonly PersonalChop[], after: readonly PersonalChop[]): void;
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
	/** Act out the command of a chop ending in its shell, which stays (issue 1455). Until then, or until something else is entered there, the pretend command runs. */
	endChop(id: string): void;
	/** Everything typed into a session, in order. */
	typedInto(id: string): string;
	/** The size a session's pretend pseudo terminal has: the last the window gave it. */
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
	/** A session's agent started a turn or ended one, as the main process hears it (issue 1239). */
	onTurn?: (session: TerminalSession, turn: AgentTurn) => void;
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
	/** What is known of its input, and the one way text goes in, as in the main process (../../shared/session-input.ts). */
	input: SessionInput;
	/** The pretend program that takes input now: another object once a shell goes on in its place. */
	program: object;
	/** The text pasted last, which the Enter after it sends. */
	lastPasted: string;
	/** The size the window last asked for. */
	size: { cols: number; rows: number };
	drawn: number;
	/** What is read of its status, as in the main process (../../shared/status-tracker.ts). */
	tracker: StatusTracker;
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
	waiting: { text: string; review: boolean; orchestrator?: true } | null;
	/** It runs an arena attempt's agent, as Timber started it. */
	attempt: boolean;
	/** The workflow whose own agent command it runs (issue 640), until it ends; null for any other session. */
	workflow: string | null;
	/** The agent typed into this Terminal chip, or the saved typed one it was started as (issue 1195), until that ends; null for any other session. */
	typedRun: TypedRun | null;
	/** The variables the app told it as it started, as the main process sets them (`sessionEnvironment`): how agents review. */
	environment: Readonly<Record<string, string>>;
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

/** The home folder the mock acts out. */
const MOCK_HOME = "/home/dev";

/**
 * The pretend computer a launch asks (../../shared/session-launch.ts): every
 * name is on the pretend PATH unless acted out as `missing`, a full path is
 * an executable, no file is a link, and a conversation is there unless acted
 * out as `gone`.
 */
export function mockLaunchComputer(missing: readonly string[], gone: readonly string[] = []): LaunchComputer {
	return {
		windows: false,
		environment: { PATH: MOCK_PATH, HOME: MOCK_HOME },
		home: MOCK_HOME,
		shell: () => "/bin/mock-shell",
		which: name => missing.includes(name) ? null : name.startsWith("/") ? name : `/usr/local/bin/${name}`,
		realPath: () => null,
		conversationFolder: (conversations, _environment, home) => `${home}/${conversations.folder}`,
		conversationExists: (_store, id) => !gone.includes(id),
		newId: conversationId,
	};
}

/** The pretend answers a start is resolved with. */
export interface MockStartSources {
	agents: () => readonly AgentSetting[];
	multiplexers: () => readonly MultiplexerSetting[];
	timber: () => TimberStatus;
	arenaLaunch: (repository: string, worktree: string, arena: string, attempt: string) => ArenaLaunch;
	workflows: (repository: string) => Promise<WorkflowList>;
	/** Whether a pretend rebase is paused in a worktree now. */
	paused: (worktree: string) => boolean;
	/** The agent executables acted out as not found on the PATH. */
	missing: readonly string[];
}

const fact = <Value>(value: Value): Fact<Value> => ({ ok: true, value });

/**
 * A saved agent's row as Sign in needs it. No file is followed in the
 * browser: the executable's own name says whether it is the agent's, and one
 * acted out as `missing` is not found.
 */
export function mockSignInRow(agent: AgentSetting, missing: readonly string[]): SignInRow {
	const built = agentCommand(agent);
	const known = built.ok && !missing.includes(built.executable) ? rowAgent(agent, built.executable) : null;
	return built.ok && known !== null ? { executable: built.executable, agent: known, own: agentByExecutable(built.executable)?.id === known.id } : null;
}

/** The repository's workflows as they are now, and the saved agents, read after them, when the request names a picked one. */
async function workflowFacts(repository: string, workflowAgent: NonNullable<OpenTerminalRequest["workflowAgent"]>, sources: MockStartSources): Promise<StartFacts> {
	const list = overridesWorkflow(workflowAgent) ? null : await sources.workflows(repository).catch((error): WorkflowList => ({ ok: false, message: `${error instanceof Error ? error.message : String(error)}.` }));
	return { kind: "workflow", list, agents: fact(workflowAgent.agent === undefined ? [] : sources.agents()) };
}

/**
 * Look up the one thing a request wants to be resolved with, from the
 * pretend data. A promise only for a workflow's agent, so any other session
 * is there as soon as it was asked for.
 */
export function mockFactsFor({ repository, worktree, workflowAgent }: OpenTerminalRequest, wants: StartWants, sources: MockStartSources): StartFacts | Promise<StartFacts> {
	switch (wants.kind) {
		case "none": return { kind: "none" };
		case "attempt": return { kind: "attempt", launch: fact(sources.arenaLaunch(repository, worktree, wants.arena, wants.attempt)) };
		case "agent": return { kind: "agent", agents: fact(sources.agents()) };
		case "multiplexer": return { kind: "multiplexer", multiplexers: fact(sources.multiplexers()) };
		case "sign-in": return { kind: "sign-in", agents: fact(sources.agents()), row: agent => mockSignInRow(agent, sources.missing) };
		case "setup": return { kind: "setup", timber: fact(sources.timber()) };
		case "resolve": return { kind: "resolve", timber: fact(sources.timber()), paused: sources.paused(worktree) };
		case "workflow": return workflowFacts(repository, workflowAgent!, sources);
	}
}

/** What a new session is made from, once the request is read. */
export interface MockSessionParts {
	chop: ChopInput | undefined;
	/** The agent from Settings that starts. */
	agent: AgentSetting | null;
	/** What gets launched, as the main process works it out. */
	launched: LaunchedStart;
	/** The saved typed agent this starts again, or opens a shell in place of. */
	typed?: SavedTyped | null;
	/** It starts as the repository's orchestrator (issue 1229). */
	orchestrator?: boolean;
	/** As `TerminalSession.briefed`, for the record this start makes. */
	briefed?: boolean;
	/** It was picked as the orchestrator (issue 1557): it takes the mark from the one that leads. */
	takes?: boolean;
}

/** A new running session in `worktree`, named apart from the names `taken` there, or as it was named before. */
export function sessionOf(id: string, request: OpenTerminalRequest, worktree: Worktree, parts: MockSessionParts, taken: string[], naming: () => SessionNaming): TerminalSession {
	const { chop, launched: { launch, start, saved } } = parts;
	// As the main process names it: naming is read only where it is used.
	const base = sessionBaseOf({
		chop, timberRun: start.kind === "timber", launched: launch !== null, fixedName: launch?.fixedName === true,
		naming: start.kind === "timber" || chop?.kind === "command" ? "plain" : naming(), base: start.base, branch: worktree.branch,
	});
	return {
		id,
		kind: start.kind,
		name: saved.name ?? defaultSessionName(base, taken),
		repository: request.repository,
		worktree: worktree.id,
		path: worktree.path,
		shell: start.shell ?? start.argv[0]!,
		command: start.command,
		state: { kind: "running" },
		status: null,
		children: [],
		...(start.program !== null ? { program: start.program } : {}),
		...(chop?.kind === "prompt" ? { prompt: { state: "pending" as const, ...(chop.review ? { what: "review" as const } : {}) } } : {}),
		...(parts.orchestrator ? { orchestrator: true as const } : {}),
		...(parts.briefed === undefined ? {} : { briefed: parts.briefed }),
		...(request.reviewer === true ? { reviewer: true as const } : {}),
		...(chop?.chop === undefined ? {} : { chop: chop.kind === "prompt" ? { ...chop.chop, state: "sent" as const } : chop.chop }),
	};
}

/** The note a session starts with: a typed agent that is a shell instead, or a conversation asked for that is gone. */
export function startNoteOf({ agent, typed, launched: { start } }: Pick<MockSessionParts, "agent" | "typed" | "launched">): string {
	if (start.shellInstead === true && typed) return typedShellNote(agentById(typed.program).name);
	return start.missing && agent !== null ? conversationMissingNote(agent.name) : "";
}

/** What a new agent or shell session first prints, before its prompt. */
export function greetingOf(session: TerminalSession, { start, attempt }: Pick<LaunchedStart, "start" | "attempt">, note: string): string {
	const program = start.kind !== "terminal" && start.kind !== "timber";
	const greeting = program
		? `A pretend ${session.name} in ${session.path}, started as ${session.command}. Nothing runs in the browser. Try exit.\r\n`
		: `A pretend shell in ${session.path}. Try pwd, clear, or exit.\r\n`;
	// A pretend agent asks for bracketed paste, as Claude Code and Codex do, so a pasted review keeps its line breaks.
	return `${note}${greeting}${program && !attempt ? "\x1b[?2004h" : ""}`;
}

/** The acted state of a new session, as it starts. */
export function actedOf(
	session: TerminalSession, request: OpenTerminalRequest, parts: Pick<MockSessionParts, "chop" | "agent" | "launched">, terminalBase: string,
	reviews: AgentReviewSetting = defaultAgentReviewSetting(),
): Omit<Acted, "input" | "tracker"> {
	const { chop, agent, launched: { start, typed, saved, attempt, workflow } } = parts;
	// A new Codex or Cursor CLI conversation has no id of the app's choosing; this one stands in for what the main process reads from the agent's files at quit.
	const conversation = start.conversation ?? (start.resumable === null ? null : conversationId());
	return {
		session: saved.restored === null ? session : { ...session, restored: saved.restored }, scrollback: createScrollback(), line: "", typed: "", program: {}, lastPasted: "", size: { cols: request.cols, rows: request.rows }, drawn: 0,
		answers: [], pasteMode: createPasteModeScanner(), pasted: [], prompts: [],
		agent: agent?.name ?? null, choice: agent === null ? {} : choiceOf(request), launchName: start.base, resumable: start.resumable, conversation,
		renamed: saved.name !== null, terminalBase, restored: saved.restored,
		waiting: chop?.kind === "prompt" ? { text: chop.text, review: chop.review === true, ...(chop.orchestrator === true ? { orchestrator: true as const } : {}) } : null,
		attempt, typedRun: typed, workflow,
		environment: { ...agentReviewVariables(reviews) },
	};
}

/** Where the mock says a saved recording is. Nothing is written. */
const MOCK_RECORDING_PATH = "/home/dev/.config/timber-app/terminal-recordings/2026-01-05T09-00-00-000Z.cast";

export function createMockTerminals(
	findWorktree: (repository: string, path: string, consequence: string) => ListedIn,
	agents: () => readonly AgentSetting[] = () => [],
	timber: () => TimberStatus = () => ({ state: "not-found", source: "path", path: null }),
	sessionNaming: () => SessionNaming = () => "plain",
	arenaLaunch: (repository: string, worktree: string, arena: string, attempt: string) => ArenaLaunch = () => ({ outcome: "failed", message: "Arena attempts cannot start here. Nothing was started." }),
	workflows: (repository: string) => Promise<WorkflowList> = async () => ({ ok: false, message: "Workflows cannot be read here." }),
	options: MockTerminalOptions = {},
): TerminalCapabilities & TerminalControls & ChopTerminals & { attendSessions(attention: Attention): void; orchestratorAgents(): string[]; openSessions(): TerminalSession[]; sleepingAgents(): string[]; sleepingOrchestratorWorktrees(): string[]; lead(id: string, repository: string, message: string | null): Promise<LeadAnswer>; openPicked(request: OpenTerminalRequest, chop: ChopInput): Promise<OpenTerminalResult>; unleadSleeping(worktree: string): void; followUpSessions(worktreePath: string): FollowUpSession[]; followUp(id: string, text: string, enter: boolean, settled?: (outcome: FollowUpSettled) => void): FollowUpTyped } {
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
		if (session.state.kind !== "running" || session.reviewer === true || (session.kind !== "terminal" && session.kind !== "agent" && session.kind !== "multiplexer")) return null;
		// A workflow's own agent keeps its chip's name when it sleeps as typed, as the main process has it.
		const name = acted.renamed || acted.workflow !== null ? session.name : null;
		const live: LiveSession = { ...orchestratorMark(session.orchestrator), id: session.id, worktree: session.worktree, kind: session.kind, agent: acted.agent, ...acted.choice, conversation: acted.conversation, name, restored: acted.restored, ...briefedMark(session.briefed), ...(session.kind === "multiplexer" ? { multiplexer: acted.launchName } : {}) };
		return acted.typedRun === null ? live : typedLiveOf(live, acted.typedRun);
	}

	/** A session that runs a typed agent as the save keeps it: that agent while its conversation is there, else a shell. */
	function typedLiveOf(live: LiveSession, run: TypedRun): LiveSession {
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
		return { ...live, kind: "terminal", agent: null, conversation: acted.conversation, typed: { program, row: null, executable: agentById(program).executables[0]! } };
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
		const statusChanged = acted.tracker.take(data);
		if (statusChanged && acted.session.state.kind === "running") {
			// Stamped as the main process does: when it became Working, kept while it works, which the spread carries.
			acted.session = withRecordChange(null, { ...acted.session, ...recordsForWindow(acted.tracker) }, Date.now());
			announce({ id: acted.session.id, session: acted.session });
		}
		acted.input.printed();
		acted.input.forgetAnswered();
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

	function end(acted: Acted, exitCode: number): void {
		if (acted.session.state.kind !== "running") return;
		acted.tracker.exited();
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
		const { typed: _typedMark, ...ending } = acted.session;
		acted.session = withRecordChange(null, { ...ending, state: { kind: "exited", exitCode, signal: null }, ...recordsForWindow(acted.tracker), ...dropped }, Date.now());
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
		acted.tracker.reset();
		acted.input.reset();
		acted.program = {};
		acted.agent = null;
		acted.workflow = null;
		acted.typedRun = null;
		acted.resumable = null;
		acted.conversation = null;
		acted.line = "";
		const shell = "/bin/mock-shell";
		print(acted, agentEndedNote(acted.launchName, endedAgent, acted.session.path));
		const { program: _agentProgram, chop: _chop, ...shellSession } = acted.session;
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
	function agentTyped(acted: Acted, command: string): TypedRun | null {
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
			acted.tracker.frontChanged();
			acted.typedRun = null;
			acted.conversation = null;
			const { typed: _left, ...shell } = acted.session;
			acted.session = withRecordChange(acted.session, { ...shell, ...recordsForWindow(acted.tracker) }, Date.now());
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
		acted.tracker.frontChanged();
		acted.session = withRecordChange(acted.session, { ...acted.session, ...recordsForWindow(acted.tracker), typed }, Date.now());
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

	/** Change what is recorded of a session, and tell the window. Nothing when it is the same record. */
	function record(acted: Acted, session: TerminalSession): void {
		if (session === acted.session) return;
		acted.session = session;
		announce({ id: session.id, session });
	}

	/** The command of the chop a session runs ended, as the main process hears from its shell (`followChop`). */
	function endCommandChop(acted: Acted): void {
		if (acted.session.chop?.kind === "command") record(acted, withChopState(acted.session, null));
	}

	function type(acted: Acted, data: string): void {
		acted.typed += data;
		for (const character of data) {
			// Ctrl+C, and a line the pretend shell takes, end the chop's command.
			if (character === "\r" || character === "\x03") endCommandChop(acted);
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

	/** What a request would start, or why it cannot, by the main process's rules (../../shared/session-start-rules.ts). Starts nothing. Waits only for a workflow's agent, so any other session is there as soon as it was asked for. */
	function look(request: OpenTerminalRequest, chop?: ChopInput, editor?: AgentLaunch) {
		if (failing) return { ok: false, result: structuredClone(failing) } as const;
		const asked = readSessionStart(request, chop, editor);
		if (!asked.ok) return asked;
		const { read } = asked;
		const planned = (facts: StartFacts) => {
			const resolved = resolveSessionStart(read, facts);
			return resolved.ok ? lookPlanned(request, resolved.plan, editor) : resolved;
		};
		const facts = mockFactsFor(request, read.wants, { agents, multiplexers, timber, arenaLaunch, workflows, paused: options.rebasePaused ?? (() => false), missing });
		return facts instanceof Promise ? facts.then(planned) : planned(facts);
	}

	/** The agent typed into the saved Terminal chip a request opens again, from the saved sessions only, never from the request, as the main process has it. Null for any other request. */
	function typedSavedFor({ restore }: OpenTerminalRequest): SavedTyped | null {
		if (!isRestoreTag(restore)) return null;
		const session = carry.pending().get(restore.worktree)?.find(entry => entry.index === restore.index)?.session;
		return session?.kind === "terminal" && session.typed !== undefined ? session.typed : null;
	}

	/** The rest of `look`, once the plan says what may start: find the worktree, then what gets launched, as the main process works it out. */
	function lookPlanned(request: OpenTerminalRequest, plan: SessionStartPlan, editor: AgentLaunch | undefined) {
		const found = findWorktree(request.repository, request.worktree, plan.notStarted);
		if (!found.ok) return { ok: false, result: { outcome: "not-listed", message: found.message } } satisfies OpenRefusal;
		const { worktree } = found;
		const typed = plan.typedAgentMayReturn ? typedSavedFor(request) : null;
		const launched = launchSessionStart(plan, { request, editor, branch: worktree.branch, typed, typedRows: agents() }, mockLaunchComputer(missing, goneConversations));
		if (!launched.ok) return launched;
		const parts: MockSessionParts = { chop: plan.chop, agent: plan.agent, typed, launched };
		return { ok: true as const, worktree, parts };
	}

	/** A start as `StartGate` and a phone's list see it, as the main process's. */
	const previewOf = (request: OpenTerminalRequest, parts: MockSessionParts): StartPreview => startPreviewOf(parts.launched, request.worktree);

	/** What a request would start, as the main process's `preview` answers it. */
	async function preview(request: OpenTerminalRequest): Promise<{ ok: true; start: StartPreview } | OpenRefusal> {
		const looked = await look(request);
		return looked.ok ? { ok: true, start: previewOf(request, looked.parts) } : looked;
	}

	/** Start a session as the main process would. With `chop`, a pretend shell named after the chop, with the chop's text typed in. `gate` is asked right before. */
	async function open(request: OpenTerminalRequest, chop?: ChopInput, editor?: AgentLaunch, gate?: StartGate): Promise<OpenTerminalResult> {
		const looking = look(request, chop, editor);
		const looked = looking instanceof Promise ? await looking : looking;
		if (!looked.ok) return looked.result;
		const refusal = gate?.(previewOf(request, looked.parts)) ?? null;
		if (refusal !== null) return { outcome: "failed", message: refusal };
		const { worktree } = looked;
		const orchestrated = asOrchestrator(request, looked.parts, request.resume !== undefined && looked.parts.launched.start.conversation === request.resume);
		if (!orchestrated.ok) return orchestrated.result;
		const { parts } = orchestrated;
		const taken = [...sessions.values()].filter(acted => acted.session.worktree === worktree.id).map(acted => acted.session.name);
		const opened = sessionOf(`mock-terminal-${++lastId}`, request, worktree, parts, taken, sessionNaming);
		const session = keptIfWanted(opened);
		const acted = withInput(actedOf(session, request, parts, sessionNameBase(sessionNaming(), "Terminal", worktree.branch, false), agentReviews()));
		sessions.set(session.id, acted);
		// A picked chat takes over once it runs (issue 1557).
		if (parts.takes === true) takeMark(session.repository, session.id);
		announce({ id: session.id, session: acted.session });
		greet(acted, request, parts, startNoteOf(parts));
		return { outcome: "opened", session: structuredClone(acted.session) };
	}

	/** Whether a repository has an orchestrator running, other than the session `except`. */
	function orchestratorRuns(repository: string, except?: string): boolean {
		return [...sessions.values()].some(({ session }) => session.id !== except && isRunningOrchestrator(session) && session.repository === repository);
	}

	/** What a request starts as the orchestrator it asks to be, as the main process decides it (`orchestratorOpen`). */
	function asOrchestrator(request: OpenTerminalRequest, parts: MockSessionParts, resumed: boolean): { ok: true; parts: MockSessionParts } | OpenRefusal {
		const { agent } = parts;
		if (request.orchestrator === undefined || agent === null) return { ok: true, parts: resumed && request.briefed === true ? { ...parts, briefed: true } : parts };
		const start = orchestratorOpen(request, { chop: parts.chop, resumed, runs: orchestratorRuns(request.repository), refusal: () => whyNotOrchestrator(parts.launched.start.program, agent.name, agentRules()) });
		return start.ok ? { ok: true, parts: { ...parts, ...start.as } } : start;
	}

	/** Every other chat of the repository leads no more (issue 1557). */
	function takeMark(repository: string, id: string): void {
		for (const other of [...sessions.values()].filter(({ session }) => losesMark(session, repository, id))) {
			if (other.waiting?.orchestrator === true) other.waiting = null;
			record(other, unmarked(other.session));
		}
	}

	/** A running session, as picking it as the orchestrator takes it. */
	function leading(acted: Acted): LeadingChat {
		const { id, repository } = acted.session;
		return {
			session: acted.session,
			program: acted.session.program ?? null,
			name: acted.launchName,
			followUp: (text, settled) => acted.input.followUp(text, true, settled),
			lead() {
				if (sessions.get(id) !== acted || acted.session.state.kind !== "running") return null;
				takeMark(repository, id);
				record(acted, { ...plannedRecord(acted.session, false), briefed: true });
				return structuredClone(acted.session);
			},
		};
	}

	/** Make a running chat the orchestrator, as the main process does (`TerminalSessions.lead`). */
	async function lead(id: string, repository: string, message: string | null): Promise<LeadAnswer> {
		const acted = sessions.get(id);
		return leadChat(acted === undefined ? null : leading(acted), repository, message, agentRules());
	}

	/** A session was sent the orchestrator's starting prompt (`TerminalSession.briefed`). */
	function noteBriefed(acted: Acted): void {
		if (sessions.get(acted.session.id) === acted && acted.session.briefed !== true) record(acted, { ...acted.session, briefed: true });
	}

	/** The text of a paste as the app wrote it: `bracketedPaste` marks it and turns each line break into Enter's byte. */
	const pastedText = (bytes: string) => bytes.startsWith("\x1b[200~") ? bytes.slice("\x1b[200~".length, -"\x1b[201~".length).replace(/\r/g, "\n") : bytes;

	/**
	 * What the pretend program does with what is written into it. Keys run the
	 * pretend shell. A paste is shown in its input and not run, and the Enter
	 * after it sends it: the whole paste is one line to it. A terminal's report
	 * and the key that answers a question are only recorded.
	 */
	function receive(acted: Acted, bytes: string, kind: InputKind): void {
		if (kind === "keys") {
			type(acted, bytes);
			return;
		}
		acted.typed += bytes;
		if (kind === "paste") {
			const text = pastedText(bytes);
			acted.pasted.push(text);
			acted.lastPasted = text;
			acted.line += text;
			print(acted, text.replace(/\n/g, "\r\n"));
		} else if (kind === "enter") {
			acted.prompts.push(acted.lastPasted);
			print(acted, "\r\n");
			acted.line = "";
			print(acted, prompt(acted));
		}
	}

	/** How a session's input reaches it, as the main process's `inputHost` does. */
	function inputHost(acted: Acted): SessionInputHost {
		return {
			// A pretend shell types its chop at once, so none ever waits.
			state: () => ({ session: acted.session, program: acted.session.program ?? null, records: acted.tracker, pasteOn: acted.pasteMode.on(), promptWaits: acted.waiting !== null, chopWaits: false }),
			recipient: () => sessions.get(acted.session.id) === acted && acted.session.state.kind === "running" ? acted.program : null,
			write: (bytes, kind) => receive(acted, bytes, kind),
			// Nothing is put to sleep for being idle here, and no session host holds what is known.
			active: () => {},
			marksChanged: () => {},
			turn(turn) {
				const session = structuredClone(acted.session);
				later(() => options.onTurn?.(session, turn));
			},
			// Each Enter sends the text pasted just before it, also when another paste came meanwhile.
			afterPaste(task) {
				const text = acted.lastPasted;
				setTimeout(() => {
					acted.lastPasted = text;
					task();
				}, PROMPT_ENTER_MILLISECONDS);
			},
			now: () => Date.now(),
		};
	}

	/** The agents running in a worktree, the newest first, as `TerminalSessions.followUpSessions` answers. */
	const followUpSessions = (worktreePath: string): FollowUpSession[] => [...sessions.values()]
		.filter(acted => acted.input.runsItsAgent() && acted.session.path === worktreePath && acted.session.reviewer !== true)
		.reverse()
		.map(acted => ({ id: acted.session.id, agent: acted.session.program ?? null, name: acted.agent, conversation: acted.conversation, ...acted.input.followState(), ...(acted.choice.model === undefined ? {} : { model: acted.choice.model }) }));

	/** How a session's status is read. It answers its own probes, and no hook or kept session tells it anything. */
	function trackerOf(acted: Acted): StatusTracker {
		return createStatusTracker({
			answers: () => acted.session.state.kind === "running",
			answer: () => void acted.answers.push(PROBE_ANSWER),
			changed: () => acted.input.noteTurn(),
		});
	}

	/** A new session with what reads its status and its input. */
	function withInput(fields: Omit<Acted, "input" | "tracker">): Acted {
		const acted = fields as Acted;
		acted.tracker = trackerOf(acted);
		acted.input = createSessionInput(inputHost(acted));
		return acted;
	}

	const followUp = (id: string, text: string, enter: boolean, settled?: (outcome: FollowUpSettled) => void): FollowUpTyped => sessions.get(id)?.input.followUp(text, enter, settled) ?? { outcome: "waits", block: "gone" };

	/** The running session that can take text now, or why it cannot, as the main process's `takingText`. */
	function takingText(id: string): Acted | Exclude<PasteResult, { outcome: "pasted" }> {
		const acted = sessions.get(id);
		if (!acted) return SESSION_GONE;
		return acted.input.taking() ?? acted;
	}

	/** Send a plan to a running session, as the main process does (`TerminalSessions.plan`). */
	async function planWithOrchestrator(request: PlanSessionRequest): Promise<PlanResult> {
		const read = readPlan(request);
		if (!read.ok) return { outcome: "refused", message: read.message };
		const acted = takingText(request.session);
		if ("outcome" in acted) return acted;
		const asking = acted.input.asks();
		const checked = checkPlanSession({ session: acted.session, program: acted.session.program ?? null, name: acted.launchName, otherRuns: orchestratorRuns(request.repository, request.session), asking }, request.repository, agentRules());
		if (!checked.ok) return checked.refusal;
		const briefed = !checked.typed && isBriefed(acted.session);
		const sent = acted.input.deliver(planText(read.plan, briefed), !checked.typed, outcome => {
			if (outcome === "entered") noteBriefed(acted);
		});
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
				if (outcome === "opened") carry.settle(tag);
				else carry.miss(tag);
				// A miss too changes what sleeps.
				options.sleepingLetGo?.();
			},
			giveBack: () => {},
			snooze: (worktree, snoozed) => carry.snooze(worktree, snoozed),
		},
		terminals: { list: () => [...sessions.values()].map(acted => acted.session), close: closeTerminal },
		start: (request, gate, chop) => open(request, chop, undefined, gate),
		preview,
		find: async ({ repository, worktree }) => findWorktree(repository, worktree, "Nothing was started."),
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
		if (parts.launched.start.kind === "editor") {
			print(acted, `A pretend ${parts.launched.start.base} in ${session.path}, started as ${session.command}. Nothing runs in the browser. Try exit.\r\n`);
			return;
		}
		print(acted, `${greetingOf(session, parts.launched, note)}${prompt(acted)}`);
		startChop(acted, parts.chop);
	}

	/** Start the chop a session was opened with. */
	function startChop(acted: Acted, chop: ChopInput | undefined): void {
		// The pretend shell never asks for bracketed paste, so a chop is typed line by line, as into dash or PowerShell.
		// The pretend agent is ready at once, unless held: bracketed paste is on and nothing more is printed. The prompt goes a moment later.
		if (chop?.kind === "prompt" && !holdAgents) later(() => sendWaiting(acted));
		if (chop?.kind === "command") {
			const bytes = chopRunBytes(chop.text, acted.pasteMode.on(), false);
			if (bytes === null) print(acted, `\r\n\x1b[2m${CHOP_NOT_TYPED}\x1b[0m\r\n`);
			else {
				acted.input.type(bytes);
				// The pretend command runs on, as a dev server does, until something is typed after it (`type`) or a test ends it (`endChop`).
				if (chop.chop !== undefined && acted.session.state.kind === "running") record(acted, withChopState(acted.session, "running"));
			}
		}
	}

	/** Send an agent the prompt or review it waits for, as the main process does once it is ready: a review with no Enter. */
	function sendWaiting(acted: Acted): void {
		const waiting = acted.waiting;
		if (waiting === null || acted.session.state.kind !== "running" || !sessions.has(acted.session.id)) return;
		const changed = (delivery: PromptDelivery) => {
			// The outcome of the Enter comes later: a session closed meanwhile stays closed.
			if (sessions.get(acted.session.id) !== acted) return;
			record(acted, { ...(delivery.state === "not-sent" ? withChopState(acted.session, null) : acted.session), prompt: delivery });
			if (waiting.orchestrator === true && delivery.state === "sent") noteBriefed(acted);
		};
		const sent = acted.input.deliverPrompt(waiting.text, waiting.review ? "review" : "prompt", () => { acted.waiting = null; }, changed);
		if (sent.outcome === "pasted") return;
		// The main process looks again until a deadline (its `considerPrompt`); the pretend agent has none, so it says so now.
		acted.waiting = null;
		changed({ state: "not-sent", message: sent.message, ...(waiting.review ? { what: "review" as const } : {}) });
	}

	const openSessions = () => [...sessions.values()].map(acted => structuredClone(acted.session));

	/** The worktrees where a saved agent not started again yet is the orchestrator (issue 1243). */
	const sleepingOrchestratorWorktrees = (): string[] => [...carry.pending()].flatMap(([worktree, entries]) => entries.some(({ session }) => session.kind === "agent" && session.orchestrator) ? [worktree] : []);
	/** What still sleeps, as the main process's session layout answers it (issue 1221). A copy: the window keeps what it reads. */
	const asleep = () => structuredClone(asleepWorktrees(carry.pending(), carry.snoozed()));

	/** The worktrees with a saved agent not started again yet, as the main process answers (issue 920). */
	const sleepingAgents = (): string[] => [...carry.pending()].flatMap(([worktree, entries]) => entries.some(({ session }) => isSavedAgent(session)) ? [worktree] : []).sort();

	/** `openTerminal`. `gate` is asked right before the program starts. */
	function openRequest(request: OpenTerminalRequest, gate?: StartGate): Promise<OpenTerminalResult> {
		// Straight through when nothing is held back or counted, so a session starts as soon as it would without saved sessions.
		if (!options.terminalMilliseconds && !isRestoreTag(request.restore)) return open(request, undefined, undefined, gate);
		return (async () => {
			opening += 1;
			mostOpening = Math.max(mostOpening, opening);
			try {
				if (options.terminalMilliseconds) await new Promise(resolve => setTimeout(resolve, options.terminalMilliseconds));
				return await wakes.open(request, gate);
			} finally {
				opening -= 1;
			}
		})();
	}

	return {
		openSessions,
		sleepingAgents,
		sleepingOrchestratorWorktrees,
		lead,
		openPicked: (request, chop) => wakes.open(request, undefined, chop),
		unleadSleeping(worktree) {
			carry.unmark(worktree);
			options.sleepingLetGo?.();
		},
		followUpSessions,
		followUp,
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
		listSleepingWorktrees: async () => sleepingWorktrees(asleep()),
		readSleepingSaved: async () => asleep(),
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
		openTerminal: request => openRequest(request),
		openGatedTerminal: openRequest,
		openChopTerminal: (request, chop) => open(request, chop),
		openEditorTerminal: (request, editor) => open(request, undefined, editor),
		sendPrompt(id, repository, worktreePath, text, chop) {
			const acted = sessions.get(id);
			const sent = acted?.input.sendPrompt(repository, worktreePath, text) ?? SESSION_GONE;
			if (acted && sent.outcome === "pasted" && chop !== undefined) record(acted, withRecordChange(null, { ...acted.session, chop: { ...chop, state: "sent" } }, Date.now()));
			return sent;
		},
		chopsSaved(before, after) {
			for (const acted of sessions.values()) {
				const chop = chopAfterSave(acted.session, before, after);
				if (chop !== undefined) record(acted, { ...acted.session, chop });
			}
		},
		endChop(id) {
			const acted = sessions.get(id);
			if (acted) endCommandChop(acted);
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
			return acted ? { ...acted.scrollback.snapshot(), ...acted.size } : null;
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
			sessions.get(id)?.input.write(data);
		},
		async answerTerminal(request) {
			const acted = sessions.get(request.id);
			if (!acted) return { outcome: "gone", message: ANSWER_GONE };
			const result = acted.input.answer(request, acted.scrollback.snapshot().seq);
			// The pretend agent goes on, as a real one does.
			if (result.outcome === "sent" && request.step !== true) print(acted, `\x1b[2J\x1b[H${osc7501(`state=working:msg=${base64("Going on")}`)}Answered with ${request.key}.\r\n`);
			return result;
		},
		planWithOrchestrator,
		async pasteTerminal(id, text) {
			return sessions.get(id)?.input.paste(text) ?? SESSION_GONE;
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
		locateAgents: async () => {
			const { which } = mockLaunchComputer(missing);
			return agents().map(agent => ({ name: agent.name, command: agent.command, lookup: locateAgentOn(which, false, agent, MOCK_PATH) }));
		},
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
