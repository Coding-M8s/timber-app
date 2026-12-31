/**
 * Terminal sessions: the data both sides agree on, and the pure rules about
 * them. The main process owns every session as a pseudo terminal; the
 * interface only draws what it prints and passes on what is typed.
 */

import type { OrchestratorPlan } from "./orchestrator";
import { createModeTracker } from "./terminal-modes";
import { sequenceEnd, unfinishedSequence } from "./terminal-sequences";
import type { AgentId } from "./agent-registry";
import type { ResumableAgent } from "./agent-resume";
import type { RestoreTag } from "./saved-sessions";
import type { ChildStatus, ProgramStatus } from "./program-status";
import { isSafeText } from "./safe-text";

/** Whether an agent runs in the session: it was started as one and did not end, or the person typed one in its shell. */
export function agentRuns(session: Pick<TerminalSession, "kind" | "endedAgent" | "typed">): boolean {
	return (session.kind === "agent" && session.endedAgent === undefined) || session.typed !== undefined;
}

/** Which agent of the registry runs in the session, or undefined for none or one it does not know. */
export function runningAgent(session: Pick<TerminalSession, "kind" | "endedAgent" | "typed" | "program">): AgentId | undefined {
	return agentRuns(session) ? session.typed?.program ?? session.program : undefined;
}

/** Whether a session's process still runs, or how it ended. */
export type TerminalState =
	| { kind: "running" }
	/** `exitCode` is null when a signal stopped the process, and then `signal` names it. */
	| { kind: "exited"; exitCode: number | null; signal: string | null };

/**
 * What a session runs: the person's shell, a coding agent from Settings or
 * from a workflow, which starts the agent's command instead of the shell, a
 * Timber command such as `timber open --setup`, the person's terminal
 * editor, which "Open in editor" starts, a multiplexer from Settings, or an
 * agent's own login, which Sign in starts (issue 348).
 */
export const SESSION_KINDS = ["terminal", "agent", "timber", "editor", "multiplexer", "sign-in"] as const;
export type SessionKind = typeof SESSION_KINDS[number];

/** One session in a pseudo terminal, in one worktree. A worktree can have several. */
export interface TerminalSession {
	/** Made by the main process. Never reused while the app runs. */
	id: string;
	kind: SessionKind;
	/**
	 * What its chip says, such as "Terminal 2", or "feature-login 2" when
	 * Settings names new sessions after the branch. Set once when the session
	 * opens. The person can rename it.
	 */
	name: string;
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The worktree's identity (`Worktree.id`), which the selection holds too. */
	worktree: string;
	/** The worktree's registered path, where the shell started. */
	path: string;
	/** The executable that runs, as a full path: the shell, or the agent's executable as found on the PATH, which for a command that starts with `env` is the agent `env` runs (issue 659), or that word as typed when it is not found. */
	shell: string;
	/**
	 * For an agent session, the agent of the registry it runs: the one picked
	 * for its row in Settings, else the one its executable is, as the main
	 * process knew it from the file it found (see `agentByExecutable`), which
	 * tells a name other programs install too, such as `agent`. Left out for
	 * any other program and for a shell.
	 */
	program?: ResumableAgent;
	/** What was started, as one line for showing, such as `/usr/bin/zsh` or `/usr/local/bin/codex --full-auto`. */
	command: string;
	/**
	 * The saved session this one opened again (`OpenTerminalRequest.restore`),
	 * so the window knows which of its sleeping chips this one is. Left out for
	 * every other session.
	 */
	restored?: RestoreTag;
	/**
	 * Set on the repository's orchestrator (issue 1229), an agent session in
	 * the primary checkout (see ./orchestrator.ts). It stays on the shell an
	 * agent that ended goes on as, and on the saved session, so it comes back
	 * as the orchestrator. Left out for every other session.
	 */
	orchestrator?: true;
	/**
	 * Whether it was sent the orchestrator's starting prompt (issue 1557), which
	 * a chat is sent once. Left out for a chat that was never the orchestrator,
	 * and on one marked before this was kept, which counts as sent it
	 * (`isBriefed` in ./orchestrator.ts).
	 */
	briefed?: boolean;
	/**
	 * Set on the review loop's reviewer (issue 1245), an agent session beside
	 * a worker in its worktree. It is not the worktree's agent: nothing is
	 * typed to it for the worker, and it is not saved. Left out for every other
	 * session.
	 */
	reviewer?: true;
	state: TerminalState;
	/**
	 * What the program in the session last reported about itself through the
	 * Program Status Protocol (OSC 7501), as its root record, or null when it
	 * reported nothing or its record ended (see ./program-status.ts). Any
	 * session can have one, agent or shell.
	 */
	status: ProgramStatus | null;
	/**
	 * The program's child records, such as its subagents' and background
	 * tasks', ordered by path so a record comes right before its descendants
	 * (see `StatusRecords.children`). Empty when there are none. Each message
	 * is already cut to `MESSAGE_SHOWN_LIMIT` characters, so a change with many
	 * children stays near 300 KB at the very most.
	 */
	children: ChildStatus[];
	/**
	 * For an agent started with a prompt chop, or with a review to paste
	 * (`OpenTerminalRequest.review`), how that text stands: waiting for the
	 * agent to be ready, sent, or not sent with the reason. Left out for
	 * every other session.
	 */
	prompt?: PromptDelivery;
	/**
	 * Set when the session runs in the session host and so outlives the app
	 * (issue 171, docs/decision-kept-sessions.md). Left out for a session the
	 * app itself runs.
	 */
	kept?: true;
	/**
	 * Set when an agent's process ended by itself and the session went on as
	 * the person's shell in the same chip. It says which agent it was and how
	 * it ended. It is kept for offering Resume (#284), and it stays when the
	 * shell later exits. Left out for every other session.
	 */
	endedAgent?: EndedAgent;
	/**
	 * Set when a worktree's setup (`timber open --setup`) ended by itself and
	 * the session went on as the person's shell in the same chip (issue 885).
	 * It says how setup ended, so an agent that waits for setup (issue 527)
	 * still hears it, and a failed setup keeps its mark. It stays when the
	 * shell later exits. Left out for every other session.
	 */
	endedSetup?: EndedSetup;
	/**
	 * The agent the person typed into a Terminal chip, as the main process
	 * last read it from the terminal's foreground (Linux only). Set only on a
	 * running `kind: "terminal"` session; left out otherwise.
	 */
	typed?: TypedMark;
	/**
	 * When the session's status last became Working (`alertStatus`), in
	 * milliseconds since the epoch, by the main process's clock, so the window
	 * can order working agents and say how long each has worked, even after it
	 * reloads (issue 561). Left out while the session is not Working. Set by
	 * `withWorkingSince` on every change the main process sends.
	 */
	workingSince?: number;
	/**
	 * The state the person saw this session in, on the desktop or on a phone
	 * (issue 815): Done, Error, or crashed, the states that can be seen. Set
	 * by the main process, and left out once the session leaves that state.
	 * The session host keeps it for a kept session, and drops it too, so it
	 * holds after a restart of the app (issue 1206, `HostSession.seen`).
	 */
	seen?: "done" | "error" | "crashed";
	/**
	 * How long the session was Working before now, in milliseconds, all its
	 * ended spells together, so an arena's attempt can say how long its agent
	 * worked once it is done (issue 920). The spell still going on counts from
	 * `workingSince`. Left out until a spell ends. Kept by `withWorkingSince`.
	 */
	worked?: number;
	/**
	 * The chop that started the session, or whose prompt was last sent to its
	 * agent (issue 1455). It stays once the chop ended. Left out for every
	 * other session, and on the shell an agent that ended goes on as.
	 */
	chop?: SessionChop;
}

/** The chop a session records (see ./session-chop.ts, which says whether it runs and which listed chop it is). */
export interface SessionChop {
	name: string;
	kind: "command" | "prompt";
	/** Tells its text apart from another's (`chopTextMark`): the chop's own, also when it was edited for the one run. */
	mark: string;
	/**
	 * "running" once the shell took the command, or the agent began to work on
	 * the prompt, and "sent" for a prompt before that. Left out once it ended,
	 * and for a command where the app cannot tell whether it still runs.
	 */
	state?: "sent" | "running";
}

/** An agent typed into a Terminal chip: the agent of the registry, and the name it was typed as. */
export interface TypedMark {
	program: AgentId;
	executable: string;
}

/** Whether two typed marks are the same agent typed as the same name; no mark is the same only as no mark. */
export function sameTypedMark(one: TypedMark | null | undefined, other: TypedMark | null | undefined): boolean {
	return one?.program === other?.program && one?.executable === other?.executable;
}

/** An agent that ended by itself, as its session keeps it once the session went on as a shell. */
export interface EndedAgent {
	/** What the session was launched as: the agent's name in Settings, the workflow's name, or the attempt's label. */
	name: string;
	/** The agent's name in Settings, or null for a workflow's own agent or an arena attempt. */
	agent: string | null;
	/** The agent of the registry the executable is by its name, however it was started. */
	program: ResumableAgent | null;
	/** Whether, and how, the agent could go back to its conversation. */
	resumable: ResumableAgent | null;
	/** The agent's own conversation id, when it was known. */
	conversation: string | null;
	/** What ran, as one line for showing. */
	command: string;
	/** Null when a signal stopped it, and then `signal` names it. */
	exitCode: number | null;
	signal: string | null;
}

/** How a worktree's setup ended, and the Timber command it ran, as its session keeps them once the session went on as a shell. */
export type EndedSetup = Pick<EndedAgent, "command" | "exitCode" | "signal">;

/**
 * How a prompt chop's text, or a review, stands in the agent session started
 * for it. `what` is "review" for a review, which is pasted with no Enter, so
 * "sent" means pasted; it is left out for a prompt chop.
 */
export type PromptDelivery = (
	| { state: "pending" }
	| { state: "sent" }
	| { state: "not-sent"; message: string }
) & { what?: "review" };

/** Start another session in a worktree. Named as for "Open in editor". */
export interface OpenTerminalRequest {
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The worktree's registered path, exactly as Timber lists it. */
	worktree: string;
	/** The size of the pane, so the first prompt is drawn for it. */
	cols: number;
	rows: number;
	/**
	 * The name of an agent in the saved Settings to start instead of the
	 * shell. The main process takes its command from the saved setting only,
	 * never from the request. Left out for the shell.
	 */
	agent?: string;
	/** Set by the app alone, on the review loop's reviewer (issue 1245): see `TerminalSession.reviewer`. */
	reviewer?: true;
	/**
	 * The model and effort level chosen for the agent (issue 1226), added to
	 * its command as `applyModelChoice` in ./agent-model.ts does. Only with
	 * `agent` or `workflowAgent`, and each left out for the command's own.
	 * A saved session starts with what still fits its command; any other
	 * request starts nothing when one does not.
	 */
	model?: string;
	effort?: string;
	/**
	 * A command the person typed (issue 950), such as `npm run dev`: text
	 * typed into a new shell of theirs and run with Enter once the shell is
	 * ready, as a command chop is, never an executable the main process
	 * starts itself. So their aliases and functions work, and the session
	 * stays their shell after the command ends. The session is named after
	 * it. One line, no tab, at most `COMMAND_TEXT_LIMIT` characters
	 * (`typedCommandProblem`). Not together with anything else that starts in
	 * place of the shell, `review`, `resume`, `restore`, or `name`.
	 */
	command?: string;
	/**
	 * The name of a multiplexer in the saved Settings to start instead
	 * of the shell, with `{session}` in its command replaced by a name made
	 * from the repository and the worktree (`multiplexerSessionName` in
	 * ./multiplexer.ts). Taken from the saved setting only, as `agent` is.
	 * A saved chip starts again with it, `name`, and `restore` (issue 1115).
	 * Not together with `agent` or `timberWorktreeSetup`.
	 */
	multiplexer?: string;
	/**
	 * Run this worktree's setup scripts with `timber open --setup` instead of
	 * the shell (`worktreeSetupArguments` in ./worktree-commands.ts), with the
	 * workflow the worktree was made with, if any: Timber does not remember it.
	 * The main process runs the Timber it found. Not together with `agent`.
	 */
	timberWorktreeSetup?: { workflow?: string };
	/**
	 * Hand the worktree's paused rebase to Timber's configured `[agent]` with
	 * `timber rebase --resolve` instead of the shell
	 * (`rebaseResolveArguments` in ./timber-rebase.ts): Timber makes a
	 * recovery backup first, then runs the agent in this terminal and asks
	 * before continuing. `note`, when it is not blank, goes to Timber as
	 * `--resolve-note`, one argument no shell reads. The main process runs
	 * the Timber it found, and only while Git says a rebase is paused there.
	 * Not together with anything else that starts in place of the shell, a
	 * chop, a review, `resume`, `name`, or `restore`.
	 */
	timberRebaseResolve?: { note?: string };
	/**
	 * Start the agent of this arena attempt instead of the shell, with the
	 * program, folder, and environment that `timber __app-arena launch` gives
	 * for it (see ../shared/arenas.ts). The main process asks Timber; the
	 * request never names a command. The worktree must be the attempt's own.
	 * Not together with `agent`, `timberWorktreeSetup`, or `workflowAgent`.
	 */
	arenaAttempt?: { arena: string; attempt: string };
	/**
	 * Start the agent of this named workflow instead of the shell. The main
	 * process reads the workflow again from Timber and takes the command from
	 * there only, never from the request. With `agent`, the name of an agent
	 * in the saved Settings, that agent starts unless Timber reports then
	 * that the workflow sets an agent or turns it off, as the person saw in
	 * the dialog. With `override: true`, which needs `agent`, the person
	 * picked that agent in place of the workflow's (issue 769): it starts,
	 * and the workflow's agent is not read at all. `prompt` is the
	 * workflow's prompt as the person saw and edited it in the dialog. With
	 * `override`, it is sent to the picked agent once it is ready, with
	 * Enter, as a prompt chop is. Without one, which needs no `agent`, it
	 * takes the place of the prompt among the workflow's arguments as Timber
	 * reports them then (`withWorkflowPrompt`), empty taking it out; one
	 * that would read as an option, or has no prompt to replace, starts
	 * nothing (issue 1202). It is one argument, never a command. With `shown`, which a phone
	 * (issue 918) and the window's Start workflow dialog (issue 1415) always
	 * send and an override never does, the agent starts
	 * only while the workflow still sets what the person saw before they
	 * pressed Run: its command as `describeCommandLine` writes it, or null
	 * for a workflow that sets none. It is compared, never run. Not together with the
	 * top-level `agent`, `timberWorktreeSetup`, or `arenaAttempt`, a chop,
	 * or a review.
	 */
	workflowAgent?: { workflow: string; agent?: string; override?: true; prompt?: string; shown?: string | null };
	/**
	 * Sign in to the agent of this name in the saved Settings with its own
	 * login (issue 348), instead of the shell, as a session of kind
	 * "sign-in": exactly the executable found for the saved row, which must
	 * be named as the agent's own, then the registry's login arguments
	 * (`AgentDefinition.signIn.login`), with the row's config folder. Nothing
	 * else of the row, and nothing of the request, is run. `shown` is the
	 * command the person saw (`loginCommandLine`): nothing starts when the
	 * row's login differs from it now. It is compared, never run. When the
	 * login ends, the session stays ended; it is not saved at quit. Not
	 * together with anything else that starts in place of the shell, a chop,
	 * a review, `resume`, `restore`, or `name`.
	 */
	signIn?: { agent: string; shown: string };
	/**
	 * For an agent from Settings: the conversation to go back to, as saved
	 * when the app last quit. Only a UUID is read. The main process resumes
	 * it when the agent is one it can resume and the conversation is still
	 * there, and otherwise starts the agent fresh and says so in the
	 * terminal. Not for a shell, a Timber command, an arena attempt, or a
	 * workflow's own agent.
	 */
	resume?: string;
	/**
	 * The name the person gave this session before the app quit, in place of
	 * the default. Cleaned as a rename is. Not for a Timber command.
	 */
	name?: string;
	/**
	 * The saved session this opens again, so the save at quit knows it came
	 * back and keeps the saved ones that did not (see ./saved-sessions.ts).
	 * Read only as a worktree id and an index. Not for a Timber command or an
	 * arena attempt.
	 */
	restore?: RestoreTag;
	/**
	 * A review to paste into the new agent's input once it is ready, as a
	 * prompt chop waits for it (`isReadyForPrompt` in ./agent-prompt.ts): one
	 * bracketed paste, with no Enter, so nothing is sent until the person
	 * presses Enter there. Only with `agent`, an agent from Settings; not
	 * with `timberWorktreeSetup`, `arenaAttempt`, `workflowAgent`, `resume`,
	 * or `restore`. A text `pasteProblem` refuses, or longer than
	 * `PASTE_TEXT_LIMIT`, starts nothing. The session's `prompt` says how it
	 * stands, with `what: "review"`.
	 */
	review?: string;
	/**
	 * Start the agent as the repository's orchestrator (issue 1229): only with
	 * `agent`, in the primary checkout. A new one gets the starting prompt
	 * (`orchestratorPrompt` in ./orchestrator.ts) once it is ready, with
	 * Enter, and with `plan`, the plan after it. A saved one (`restore`) comes
	 * back marked, and is sent them only with a `plan`. The request never
	 * holds the prompt. Refused for an agent its provider's rules bar, and, for
	 * a new one, while the repository's orchestrator runs.
	 */
	orchestrator?: { plan?: OrchestratorPlan; shown?: ShownOrchestrator };
	/** The saved session (`restore`) was sent the orchestrator's starting prompt, which its conversation then holds (issue 1557). */
	briefed?: boolean;
}

/**
 * The agent and command a phone showed before it asked to start the
 * orchestrator (issue 1243). The desktop starts nothing when it would now
 * start another; only a phone sends it.
 */
export interface ShownOrchestrator {
	agent: string;
	command: string;
}

export type OpenTerminalResult =
	| { outcome: "opened"; session: TerminalSession }
	/** The repository or worktree is not one Timber lists right now, or its folder is missing. */
	| { outcome: "not-listed"; message: string }
	/** Terminals cannot run on this operating system yet. */
	| { outcome: "unsupported"; message: string }
	/**
	 * The saved Settings have no agent or multiplexer with the requested name, Timber is not
	 * ready for setup, or the requested workflow is gone or sets no agent now.
	 * Nothing started, not even a shell.
	 */
	| { outcome: "not-configured"; message: string }
	/** The agent's executable is not on the PATH, or not at the full path given. `command` is what would have run. */
	| { outcome: "not-found"; command: string; executable: string; message: string }
	/** `command` is what was to run, when it was known. */
	| { outcome: "failed"; message: string; command?: string };

/**
 * Part of what a session printed. `seq` counts the parts of one session from
 * 1, so a reader that also asked for a snapshot can tell which parts the
 * snapshot already holds.
 */
export interface TerminalOutput {
	id: string;
	seq: number;
	data: string;
	/**
	 * The window fell behind, so parts were kept and not sent. This part is
	 * what is kept, up to `seq`, to draw on a fresh screen.
	 */
	reset?: boolean;
}

/** The end of what a session printed, as far as it is kept, up to and including part `seq`. */
export interface TerminalSnapshot {
	data: string;
	seq: number;
}

/**
 * What reading a session answers: the end of what it printed, and the size
 * its pseudo terminal has now, so a read-only view such as an arena
 * dashboard's tile (issue 782) draws it at the size it was printed for.
 */
export interface TerminalReading extends TerminalSnapshot {
	cols: number;
	rows: number;
}

/** A session that started, changed state, or is gone (`session` null). */
export interface TerminalChange {
	id: string;
	session: TerminalSession | null;
}

/** How much of what a session printed is kept for drawing it again, in UTF-16 code units. */
export const SCROLLBACK_LIMIT = 512 * 1024;

/** The largest size a pane may ask for. Anything bigger is a mistake, not a screen. */
export const MAX_COLUMNS = 1000;
export const MAX_ROWS = 500;

export const TERMINAL_UNSUPPORTED_REASON =
	"Terminals need a pseudo terminal, which the Bun this app runs on does not offer here.";

/** The longest name a session can have, in characters. */
export const SESSION_NAME_LIMIT = 40;

const KIND_NAMES: Record<SessionKind, string> = { terminal: "Terminal", agent: "Agent", timber: "Timber", editor: "Editor", multiplexer: "Multiplexer", "sign-in": "Sign in" };

/** The name of a session that runs a worktree's setup scripts. */
export const WORKTREE_SETUP_SESSION_NAME = "Setup";

/** The name of the session that runs `timber rebase --resolve`. */
export const REBASE_RESOLVE_SESSION_NAME = "Resolve";

/** Whether a session runs `timber rebase --resolve`, which starts an agent, as its name says until the person renames it. */
export const isResolveSession = (session: Pick<TerminalSession, "kind" | "name">): boolean =>
	session.kind === "timber" && session.name.startsWith(REBASE_RESOLVE_SESSION_NAME);

/** What a kind of session is called, such as "Terminal". */
export function sessionKindName(kind: SessionKind): string {
	return KIND_NAMES[kind];
}

/**
 * The name for a new session: `base`, such as "Terminal" or an agent's name,
 * then "Terminal 2", "Terminal 3", and so on, the first that no other session
 * in the worktree has. `taken` are the names of the worktree's sessions. A
 * numbered name is cut to fit `SESSION_NAME_LIMIT` before its number.
 */
export function defaultSessionName(base: string, taken: readonly string[]): string {
	const names = new Set(taken);
	// The base is cut so that the name with its number still fits `SESSION_NAME_LIMIT`.
	const numbered = (number: number) => {
		const suffix = ` ${number}`;
		return `${Array.from(base).slice(0, SESSION_NAME_LIMIT - suffix.length).join("").trimEnd()}${suffix}`;
	};
	if (!names.has(base)) return base;
	let number = 2;
	while (names.has(numbered(number))) number += 1;
	return numbered(number);
}

/**
 * How a new terminal or agent session is named: "plain" after the shell or
 * the agent ("Terminal", "Codex"), "branch" after the worktree's branch,
 * "issue" after the issue key in the branch, such as GH-122, or the branch
 * when it has none. Plain by default. A setup session is always "Setup".
 */
export const SESSION_NAMINGS = ["plain", "branch", "issue"] as const;
export type SessionNaming = typeof SESSION_NAMINGS[number];

/** The naming, or undefined when what came from outside is not one. */
export function readSessionNaming(value: unknown): SessionNaming | undefined {
	return (SESSION_NAMINGS as readonly unknown[]).includes(value) ? value as SessionNaming : undefined;
}

/**
 * The issue key in a branch, or null when there is none. Looked for in this
 * order, the first that matches:
 *
 * 1. A key that starts the branch or one of its parts after a slash, in any
 *    case, uppercased: `gh-122-option-to-name-tab` gives GH-122, and
 *    `feature/PROJ-42-login` gives PROJ-42.
 * 2. A key written in capitals anywhere after a hyphen or an underscore:
 *    `feature/login-PROJ-42` gives PROJ-42. Only capitals, so a branch such
 *    as `fix-login-2` gives no key.
 * 3. A number that starts the branch or one of its parts, as `#` and the
 *    number: `122-fix-login` and `fix/122-login` give #122.
 *
 * A key is letters and digits that start with a letter, a hyphen, and a
 * number. A key or a number is never followed by a dot, so a version such
 * as `react-18.2.0` is not one.
 */
export function issueKeyOf(branch: string): string | null {
	const start = /(?:^|\/)([A-Za-z][A-Za-z0-9]*-\d+)(?=$|[-_/])/.exec(branch);
	if (start) return start[1]!.toUpperCase();
	const capitals = /[-_]([A-Z][A-Z0-9]*-\d+)(?=$|[-_/])/.exec(branch);
	if (capitals) return capitals[1]!;
	const number = /(?:^|\/)(\d+)(?=$|[-_/])/.exec(branch);
	return number ? `#${number[1]}` : null;
}

/** An agent's name needs room for this many characters of the branch, or it is used alone. */
const LEAST_LABEL = 4;

/**
 * What a new session is called before it is numbered: `kindBase`, such as
 * "Terminal" or the agent's name, under the "plain" naming, without a
 * branch, or when the branch leaves nothing to show. Otherwise the branch
 * or its issue key, after the agent's name and a colon for an agent, such
 * as "Codex: feature-login". It is cut to `SESSION_NAME_LIMIT` from the
 * end, so the branch is cut before the agent's name, and an agent's name
 * that leaves too little room is used alone. The result is a name
 * `cleanSessionName` keeps as it is. `defaultSessionName` numbers it.
 */
export function sessionNameBase(naming: SessionNaming, kindBase: string, branch: string | null, agent: boolean): string {
	if (naming === "plain" || branch === null) return kindBase;
	const raw = naming === "issue" ? issueKeyOf(branch) ?? branch : branch;
	const label = raw.replace(/\p{Cf}+/gu, "").replace(/[\s\u0000-\u001f\u007f-\u009f]+/gu, " ").trim();
	if (label === "") return kindBase;
	const prefix = agent ? `${kindBase}: ` : "";
	if (Array.from(prefix).length + LEAST_LABEL > SESSION_NAME_LIMIT) return kindBase;
	return Array.from(`${prefix}${label}`).slice(0, SESSION_NAME_LIMIT).join("").trimEnd();
}

/**
 * A name the person typed, made fit for a chip: invisible format characters
 * such as zero-width spaces are dropped, control characters and runs of
 * white space become one space, the ends are trimmed, and it is cut to
 * `SESSION_NAME_LIMIT` characters. Null when nothing is left, or when it is
 * not text.
 */
export function cleanSessionName(name: unknown): string | null {
	if (typeof name !== "string") return null;
	const clean = Array.from(name.replace(/\p{Cf}+/gu, "").replace(/[\s\u0000-\u001f\u007f-\u009f]+/gu, " ").trim()).slice(0, SESSION_NAME_LIMIT).join("").trim();
	return clean === "" ? null : clean;
}

/** The size to use for a requested one: whole numbers within limits, and 80 by 24 for anything unreadable. */
export function clampTerminalSize(cols: unknown, rows: unknown): { cols: number; rows: number } {
	const clamp = (value: unknown, fallback: number, max: number) =>
		typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(1, Math.floor(value))) : fallback;
	return { cols: clamp(cols, 80, MAX_COLUMNS), rows: clamp(rows, 24, MAX_ROWS) };
}

/**
 * The shell to start: `SHELL` when it is a full path to an executable,
 * otherwise `/bin/sh`. `isExecutable` checks a path; tests pass their own.
 */
export function pickShell(environment: Record<string, string | undefined>, isExecutable: (path: string) => boolean): string {
	const shell = environment.SHELL?.trim();
	if (shell && shell.startsWith("/") && isExecutable(shell)) return shell;
	return "/bin/sh";
}

/**
 * The shell to start on Windows: PowerShell 7 (`pwsh.exe`) when it is on the
 * PATH, else Windows PowerShell, else `ComSpec` when it is a full path to an
 * executable, else cmd.exe from the system folder. `SHELL` is not read there:
 * Git Bash sets it to a POSIX path such as `/usr/bin/bash`. `which` finds a
 * name on the PATH and `isExecutable` checks a path; tests pass their own.
 */
export function pickWindowsShell(
	environment: Record<string, string | undefined>,
	which: (name: string) => string | null,
	isExecutable: (path: string) => boolean,
): string {
	const found = which("pwsh.exe") ?? which("powershell.exe");
	if (found !== null) return found;
	const comSpec = environment.ComSpec?.trim() ?? environment.COMSPEC?.trim();
	if (comSpec && /^[A-Za-z]:\\/.test(comSpec) && isExecutable(comSpec)) return comSpec;
	const systemRoot = environment.SystemRoot?.trim() || environment.SYSTEMROOT?.trim() || "C:\\Windows";
	return `${systemRoot}\\System32\\cmd.exe`;
}

/**
 * What PowerShell runs after the person's profile, before its first prompt:
 * UTF-8, without a byte order mark, for the console's input and output and
 * for text piped to native programs (issue 1371). Windows starts it with the
 * OEM code page (IBM437 here) and us-ascii, so Git's UTF-8 output is
 * garbled once PowerShell captures or pipes it. `try` keeps a shell where
 * this is not allowed, such as one in ConstrainedLanguage mode, quiet. A
 * fixed text: nothing from a person or a repository goes in it.
 */
export const POWERSHELL_UTF8_SCRIPT = "try{[Console]::InputEncoding=[Console]::OutputEncoding=$OutputEncoding=[Text.UTF8Encoding]::new($false)}catch{}";

/** Whether `shell` is Windows PowerShell or PowerShell 7, by its file name. */
export function isPowerShell(shell: string): boolean {
	return /(?:^|[\\/])(?:pwsh|powershell)\.exe$/i.test(shell);
}

/**
 * The words that start `shell` as a session's shell. On Windows,
 * PowerShell gets `POWERSHELL_UTF8_SCRIPT` with `-NoExit`, so it stays at
 * its prompt; its profile still runs first. Every other shell, and every
 * shell elsewhere, starts as it is.
 */
export function shellArguments(shell: string, windows: boolean): string[] {
	return windows && isPowerShell(shell) ? [shell, "-NoExit", "-Command", POWERSHELL_UTF8_SCRIPT] : [shell];
}

/**
 * The link to hand to the person's browser, written out in full by the URL
 * parser, or null when it is not one to open. Only `http` and `https` links
 * from a terminal are opened. A link with spaces or control characters
 * around or in it is refused rather than cleaned up, because the text came
 * from whatever a program printed.
 */
export function webLink(url: string): string | null {
	if (typeof url !== "string" || /[\u0000-\u0020\u007f]/.test(url)) return null;
	try {
		const parsed = new URL(url);
		return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.href : null;
	} catch {
		return null;
	}
}

export const isWebLink = (url: string): boolean => webLink(url) !== null;

/** Cut a string into parts of at most `limit` code units, never between a surrogate pair. */
export function partsOf(text: string, limit: number): string[] {
	if (text.length <= limit) return [text];
	const parts: string[] = [];
	for (let at = 0; at < text.length;) {
		let end = Math.min(at + limit, text.length);
		const last = text.charCodeAt(end - 1);
		if (end < text.length && last >= 0xd800 && last <= 0xdbff) end -= 1;
		parts.push(text.slice(at, end));
		at = end;
	}
	return parts;
}

/**
 * The longest piece a scrollback keeps its text in, in code units: what one
 * character over the limit can cost at most.
 */
const SCROLLBACK_PIECE = 1024;

/**
 * The end of a session's output, kept within `limit` code units. A part is
 * kept in small pieces, and whole pieces are dropped from the front, so a
 * long part, such as the replay of a kept session, loses only its oldest
 * text (issue 1121). A single part longer than the limit keeps its end.
 * What is kept never starts inside an escape sequence or a character of two
 * code units: the rest of one a cut falls in is dropped too (issue 1122).
 * Every part appended takes the next `seq`, however many pieces it is kept
 * in. A snapshot starts with the sequences that set the terminal modes the
 * dropped text left on, such as bracketed paste, the mouse, or the
 * alternate screen (issue 604), so a terminal that draws it from a fresh
 * screen is in the modes the session's program set.
 */
export interface Scrollback {
	append(data: string): number;
	snapshot(): TerminalSnapshot;
}

/** `from` is the number of the part before the first one, for a scrollback that replaces another, so the numbers go on rising. */
export function createScrollback(limit: number = SCROLLBACK_LIMIT, from = 0): Scrollback {
	const pieces: string[] = [];
	const dropped = createModeTracker();
	let length = 0;
	let seq = from;
	/** The sequence the dropped text ends inside (see `unfinishedSequence`), or "". */
	let open = "";
	const drop = (text: string) => {
		dropped.read(text);
		open = unfinishedSequence(open + text);
	};
	/** Drops the first `count` code units of the oldest piece, or all of it. */
	const dropFront = (count: number) => {
		const piece = pieces[0]!;
		const gone = piece.slice(0, count);
		if (gone.length === piece.length) pieces.shift();
		else pieces[0] = piece.slice(count);
		length -= gone.length;
		drop(gone);
	};
	/** Drops what would print at the front after a cut: the rest of a sequence, also when it is only printed now, and the second half of a character. */
	const dropLeftovers = (cut: boolean) => {
		while (open !== "" && pieces.length > 0) {
			const end = sequenceEnd(open, pieces[0]!);
			dropFront(end < 0 ? pieces[0]!.length : end);
			// An ESC that ends a sequence stays, so the text dropped does not show the end.
			if (end >= 0) open = "";
		}
		if (cut && /^[\udc00-\udfff]/.test(pieces[0] ?? "")) dropFront(1);
	};
	return {
		append(data) {
			seq += 1;
			const kept = data.length > limit ? data.slice(data.length - limit) : data;
			// Dropped text is read in the order printed: for a part longer than the limit, all the older pieces and then its head.
			if (kept !== data) {
				while (pieces.length > 0) dropFront(pieces[0]!.length);
				drop(data.slice(0, data.length - limit));
			}
			pieces.push(...partsOf(kept, SCROLLBACK_PIECE));
			length += kept.length;
			const held = length;
			while (length > limit) dropFront(pieces[0]!.length);
			dropLeftovers(kept !== data || length < held);
			return seq;
		},
		snapshot: () => ({ data: dropped.restore() + pieces.join(""), seq }),
	};
}

/** The words for how a session ended, such as "Exited with code 0". */
export function describeTerminalExit(state: Extract<TerminalState, { kind: "exited" }>): string {
	if (state.exitCode !== null) return `Exited with code ${state.exitCode}`;
	return state.signal ? `Stopped by ${state.signal}` : "Exited";
}

/** The words for how an ended agent stopped, such as "Exited with code 3" or "Stopped by SIGKILL". */
export function describeAgentExit(ended: Pick<EndedAgent, "exitCode" | "signal">): string {
	return describeTerminalExit({ kind: "exited", exitCode: ended.exitCode, signal: ended.signal });
}

/**
 * What is written into a session's output when its agent ended and the
 * session went on as a shell: first a reset of the terminal modes the agent
 * may have left on (screen, mouse, focus, paste, cursor, keyboard), which
 * keeps what was printed, then one dim line that says what happened. The
 * screen goes back with 1047, not 1049: 1049 also moves the cursor to where
 * it was saved, the top left for an agent that never left the main screen,
 * so the note and the prompt would print over the agent's output.
 */
export function agentEndedNote(name: string, ended: Pick<EndedAgent, "exitCode" | "signal">, path: string): string {
	const how = ended.exitCode !== null ? `exited with code ${ended.exitCode}` : `was stopped by ${ended.signal ?? "a signal"}`;
	return `\x1b[?1047l${MODES_RESET}\r\n\x1b[2m${name} ${how}. This is now a shell in ${path}.\x1b[0m\r\n`;
}

/** Turns off the input and cursor modes a program may have left on (mouse, focus, paste, cursor, keyboard), keeping what it printed. The screen is not changed here: see `agentEndedNote`. */
const MODES_RESET = "\x1b[?1000l\x1b[?1002l\x1b[?1003l\x1b[?1006l\x1b[?1004l\x1b[?2004l\x1b[?25h\x1b[<u\x1b[0m";

/**
 * What is written into a Timber command's session when it ended and stays
 * ended (issue 1004): a reset of the input and cursor modes an agent Timber
 * ran may have left on, then one dim line with how Timber ended. Unlike
 * `agentEndedNote` it does not leave the alternate screen: an agent that
 * died with it on had Timber print its message there, and leaving it would
 * hide that message. Timber's own message is above the line.
 */
export function timberEndedNote(state: Pick<Extract<TerminalState, { kind: "exited" }>, "exitCode" | "signal">): string {
	const how = state.exitCode !== null ? `exited with code ${state.exitCode}` : `was stopped by ${state.signal ?? "a signal"}`;
	const above = state.exitCode !== null && state.exitCode !== 0 ? " Its message is above." : "";
	return `${MODES_RESET}\r\n\x1b[2mTimber ${how}.${above}\x1b[0m\r\n`;
}

/** Whether sessions can be kept running when the app quits (see `Engine.keptSessionsPlan`). */
export interface KeptSessionsPlan {
	available: boolean;
	/** Why not, when it is not available. */
	reason: string | null;
	/** How many sessions the session host of this version holds. */
	kept: number;
	/** How many sessions a session host of another version holds. */
	foreign: number;
}

export type StopKeptResult = { outcome: "stopped"; count: number } | { outcome: "failed"; message: string };

/** What a quit question is about: the sessions that would end, and the kept ones that would keep running. */
export interface QuitRequest {
	live: number;
	kept: number;
	/** How many of `live` are multiplexers, whose own sessions run on (issue 1115). Left out for none. */
	multiplexers?: number;
	/** How many of `live` do not open again: Timber commands, editors, and sign-ins. Left out for none. */
	notSaved?: number;
}

/** The kinds of session that are not saved, so they do not open again after a quit. */
const NOT_SAVED_KINDS: readonly SessionKind[] = ["timber", "editor", "sign-in"];

/** Which of the running sessions the app itself runs do not simply end and open again, for the quit question. */
export function quitGroupsOf(sessions: readonly Pick<TerminalSession, "kind" | "state" | "kept">[]): Pick<QuitRequest, "multiplexers" | "notSaved"> {
	const live = sessions.filter(session => session.state.kind === "running" && session.kept !== true);
	const multiplexers = live.filter(session => session.kind === "multiplexer").length;
	const notSaved = live.filter(session => NOT_SAVED_KINDS.includes(session.kind)).length;
	return { ...(multiplexers === 0 ? {} : { multiplexers }), ...(notSaved === 0 ? {} : { notSaved }) };
}

/** What happens to the kept sessions when Timber quits: they run on in the background. Empty when there are none. */
export function describeKeptRunning(kept: number): string {
	if (kept <= 0) return "";
	return kept === 1
		? "1 other session keeps running in the background. Stop all and quit ends it too."
		: `${kept} other sessions keep running in the background. Stop all and quit ends them too.`;
}

/** What quitting ends: a session and what runs in it, but of a multiplexer only its tab. */
function describeQuitEnds(live: number, multiplexers: number): string {
	if (multiplexers >= live) {
		return live === 1
			? "Quitting closes its tab, and what runs in the multiplexer keeps running."
			: "Quitting closes their tabs, and what runs in the multiplexers keeps running.";
	}
	if (live === 1) return "Quitting stops it and everything running in it.";
	return `Quitting stops them and everything running in them${multiplexers > 0 ? ", but what runs in a multiplexer keeps running" : ""}.`;
}

/** Which of the sessions that end open again. */
function describeQuitReturns(live: number, multiplexers: number, notSaved: number): string {
	if (notSaved >= live) {
		return live === 1
			? "It does not open again: it runs a Timber command, an editor, or a sign-in."
			: "They do not open again: they run Timber commands, editors, or sign-ins.";
	}
	if (multiplexers >= live) return live === 1 ? "Its tab opens again when Timber does and attaches to it." : "Their tabs open again when Timber does and attach to them.";
	if (live === 1) return "It opens again when Timber does, and an agent goes back to its conversation.";
	const except = notSaved === 0 ? "" : `, except ${notSaved} that ${notSaved === 1 ? "runs" : "run"} a Timber command, an editor, or a sign-in`;
	// With only multiplexers beside those, no agent runs.
	const agents = multiplexers + notSaved >= live ? "" : ", and agents go back to their conversations";
	return `They open again when Timber does${agents}${except}.`;
}

/**
 * The question before quitting while sessions run. `kept` sessions run on in
 * the background unless the person stops all. `groups` says which of the
 * `live` ones are multiplexers, or do not open again (`quitGroupsOf`).
 */
export function describeQuitRequest(live: number, kept = 0, groups: Pick<QuitRequest, "multiplexers" | "notSaved"> = {}): { title: string; text: string } {
	const { multiplexers = 0, notSaved = 0 } = groups;
	const running = live === 1 ? "A session is still running." : `${live} sessions are still running.`;
	const text = `${running} ${describeQuitEnds(live, multiplexers)} ${describeQuitReturns(live, multiplexers, notSaved)}`;
	return { title: "Quit Timber?", text: kept > 0 ? `${text} ${describeKeptRunning(kept)}` : text };
}

/** The longest text a paste into a session may be, in characters. */
export const PASTE_TEXT_LIMIT = 100_000;

/** The longest command a person may type to start a session with (`OpenTerminalRequest.command`). */
export const COMMAND_TEXT_LIMIT = 1000;

/**
 * Why a typed command (`OpenTerminalRequest.command`) cannot be typed into a
 * shell, or null when it can: it is text that is not blank, of one line with
 * no tab (a shell that has not turned bracketed paste on would take a tab
 * for completion), and no control or invisible character.
 */
export function typedCommandProblem(text: unknown): string | null {
	if (typeof text !== "string" || text.trim() === "") return "Type a command to run.";
	if (text.length > COMMAND_TEXT_LIMIT) return `The command is longer than ${COMMAND_TEXT_LIMIT} characters.`;
	if (/[\r\n\t]/.test(text)) return "The command must be one line, with no tab.";
	if (!isSafeText(text)) return "The command has a control or invisible character.";
	return null;
}

/**
 * What is wrong with text to paste into a session, or null when it can go.
 * It must not be blank, and may hold line breaks and tabs but no other
 * control or invisible character (`isSafeText`), so it cannot end the paste
 * early or hide what it says.
 */
export function pasteProblem(text: unknown): string | null {
	if (typeof text !== "string" || text.trim() === "") return "There is nothing to paste.";
	if (text.length > PASTE_TEXT_LIMIT) return `The text is longer than ${PASTE_TEXT_LIMIT} characters.`;
	if (text.includes("\r")) return "The text has a carriage return. Line breaks must be \\n.";
	if (!isSafeText(text)) return "The text has a control or invisible character. Only line breaks and tabs are allowed.";
	return null;
}

/**
 * The bytes a terminal sends for a paste while the program asked for
 * bracketed paste (mode 2004): the text between `ESC [200~` and `ESC [201~`,
 * each line break as the carriage return a terminal sends for Enter, as
 * xterm.js does. The program takes the line breaks as part of the text, not
 * as Enter. Only for text `pasteProblem` accepts.
 */
export function bracketedPaste(text: string): string {
	return `\x1b[200~${text.replace(/\n/g, "\r")}\x1b[201~`;
}

/**
 * The bytes to write for a paste with no Enter: one bracketed paste while the
 * program asked for it, the text as it is when it is one line, or null when
 * it has a line break and the program did not ask, since the break would act
 * as Enter. Only for text `pasteProblem` accepts.
 */
export function pasteBytes(text: string, bracketed: boolean): string | null {
	if (bracketed) return bracketedPaste(text);
	return text.includes("\n") ? null : text;
}

/**
 * The bytes that send a prompt to an agent: the paste as `pasteBytes` builds
 * it, so line breaks stay part of the text while the agent asked for
 * bracketed paste, then Enter, written apart so the agent reads the paste
 * whole before it is submitted. Null when the paste cannot go. Only for text
 * `pasteProblem` accepts.
 */
export function promptBytes(text: string, bracketed: boolean): { paste: string; enter: string } | null {
	const paste = pasteBytes(text, bracketed);
	return paste === null ? null : { paste, enter: "\r" };
}

/**
 * Escape, b, and Ctrl+L, which make bash drop a paste's highlight, clear the
 * screen, and draw its whole command line again. Escape and b move the
 * cursor back a word, in emacs and in vi mode alike, and Ctrl+L is then
 * `clear-screen` in both. Ctrl+L alone will not do: vi mode types it into the
 * command, and bash before 5.3 draws the line while it is still highlighted.
 */
const BASH_REDRAW = "\x1bb\x0c";

/**
 * The bytes that type a command chop's text into a shell and run it: one
 * bracketed paste and Enter while the shell asked for bracketed paste, so
 * the whole text is one command line. Bash highlights a paste, and its
 * redraw on Enter can leave parts of a wrapped line highlighted, so with
 * `bash` it draws the line again first (issue 1470). Otherwise each line as typed, each
 * line break as Enter, as a script would run them, and Enter at the end.
 * Null when the shell did not ask and the text has a tab, which a shell
 * would take as completion. Only for text `pasteProblem` accepts.
 */
export function chopRunBytes(text: string, bracketed: boolean, bash: boolean): string | null {
	if (bracketed) return `${bracketedPaste(text)}${bash ? BASH_REDRAW : ""}\r`;
	if (text.includes("\t")) return null;
	return `${text.replace(/\n/g, "\r")}\r`;
}

/** What a chop session says when its text could not be typed, on a line of its own, dimmed. */
export const CHOP_NOT_TYPED =
	"The chop was not typed: the shell has not turned on bracketed paste, and the chop has a tab, which the shell would take as completion. Copy it from Settings, Chops.";

/** How a paste into a session went. */
export type PasteResult =
	| { outcome: "pasted" }
	/** The session is not there, or its program ended. */
	| { outcome: "gone"; message: string }
	/** The session is not an agent's, where only an agent's may take it, such as a review. */
	| { outcome: "not-agent"; message: string }
	/**
	 * The program has not asked for bracketed paste and the text has a line
	 * break, which would act as Enter, or the session is an agent still
	 * waiting for the prompt chop or review it was started with, which may be
	 * on a first-run screen. Nothing was written.
	 */
	| { outcome: "not-ready"; message: string }
	/** The text cannot be pasted (`pasteProblem`). Nothing was written. */
	| { outcome: "refused"; message: string };

export const PASTE_NOT_READY =
	"The program has not turned on bracketed paste, so a line break would act as Enter and send the text early. Wait for its prompt and try again, or copy the text.";

/** The longest unfinished control sequence a paste mode scanner holds back between parts. */
const PENDING_LIMIT = 64;

/**
 * Follows whether a program asked its terminal for bracketed paste, from what
 * it prints: `CSI ? ... h` turns modes on and `CSI ? ... l` off, and mode 2004
 * may share the sequence with others (`ESC [?1049;2004h`). A sequence split
 * between two parts is read whole. A full reset (`ESC c`) turns it off.
 */
export interface PasteModeScanner {
	/** Read the next part of what the program printed. Answers each time it turned bracketed paste on (true) or off (false) in it, in order, also when it was so already. */
	scan(text: string): boolean[];
	/** Whether bracketed paste is on now. */
	on(): boolean;
	/** Back to off, for a program that ended. */
	reset(): void;
}

/** `initial` is whether the program already turned bracketed paste on, as the session host knows for a session it kept. */
export function createPasteModeScanner(initial = false): PasteModeScanner {
	let on = initial;
	let pending = "";
	const SEQUENCE = /\x1b(?:\[\?([0-9;]*)([hl])|c)/g;
	return {
		scan(text) {
			const all = pending + text;
			pending = "";
			SEQUENCE.lastIndex = 0;
			const turns: boolean[] = [];
			for (const match of all.matchAll(SEQUENCE)) {
				// A full reset names no mode.
				if (match[2] === undefined) turns.push(false);
				else if (match[1]!.split(";").includes("2004")) turns.push(match[2] === "h");
			}
			on = turns.at(-1) ?? on;
			// An escape near the end may be the start of a sequence that ends in the next part.
			const last = all.lastIndexOf("\x1b");
			if (last >= 0 && all.length - last <= PENDING_LIMIT && /^\x1b(?:\[(?:\?[0-9;]*)?)?$/.test(all.slice(last))) pending = all.slice(last);
			return turns;
		},
		on: () => on,
		reset() {
			on = false;
			pending = "";
		},
	};
}
