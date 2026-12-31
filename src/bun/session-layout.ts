import { randomUUID } from "node:crypto";
import { closeSync, fsyncSync, mkdirSync, openSync, readdirSync, renameSync, rmSync, writeSync } from "node:fs";
import { open, rename } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { type AgentSetting, agentCommand, conversationsOf, expandConfigFolder, rowAgent } from "../shared/agent";
import { AGENTS, type AgentId, type ConversationStore, agentById } from "../shared/agent-registry";
import type { Attention } from "../shared/attention";
import { createPaneReports } from "../shared/pane-reports";
import { type ModelChoice, choiceOf } from "../shared/agent-model";
import { type RestoreTag, type SavedCarry, type SavedSession, type SavedSessions, type SavedTyped, buildSavedSessions, createSavedCarry, isConversationId, isRestoreTag, isSavedAgent, parseSavedSessions, SAVED_SESSIONS_FILE_LIMIT, savedSessionOf, savedSessionsText } from "../shared/saved-sessions";
import { type OwnCommandReading as Reading, SLEEP_REFUSALS, type SleepOutcome, type SleptSession, readsAsTyped, workflowSleepRefusal } from "../shared/sleep";
import type { OpenTerminalResult } from "../shared/terminal";
import { type AsleepWorktree, asleepWorktrees } from "../shared/sleeping-sessions";
import { startsAsTyped } from "../shared/agent-resume";
import type { SavedEntry } from "../shared/session-wakes";
import { type ForegroundProcess, typedAgent } from "../shared/typed-agent";
import { type ConversationProcess, type ConversationSearch, conversationFolder } from "./agent-conversations";
import { type StartWindow, type Started, matchByStart } from "./conversation-matching";
import { type HeldBackOptions, createHeldBack } from "./held-back";
import type { SessionsOwner } from "./sessions-owner";
import { subfolderOf } from "./worktree-subfolder";
import type { RunningSession } from "./terminals";

/**
 * Which sessions run in which worktree, kept from one run of the app to the
 * next (see docs/architecture.md, "After a restart").
 *
 * - The file is read once at launch, and the window takes what it holds
 *   once. It shows each saved session as a sleeping chip, and starts one
 *   through the ordinary `openTerminal` only when it is shown.
 * - It is written at quit, synchronously, from the sessions that run right
 *   then, and while the app runs as they change (`changed`, issue 903), held
 *   back so it is written at most once every few seconds (see ./held-back.ts)
 *   and only when its text changed. So a crash, a kill, or an installer that
 *   replaced the app brings back what ran a few seconds before. The save
 *   while running looks for conversations with a smaller budget; the one at
 *   quit looks with the whole one. A session that was closed is left out, so
 *   it stays closed.
 * - Only one running copy of the app owns the file (see ./sessions-owner.ts):
 *   another copy, such as the dev channel beside the installed app or a new
 *   build an installer started beside the old one, is a guest. A guest opens
 *   none of the saved sessions, writes nothing, and puts no session to sleep.
 *   When the owner ends, the guest takes over: it reads the file the owner
 *   left, carries it, and hands it to its window to show as sleeping chips.
 * - A saved session that was not opened again in this run is kept: a chip
 *   that never showed (it sleeps, and is no miss), one the window had not
 *   reached by quit or by a reload, one in a repository that
 *   was unavailable, or one that failed to start, up to `SAVED_MISS_LIMIT`
 *   launches in a row. It is dropped when its agent left Settings, when the
 *   person closed its sleeping chip (`drop`), or when the window found its
 *   worktree gone (see ../shared/saved-sessions.ts).
 * - Which chip shows comes from the window's `attend` reports: chips are
 *   switched only in the selected worktree, which the report names. A
 *   worktree the window never reported keeps the chip that showed before.
 * - The conversation id of an agent that cannot be given the id of a new
 *   one (Codex, Cursor CLI: its recipe has no `fresh`) is read at quit from
 *   the agent's own files (see ./agent-conversations.ts), in the folder it
 *   started with, only for a session that ran in its worktree with no other
 *   session of the same agent since it started, running with the same
 *   folder, or ended. Several Codex sessions there are told apart by when
 *   each started (issue 952, see ./conversation-matching.ts, and its one
 *   case that cannot be seen). Otherwise nothing tells their
 *   conversations apart, so each keeps the id it was opened with, if any.
 * - The id of an agent that was given one (Claude Code, Grok Build, Qwen Code, Pi) is saved
 *   only when the agent wrote that conversation, so one that never got a
 *   message, or never got that far, starts fresh, without a note that it was
 *   not found. Both are looked for in the folder the session's agent kept
 *   its conversations in when it started (`RunningSession.conversationFolder`).
 *   One that went to another conversation since (Claude Code's `/clear` and
 *   `/resume`, issue 761) is saved in that one, when its own file for its
 *   process names it, it is there, and no other session has it. Otherwise it
 *   keeps the id it was given. The other three keep no such file.
 * - Each save while the app runs keeps what it read of each session
 *   (`lastRead`), so when the session host goes away or one agent is killed
 *   (issue 953), `lost` keeps each agent found whole as asleep from that,
 *   as `sleep` would: its processes cannot be read any more. While an agent's
 *   conversation is not found yet, the sessions are read again every 30
 *   seconds (`readAgain`).
 * - An agent typed into a Terminal chip is read from the terminal's
 *   foreground (see ./foreground.ts and ../shared/typed-agent.ts), and saved
 *   only with its conversation, found exactly where its layout allows (a
 *   running Claude Code's own file for its process), else from the words
 *   of its recipe and a UUID among its arguments, else by the search at
 *   quit when it is the only session of that agent in its worktree and
 *   folder and only one conversation fits, or, for Codex, when its group
 *   there is told apart by when each started. From its row, it must use the
 *   folder the row gives it. By its name, a folder other than the app's,
 *   as a wrapper such as `claude-personal` sets, is saved with it and set
 *   again when it starts. One that runs in a subfolder of the worktree is
 *   saved with it and comes back there (issue 953). Otherwise the chip is
 *   saved as a shell, so it never comes back in the wrong conversation.
 * - A session put to sleep (issue 533) is found the same way, at once, and
 *   kept in the carry like one read at launch, marked asleep, so its chip
 *   comes back asleep after a restart too. One that could not come back
 *   whole is not put to sleep: an agent whose conversation is not known
 *   (one given an id it never wrote is fine: it had none yet), or a
 *   Terminal chip with a program in front that is not a typed agent found
 *   in its conversation. A workflow's own agent (issue 640) is read as its
 *   agent typed into a Terminal chip by its own name, keeps its chip's name,
 *   and when it cannot come back whole stays running with a reason that
 *   names the workflow. When Timber gave it the id of a new conversation
 *   (issue 1043), that id is read from its arguments, never searched for;
 *   until the agent writes it, it stays running, since its chip would come
 *   back as a shell. It is read the same way at quit, so a running one
 *   found in its conversation comes back after a restart as that typed
 *   agent, under its chip's name; one not found is left out, as before.
 *   Snoozed worktrees are kept with their sessions. A session put to sleep
 *   is left out of a save until it closed, so it is never saved twice.
 * - Each worktree's pane layout (issue 840) is saved with its sessions, as
 *   the window last reported it (`panes`), each tab a running session's id
 *   or a sleeping chip's saved index, written as indexes into the
 *   worktree's saved sessions. A worktree the window has not reported keeps
 *   the layout the file had. A session put to sleep, a sleeping chip closed,
 *   and a worktree forgotten or moved change the layout kept for it at once,
 *   so a save before the window reports again is right too.
 */

/** The key of `endedAgents`: the agent of the registry and the worktree's id. */
export function endedKey(program: AgentId, worktree: string): string {
	return JSON.stringify([program, worktree]);
}

/** Where the file is: beside the settings file. */
export function sessionsFilePath(settingsFile: string): string {
	return join(dirname(settingsFile), "sessions.json");
}

/** The time the conversation checks at quit may take in all, in milliseconds. */
const CONVERSATION_SEARCH_MILLISECONDS = 300;
/** The time they may take in a save while the app runs: a search cut short keeps the id the session had, and the quit looks again. */
const RUNNING_SEARCH_MILLISECONDS = 50;
/** How long after a save that found an agent with no conversation yet the sessions are read again, so a crash finds it (issue 953). */
const READ_AGAIN_MILLISECONDS = 30_000;
/** How many times in a row the same sessions are read again: ten minutes. */
const READ_AGAIN_LIMIT = 20;
/** A file larger than this is not one the app wrote (see `savedSessionsText`). */
export const SESSIONS_FILE_LIMIT = SAVED_SESSIONS_FILE_LIMIT;
/** How long after a typed agent's process started its conversation may begin, for the search at quit to take it; also the window of each session of a group told apart by start (issue 952). */
const TYPED_START_MILLISECONDS = 30_000;
/** An agent can write its conversation a moment before the app learns the session started. */
const START_SLACK_MILLISECONDS = 2000;

export interface SessionLayoutDependencies {
	file: string;
	running: () => RunningSession[];
	/** When the last session of each agent of the registry, however it was started, ended or closed in each worktree in this run (`endedKey`). */
	endedAgents?: () => ReadonlyMap<string, number>;
	/** The search at quit for an agent whose id is not known when it starts, in its folder (see ./agent-conversations.ts). Null when none was found. */
	find: (store: ConversationStore, options: ConversationSearch & { budget: number }) => string | null;
	/** Whether the agent wrote the conversation with this id in this folder. */
	exists?: (store: ConversationStore, id: string, folder: string) => boolean;
	warn?: (message: string) => void;
	now?: () => number;
	/**
	 * The programs in front of each terminal's shell, by the shell's process
	 * id, and of each process in `self` alone (see ./foreground.ts), keeping
	 * only `variables` of their environment. None when left out.
	 */
	foreground?: (leaders: readonly number[], self: readonly number[], variables: ReadonlySet<string>) => ReadonlyMap<number, readonly ForegroundProcess[]>;
	/** The agent rows in Settings, as last read. None when left out. */
	agents?: () => readonly AgentSetting[];
	/** The exact lookup of a running agent's conversation, for a layout that has one (see ./agent-conversations.ts). */
	byProcess?: (store: ConversationStore, process: ConversationProcess, folder: string) => string | null;
	/** The search at quit for a typed agent, which may not find the newest of several. Null when left out. */
	findTyped?: (store: ConversationStore, options: ConversationSearch & { budget: number }) => string | null;
	/** Every conversation that fits a search, with its start, for a layout whose sessions of one worktree are told apart by when they started (see ./conversation-matching.ts). Null when none can be listed, or the time ran out. Null when left out. */
	list?: (store: ConversationStore, options: ConversationSearch & { budget: number }) => Started[] | null;
	/** The app's environment and home folder, for where an agent started again keeps its conversations. */
	environment?: Record<string, string | undefined>;
	home?: string;
	/** Which running copy of the app owns the file. Left out, this one always does. */
	owner?: SessionsOwner;
	/** The timing of the save while the app runs (see ./held-back.ts). */
	heldBack?: Omit<HeldBackOptions, "write">;
	/** Heard when this copy took the saved sessions over from the copy that owned them, so `take` has them for the window. */
	handedOver?: () => void;
	/** Told, with the whole set (`SessionLayout.sleepingAgents`), whenever the worktrees where an agent sleeps change (issue 920). */
	sleepingChanged?: (worktrees: string[]) => void;
	/** Told whenever `SessionLayout.sleepingIn` answers something else for some worktree (issue 1164). */
	sleepingSessionsChanged?: () => void;
}

/** The variables a typed agent's environment is read for: where each agent of the registry keeps its conversations. */
export const FOLDER_VARIABLES: ReadonlySet<string> = new Set(["HOME", "XDG_CONFIG_HOME", ...AGENTS.flatMap(agent => agent.resume === null ? [] : [agent.resume.conversations.folderVariable])]);

/** A saved session a session the host kept is: the chip it takes the place of, and what the file knew of it that the host does not. */
export interface AdoptedSession extends ModelChoice {
	restored: RestoreTag;
	/** The agent's name in Settings, for an agent. */
	agent: string | null;
	conversation: string | null;
	/** The name the file holds: the person's, or a workflow's or an arena attempt's chip name. */
	name: string | null;
}

export interface SessionLayout {
	/** Read the file. Never throws. A damaged file is moved to sessions.json.damaged. A newer one is left alone, and nothing is saved in this run. */
	load(): Promise<void>;
	/** What was loaded, the first time it is asked for. Null after that, and when there was nothing. */
	take(): SavedSessions | null;
	/**
	 * The agent typed into the saved Terminal chip at `tag`, to start in its
	 * conversation, once: null the second time, for anything but a saved
	 * terminal with a typed agent, and for a tag that cannot be read. With
	 * `peek` it is only looked at, and can still be started.
	 */
	typedAt(tag: unknown, peek?: boolean): SavedTyped | null;
	/** The start `typedAt` handed an agent out for was called off: the agent sleeps on, to be handed out again. */
	giveBack(tag: RestoreTag): void;
	/** The saved sessions of a worktree not started again yet, in order (issue 1164). Read-only. */
	sleepingIn(worktree: string): SavedEntry[];
	/** Every saved session not started again yet, by worktree (issue 1221): what the window makes its missing chips from, and a phone marks its rows by. Read-only. */
	asleep(): AsleepWorktree[];
	/**
	 * A session the session host kept (issue 171) takes the place of a saved
	 * one, once: the one saved with its id (`SavedSession.kept`), else, for an
	 * agent, the one in the same worktree with the same conversation, as when
	 * a file from before the session started has no id for it. The saved session is then settled, so it is not
	 * started again, and the session carries its tag. Null when none matches.
	 */
	adopted(session: { id: string; worktree: string; kind: "terminal" | "agent"; conversation: string | null }): AdoptedSession | null;
	/** What came of opening a saved session again (`OpenTerminalRequest.restore`); a thrown error is "failed". */
	restored(tag: unknown, outcome: OpenTerminalResult["outcome"]): void;
	/** The window found these saved worktrees gone. */
	forget(worktrees: unknown): void;
	/** The person closed a sleeping chip: this saved session is forgotten, not carried. */
	drop(tag: unknown): void;
	/** The window said which worktree is selected and which chip shows there. */
	attend(attention: Attention): void;
	/** Write the file now, synchronously, from the sessions that run. Does nothing the second time, until `resume`. Never throws. */
	save(): void;
	/** Something the file holds may have changed: write it within a few seconds, held back (issue 903). Nothing after the save at quit, until `resume`. */
	changed(): void;
	/** Whether another running copy of the app owns the saved sessions, so this one is a guest (issue 903). */
	elsewhere(): boolean;
	/** Quitting did not happen after all: the next quit saves again. */
	resume(): void;
	/** Delete the file and its leftovers and save nothing from now on. For uninstalling with settings. */
	discard(): void;
	/** Why each of these sessions could not be put to sleep now, or null for one that could. Read-only. */
	sleepable(ids: readonly string[]): Record<string, string | null>;
	/**
	 * The worktree `from` is now `to` (issue 530): its sleeping and saved
	 * sessions go with it. False, and nothing moves, when `to` already has
	 * some. Read-only for every agent's files.
	 */
	move(from: string, to: string): boolean;
	/**
	 * Keep these sessions as asleep, to come back when their chips start
	 * (issue 533). The caller then closes those that are asleep. With
	 * `snooze`, none is kept unless all can be, and the worktree is snoozed
	 * then. `idle`: the minutes they sat idle, when the timer asks.
	 * `attempts`: an arena attempt's agent, which Timber started, may sleep
	 * too, as its agent typed into a Terminal chip (see `SleepRequest`).
	 */
	sleep(ids: readonly string[], options?: { snooze?: string; idle?: number; attempts?: boolean }): SleepOutcome[];
	/** Snooze a worktree, or wake it. */
	snooze(worktree: string, snoozed: boolean): void;
	/** The window's pane layout of a worktree (issue 840), each tab a `PaneRef`, or null for none. What cannot be trusted is left out. */
	panes(worktree: unknown, panes: unknown): void;
	/**
	 * These sessions' programs died (issue 953): the session host went away,
	 * or one agent was killed. Each agent the last save while it ran found in
	 * its conversation is kept as asleep, as `sleep` keeps it, from what that
	 * save read, since its processes cannot be read any more. `unknown` lists
	 * the agents that cannot come back whole. Nothing is kept by a guest, while
	 * quitting, or with a file of a later version. The caller then forgets
	 * those put to sleep.
	 */
	lost(ids: readonly string[]): { slept: SleptSession[]; unknown: string[] };
	/**
	 * The worktrees (`Worktree.id`, in order) with a saved session not started again yet that is an agent, or a
	 * terminal with an agent typed into it: where the window shows an agent asleep (issue 920). Read-only.
	 */
	sleepingAgents(): string[];
	/** The saved agents of the orchestrators among those sleeping sessions (issue 1230). Read-only. */
	sleepingOrchestrators(): string[];
	/** The worktrees, by `Worktree.id`, where a sleeping session is the orchestrator (issue 1243). Read-only. */
	sleepingOrchestratorWorktrees(): string[];
	/** Take the orchestrator's mark from the sleeping chats of a worktree, by its `Worktree.id` (issue 1557). */
	unleadSleeping(worktree: string): void;
}

function messageOf(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** A running session as `sleep` reads it: as it would be saved, and why it could not sleep, or null. */
interface Inspected {
	id: string;
	refusal: string | null;
	session: RunningSession | null;
}

/** A shell, or a Terminal chip with no typed agent known in its conversation: never put to sleep by the timer. */
function isShell(session: RunningSession | null): boolean {
	return session?.kind === "terminal" && !(session.typed != null && session.conversation !== null);
}

/**
 * The sessions of agents whose conversations are found at quit that are
 * alone in their group, in order.
 */
export function loneSessions(live: RunningSession[]): RunningSession[] {
	return agentGroups(live).flatMap(sessions => sessions.length === 1 ? sessions : []);
}

/** The sessions of agents whose conversations are found at quit, by agent, worktree, and folder, in order. */
function agentGroups(live: RunningSession[]): RunningSession[][] {
	// Every session of an agent found at quit, however it was started, so one started as typed is never taken for another. Sessions with different folders keep their conversations apart.
	const groups = new Map<string, RunningSession[]>();
	for (const session of live) {
		if (session.program === null) continue;
		const recipe = agentById(session.program).resume;
		if (recipe === null || recipe.fresh !== null) continue;
		const key = JSON.stringify([session.program, session.worktree, session.conversationFolder]);
		groups.set(key, [...groups.get(key) ?? [], session]);
	}
	return [...groups.values()];
}

/**
 * From when a lone session's conversation is looked for, or null when it is
 * not: it was not started as its agent's own row, keeps no folder, or another
 * session of its agent ended in its worktree since it started (`ended`, by
 * `endedKey`).
 */
export function searchSince(session: RunningSession, ended: ReadonlyMap<string, number>): number | null {
	if (session.resumable === null || session.resumable !== session.program || session.conversationFolder === null) return null;
	const since = session.startedAt - START_SLACK_MILLISECONDS;
	// Another session of the same agent ran here meanwhile and ended: its conversation could be taken for this one's.
	const rival = ended.get(endedKey(session.program, session.worktree));
	if (rival !== undefined && rival >= since) return null;
	return since;
}

const isFilledText = (value: unknown): value is string => typeof value === "string" && value !== "";

export function createSessionLayout(dependencies: SessionLayoutDependencies): SessionLayout {
	const { file, running, find, endedAgents = () => new Map<string, number>(), exists = () => true, warn = console.warn, now = Date.now } = dependencies;
	const { foreground = () => new Map<number, ForegroundProcess[]>(), agents = () => [], byProcess = () => null, findTyped = () => null, list = () => null, environment = process.env } = dependencies;
	const home = dependencies.home ?? (environment.HOME || homedir());
	/** The typed agents already handed out, by `${index}\0${worktree}`. */
	const typedTaken = new Set<string>();
	let loaded: SavedSessions | null = null;
	let carry: SavedCarry = createSavedCarry(null);
	/** A file of a later version is there: it is left for that version. */
	let newer = false;
	let saved = false;
	let discarded = false;
	/** The session whose chip showed last, by worktree id. */
	const shown: Record<string, string> = {};
	let selected: string | null = null;
	const { owner, handedOver = () => undefined } = dependencies;
	/** Another running copy owns the file: this one restores, writes, and puts to sleep nothing until it takes over. */
	let guest = false;
	/** The owner ended while this guest was quitting: the takeover waits for `resume`. */
	let tookOverQuitting = false;
	/** `load` ran. */
	let started = false;
	/** The text last written, so a save that would write the same is skipped. */
	let written: string | null = null;
	/** Sessions put to sleep that still run until they close: they are in the carry already. */
	const sleeping = new Set<string>();
	const heldBack = createHeldBack({ ...dependencies.heldBack, write: () => saveWhileRunning() });
	/** The pane layout of each worktree, as the window last reported it, or as the file had it (issue 840). */
	const panes = createPaneReports();
	/**
	 * Each running session as the last save while it ran read it, by id, and
	 * why it could not come back whole then, or null (issue 953): what `lost`
	 * keeps when its processes are gone.
	 */
	let lastRead = new Map<string, Inspected & { agent: boolean }>();
	/** Reads again later while an agent runs whose conversation was not found yet, so the snapshot does not stay without it (issue 953). */
	const readAgain = createHeldBack({ ...dependencies.heldBack, interval: READ_AGAIN_MILLISECONDS, settle: READ_AGAIN_MILLISECONDS, write: () => changed() });
	/** The sessions the last save found not whole that may be soon, and how many saves in a row found the same ones. */
	let missingKey = "";
	let readsForSame = 0;

	/** Where an agent keeps its conversations when the app starts it by its name, with the app's environment. */
	function defaultFolder(agent: AgentId): string | null {
		const kept = conversationsOf(agentById(agent));
		return kept === null ? null : conversationFolder(kept, environment, home);
	}

	/** Where a row's agent keeps its conversations when the app starts it from the row. */
	function rowFolder(row: AgentSetting, agent: AgentId): string | null {
		const kept = conversationsOf(agentById(agent));
		if (kept === null) return null;
		return expandConfigFolder(row.configFolder, home) ?? conversationFolder(kept, environment, home);
	}

	/** Where a running program keeps its agent's conversations, from its own environment, or null when that cannot be read. */
	function processFolder(agent: AgentId, program: ForegroundProcess): string | null {
		const kept = conversationsOf(agentById(agent));
		if (kept === null || program.environment === null) return null;
		return conversationFolder(kept, program.environment, program.environment.HOME || home);
	}

	/** A folder with every link followed, or itself when that cannot be read. */
	function realFolder(folder: string): string {
		try {
			return realpathSync(folder);
		} catch {
			return folder;
		}
	}

	/** Whether a program's arguments go back to or pick a conversation (the recipe's words, or one of its `picks`), so the search, which finds only one started since, cannot be trusted. */
	function picksConversation(agent: AgentId, argv: readonly string[]): boolean {
		const recipe = agentById(agent).resume;
		if (recipe === null) return false;
		const args = argv.slice(1);
		// The rule the start follows (a subcommand, a prompt, a pick, a group of short options), and the recipe's own word with no id after it.
		return startsAsTyped(args, recipe) || args.includes(recipe.resume[0]!);
	}

	/** Whether a typed agent's arguments pick its conversation. Timber starts an attempt's agent in a new one, so the task among its arguments does not count. */
	function typedPicks(agent: Typed): boolean {
		return !agent.attempt && picksConversation(agent.program, agent.process.argv);
	}

	/** A conversation id among a program's arguments, after the words of its recipe that pick or give one. */
	function idInArguments(agent: AgentId, argv: readonly string[]): string | null {
		const recipe = agentById(agent).resume;
		if (recipe === null) return null;
		const ids = new Set<string>();
		for (const words of [recipe.resume, ...(recipe.fresh === null ? [] : [recipe.fresh])]) {
			for (let at = 1; at + words.length < argv.length; at += 1) {
				if (words.every((word, offset) => argv[at + offset] === word) && isConversationId(argv[at + words.length])) ids.add(argv[at + words.length]!.toLowerCase());
			}
		}
		return ids.size === 1 ? [...ids][0]! : null;
	}

	const READ_NONE: Reading = { attempts: false, workflows: false };
	/** At quit a workflow's own agent and an arena attempt's are read as typed, so a running one comes back after a restart (issues 640 and 791). */
	const QUIT_READING: Reading = { attempts: true, workflows: true };

	/** At quit an arena attempt's agent read as typed is saved under its chip's name, its label (issue 791); asleep it is saved as any typed agent, so Pick's winner does not keep the label. */
	function underLabels(live: RunningSession[]): RunningSession[] {
		return live.map(session => session.attempt && session.typed !== null && session.name === null ? { ...session, name: session.label } : session);
	}

	/** `attempt`: an arena attempt's agent, which Timber started in a new conversation with arguments of its own. */
	interface Typed { program: AgentId; row: string | null; executable: string; process: ForegroundProcess; folder: string; attempt: boolean; /** Where in the worktree it runs (`SavedTyped.cwd`), "" for the worktree itself. */ cwd: string }

	/**
	 * The agent typed into each terminal, and each agent the app started from
	 * a saved typed one, by session id, when it can come back: it has a way
	 * back to a conversation, and the folder it uses is the one it would use
	 * when started again. With `reading`, also each arena attempt's agent, or
	 * each workflow's own agent (issue 640), read as if typed by its own name.
	 */
	function typedAgents(live: RunningSession[], fronted?: Set<string>, reading: Reading = READ_NONE): Map<string, Typed> {
		const isOwn = (session: RunningSession) => readsAsTyped(session, reading);
		const leaders = live.filter(session => session.kind === "terminal" && session.typed === null).map(session => session.pid);
		const self = live.filter(session => session.typed !== null || isOwn(session)).map(session => session.pid);
		const typed = new Map<string, Typed>();
		if (leaders.length === 0 && self.length === 0) return typed;
		const programs = foreground(leaders, self, FOLDER_VARIABLES);
		// The Terminal chips with a program in front of the shell, for sleeping.
		for (const session of live) if (session.kind === "terminal" && session.typed === null && (programs.get(session.pid)?.length ?? 0) > 0) fronted?.add(session.id);
		const rows = agents();
		for (const session of live) {
			const processes = programs.get(session.pid);
			if (processes === undefined || processes.length === 0) continue;
			const found = typedOf(session, processes, rows, isOwn(session));
			if (found !== null) typed.set(session.id, found);
		}
		return typed;
	}

	/** The agent typed into one session, the saved typed one it runs, or an agent from Timber's own command (`own`), with the folder it uses, when it can come back; else null. */
	function typedOf(session: RunningSession, processes: readonly ForegroundProcess[], rows: readonly AgentSetting[], own: boolean): Typed | null {
		const found = typedFound(session, processes, rows, own);
		if (found === null || agentById(found.program).resume === null) return null;
		// It must run in the chip's worktree or a folder inside it: started again, it starts there (issue 953).
		const cwd = found.process.cwd === null ? null : subfolderOf(session.path, found.process.cwd);
		if (cwd === null) return null;
		const folder = processFolder(found.program, found.process);
		if (folder === null || !startsAgainIn(found, folder, rows)) return null;
		return { ...found, folder, cwd };
	}

	/** The agent a session runs as typed, before it is checked: the saved one, the one typed into a terminal, or an attempt's or a workflow's own, which must be the agent Timber's command named. */
	function typedFound(session: RunningSession, processes: readonly ForegroundProcess[], rows: readonly AgentSetting[], own: boolean): Omit<Typed, "folder" | "cwd"> | null {
		if (session.typed !== null) return { ...session.typed, process: processes[0]!, attempt: false };
		if (session.kind !== "terminal" && !own) return null;
		// An agent from Timber's own command is read as typed by its name, never as a row in Settings: Timber gave its command.
		const typed = typedAgent(processes, own ? [] : rows, { process: processFolder, row: rowFolder });
		// A wrapper names no agent (`program` is null): the one agent in front of it is the workflow's.
		if (typed === null || (own && session.program !== null && typed.program !== session.program)) return null;
		// Only an attempt is known to start in a new conversation by its arguments: a workflow's are its own, and may pick one. One Timber gave an id has it in them, read first (`knownTypedId`).
		return { ...typed, attempt: own && session.attempt };
	}

	/** The folder a typed agent started by its name keeps, when it is not the one the app would give it, as when a wrapper sets it: it starts again with its variable set to it. */
	function ownFolder(agent: Typed): { folder?: string } {
		if (agent.row !== null) return {};
		const fallback = defaultFolder(agent.program);
		return fallback !== null && realFolder(fallback) === realFolder(agent.folder) ? {} : { folder: agent.folder };
	}

	/** Whether a typed agent, started again, would use `folder`: from its row, which must still run it with nothing after its executable, or by its own name. */
	function startsAgainIn(found: Omit<Typed, "folder" | "cwd">, folder: string, rows: readonly AgentSetting[]): boolean {
		if (found.row !== null) {
			const row = rows.find(candidate => candidate.name === found.row);
			const command = row === undefined ? null : agentCommand(row);
			return row !== undefined && command !== null && command.ok && command.arguments.length === 0 && rowAgent(row, command.executable)?.id === found.program && rowFolder(row, found.program) === folder;
		}
		// Started by its name, it must be one of the agent's own names. A folder other than the app's is kept with it (`ownFolder`) and set again when it starts.
		const agent = agentById(found.program);
		return [...agent.executables, ...agent.sharedExecutables].includes(found.executable);
	}

	/** Every session with the conversation it is in, read again from the agent's own files where that is exact. `fronted` gets the Terminal chips with a program in front. */
	function withConversations(all: RunningSession[], fronted?: Set<string>, reading: Reading = READ_NONE, budget = CONVERSATION_SEARCH_MILLISECONDS): RunningSession[] {
		const typed = typedAgents(all, fronted, reading);
		// A typed agent counts as a session of its agent, in its folder, so no other session takes its conversation; it is never searched for as a launched one.
		const live = all.map(session => {
			const found = typed.get(session.id);
			if (found !== undefined) return { ...session, program: found.program, resumable: null, conversationFolder: found.folder };
			// A session that ran a saved typed agent and cannot come back as one is a shell.
			return session.typed !== null ? { ...session, kind: "terminal" as const, agent: null, typed: null, program: null, resumable: null, conversation: null } : session;
		});
		const deadline = now() + budget;
		const found = new Map<string, string | null>();
		checkGiven(live, deadline, found);
		const launched = live.filter(session => !typed.has(session.id));
		for (const [id, conversation] of movedConversations(launched, deadline, found)) found.set(id, conversation);
		const taken = new Set(launched.flatMap(session => heldBy(session, found) ?? []));
		// Lone sessions first, as before groups were told apart, so a group's longer list never takes their time.
		findAtQuit(live, deadline, taken, found);
		const matched = matchGroups(live, typed, deadline, taken, found);
		for (const [id, conversation] of matched) if (!typed.has(id)) found.set(id, conversation);
		const typedIds = typedConversations(live, typed, deadline, taken, matched);
		return live.map(session => {
			const agent = typed.get(session.id);
			if (agent !== undefined) {
				const id = typedIds.get(session.id);
				// Found nowhere, or found twice: a shell, also for a saved typed agent the app started again, or for an agent from Timber's own command, an agent with no name, which is never saved.
				if (id === undefined || [...typedIds.values()].filter(other => other === id).length > 1) return { ...session, kind: session.kind === "agent" && session.typed === null ? "agent" as const : "terminal" as const, agent: null, typed: null, conversation: null };
				return { ...session, kind: "terminal" as const, agent: null, typed: { program: agent.program, row: agent.row, executable: agent.executable, ...ownFolder(agent), ...(agent.cwd === "" ? {} : { cwd: agent.cwd }) }, conversation: id };
			}
			return found.has(session.id) ? { ...session, conversation: found.get(session.id)! } : session;
		});
	}

	/** Each typed agent's conversation, by session id: exactly by its process, else by its arguments, else by the search when nothing else could have its conversation. */
	function typedConversations(live: RunningSession[], typed: ReadonlyMap<string, Typed>, deadline: number, taken: ReadonlySet<string>, matched: ReadonlyMap<string, string>): Map<string, string> {
		const groupSizes = new Map<string, number>();
		for (const session of live) {
			if (session.program === null) continue;
			const key = JSON.stringify([session.program, session.worktree, session.conversationFolder]);
			groupSizes.set(key, (groupSizes.get(key) ?? 0) + 1);
		}
		const ended = endedAgents();
		const typedIds = new Map<string, string>();
		for (const session of live) {
			const agent = typed.get(session.id);
			if (agent === undefined) continue;
			const alone = groupSizes.get(JSON.stringify([agent.program, session.worktree, agent.folder])) === 1;
			let id: string | null = null;
			try {
				// One told apart from the others of its group by its start is in `taken` already, as its own; the group is never searched one by one.
				const own = matched.get(session.id);
				id = own === undefined ? typedConversationOf(session, agent, { alone, deadline, taken, ended }) : writtenOrNull(agent, own);
			} catch {
				id = null;
			}
			if (id !== null) typedIds.set(session.id, id);
		}
		return typedIds;
	}

	/** One typed agent's conversation, or null. One another session has, or that is not there, is none. */
	function typedConversationOf(session: RunningSession, agent: Typed, context: { alone: boolean; deadline: number; taken: ReadonlySet<string>; ended: ReadonlyMap<string, number> }): string | null {
		const store = agentById(agent.program).resume!.conversations.store;
		const { process: program } = agent;
		let id = knownTypedId(agent);
		const budget = context.deadline - now();
		const since = program.startedAt === null ? null : program.startedAt - START_SLACK_MILLISECONDS;
		// Another session of the same agent ran here meanwhile and ended: its conversation could be the one found.
		const rival = context.ended.get(endedKey(agent.program, session.worktree));
		if (id === null && context.alone && budget > 0 && since !== null && program.cwd !== null && !typedPicks(agent) && (rival === undefined || rival < since)) {
			// Only a conversation begun as the program started: one begun later may be a rival's that ended unseen.
			id = findTyped(store, { folder: agent.folder, cwd: program.cwd, since, until: program.startedAt! + TYPED_START_MILLISECONDS, taken: context.taken, budget, unique: true });
		}
		// One found for two typed sessions is kept for neither (by the caller).
		return id !== null && (context.taken.has(id) || !exists(store, id, agent.folder)) ? null : id;
	}

	/** A conversation of a typed agent's, when it is there. */
	function writtenOrNull(agent: Typed, id: string): string | null {
		return exists(agentById(agent.program).resume!.conversations.store, id, agent.folder) ? id : null;
	}

	/** A typed agent's conversation known for certain: exactly by its process, else by its arguments. Null when neither tells it. */
	function knownTypedId(agent: Typed): string | null {
		const { process: program } = agent;
		const store = agentById(agent.program).resume!.conversations.store;
		const exact = program.startTicks !== null && program.cwd !== null ? byProcess(store, { pid: program.pid, startTicks: program.startTicks, cwd: program.cwd }, agent.folder) : null;
		return exact ?? idInArguments(agent.program, program.argv);
	}

	/**
	 * The conversation of each session in a group of two or more of one
	 * agent, worktree, and folder, by session id, told apart by when each
	 * started (issue 952, see ./conversation-matching.ts), and each added to
	 * `taken`. A group is told apart only when every one of its sessions has
	 * no known conversation, can be searched for, and runs in the same
	 * folder, and no other session of its agent ended there since the
	 * earliest started.
	 */
	function matchGroups(live: RunningSession[], typed: ReadonlyMap<string, Typed>, deadline: number, taken: Set<string>, found: ReadonlyMap<string, string | null>): Map<string, string> {
		const matched = new Map<string, string>();
		const ended = endedAgents();
		for (const members of agentGroups(live)) {
			if (members.length < 2) continue;
			const budget = deadline - now();
			if (budget <= 0) break;
			for (const [id, conversation] of matchGroup(members, { typed, found, ended, budget, taken })) {
				matched.set(id, conversation);
				taken.add(conversation);
			}
		}
		return matched;
	}

	/** The conversations of one group's sessions told apart by their starts, or none. */
	function matchGroup(members: RunningSession[], context: { typed: ReadonlyMap<string, Typed>; found: ReadonlyMap<string, string | null>; ended: ReadonlyMap<string, number>; budget: number; taken: ReadonlySet<string> }): Map<string, string> {
		const none = new Map<string, string>();
		const first = members[0]!;
		const store = agentById(first.program!).resume!.conversations.store;
		const places: { cwd: string; window: StartWindow }[] = [];
		for (const member of members) {
			const place = memberPlace(member, context.typed.get(member.id), context.found);
			if (place === null) return none;
			places.push(place);
		}
		const cwd = places[0]!.cwd;
		if (places.some(place => place.cwd !== cwd)) return none;
		const since = Math.min(...places.map(place => place.window.since));
		// Another session of the same agent ran here meanwhile and ended: its conversation would be counted.
		const rival = context.ended.get(endedKey(first.program!, first.worktree));
		if (rival !== undefined && rival >= since) return none;
		let conversations: Started[] | null = null;
		try {
			conversations = list(store, { folder: first.conversationFolder!, cwd, since, taken: context.taken, budget: context.budget });
		} catch {
			// Then none is told apart.
		}
		return conversations === null ? none : matchByStart(places.map(place => place.window), conversations);
	}

	/** Where a group's session runs and the window its first conversation began in, or null when it has a known conversation or cannot be searched for. */
	function memberPlace(session: RunningSession, agent: Typed | undefined, found: ReadonlyMap<string, string | null>): { cwd: string; window: StartWindow } | null {
		if (agent === undefined) {
			// A session with a conversation may have gone to a new one, which could fall in another's window: then none is told apart.
			const since = heldBy(session, found) === null ? searchSince(session, new Map()) : null;
			return since === null ? null : { cwd: session.path, window: { key: session.id, since, until: session.startedAt + TYPED_START_MILLISECONDS } };
		}
		const { process: program } = agent;
		if (program.startedAt === null || program.cwd === null || typedPicks(agent) || knownTypedId(agent) !== null) return null;
		return { cwd: program.cwd, window: { key: session.id, since: program.startedAt - START_SLACK_MILLISECONDS, until: program.startedAt + TYPED_START_MILLISECONDS } };
	}

	/** Mark in `found`, as null, each id the app gave that the agent never wrote, until the deadline. */
	function checkGiven(live: RunningSession[], deadline: number, found: Map<string, string | null>): void {
		// First the ids the app gave (Claude Code, Grok Build), which are quick to check: such an id is only a conversation once the agent wrote it.
		for (const session of live) {
			const recipe = session.resumable === null ? null : agentById(session.resumable).resume;
			if (recipe === null || recipe.fresh === null || session.conversation === null || session.conversationFolder === null) continue;
			if (deadline - now() <= 0) break;
			let written = true;
			try {
				written = exists(recipe.conversations.store, session.conversation, session.conversationFolder);
			} catch {
				// Then it keeps what it has.
			}
			if (!written) found.set(session.id, null);
		}
	}

	/** The conversation a session is saved with, as far as `found` knows. */
	function heldBy(session: RunningSession, found: ReadonlyMap<string, string | null>): string | null {
		return found.has(session.id) ? found.get(session.id)! : session.conversation;
	}

	/**
	 * The conversation each agent the app gave an id went to since (Claude
	 * Code's `/clear` and `/resume`, issue 761), by session id, for those that
	 * went to one. One that another session is saved with is left out, so that
	 * session and this one each keep their own; leaving it out can put a
	 * session back in a conversation a third one went to, so it repeats.
	 */
	function movedConversations(launched: RunningSession[], deadline: number, found: ReadonlyMap<string, string | null>): Map<string, string> {
		const moved = new Map<string, string>();
		for (const [session, program] of ownProcesses(launched)) {
			if (deadline - now() <= 0) break;
			const id = movedTo(session, program);
			if (id !== null) moved.set(session.id, id);
		}
		for (;;) {
			const held = launched.flatMap(session => moved.get(session.id) ?? heldBy(session, found) ?? []);
			const clashing = [...moved].filter(([, id]) => held.indexOf(id) !== held.lastIndexOf(id));
			if (clashing.length === 0) return moved;
			for (const [session] of clashing) moved.delete(session);
		}
	}

	/** Each agent the app gave its conversation's id, with the process that leads its session. None when processes cannot be read: then each keeps its id. */
	function ownProcesses(launched: RunningSession[]): [RunningSession, ForegroundProcess][] {
		const given = launched.filter(session => session.resumable !== null && session.conversationFolder !== null && agentById(session.resumable).resume?.fresh != null);
		if (given.length === 0) return [];
		try {
			const programs = foreground([], given.map(session => session.pid), new Set());
			return given.flatMap(session => (programs.get(session.pid) ?? []).slice(0, 1).map((program): [RunningSession, ForegroundProcess] => [session, program]));
		} catch {
			return [];
		}
	}

	/** The conversation a session's agent is in now by its own record of its process, when that is another than the one it was given and is there; else null. */
	function movedTo(session: RunningSession, program: ForegroundProcess): string | null {
		// It must run in the chip's worktree: started again, it starts there.
		if (program.startTicks === null || program.cwd === null || realFolder(program.cwd) !== realFolder(session.path)) return null;
		const store = agentById(session.resumable!).resume!.conversations.store;
		const folder = session.conversationFolder!;
		try {
			const id = byProcess(store, { pid: program.pid, startTicks: program.startTicks, cwd: program.cwd }, folder);
			return id !== null && id !== session.conversation && exists(store, id, folder) ? id : null;
		} catch {
			return null;
		}
	}

	/** Put in `found` the conversation of each session that can be told apart at quit, read from its agent's files, until the deadline. */
	function findAtQuit(live: RunningSession[], deadline: number, taken: Set<string>, found: Map<string, string | null>): void {
		const alone = loneSessions(live);
		const ended = endedAgents();
		for (const session of alone) {
			const since = searchSince(session, ended);
			if (since === null) continue;
			const budget = deadline - now();
			if (budget <= 0) break;
			const id = findOne(session, since, budget, taken);
			if (id === null) continue;
			found.set(session.id, id);
			taken.add(id);
		}
	}

	/** The conversation found for a session, or null when none, or one another session has. */
	function findOne(session: RunningSession, since: number, budget: number, taken: Set<string>): string | null {
		const own = new Set(taken);
		if (session.conversation !== null) own.delete(session.conversation);
		let id: string | null = null;
		try {
			id = find(agentById(session.program!).resume!.conversations.store, { folder: session.conversationFolder!, cwd: session.path, since, taken: own, budget });
		} catch {
			// Then it keeps what it has.
		}
		return id === null || own.has(id) ? null : id;
	}

	/**
	 * The running sessions asked for, each with the session as it would be
	 * saved, and why it could not come back whole if it slept now, or null.
	 * Every session is read, so the rules that tell conversations apart see
	 * all of them, as at quit. A workflow's own agent is always read as typed
	 * here (issue 640), and at quit too (`QUIT_READING`), as is an arena
	 * attempt's (issue 791), which is read here only with `attempts`.
	 */
	function inspect(ids: readonly string[], attempts = false): Inspected[] {
		const all = running();
		const fronted = new Set<string>();
		const live = withConversations(all, fronted, { attempts, workflows: true });
		return ids.map(id => {
			const before = all.find(session => session.id === id);
			const after = live.find(session => session.id === id);
			if (before === undefined || after === undefined) return { id, refusal: SLEEP_REFUSALS.notRunning, session: null };
			return { id, refusal: sleepRefusal(before, after, fronted.has(id)), session: after };
		});
	}

	/** Why a session, as it runs (`before`) and as it would be saved (`after`), could not come back whole, or null. */
	function sleepRefusal(before: RunningSession, after: RunningSession, fronted: boolean): string | null {
		// Only its client would end, which frees nothing.
		if (before.kind === "multiplexer") return SLEEP_REFUSALS.multiplexer;
		// A typed agent found in its conversation is whole: in a Terminal chip, started again by the app from a saved one (issue 1195), or an arena attempt's or a workflow's own agent the reading takes as typed (`readsAsTyped`).
		if (after.typed !== null && after.conversation !== null) return null;
		if (before.kind === "agent") return agentSleepRefusal(before, after);
		// Anything else in front of the shell would be lost.
		return fronted || before.typed !== null ? SLEEP_REFUSALS.program : null;
	}

	/** Why an agent the app started, as it runs and as it would be saved, could not come back whole, or null. A workflow's own agent's reason names the workflow. */
	function agentSleepRefusal(before: RunningSession, after: RunningSession): string | null {
		if (before.workflow !== null) return workflowSleepRefusal(before.workflow);
		if (after.agent === null) return SLEEP_REFUSALS.conversation;
		if (after.conversation !== null) return null;
		// An id the app gave that the agent never wrote: it had no conversation yet, so nothing is lost.
		const recipe = before.resumable === null ? null : agentById(before.resumable).resume;
		return recipe !== null && recipe.fresh !== null && before.conversation !== null ? null : SLEEP_REFUSALS.conversation;
	}

	/** A snooze puts none to sleep unless all can, and the worktree has room for all: then every one is kept, with why. Null when all can. */
	function refuseSnooze(worktree: string, inspected: Inspected[]): SleepOutcome[] | null {
		const full = !carry.room(worktree, inspected.map(item => item.session?.restored ?? null));
		if (!full && inspected.every(item => item.refusal === null)) return null;
		return inspected.map(({ id, refusal }) => ({ id, outcome: "kept", reason: refusal ?? (full ? SLEEP_REFUSALS.full : SLEEP_REFUSALS.others) }));
	}

	/** Keep one inspected session as asleep in the carry, or say why it was not. */
	function sleepOne({ id, refusal, session }: Inspected, idle: number | undefined): SleepOutcome {
		if (refusal !== null || session === null) return { id, outcome: "kept", reason: refusal ?? SLEEP_REFUSALS.notRunning };
		const saved = { ...savedSessionOf(session), asleep: true as const, ...(idle === undefined ? {} : { idle }) };
		const tag = carry.put(session.worktree, saved, session.restored);
		if (tag === null) return { id, outcome: "kept", reason: SLEEP_REFUSALS.full };
		// A typed agent slept again is handed out again when its chip starts.
		typedTaken.delete(`${tag.index}\0${tag.worktree}`);
		return { id, outcome: "asleep", tag, saved };
	}

	/** Sessions just put to sleep run until they close: they are left out of the saves meanwhile, as the carry has them. */
	function slept(outcomes: SleepOutcome[]): SleepOutcome[] {
		for (const outcome of outcomes) {
			if (outcome.outcome !== "asleep") continue;
			sleeping.add(outcome.id);
			// Its tab is its sleeping chip's from now on, so a save before the window reports again keeps its place.
			panes.slept(outcome.id, outcome.tag);
		}
		changed();
		return outcomes;
	}

	/** After `move`: a typed agent handed out, the chip that showed, and the selection go along. */
	function movedAlong(from: string, to: string): void {
		for (const key of [...typedTaken]) {
			const at = key.indexOf("\0");
			if (key.slice(at + 1) !== from) continue;
			typedTaken.delete(key);
			typedTaken.add(`${key.slice(0, at)}\0${to}`);
		}
		if (Object.hasOwn(shown, from)) {
			shown[to] = shown[from]!;
			delete shown[from];
		}
		if (selected === from) selected = to;
		panes.move(from, to);
	}

	/** The file's text, or null when it is too large to be one the app wrote. */
	async function readLimited(path: string): Promise<string | null> {
		const handle = await open(path, "r");
		try {
			const size = (await handle.stat()).size;
			if (size > SESSIONS_FILE_LIMIT) return null;
			const buffer = Buffer.alloc(size + 1);
			let length = 0;
			while (length < buffer.length) {
				const { bytesRead } = await handle.read(buffer, length, buffer.length - length, length);
				if (bytesRead === 0) break;
				length += bytesRead;
			}
			// It grew while it was read: not a file the app is writing now.
			return length > size ? null : buffer.subarray(0, length).toString("utf8");
		} finally {
			await handle.close();
		}
	}

	/** Write the file whole, or not at all. `folder`: make the settings folder when it is missing. */
	function write(text: string, folder = true): void {
		if (folder) mkdirSync(dirname(file), { recursive: true });
		const temporary = `${file}.${process.pid}.${randomUUID()}.tmp`;
		try {
			const descriptor = openSync(temporary, "wx");
			try {
				writeSync(descriptor, text);
				fsyncSync(descriptor);
			} finally {
				closeSync(descriptor);
			}
			renameSync(temporary, file);
			written = text;
		} catch (error) {
			rmSync(temporary, { force: true });
			throw error;
		}
	}

	/** What the file holds, or null when it holds no worktree or cannot be read. A newer file sets `newer`; a damaged one is moved aside. Never throws. */
	async function readSaved(): Promise<SavedSessions | null> {
		let text: string | null;
		try {
			text = await readLimited(file);
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ENOENT") warn(`Could not read ${file}, so no sessions open again: ${messageOf(error)}`);
			return null;
		}
		const read = text === null ? { ok: false as const, reason: "damaged" as const } : parseSavedSessions(text);
		if (read.ok) return Object.keys(read.saved.worktrees).length > 0 ? read.saved : null;
		if (read.reason === "newer") {
			newer = true;
			warn(`${file} was written by a newer version of the app, so no sessions open again and it is left as it is.`);
			return null;
		}
		const kept = `${file}.damaged`;
		try {
			await rename(file, kept);
			warn(`${file} is damaged, so no sessions open again. It was moved to ${kept}.`);
		} catch (error) {
			warn(`${file} is damaged, so no sessions open again, and it could not be moved to ${kept}: ${messageOf(error)}`);
		}
		return null;
	}

	/** The file's text from the sessions that run now, but those put to sleep that have not closed yet: they are in the carry. Each is kept in `lastRead`. */
	function textNow(budget: number): string {
		const all = running();
		const ids = new Set(all.map(session => session.id));
		for (const id of [...sleeping]) if (!ids.has(id)) sleeping.delete(id);
		const awake = all.filter(session => !sleeping.has(session.id));
		const fronted = new Set<string>();
		const live = underLabels(withConversations(awake, fronted, QUIT_READING, budget));
		remember(awake, live, fronted);
		return savedSessionsText(buildSavedSessions(live, shown, selected, carry, panes.all()));
	}

	/** Keep what a save read of each session, for `lost`, and read again later while an agent's conversation is not known yet. */
	function remember(before: readonly RunningSession[], after: readonly RunningSession[], fronted: ReadonlySet<string>): void {
		const read = new Map<string, Inspected & { agent: boolean }>();
		const saved = new Map(after.map(session => [session.id, session]));
		const missing: string[] = [];
		for (const session of before) {
			const as = saved.get(session.id);
			if (as === undefined) continue;
			const refusal = sleepRefusal(session, as, fronted.has(session.id));
			read.set(session.id, { id: session.id, refusal, session: as, agent: session.kind === "agent" });
			if (refusal !== null && mayBeWritten(session, fronted)) missing.push(session.id);
		}
		lastRead = read;
		readAgainFor(missing);
	}

	/** Whether a session not found whole could be soon: an agent with a way back whose conversation may not be written yet, or a program in front of a Terminal chip, which may be a typed agent. */
	function mayBeWritten(session: RunningSession, fronted: ReadonlySet<string>): boolean {
		// A workflow's own agent counts only when Timber gave it an id (issue 1043): it is written as soon as the agent starts.
		if (session.kind === "agent") return session.resumable !== null;
		return fronted.has(session.id);
	}

	/** Read again later for these sessions, but not more than `READ_AGAIN_LIMIT` times in a row for the same ones: a program in front that is no agent never becomes one. */
	function readAgainFor(missing: readonly string[]): void {
		const key = missing.join("\0");
		readsForSame = key === missingKey ? readsForSame + 1 : 1;
		missingKey = key;
		if (missing.length > 0 && readsForSame <= READ_AGAIN_LIMIT) readAgain.changed();
	}

	/** Keep one lost session asleep from what the last save read; "unknown" for an agent that cannot come back whole, null for anything else. */
	function keepOneLost(id: string): SleptSession | "unknown" | null {
		const read = lastRead.get(id);
		lastRead.delete(id);
		// Started after the last save: an agent among them is not known, and is counted so.
		if (read === undefined) return running().some(session => session.id === id && session.kind === "agent") ? "unknown" : null;
		// A shell, or one with a program in front that is no agent found in its conversation, has nothing to come back to: it ends with its note.
		const whole = read.refusal === null && !isShell(read.session);
		if (!whole) return read.agent ? "unknown" : null;
		// A rename since that save counts (issue 1151). An attempt's label is only in what the save read.
		const name = running().find(session => session.id === id)?.name ?? null;
		const named = name === null || read.session === null ? read : { ...read, session: { ...read.session, name } };
		const outcome = sleepOne(named, undefined);
		return outcome.outcome === "asleep" ? { id, tag: outcome.tag, saved: outcome.saved } : "unknown";
	}

	/** `SessionLayout.lost`: keep as asleep each lost agent the last save found whole. */
	function keepLost(ids: readonly string[]): { slept: SleptSession[]; unknown: string[] } {
		const kept: SleptSession[] = [];
		const unknown: string[] = [];
		// Another copy owns the file, or this one is quitting: they end with their note, as before.
		if (!writable()) return { slept: kept, unknown };
		for (const id of ids) {
			const outcome = keepOneLost(id);
			if (outcome === "unknown") unknown.push(id);
			else if (outcome !== null) kept.push(outcome);
		}
		if (kept.length > 0) slept(kept.map(item => ({ outcome: "asleep" as const, ...item })));
		return { slept: kept, unknown };
	}

	/** Whether this copy may write the file now: never before it read the file, whose sessions it would drop. */
	const writable = () => started && !saved && !newer && !discarded && !guest;

	/** The held-back save while the app runs: only a text that changed is written. */
	function saveWhileRunning(): void {
		if (!writable()) return;
		try {
			const text = textNow(RUNNING_SEARCH_MILLISECONDS);
			if (text !== written) write(text, false);
		} catch (error) {
			// The settings folder was removed while the app ran: the save at quit makes it again.
			if ((error as NodeJS.ErrnoException).code === "ENOENT") return;
			warn(`Could not save which sessions are open to ${file}: ${messageOf(error)}`);
		}
	}

	function changed(): void {
		if (writable()) heldBack.changed();
		tellSleeping();
	}

	function sleepingNow(): string[] {
		return [...carry.pending()].flatMap(([worktree, entries]) => entries.some(({ session }) => isSavedAgent(session)) ? [worktree] : []).sort();
	}

	function sleepingOrchestratorsNow(): string[] {
		return [...carry.pending()].flatMap(([, entries]) => entries.flatMap(({ session }) => session.kind === "agent" && session.orchestrator ? [session.agent] : []));
	}

	const sleepingOrchestratorWorktreesNow = (): string[] => [...carry.pending()].flatMap(([worktree, entries]) => entries.some(({ session }) => session.kind === "agent" && session.orchestrator) ? [worktree] : []);

	/** The worktrees last told, as one text, so only a change is told. */
	let toldSleeping = "[]";
	function tellSleeping(): void {
		const now = sleepingNow();
		const text = JSON.stringify(now);
		const sessions = sleepingText();
		const others = sessions !== toldSessions;
		toldSessions = sessions;
		if (text !== toldSleeping) {
			toldSleeping = text;
			dependencies.sleepingChanged?.(now);
		}
		if (others) dependencies.sleepingSessionsChanged?.();
	}

	/** Every sleeping session, as one text, as `sleepingIn` answers them. */
	const sleepingText = () => JSON.stringify([[...carry.pending()], [...carry.snoozed()].sort()]);
	/** The sleeping sessions last told. */
	let toldSessions = sleepingText();

	/**
	 * The copy that owned the file ended: this one owns it now. What that copy
	 * left is carried, with what this one snoozed, and handed to the window,
	 * but for a worktree with a session the host kept that this copy took over
	 * already (issue 171): such a session is not carried twice, and its
	 * worktree's other saved sessions wait for the next launch.
	 */
	async function takeOver(): Promise<void> {
		if (discarded) return;
		// Quitting: this copy's sessions are ending, so it stays a guest, unless the quit does not happen (`resume`).
		if (saved) {
			tookOverQuitting = true;
			return;
		}
		const read = await readSaved();
		guest = false;
		if (newer) return;
		const snoozed = carry.snoozed();
		carry = createSavedCarry(read);
		for (const worktree of snoozed) carry.snooze(worktree, true);
		// A layout this copy reported already stays.
		panes.seed(read);
		loaded = read === null ? null : handedOf(read);
		changed();
		// Also when every worktree waits: their sessions sleep here still, and the window shows them (issue 1221).
		if (loaded !== null || carry.pending().size > 0) handedOver();
	}

	/** What the window is handed of the file a guest took over, settling each saved session a kept session this copy runs stands for. Null when nothing is left. */
	function handedOf(read: SavedSessions): SavedSessions | null {
		const kept = running().filter(session => session.kept !== undefined);
		const keptIds = new Set(kept.map(session => session.kept));
		// As `adopted` matches: by the host's id, else an agent in the same worktree and conversation.
		const keptAgents = new Set(kept.flatMap(session => session.kind === "agent" && session.conversation !== null ? [JSON.stringify([session.worktree, session.conversation])] : []));
		const standsFor = (worktree: string, session: SavedSession) => session.kept !== undefined ? keptIds.has(session.kept) : session.kind === "agent" && session.conversation !== undefined && keptAgents.has(JSON.stringify([worktree, session.conversation]));
		const worktrees = Object.create(null) as SavedSessions["worktrees"];
		for (const [worktree, entry] of Object.entries(read.worktrees)) {
			const held = entry.sessions.flatMap((session, index) => standsFor(worktree, session) ? [index] : []);
			for (const index of held) carry.settle({ worktree, index });
			if (held.length === 0) worktrees[worktree] = entry;
		}
		if (Object.keys(worktrees).length === 0) return null;
		return { ...(read.selected === undefined ? {} : { selected: read.selected }), worktrees };
	}

	/** `SessionLayout.sleep` for the copy that owns the file. */
	function sleepOwned(ids: readonly string[], options: { snooze?: string; idle?: number; attempts?: boolean }): SleepOutcome[] {
		const inspected = inspect(ids, options.attempts === true);
		// The timer puts only agents to sleep, never a shell: one an agent was typed into counts only while it runs with its conversation.
		if (options.idle !== undefined) for (const item of inspected) if (item.refusal === null && isShell(item.session)) item.refusal = SLEEP_REFUSALS.shell;
		const refused = options.snooze === undefined ? null : refuseSnooze(options.snooze, inspected);
		if (refused !== null) return refused;
		const outcomes = inspected.map(item => sleepOne(item, options.idle));
		if (options.snooze !== undefined && outcomes.every(outcome => outcome.outcome === "asleep")) carry.snooze(options.snooze, true);
		return slept(outcomes);
	}

	/** A guest's answer to `sleep`: none is kept, as the copy that owns the file would not know it. */
	const refusedAsGuest = (ids: readonly string[]): SleepOutcome[] => ids.map(id => ({ id, outcome: "kept", reason: SLEEP_REFUSALS.elsewhere }));

	return {
		async load() {
			if (owner !== undefined && !(await owner.claim())) {
				started = true;
				guest = true;
				warn(`Another running copy of the app owns ${file}, so this one opens none of the saved sessions and saves none until that copy quits.`);
				owner.onOwned(() => void takeOver().catch(error => warn(`Could not take over the saved sessions: ${messageOf(error)}`)));
				return;
			}
			loaded = await readSaved();
			carry = createSavedCarry(loaded);
			panes.seed(loaded);
			// Nobody listens before the first look, which reads the whole set.
			toldSleeping = JSON.stringify(sleepingNow());
			toldSessions = sleepingText();
			started = true;
		},
		changed,
		elsewhere: () => guest,
		take() {
			const taken = loaded;
			loaded = null;
			return taken;
		},
		typedAt(tag, peek = false) {
			if (!isRestoreTag(tag) || carry.previous === null || !Object.hasOwn(carry.previous.worktrees, tag.worktree)) return null;
			const key = `${tag.index}\0${tag.worktree}`;
			if (typedTaken.has(key)) return null;
			const session = carry.previous.worktrees[tag.worktree]!.sessions[tag.index];
			if (session?.kind !== "terminal" || session.typed === undefined) return null;
			if (!peek) typedTaken.add(key);
			return session.typed;
		},
		giveBack(tag) {
			typedTaken.delete(`${tag.index}\0${tag.worktree}`);
		},
		sleepingIn(worktree) {
			const snoozed = carry.snoozed().has(worktree);
			return (carry.pending().get(worktree) ?? []).map(entry => ({ ...entry, snoozed }));
		},
		adopted({ id, worktree, kind, conversation }) {
			const entries = carry.pending().get(worktree) ?? [];
			const byId = entries.find(entry => entry.session.kept === id);
			const byConversation = conversation === null ? undefined : entries.find(entry => entry.session.kept === undefined && entry.session.kind === "agent" && kind === "agent" && entry.session.conversation === conversation);
			const hit = byId ?? byConversation;
			if (hit === undefined) return null;
			const tag = { worktree, index: hit.index };
			carry.settle(tag);
			changed();
			const saved = hit.session;
			// The model and effort chosen (issue 1226) are only in the file: the host does not carry them.
			const choice = saved.kind === "agent" ? choiceOf(saved) : {};
			return { restored: tag, agent: saved.kind === "agent" ? saved.agent : null, conversation: saved.kind === "agent" ? saved.conversation ?? null : null, name: saved.name ?? null, ...choice };
		},
		restored(tag, outcome) {
			if (!isRestoreTag(tag)) return;
			// Any failure may pass by the next launch, also an agent or multiplexer that left Settings and is added again: until then the chip offers a fresh start (issue 1221).
			if (outcome === "opened") carry.settle(tag);
			else carry.miss(tag);
			// A start that failed leaves the agent to the next one, which would open a plain shell in its place.
			if (outcome !== "opened") typedTaken.delete(`${tag.index}\0${tag.worktree}`);
			changed();
		},
		forget(worktrees) {
			if (!Array.isArray(worktrees)) return;
			const gone = worktrees.filter((worktree): worktree is string => typeof worktree === "string");
			carry.forget(gone);
			panes.forget(gone);
			changed();
		},
		drop(tag) {
			if (!isRestoreTag(tag)) return;
			carry.free(tag);
			panes.dropped(tag);
			changed();
		},
		attend(attention) {
			if (attention.selected === null) return;
			selected = attention.selected.id;
			if (attention.session !== null) shown[attention.selected.id] = attention.session;
			changed();
		},
		lost: keepLost,
		save() {
			heldBack.cancel();
			readAgain.cancel();
			if (saved || newer || discarded) return;
			saved = true;
			// A guest writes nothing: the copy that owns the file saves it.
			if (guest) return;
			try {
				write(textNow(CONVERSATION_SEARCH_MILLISECONDS));
			} catch (error) {
				warn(`Could not save which sessions are open to ${file}: ${messageOf(error)}`);
			}
			// The read just made may have asked to read again: nothing is saved after this one.
			readAgain.cancel();
		},
		resume() {
			saved = false;
			// A takeover that came while quitting runs now; otherwise the sessions the quit ended are written out.
			if (tookOverQuitting) {
				tookOverQuitting = false;
				void takeOver().catch(error => warn(`Could not take over the saved sessions: ${messageOf(error)}`));
			} else changed();
		},
		sleepable(ids) {
			if (guest) return Object.fromEntries(ids.map(id => [id, SLEEP_REFUSALS.elsewhere]));
			return Object.fromEntries(inspect(ids).map(({ id, refusal }) => [id, refusal]));
		},
		sleep: (ids, options = {}) => guest ? refusedAsGuest(ids) : sleepOwned(ids, options),
		snooze(worktree, on) {
			carry.snooze(worktree, on);
			changed();
		},
		panes(worktree, reported) {
			panes.report(worktree, reported);
			changed();
		},
		asleep: () => asleepWorktrees(carry.pending(), carry.snoozed()),
		sleepingAgents: sleepingNow,
		sleepingOrchestrators: sleepingOrchestratorsNow,
		sleepingOrchestratorWorktrees: sleepingOrchestratorWorktreesNow,
		unleadSleeping(worktree) {
			carry.unmark(worktree);
			changed();
		},
		move(from, to) {
			if (!isFilledText(from) || !isFilledText(to) || !carry.move(from, to)) return false;
			movedAlong(from, to);
			changed();
			return true;
		},
		discard() {
			discarded = true;
			heldBack.cancel();
			readAgain.cancel();
			const folder = dirname(file);
			const name = basename(file);
			let entries: string[];
			try {
				entries = readdirSync(folder);
			} catch {
				owner?.release();
				return;
			}
			for (const entry of entries) {
				const ours = entry === name || entry === `${name}.damaged` || (entry.startsWith(`${name}.`) && entry.endsWith(".tmp"));
				if (!ours) continue;
				try {
					rmSync(join(folder, entry), { force: true });
				} catch (error) {
					warn(`Could not delete ${join(folder, entry)}: ${messageOf(error)}`);
				}
			}
			// Only now, so a guest that takes over finds no file to read.
			owner?.release();
		},
	};
}
