import { isFullPath } from "./agent-lookup";
import { type ModelChoice, choiceOf, isEffortLevel, isModelName } from "./agent-model";
import { AGENTS, type AgentId } from "./agent-registry";
import { briefedMark, isBriefed, orchestratorMark } from "./orchestrator";
import { type PaneRef, type SavedPanes, type SavedTab, isDocRef, mapPanes, readDocRef, readPanes, savedTabKey, withDocLimit, withoutDocs } from "./saved-panes";
import { cleanSessionName } from "./terminal";

/**
 * The sessions that ran when the app last quit, for opening them again on the
 * next launch. Pure: the main process writes the file at quit, and while it
 * runs as the sessions change, held back (see src/bun/session-layout.ts), and the window shows each saved session as a
 * sleeping chip, which starts through the ordinary `openTerminal` only when
 * it is shown (see src/mainview/store/restore.ts).
 *
 * Only what cannot be worked out again at launch is kept: per worktree, the
 * kinds of its running sessions in chip order, a name the person gave a chip,
 * an agent's name in Settings and the id of its own conversation, a
 * multiplexer's name in Settings (issue 1115), and which chip showed. For an
 * agent typed into a Terminal chip, which agent of the registry it was, the row in Settings it matched, the name it was typed as,
 * and its conversation, never what was typed after that name. No session
 * ids, folders, commands, shells, states, or output.
 *
 * A session the person put to sleep, or that slept after a while idle (issue
 * 533), is kept the same way, marked `asleep` so its chip stays asleep when
 * it is shown, and a snoozed worktree is marked `snoozed`.
 *
 * Each worktree also keeps its pane layout (issue 840, see ./saved-panes.ts),
 * with each tab the index of one of its sessions, so its panes, tab order,
 * pins, and expanded pane come back with them, and its kept file and diff
 * tabs (issue 909) as tabs of that layout, by path. A worktree with file or
 * diff tabs and no session is kept with no sessions.
 */

export const SAVED_SESSIONS_VERSION = 1;
/** The most worktrees a file is read with. More is a hand-edited file, not a desk. */
export const SAVED_WORKTREE_LIMIT = 200;
/** The most sessions of one worktree a file is read with. */
export const SAVED_SESSIONS_PER_WORKTREE = 50;

/** How many launches in a row a saved session may fail to open before it is dropped. */
export const SAVED_MISS_LIMIT = 3;

/**
 * An agent typed into a Terminal chip, to bring back in its conversation
 * (see src/bun/session-layout.ts). `row` is the agent row in Settings it
 * matched, when one did; `executable` the name it was typed as, never a
 * path or arguments. Only an agent with a way back to a conversation, and
 * only with that conversation. `folder` is where it keeps its conversations
 * (such as `CLAUDE_CONFIG_DIR`), as a full path, when that is not where the
 * app would start it by its name: a wrapper such as a `claude-personal`
 * script sets it, and it comes back with the variable set to it. Left out
 * from its row's agent, whose row says the folder. An older version reads
 * none, and starts it in a new conversation or a shell. `cwd` is the
 * subfolder of the worktree it ran in (issue 953), relative, with `/`
 * between its parts, left out for the worktree itself; it comes back there.
 * An older version reads none and starts it in the worktree, where an agent
 * that keeps conversations by folder does not find it.
 */
export interface SavedTyped {
	program: AgentId;
	row?: string;
	executable: string;
	conversation: string;
	folder?: string;
	cwd?: string;
}

/** The longest saved conversation folder: a full path, never a hand-edited essay. */
const TYPED_FOLDER_LIMIT = 4096;

/** Whether a saved conversation folder can be trusted: a full path on one line. */
function isTypedFolder(value: unknown): value is string {
	return typeof value === "string" && value.length <= TYPED_FOLDER_LIMIT && value.trim() === value && isFullPath(value) && !/[\0\r\n]/.test(value);
}

/** Whether a saved subfolder can be trusted: relative parts joined by `/`, none empty, `.` or `..`, on one line, of a sane length. */
export function isSubfolder(value: unknown): value is string {
	if (typeof value !== "string" || value === "" || value.length > TYPED_FOLDER_LIMIT || /[\0\r\n\\]/.test(value)) return false;
	return value.split("/").every(part => part !== "" && part !== "." && part !== "..");
}

/**
 * How a session was put to sleep (issue 533): `asleep` keeps its chip asleep
 * when it is shown, until Start; `idle` is the minutes it sat idle when the
 * timer put it to sleep, left out when the person did. An older version
 * reads neither, and starts the chip when it is shown.
 */
export interface SleepMarks {
	asleep?: true;
	idle?: number;
}

/** The most minutes idle a file is read with: a day. */
const IDLE_LIMIT = 24 * 60;

/**
 * The id a session had at the session host (issue 171) when the app quit
 * with it running there, so the next launch finds it again. A UUID, as the
 * app made it. An older app reads none, and starts the session as saved.
 */
export interface KeptMark {
	kept?: string;
}

export type SavedSession = SleepMarks & KeptMark & (
	/** A shell, or one an agent was typed into (`typed`). `name` only when the person renamed the chip, or it is the chip of an agent from Timber's own command read as typed (issues 640, 791). An older version reads it as a shell. */
	| { kind: "terminal"; name?: string; missed?: number; typed?: SavedTyped }
	/**
	 * An agent by its name in Settings. `conversation` is a UUID, only when one is known.
	 * `missed`: how many launches in a row it failed to open, from 1 up to `SAVED_MISS_LIMIT` - 1.
	 * `model` and `effort` (issue 1226) are what was chosen for it in place of its command's own.
	 * `orchestrator` (issue 1229): it was the repository's orchestrator. An older version reads none.
	 * `briefed` (issue 1557): as `TerminalSession.briefed`.
	 */
	| ({ kind: "agent"; agent: string; conversation?: string; name?: string; missed?: number; orchestrator?: true; briefed?: boolean } & ModelChoice)
	/** A multiplexer by its name in Settings (issue 1115), which gives its command when it starts again. An older version leaves it out. */
	| { kind: "multiplexer"; multiplexer: string; name?: string; missed?: number }
);

/** A saved session once another chat takes over as the orchestrator (issue 1557). */
export function unmarkedSaved(saved: SavedSession): SavedSession {
	if (saved.kind !== "agent" || saved.orchestrator !== true) return saved;
	const { orchestrator: _was, ...rest } = saved;
	return { ...rest, briefed: isBriefed(saved) };
}

/** Whether a saved session comes back as an agent: one from Settings, or one typed into a Terminal chip. */
export function isSavedAgent(saved: SavedSession): boolean {
	return saved.kind === "agent" || (saved.kind === "terminal" && saved.typed !== undefined);
}

export interface SavedWorktree {
	/** The index into `sessions` of the chip that showed. */
	shown: number;
	sessions: SavedSession[];
	/** The person snoozed the worktree (issue 533): its chips stay asleep until it wakes. */
	snoozed?: true;
	/**
	 * Its pane layout (issue 840), each tab an index into `sessions` or a kept
	 * file or diff tab (issue 909). Left out for none: its sessions then show
	 * in one pane. An older version reads none, and one before issue 909
	 * reads it without the file and diff tabs.
	 */
	panes?: SavedPanes<SavedTab>;
}

export interface SavedSessions {
	/** The selected worktree's id (`Worktree.id`), when one was selected. */
	selected?: string;
	/**
	 * By worktree id (`Worktree.id`), with no prototype, so any id is only a
	 * key. A worktree with no running session, nothing carried, and no kept
	 * file or diff tab is not here.
	 */
	worktrees: Record<string, SavedWorktree>;
}

/** Which saved session a session opens again: the worktree's id and the session's index there, in what was read at launch. */
export interface RestoreTag {
	worktree: string;
	index: number;
}

/** Whether a value is a restore tag as a request may carry it. */
export function isRestoreTag(value: unknown): value is RestoreTag {
	if (!isRecord(value)) return false;
	const { worktree, index } = value;
	return typeof worktree === "string" && worktree !== "" && Number.isInteger(index) && (index as number) >= 0 && (index as number) < SAVED_SESSIONS_PER_WORKTREE;
}

export type SavedSessionsRead =
	| { ok: true; saved: SavedSessions }
	/** `damaged`: not a file of this kind. `newer`: written by a later version of the app. */
	| { ok: false; reason: "damaged" | "newer" };

const CONVERSATION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Whether a value can be an agent's conversation id: a UUID and nothing else, so it can never read as an option. */
export function isConversationId(value: unknown): value is string {
	return typeof value === "string" && CONVERSATION_ID.test(value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A name an executable was typed as: a short plain word that can never read as an option or a path. */
const TYPED_EXECUTABLE = /^[A-Za-z0-9_][A-Za-z0-9._+-]{0,63}$/;

/** A typed agent's row, conversation folder, and subfolder, each left out or given, or null when they cannot be trusted together. */
function typedPlaces(row: unknown, folder: unknown, cwd: unknown): Pick<SavedTyped, "row" | "folder" | "cwd"> | null {
	if (!isRowName(row)) return null;
	// A row's agent takes its row's folder: a folder beside a row is not one this app wrote.
	if (folder !== undefined && (row !== undefined || !isTypedFolder(folder))) return null;
	if (cwd !== undefined && !isSubfolder(cwd)) return null;
	return { ...(row === undefined ? {} : { row }), ...(folder === undefined ? {} : { folder }), ...(cwd === undefined ? {} : { cwd }) };
}

/** Whether a saved row name is left out or one the app could have written. */
function isRowName(row: unknown): row is string | undefined {
	return row === undefined || isSettingsName(row);
}

/** A typed agent as read, or null when any part of it cannot be trusted. */
export function readTyped(value: unknown): SavedTyped | null {
	if (!isRecord(value)) return null;
	const { program, row, executable, conversation, folder, cwd } = value;
	const agent = AGENTS.find(candidate => candidate.id === program);
	if (agent === undefined || agent.resume === null || !isConversationId(conversation)) return null;
	if (typeof executable !== "string" || !TYPED_EXECUTABLE.test(executable)) return null;
	const places = typedPlaces(row, folder, cwd);
	if (places === null) return null;
	const { row: trustedRow, ...more } = places;
	return { program: agent.id, ...(trustedRow === undefined ? {} : { row: trustedRow }), executable, conversation, ...more };
}

/** Whether a saved session was put to sleep (issue 533), and after how many minutes idle: idle only with asleep, in whole minutes up to a day. */
function readSleepMarks(value: Record<string, unknown>): SleepMarks {
	if (value.asleep !== true) return {};
	const idle = value.idle;
	return Number.isInteger(idle) && (idle as number) >= 1 && (idle as number) <= IDLE_LIMIT ? { asleep: true, idle: idle as number } : { asleep: true };
}

/** Whether a value can be the name of an agent or a multiplexer in Settings. */
function isSettingsName(value: unknown): value is string {
	return typeof value === "string" && cleanSessionName(value) === value;
}

/** A saved agent's model and effort level. One that cannot be read is dropped alone: the agent still comes back, as its command says. */
function readSavedChoice({ model, effort }: Record<string, unknown>): ModelChoice {
	return choiceOf({ model: isModelName(model) ? model : undefined, effort: isEffortLevel(effort) ? effort : undefined });
}

/** One saved session as read, or null when it cannot be trusted. */
function readSession(value: unknown): SavedSession | null {
	if (!isRecord(value)) return null;
	const name = cleanSessionName(value.name);
	const missed = value.missed;
	const extra = {
		...(name === null ? {} : { name }),
		...(isConversationId(value.kept) && value.asleep !== true ? { kept: value.kept } : {}),
		...(Number.isInteger(missed) && (missed as number) >= 1 && (missed as number) < SAVED_MISS_LIMIT ? { missed: missed as number } : {}),
		...readSleepMarks(value),
	};
	if (value.kind === "terminal") {
		const typed = readTyped(value.typed);
		return { kind: "terminal", ...extra, ...(typed === null ? {} : { typed }) };
	}
	if (value.kind === "multiplexer") return isSettingsName(value.multiplexer) ? { kind: "multiplexer", multiplexer: value.multiplexer, ...extra } : null;
	if (value.kind !== "agent") return null;
	const agent = value.agent;
	if (!isSettingsName(agent)) return null;
	return { kind: "agent", agent, ...(isConversationId(value.conversation) ? { conversation: value.conversation } : {}), ...readSavedChoice(value), ...orchestratorMark(value.orchestrator), ...briefedMark(value.briefed), ...extra };
}

/**
 * A worktree's pane layout as read, each session's tab moved to where its
 * session is among those kept (`kept`, by their place in the file), and
 * each file or diff tab checked. One that cannot be trusted is left out, so
 * the sessions show in one pane, with no word of it.
 */
function readWorktreePanes(value: unknown, kept: ReadonlyMap<number, number>): { panes?: SavedPanes<SavedTab> } {
	const panes = readPanes<SavedTab>(value, withDocLimit(raw => (typeof raw === "number" ? kept.get(raw) ?? null : readDocRef(raw))), savedTabKey);
	return panes === null ? {} : { panes };
}

/** One saved worktree as read, or null when nothing of it can be trusted. */
function readWorktree(value: unknown): SavedWorktree | null {
	if (!isRecord(value) || !Array.isArray(value.sessions)) return null;
	const sessions: SavedSession[] = [];
	/** Where each session that is kept was in the file, for the layout's tabs. */
	const kept = new Map<number, number>();
	// Where the shown chip is among the sessions that are kept.
	const shownAt = Number.isInteger(value.shown) && (value.shown as number) >= 0 && (value.shown as number) < value.sessions.length ? value.shown as number : 0;
	let shown = 0;
	for (const [index, entry] of value.sessions.entries()) {
		if (sessions.length >= SAVED_SESSIONS_PER_WORKTREE) break;
		const session = readSession(entry);
		if (session === null) continue;
		if (index <= shownAt) shown = sessions.length;
		kept.set(index, sessions.length);
		sessions.push(session);
	}
	return worktreeRead(shown, sessions, value.snoozed === true, readWorktreePanes(value.panes, kept));
}

/** A worktree as read, or null when it has nothing: with no session, only its file and diff tabs keep it (issue 909). */
function worktreeRead(shown: number, sessions: SavedSession[], snoozed: boolean, panes: { panes?: SavedPanes<SavedTab> }): SavedWorktree | null {
	if (sessions.length === 0 && panes.panes === undefined) return null;
	return { shown, sessions, ...(snoozed ? { snoozed: true as const } : {}), ...panes };
}

/**
 * The saved sessions in a file's text. A file that is not one of this kind is
 * damaged; one of a later version is refused. Inside a good file nothing is
 * fatal: what cannot be trusted is dropped piece by piece, and counts are
 * capped, so nothing unchecked reaches a command line.
 */
export function parseSavedSessions(text: string): SavedSessionsRead {
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		return { ok: false, reason: "damaged" };
	}
	if (!isRecord(data) || !Number.isInteger(data.version) || (data.version as number) < 1 || !isRecord(data.worktrees)) return { ok: false, reason: "damaged" };
	if ((data.version as number) > SAVED_SESSIONS_VERSION) return { ok: false, reason: "newer" };
	const worktrees: Record<string, SavedWorktree> = Object.create(null);
	let count = 0;
	for (const [id, value] of Object.entries(data.worktrees)) {
		if (count >= SAVED_WORKTREE_LIMIT) break;
		const worktree = readWorktree(value);
		if (worktree === null) continue;
		worktrees[id] = worktree;
		count += 1;
	}
	return { ok: true, saved: { ...(typeof data.selected === "string" ? { selected: data.selected } : {}), worktrees } };
}

/**
 * The text of the file: indented with tabs, with a final line break, as the
 * settings file, and each session on a line of its own, so the file stays
 * small and still reads by hand.
 */
export function serializeSavedSessions(saved: SavedSessions): string {
	const worktrees = Object.entries(saved.worktrees).map(([id, worktree]) => {
		const sessions = worktree.sessions.map(session => `\t\t\t\t${JSON.stringify(session)}`).join(",\n");
		const snoozed = worktree.snoozed === true ? `\n\t\t\t"snoozed": true,` : "";
		const panes = worktree.panes === undefined ? "" : `,\n\t\t\t"panes": ${JSON.stringify(worktree.panes)}`;
		return `\t\t${JSON.stringify(id)}: {\n\t\t\t"shown": ${JSON.stringify(worktree.shown)},${snoozed}\n\t\t\t"sessions": [${sessions === "" ? "" : `\n${sessions}\n\t\t\t`}]${panes}\n\t\t}`;
	});
	const lines = [`\t"version": ${SAVED_SESSIONS_VERSION}`];
	if (saved.selected !== undefined) lines.push(`\t"selected": ${JSON.stringify(saved.selected)}`);
	lines.push(`\t"worktrees": {${worktrees.length === 0 ? "" : `\n${worktrees.join(",\n")}\n\t`}}`);
	return `{\n${lines.join(",\n")}\n}\n`;
}

/** The saved sessions without their file and diff tabs (issue 909), as when the file would grow too large with them: a worktree kept only for them goes. */
export function savedWithoutDocs(saved: SavedSessions): SavedSessions {
	const worktrees: Record<string, SavedWorktree> = Object.create(null);
	for (const [id, { panes, ...worktree }] of Object.entries(saved.worktrees)) {
		const kept = panes === undefined ? null : withoutDocs(panes, savedTabKey);
		if (worktree.sessions.length > 0) worktrees[id] = { ...worktree, ...(kept === null ? {} : { panes: kept }) };
	}
	return { ...saved, worktrees };
}

/** A file larger than this is not one the app wrote: 200 worktrees of 50 sessions are well under it. */
export const SAVED_SESSIONS_FILE_LIMIT = 4 * 1024 * 1024;

/**
 * The text of the file for `saved`: without its file and diff tabs when
 * they would make it larger than a file is read with, so the sessions are
 * never lost for them (issue 909).
 */
export function savedSessionsText(saved: SavedSessions): string {
	const text = serializeSavedSessions(saved);
	return new TextEncoder().encode(text).length <= SAVED_SESSIONS_FILE_LIMIT ? text : serializeSavedSessions(savedWithoutDocs(saved));
}

/** One running session, as the main process knows it at quit. In chip order. */
export interface LiveSession extends ModelChoice {
	id: string;
	/** The worktree's id (`Worktree.id`). */
	worktree: string;
	kind: "terminal" | "agent" | "multiplexer";
	/** The agent's name in Settings, for an agent. */
	agent: string | null;
	/** The multiplexer's name in Settings, for a multiplexer. */
	multiplexer?: string | null;
	/** The agent's own conversation id, when one is known. */
	conversation: string | null;
	/** When the person renamed the chip; also the chip's name of a workflow's own agent (issue 640), and of an arena attempt's agent at quit (issue 791), read as typed. */
	name: string | null;
	/** The saved session it opened again, when it did. */
	restored?: RestoreTag | null;
	/** It is the repository's orchestrator (`TerminalSession.orchestrator`). */
	orchestrator?: true;
	/** As `TerminalSession.briefed`. */
	briefed?: boolean;
	/** Set when the session runs in the session host (`RunningSession.kept`): its id there, saved so the next launch finds it. */
	kept?: string | null;
	/** For a terminal: the agent typed into it, when it can come back in its conversation (`conversation`), and its folder when not the app's (`SavedTyped.folder`). */
	typed?: { program: AgentId; row: string | null; executable: string; folder?: string; cwd?: string } | null;
}

/**
 * Where the shown chip goes among sessions that came from saved ones: the
 * one at the saved index, else the nearest one before it, else the first
 * that has one. `indexes` holds each session's saved index, or null for a
 * session that came from none. The position in `indexes`, or -1.
 */
export function pickShown(indexes: readonly (number | null)[], shown: number): number {
	let exact = -1;
	let before = -1;
	let first = -1;
	for (const [position, index] of indexes.entries()) {
		if (index === null) continue;
		if (index === shown && exact < 0) exact = position;
		if (index < shown && (before < 0 || index > indexes[before]!)) before = position;
		if (first < 0 || index < indexes[first]!) first = position;
	}
	return [exact, before, first].find(position => position >= 0) ?? -1;
}

/**
 * What became of the sessions read at launch, in this run. Kept in memory
 * only, for the save at quit, so a saved session that did not open again in
 * this run is not lost: a chip that never showed, a repository that is
 * unavailable, a window reloaded meanwhile, or an agent that could not start
 * today.
 */
export interface SavedCarry {
	/** What was read at launch, with the sessions put to sleep since (`put`), or null when there is neither. */
	readonly previous: SavedSessions | null;
	/**
	 * Keep a session put to sleep in this run (issue 533), to carry like one
	 * read at launch: at the index it opened again from (`restored`), so
	 * sleeping and waking one session again and again uses one entry, else
	 * at a new index of its worktree. Its tag, or null when the worktree has
	 * no room left in what a file is read with.
	 */
	put(worktree: string, session: SavedSession, restored: RestoreTag | null): RestoreTag | null;
	/** Whether `put` would keep every one of these sessions of a worktree, each by the tag it was restored from, if any. */
	room(worktree: string, restored: readonly (RestoreTag | null)[]): boolean;
	/** The chip of a saved session was closed: it is not carried, and a session put to sleep later may take its index. */
	free(tag: RestoreTag): void;
	/** Mark a worktree snoozed, or awake (issue 533). */
	snooze(worktree: string, snoozed: boolean): void;
	/** The snoozed worktrees: those read at launch, and those snoozed since. */
	snoozed(): ReadonlySet<string>;
	/** The saved session opened again, or must not come back: it is not carried. */
	settle(tag: RestoreTag): void;
	/** The saved session could not open now. It is carried with one more miss; from `SAVED_MISS_LIMIT` on it is not written to the file. */
	miss(tag: RestoreTag): void;
	/** The window found these saved worktrees gone, so nothing of them is carried. */
	forget(worktrees: readonly string[]): void;
	/**
	 * The worktree `from` is now `to`, as after the winner of an arena took
	 * its name and Timber moved its folder (issue 530): everything carried of
	 * it goes along, each session at the same index. False, and nothing
	 * moves, when `to` already has sessions carried or is `from`.
	 */
	move(from: string, to: string): boolean;
	/** Take the orchestrator's mark from a worktree's carried sessions (issue 1557). */
	unmark(worktree: string): void;
	/** The saved sessions to carry, by worktree id, each with its index, in order. */
	pending(): Map<string, { index: number; session: SavedSession }[]>;
}

/** What a `SavedCarry` keeps between calls. */
interface CarryState {
	previous: SavedSessions | null;
	settled: Set<string>;
	misses: Map<string, number>;
	forgotten: Set<string>;
	/** Indexes of closed chips, by worktree, that a session put to sleep may take again. */
	freed: Map<string, Set<number>>;
	snoozed: Set<string>;
}

/** The key of a restore tag in the carry's sets and maps. */
const carryKey = (tag: RestoreTag) => `${tag.index}\0${tag.worktree}`;

/** Whether a restore tag names a session the carry holds. */
function isCarried(state: CarryState, tag: RestoreTag): boolean {
	return state.previous !== null && Object.hasOwn(state.previous.worktrees, tag.worktree) && tag.index < state.previous.worktrees[tag.worktree]!.sessions.length;
}

/** The index a session put to sleep takes: the one it was restored from, else the lowest freed one (taken), else a new one. */
function carrySlot(state: CarryState, worktree: string, restored: RestoreTag | null, sessions: readonly SavedSession[]): number {
	const reuse = restored !== null && restored.worktree === worktree && isCarried(state, restored);
	const free = state.freed.get(worktree);
	const reused = reuse ? null : free === undefined || free.size === 0 ? null : Math.min(...free);
	const index = reuse ? restored.index : reused ?? sessions.length;
	if (reused !== null) free!.delete(reused);
	return index;
}

/** `SavedCarry.put` on a carry's state. */
function carryPut(state: CarryState, worktree: string, session: SavedSession, restored: RestoreTag | null): RestoreTag | null {
	const previous = (state.previous ??= { worktrees: Object.create(null) as Record<string, SavedWorktree> });
	if (!Object.hasOwn(previous.worktrees, worktree)) previous.worktrees[worktree] = { shown: 0, sessions: [] };
	const sessions = previous.worktrees[worktree]!.sessions;
	const index = carrySlot(state, worktree, restored, sessions);
	if (index >= SAVED_SESSIONS_PER_WORKTREE) return null;
	sessions[index] = session;
	const tag = { worktree, index };
	state.settled.delete(carryKey(tag));
	state.misses.delete(carryKey(tag));
	state.forgotten.delete(worktree);
	return tag;
}

/** `SavedCarry.room` on a carry's state. */
function carryRoom(state: CarryState, worktree: string, restored: readonly (RestoreTag | null)[]): boolean {
	const { previous } = state;
	const used = previous !== null && Object.hasOwn(previous.worktrees, worktree) ? previous.worktrees[worktree]!.sessions.length : 0;
	const added = restored.filter(tag => tag === null || tag.worktree !== worktree || !isCarried(state, tag)).length;
	return added <= (state.freed.get(worktree)?.size ?? 0) + SAVED_SESSIONS_PER_WORKTREE - used;
}

/** `SavedCarry.free` on a carry's state. */
function carryFree(state: CarryState, tag: RestoreTag): void {
	if (!isCarried(state, tag)) return;
	state.settled.add(carryKey(tag));
	if (!state.freed.has(tag.worktree)) state.freed.set(tag.worktree, new Set());
	state.freed.get(tag.worktree)!.add(tag.index);
}

/** `SavedCarry.miss` on a carry's state. */
function carryMiss(state: CarryState, tag: RestoreTag): void {
	if (!isCarried(state, tag) || state.settled.has(carryKey(tag))) return;
	// One miss per run is enough: the next launch tries again.
	if (state.misses.has(carryKey(tag))) return;
	// At the limit it still sleeps in this run, where the window shows its chip and a phone lists it: the save leaves it out (`addCarried`).
	state.misses.set(carryKey(tag), (state.previous!.worktrees[tag.worktree]!.sessions[tag.index]!.missed ?? 0) + 1);
}

/** `SavedCarry.forget` on a carry's state. */
function carryForget(state: CarryState, worktrees: readonly string[]): void {
	for (const worktree of worktrees) {
		state.forgotten.add(worktree);
		state.snoozed.delete(worktree);
		state.freed.delete(worktree);
		// Its entries go, so a worktree made again at the same folder never brings them back.
		if (state.previous !== null) delete state.previous.worktrees[worktree];
	}
}

/** A key of `carryKey` with its worktree changed from `from` to `to`, or itself for another worktree. */
function movedKey(key: string, from: string, to: string): string {
	const at = key.indexOf("\0");
	return key.slice(at + 1) === from ? `${key.slice(0, at)}\0${to}` : key;
}

/** `SavedCarry.move` on a carry's state. */
function carryMove(state: CarryState, from: string, to: string): boolean {
	const { previous } = state;
	if (from === to || (previous !== null && Object.hasOwn(previous.worktrees, to))) return false;
	if (previous !== null && Object.hasOwn(previous.worktrees, from)) {
		previous.worktrees[to] = previous.worktrees[from]!;
		delete previous.worktrees[from];
		if (previous.selected === from) previous.selected = to;
	}
	state.settled = new Set([...state.settled].map(key => movedKey(key, from, to)));
	state.misses = new Map([...state.misses].map(([key, misses]) => [movedKey(key, from, to), misses]));
	const freed = state.freed.get(from);
	state.freed.delete(from);
	if (freed !== undefined) state.freed.set(to, freed);
	if (state.snoozed.delete(from)) state.snoozed.add(to);
	state.forgotten.delete(to);
	return true;
}

/** `SavedCarry.unmark` on a carry's state. */
function carryUnmark(state: CarryState, worktree: string): void {
	const saved = state.previous === null || !Object.hasOwn(state.previous.worktrees, worktree) ? undefined : state.previous.worktrees[worktree];
	if (saved !== undefined) saved.sessions = saved.sessions.map(unmarkedSaved);
}

/** `SavedCarry.pending` on a carry's state. */
function carryPending(state: CarryState): Map<string, { index: number; session: SavedSession }[]> {
	const carried = new Map<string, { index: number; session: SavedSession }[]>();
	if (state.previous === null) return carried;
	for (const [worktree, saved] of Object.entries(state.previous.worktrees)) {
		if (state.forgotten.has(worktree)) continue;
		const entries: { index: number; session: SavedSession }[] = [];
		for (const [index, session] of saved.sessions.entries()) {
			const tag = { worktree, index };
			if (state.settled.has(carryKey(tag))) continue;
			const missed = state.misses.get(carryKey(tag));
			entries.push({ index, session: missed === undefined ? session : { ...session, missed } });
		}
		if (entries.length > 0) carried.set(worktree, entries);
	}
	return carried;
}

export function createSavedCarry(read: SavedSessions | null): SavedCarry {
	const state: CarryState = {
		// A copy, so what is put to sleep never changes what was handed to the window.
		previous: read === null ? null : copySaved(read),
		settled: new Set<string>(),
		misses: new Map<string, number>(),
		forgotten: new Set<string>(),
		freed: new Map<string, Set<number>>(),
		snoozed: new Set(read === null ? [] : Object.entries(read.worktrees).flatMap(([id, worktree]) => worktree.snoozed === true ? [id] : [])),
	};
	return {
		get previous() {
			return state.previous;
		},
		put: (worktree, session, restored) => carryPut(state, worktree, session, restored),
		room: (worktree, restored) => carryRoom(state, worktree, restored),
		free: tag => carryFree(state, tag),
		snooze(worktree, on) {
			if (on) state.snoozed.add(worktree);
			else state.snoozed.delete(worktree);
		},
		snoozed: () => new Set(state.snoozed),
		settle(tag) {
			if (isCarried(state, tag)) state.settled.add(carryKey(tag));
		},
		miss: tag => carryMiss(state, tag),
		forget: worktrees => carryForget(state, worktrees),
		move: (from, to) => carryMove(state, from, to),
		unmark: worktree => carryUnmark(state, worktree),
		pending: () => carryPending(state),
	};
}

/** A copy of saved sessions whose lists can grow without changing the original. */
function copySaved(saved: SavedSessions): SavedSessions {
	const worktrees: Record<string, SavedWorktree> = Object.create(null);
	for (const [id, worktree] of Object.entries(saved.worktrees)) worktrees[id] = { ...worktree, sessions: [...worktree.sessions] };
	return { ...saved, worktrees };
}

/** What is saved of one running session: its kind, a name the person gave, and an agent's name and conversation, a multiplexer's name, or a typed agent with its conversation. */
export function savedSessionOf(session: LiveSession): SavedSession {
	const named = session.name === null ? {} : { name: session.name };
	if (session.kind === "agent") return { kind: "agent", agent: session.agent!, ...(session.conversation === null ? {} : { conversation: session.conversation }), ...choiceOf(session), ...(session.orchestrator ? { orchestrator: true as const } : {}), ...briefedMark(session.briefed), ...named };
	if (session.kind === "multiplexer") return { kind: "multiplexer", multiplexer: session.multiplexer!, ...named };
	if (!session.typed || session.conversation === null) return { kind: "terminal", ...named };
	const { program, row, executable, folder, cwd } = session.typed;
	return { kind: "terminal", ...named, typed: { program, ...(row === null ? {} : { row }), executable, conversation: session.conversation, ...(row === null && folder !== undefined ? { folder } : {}), ...(cwd === undefined ? {} : { cwd }) } };
}

/** A session on its way into the file: its id when it runs, its saved index when it has one, and what is saved of it. */
interface SavedItem { id: string | null; index: number | null; session: SavedSession }

/** The running sessions by worktree, each list in chip order: those from a saved session by saved index, then the others in start order. */
function liveItems(live: readonly LiveSession[]): Map<string, SavedItem[]> {
	const items = new Map<string, SavedItem[]>();
	for (const session of live) {
		// An agent and a multiplexer are always named; one that is not could not be opened again.
		if (session.kind === "agent" && session.agent === null) continue;
		if (session.kind === "multiplexer" && session.multiplexer == null) continue;
		// A session in the session host keeps its id there, so the next launch finds it. A session put to sleep never does (`savedSessionOf`).
		const saved: SavedSession = { ...savedSessionOf(session), ...(session.kept ? { kept: session.kept } : {}) };
		const tag = session.restored;
		const index = tag && tag.worktree === session.worktree ? tag.index : null;
		const list = items.get(session.worktree) ?? [];
		list.push({ id: session.id, index, session: saved });
		items.set(session.worktree, list);
	}
	for (const list of items.values()) {
		// Stable: the sessions without a saved index keep their start order.
		const opened = list.filter(item => item.index !== null).sort((a, b) => a.index! - b.index!);
		list.splice(0, list.length, ...opened, ...list.filter(item => item.index === null));
	}
	return items;
}

/** Whether a later launch tries a carried session again: not one that too many launches in a row failed to start. */
const carriedOn = ({ session }: { session: SavedSession }): boolean => (session.missed ?? 0) < SAVED_MISS_LIMIT;

/** Put the carried sessions among the running ones, each in its saved order, skipping one a running session came from. */
function addCarried(items: Map<string, SavedItem[]>, pending: ReadonlyMap<string, { index: number; session: SavedSession }[]>): void {
	for (const [worktree, entries] of pending) {
		const list = items.get(worktree) ?? [];
		for (const entry of entries.filter(carriedOn)) {
			// A session opened from it runs, though the window was not told in time: that one counts.
			if (list.some(item => item.index === entry.index)) continue;
			// Before the first session that came later in the saved order, or that was opened in this run.
			const at = list.findIndex(item => item.index === null || item.index > entry.index);
			list.splice(at < 0 ? list.length : at, 0, { id: null, index: entry.index, session: entry.session });
		}
		if (list.length > 0) items.set(worktree, list);
	}
}

/** The position of a worktree's shown chip in `list`: the one the window reported, else the saved one, else -1. */
function shownPosition(list: readonly SavedItem[], worktree: string, shown: Readonly<Record<string, string>>, previous: SavedSessions | null): number {
	if (Object.hasOwn(shown, worktree)) return list.findIndex(item => item.id === shown[worktree]);
	if (previous !== null && Object.hasOwn(previous.worktrees, worktree)) return pickShown(list.map(item => item.index), previous.worktrees[worktree]!.shown);
	return -1;
}

/** A reported layout with each session's tab the position of its session in `list`, and its file and diff tabs as they are, or null when none of them is there. */
function panesOfList(reported: SavedPanes<PaneRef>, list: readonly SavedItem[]): SavedPanes<SavedTab> | null {
	const position = (ref: PaneRef): SavedTab | null => {
		if (isDocRef(ref)) return ref;
		const at = "session" in ref ? list.findIndex(item => item.id === ref.session) : list.findIndex(item => item.index === ref.index);
		return at < 0 ? null : at;
	};
	return mapPanes(reported, position, savedTabKey);
}

/** The worktrees with no session to save whose layout has file or diff tabs (issue 909), kept with no sessions, within what a file is read with. */
function addDocsOnly(worktrees: Record<string, SavedWorktree>, items: ReadonlyMap<string, unknown>, panes: ReadonlyMap<string, SavedPanes<PaneRef>> = new Map()): void {
	for (const [worktree, reported] of panes) {
		if (Object.keys(worktrees).length >= SAVED_WORKTREE_LIMIT) return;
		const kept = items.has(worktree) ? null : panesOfList(reported, []);
		if (kept !== null) worktrees[worktree] = { shown: 0, sessions: [], panes: kept };
	}
}

/**
 * The smallest file that brings `live` back: grouped by worktree, in order.
 * `shown` maps a worktree id to the id of the session whose chip showed;
 * one that is gone shows the first. With `carry`, the saved sessions that
 * did not open again in this run are kept in their saved order among those
 * that did, and a worktree the window never reported keeps its saved chip
 * shown. Optional fields are left out, never null. Sleeping chips start in
 * any order, so a worktree's sessions are put in the window's chip order
 * first: those that came from a saved session by their saved index, then the
 * others in the order they started.
 *
 * `panes` holds each worktree's pane layout as the window reported it, or
 * as the file had it for a worktree the window has not reported (issue
 * 840). Its tabs become indexes into the worktree's saved sessions; a tab
 * of a session that is not saved leaves its pane. A worktree whose layout
 * has file or diff tabs (issue 909) is kept with them, after the others,
 * with no sessions when it has none.
 */
export function buildSavedSessions(live: readonly LiveSession[], shown: Readonly<Record<string, string>>, selected: string | null, carry?: SavedCarry, panes?: ReadonlyMap<string, SavedPanes<PaneRef>>): SavedSessions {
	const items = liveItems(live);
	addCarried(items, carry?.pending() ?? new Map<string, { index: number; session: SavedSession }[]>());
	const worktrees: Record<string, SavedWorktree> = Object.create(null);
	const previous = carry?.previous ?? null;
	// Within what a file is read with: the worktrees with running sessions come first, then those only carried.
	for (const [worktree, whole] of [...items].slice(0, SAVED_WORKTREE_LIMIT)) {
		const list = whole.slice(0, SAVED_SESSIONS_PER_WORKTREE);
		const at = shownPosition(list, worktree, shown, previous);
		const snoozed = carry?.snoozed().has(worktree) === true;
		const reported = panes?.get(worktree);
		const kept = reported === undefined ? null : panesOfList(reported, list);
		worktrees[worktree] = { shown: at < 0 ? 0 : at, sessions: list.map(item => item.session), ...(snoozed ? { snoozed: true as const } : {}), ...(kept === null ? {} : { panes: kept }) };
	}
	addDocsOnly(worktrees, items, panes);
	const chosen = selected ?? previous?.selected ?? null;
	return { ...(chosen === null ? {} : { selected: chosen }), worktrees };
}
