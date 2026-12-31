import { createHash } from "node:crypto";
import { closeSync, existsSync, fstatSync, openSync, readSync, readdirSync, realpathSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";
import { type AgentResume, type ConversationStore, agentById } from "../shared/agent-registry";
import { isConversationId } from "../shared/saved-sessions";
import type { Started } from "./conversation-matching";

/**
 * Where the agents of the registry keep their own conversations (Claude
 * Code, Codex, Cursor CLI, Grok Build, Qwen Code, Pi), read only to know
 * whether one is still there and, for an agent that cannot be given the id
 * of a new one (Codex, Cursor CLI), which one a session is in.
 * Nothing here writes to an agent's folders. Of a conversation nothing is
 * read but the first line of a Codex session file, which names its id and
 * folder, and a Cursor chat's small `meta.json`, which names its folder,
 * start, and whether it has a message; a chat's title in it is never kept
 * or logged (see docs/architecture.md, "Going back to a conversation").
 *
 * Everything is synchronous: an existence check runs once per agent that is
 * opened again, and a search runs once per worktree at quit, within a time
 * budget.
 */

type Environment = Record<string, string | undefined>;

/**
 * Where an agent keeps its conversations, from its `resume` in the agent
 * registry: its folder variable when that is a full path, else its
 * `xdgFolder` in `XDG_CONFIG_HOME` when it has one and that is a full path,
 * else its folder in the home folder.
 */
export function conversationFolder(conversations: AgentResume["conversations"], environment: Environment, home: string): string {
	const configured = environment[conversations.folderVariable]?.trim();
	if (configured && isAbsolute(configured)) return configured;
	const xdg = environment.XDG_CONFIG_HOME?.trim();
	if (conversations.xdgFolder !== undefined && xdg && isAbsolute(xdg)) return join(xdg, conversations.xdgFolder);
	return join(home, conversations.folder);
}

/** Claude Code's configuration folder: `CLAUDE_CONFIG_DIR` when it is a full path, else `~/.claude`. */
export function claudeConfigFolder(environment: Environment, home: string): string {
	return conversationFolder(agentById("claude").resume!.conversations, environment, home);
}

/** Codex's home folder: `CODEX_HOME` when it is a full path, else `~/.codex`. */
export function codexHomeFolder(environment: Environment, home: string): string {
	return conversationFolder(agentById("codex").resume!.conversations, environment, home);
}

/** The names in a folder, or none when it cannot be read. */
function namesIn(folder: string): string[] {
	try {
		return readdirSync(folder);
	} catch {
		return [];
	}
}

/** Whether `<home>/sessions/<any folder>/<id>/summary.json` is there, as Grok Build writes it once it starts. False when the folder cannot be read. */
export function grokConversationExists(id: string, homeFolder: string): boolean {
	if (!isConversationId(id)) return false;
	const sessions = join(homeFolder, "sessions");
	// Beside the folders of each working folder, `sessions` holds files such as session_search.sqlite, which have no such path.
	return namesIn(sessions).some(folder => existsSync(join(sessions, folder, id, "summary.json")));
}

/** Whether `<config>/chats/<any folder>/<id>/meta.json` is there, as Cursor CLI writes it for a chat. False when the folder cannot be read. */
export function cursorConversationExists(id: string, configFolder: string): boolean {
	if (!isConversationId(id)) return false;
	const chats = join(configFolder, "chats");
	return namesIn(chats).some(folder => existsSync(join(chats, folder, id, "meta.json")));
}

/** Whether `<config>/projects/<any folder>/<id>.jsonl` is there. False when the folder cannot be read. */
export function claudeConversationExists(id: string, configFolder: string): boolean {
	if (!isConversationId(id)) return false;
	const projects = join(configFolder, "projects");
	return namesIn(projects).some(project => existsSync(join(projects, project, `${id}.jsonl`)));
}

/** Whether `<home>/projects/<any folder>/chats/<id>.jsonl` is there, as Qwen Code writes it with a first message; its `<id>.runtime.json` alone is not a conversation. False when the folder cannot be read. */
export function qwenConversationExists(id: string, homeFolder: string): boolean {
	if (!isConversationId(id)) return false;
	const projects = join(homeFolder, "projects");
	return namesIn(projects).some(project => existsSync(join(projects, project, "chats", `${id}.jsonl`)));
}

/** Whether `<agent folder>/sessions/<any folder>/<time>_<id>.jsonl` is there, as Pi writes it with a first message; the name is compared in lower case. False when the folder cannot be read. */
export function piConversationExists(id: string, agentFolder: string): boolean {
	if (!isConversationId(id)) return false;
	const sessions = join(agentFolder, "sessions");
	const ending = `_${id.toLowerCase()}.jsonl`;
	return namesIn(sessions).some(folder => namesIn(join(sessions, folder)).some(name => name.toLowerCase().endsWith(ending)));
}

const DIGITS = (length: number) => new RegExp(`^\\d{${length}}$`);
const YEAR = DIGITS(4);
const TWO = DIGITS(2);

/** The day folders of Codex's sessions, `<home>/sessions/YYYY/MM/DD`, as `YYYY-MM-DD` and path, oldest first. */
function dayFolders(homeFolder: string): { day: string; path: string }[] {
	const sessions = join(homeFolder, "sessions");
	const days: { day: string; path: string }[] = [];
	for (const year of namesIn(sessions).filter(name => YEAR.test(name)).sort()) {
		for (const month of namesIn(join(sessions, year)).filter(name => TWO.test(name)).sort()) {
			for (const day of namesIn(join(sessions, year, month)).filter(name => TWO.test(name)).sort()) {
				days.push({ day: `${year}-${month}-${day}`, path: join(sessions, year, month, day) });
			}
		}
	}
	return days;
}

/** Whether `<home>/sessions/<y>/<m>/<d>/rollout-*-<id>.jsonl` is there. False when the folder cannot be read. */
export function codexConversationExists(id: string, homeFolder: string): boolean {
	if (!isConversationId(id)) return false;
	const ending = `-${id.toLowerCase()}.jsonl`;
	// Newest first: a conversation that is resumed is most likely a recent one.
	return dayFolders(homeFolder).reverse().some(({ path }) => namesIn(path).some(name => name.startsWith("rollout-") && name.toLowerCase().endsWith(ending)));
}

const PIECE = 64 * 1024;
const FIRST_LINE_LIMIT = 1024 * 1024;

/** Read a file from its start into `buffer` until it is full or the file ends. The number of bytes read. */
function fillFrom(descriptor: number, buffer: Buffer): number {
	let length = 0;
	while (length < buffer.length) {
		const read = readSync(descriptor, buffer, length, buffer.length - length, length);
		if (read === 0) break;
		length += read;
	}
	return length;
}

/** The first line of a file, or null when it cannot be read or is longer than `FIRST_LINE_LIMIT`. */
function firstLine(path: string): string | null {
	let descriptor: number;
	try {
		descriptor = openSync(path, "r");
	} catch {
		return null;
	}
	try {
		const pieces: Buffer[] = [];
		let length = 0;
		while (length < FIRST_LINE_LIMIT) {
			const piece = Buffer.allocUnsafe(PIECE);
			const read = readSync(descriptor, piece, 0, PIECE, length);
			if (read === 0) break;
			const end = piece.subarray(0, read).indexOf(10);
			if (end >= 0) {
				pieces.push(piece.subarray(0, end));
				return Buffer.concat(pieces).toString("utf8");
			}
			pieces.push(piece.subarray(0, read));
			length += read;
		}
		// A file of one line, with no line break at its end, is read whole.
		return length < FIRST_LINE_LIMIT && length > 0 ? Buffer.concat(pieces).toString("utf8") : null;
	} catch {
		return null;
	} finally {
		closeSync(descriptor);
	}
}

/** What a search at quit is given: the agent's folder, the session's working folder, its start (ms), ids not to take, and its time. */
export interface ConversationSearch {
	folder: string;
	cwd: string;
	since: number;
	taken: ReadonlySet<string>;
	budget?: number;
	now?: () => number;
	/** When given, only a conversation started at or before this time (ms) fits. */
	until?: number;
	/** Null when more than one conversation fits, not the newest: for an agent typed into a terminal, whose rivals the app cannot see end. */
	unique?: boolean;
}

/** Whether a conversation's start fits a search: at or after `since`, and at or before `until` when given. */
function startedWithin(time: number, since: number, until: number | undefined): boolean {
	return time >= since && time <= (until ?? Infinity);
}

/** The local date of a time, as `YYYY-MM-DD`, as Codex names its day folders. */
function localDay(time: number): string {
	const date = new Date(time);
	return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

const DAY_MILLISECONDS = 24 * 60 * 60 * 1000;

/**
 * Whether a Codex session file's `source` and `originator` are those of the
 * interactive terminal. Codex terminals write `source` "cli" (seen from
 * 0.144.6 to 0.169.0 on Linux), or "vscode" (seen in 0.159.0, 0.174.0, and
 * 0.177.4), as the editor and desktop apps do, since the terminal talks to a shared app server; then
 * only its `originator` "codex-tui" tells it apart from them ("Codex
 * Desktop" and others).
 */
function isTerminalSource(source: unknown, originator: unknown): boolean {
	return source === "cli" || (source === "vscode" && originator === "codex-tui");
}

/** What a Codex session file's first line says about it, when it is an interactive conversation of its own. */
function interactiveConversation(line: string): { id: string; cwd: string; startedAt: number } | null {
	let data: unknown;
	try {
		data = JSON.parse(line);
	} catch {
		return null;
	}
	if (typeof data !== "object" || data === null) return null;
	const { type, payload } = data as { type?: unknown; payload?: unknown };
	if (type !== "session_meta" || typeof payload !== "object" || payload === null) return null;
	const { id, cwd, timestamp, source, originator, parent_thread_id: parent } = payload as Record<string, unknown>;
	// A subagent's source is an object and it has a parent; `exec` and editor runs are not a terminal's.
	if (!isTerminalSource(source, originator) || (parent !== undefined && parent !== null)) return null;
	if (!isConversationId(id) || typeof cwd !== "string" || typeof timestamp !== "string") return null;
	const startedAt = Date.parse(timestamp);
	return Number.isFinite(startedAt) ? { id, cwd, startedAt } : null;
}

/**
 * The newest interactive Codex conversation started in `cwd` at or after
 * `since` (ms): a session file whose first line is of type session_meta,
 * with that cwd, the source of the interactive terminal (`isTerminalSource`),
 * no parent thread, and an id that is a UUID and not in `taken`. Only files in day
 * folders from the day before `since` on are opened. Stops, with what it
 * has, once `budget` ms passed. Null when none.
 */
export function findCodexConversation(options: ConversationSearch): string | null {
	const { fits, whole } = scanCodex(options);
	// Out of time: what was found so far, except for a search that must see every rival.
	if (!whole) return options.unique ? null : newestOf(fits, false);
	return newestOf(fits, options.unique);
}

/**
 * Every interactive Codex conversation started in `cwd` at or after
 * `since` (ms), and at or before `until` when given, with an id not in
 * `taken`, by the same rules as `findCodexConversation`, with its start.
 * Null when `budget` ms ran out before every file was read, so a caller
 * that must see them all never gets a part.
 */
export function listCodexConversations(options: ConversationSearch): Started[] | null {
	const { fits, whole } = scanCodex(options);
	return whole ? fits.map(({ id, time }) => ({ id, startedAt: time })) : null;
}

/** The Codex conversations that fit a search, newest file first, and whether every file was read before `budget` ms ran out. */
function scanCodex(options: ConversationSearch): { fits: Fit[]; whole: boolean } {
	const { folder: homeFolder, since, budget = 150, now = Date.now } = options;
	const started = now();
	const late = () => now() - started >= budget;
	const fits: Fit[] = [];
	if (late()) return { fits, whole: false };
	for (const file of codexFiles(homeFolder, localDay(since - DAY_MILLISECONDS))) {
		if (late()) return { fits, whole: false };
		const found = codexFit(file, options);
		if (found !== null) fits.push(found);
	}
	return { fits, whole: true };
}

/** A Codex session file's conversation, when it fits the search. */
function codexFit(file: string, options: ConversationSearch): Fit | null {
	const line = firstLine(file);
	const found = line === null ? null : interactiveConversation(line);
	if (found === null || found.cwd !== options.cwd || !startedWithin(found.startedAt, options.since, options.until) || options.taken.has(found.id)) return null;
	return { id: found.id, time: found.startedAt, key: file };
}

/** A conversation that fits a search: its id, its start, and what breaks a tie. */
interface Fit {
	id: string;
	time: number;
	key: string;
}

/** The id of the newest of `fits`, or null when none, or when `unique` and two differ. */
function newestOf(fits: readonly Fit[], unique: boolean | undefined): string | null {
	let best: Fit | null = null;
	for (const fit of fits) {
		if (unique && best !== null && best.id !== fit.id) return null;
		if (isNewest(fit.time, fit.key, best)) best = fit;
	}
	return best?.id ?? null;
}

/** Codex's session files in the day folders from `first` (`YYYY-MM-DD`) on. */
function codexFiles(homeFolder: string, first: string): string[] {
	const files: string[] = [];
	for (const { day, path } of dayFolders(homeFolder)) {
		if (day < first) continue;
		for (const name of namesIn(path)) if (name.startsWith("rollout-") && name.endsWith(".jsonl")) files.push(join(path, name));
	}
	// Newest first by name, which starts with the time, so the budget is spent on the likeliest files.
	files.sort((one, other) => (one < other ? 1 : one > other ? -1 : 0));
	return files;
}

/** Whether a conversation started at `time` is newer than the best so far: later, or as late with a later `key`, so a tie is settled the same way each time. */
export function isNewest(time: number, key: string, best: { time: number; key: string } | null): boolean {
	return best === null || time > best.time || (time === best.time && key > best.key);
}

const META_LIMIT = 64 * 1024;

/** What a Cursor chat's `meta.json` says about it, when it is a chat with a message. */
function cursorChat(path: string): { cwd: string; createdAt: number } | null {
	let descriptor: number;
	try {
		descriptor = openSync(path, "r");
	} catch {
		return null;
	}
	let text: string;
	try {
		const buffer = Buffer.allocUnsafe(META_LIMIT + 1);
		const length = fillFrom(descriptor, buffer);
		// Larger than any meta.json Cursor writes: not one to trust.
		if (length > META_LIMIT) return null;
		text = buffer.subarray(0, length).toString("utf8");
	} catch {
		return null;
	} finally {
		closeSync(descriptor);
	}
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		return null;
	}
	if (typeof data !== "object" || data === null) return null;
	// Only the fields used are read; the title is left alone.
	const { cwd, createdAtMs, hasConversation, isSubagent } = data as Record<string, unknown>;
	// A subagent's chat is not the terminal's: Cursor's own list of chats leaves it out too.
	if (isSubagent === true || hasConversation !== true || typeof cwd !== "string" || typeof createdAtMs !== "number" || !Number.isFinite(createdAtMs)) return null;
	return { cwd, createdAt: createdAtMs };
}

/** A folder with every link followed, or itself when that cannot be read. */
function realFolder(folder: string): string {
	try {
		return realpathSync(folder);
	} catch {
		return folder;
	}
}

/**
 * The newest Cursor CLI chat started in `cwd` at or after `since` (ms): a
 * folder `<config>/chats/<md5 of the working folder>/<uuid>/` whose
 * `meta.json` has that `cwd`, `hasConversation` true (a chat that got a
 * message, which Cursor sets while it still runs), no `isSubagent` true,
 * a `createdAtMs` at or
 * after `since`, and whose id is not in `taken`. Cursor names the folder
 * after the working folder as the agent sees it, with links followed, so
 * both that and `cwd` as given are tried. The chat folders are in no order,
 * so a search that runs out of `budget` ms finds nothing rather than an
 * older chat. Null when none.
 */
export function findCursorConversation(options: ConversationSearch): string | null {
	return newestInPlaces(options, place => join(options.folder, "chats", createHash("md5").update(place).digest("hex")), (chats, id) => cursorChat(join(chats, id, "meta.json")));
}

/**
 * The newest conversation that fits a search, for an agent that keeps one
 * folder of conversations for each working folder (`folderOf`), the cwd's
 * own and the one with links followed. Null when none, when `unique` and
 * two fit, or when `budget` ms ran out.
 */
function newestInPlaces(options: ConversationSearch, folderOf: (place: string) => string, read: (folder: string, id: string) => { cwd: string; createdAt: number } | null): string | null {
	const { cwd, budget = 150, now = Date.now } = options;
	const started = now();
	const late = () => now() - started >= budget;
	const places = [...new Set([realFolder(cwd), resolve(cwd)])];
	const fits: Fit[] = [];
	for (const place of places) {
		const folder = folderOf(place);
		const found = conversationsIn(folder, places, options, late, id => read(folder, id));
		if (found === null) return null;
		fits.push(...found);
	}
	return newestOf(fits, options.unique);
}

/**
 * The conversations in one folder, one folder each, that fit a search:
 * started in one of `places` at or after `since` (and at or before
 * `until` when given), with an id not in `taken`. `read` reads one
 * conversation's start and folder. Null once `late`.
 */
function conversationsIn(folder: string, places: readonly string[], search: ConversationSearch, late: () => boolean, read: (id: string) => { cwd: string; createdAt: number } | null): Fit[] | null {
	const found: Fit[] = [];
	for (const id of namesIn(folder)) {
		if (late()) return null;
		if (!isConversationId(id) || search.taken.has(id)) continue;
		const conversation = read(id);
		if (conversation === null || !places.includes(conversation.cwd) || !startedWithin(conversation.createdAt, search.since, search.until)) continue;
		found.push({ id, time: conversation.createdAt, key: id });
	}
	return found;
}

const SUMMARY_LIMIT = 4 * 1024 * 1024;

/** A file's text, or null when it cannot be read or is larger than `limit` bytes. */
function smallFile(path: string, limit: number): string | null {
	let descriptor: number;
	try {
		descriptor = openSync(path, "r");
	} catch {
		return null;
	}
	try {
		// Sized by the file, so a small file does not take a buffer of the whole limit.
		const size = fstatSync(descriptor).size;
		if (size > limit) return null;
		const buffer = Buffer.allocUnsafe(Math.min(size, limit) + 1);
		const length = fillFrom(descriptor, buffer);
		// It grew while it was read: not whole, so not read.
		return length > size ? null : buffer.subarray(0, length).toString("utf8");
	} catch {
		return null;
	} finally {
		closeSync(descriptor);
	}
}

/** What a Grok Build `summary.json` says of a conversation: its id, working folder, and start. */
function grokSummary(path: string): { id: string; cwd: string; createdAt: number } | null {
	const text = smallFile(path, SUMMARY_LIMIT);
	if (text === null) return null;
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		return null;
	}
	if (typeof data !== "object" || data === null) return null;
	// Only the fields used are read; the summary and title are left alone.
	const { info, created_at: created } = data as Record<string, unknown>;
	if (typeof info !== "object" || info === null || typeof created !== "string") return null;
	const { id, cwd } = info as Record<string, unknown>;
	const createdAt = Date.parse(created);
	if (!isConversationId(id) || typeof cwd !== "string" || !Number.isFinite(createdAt)) return null;
	return { id, cwd, createdAt };
}

/**
 * The newest Grok Build conversation started in `cwd` at or after `since`
 * (ms): a folder `<home>/sessions/<cwd, URI encoded>/<uuid>/` whose
 * `summary.json` names that id and `cwd` in its `info` and a `created_at`
 * at or after `since`, and whose id is not in `taken`. Verified with Grok
 * Build 1.0.92. Null when none, or when `budget` ms ran out.
 */
export function findGrokConversation(options: ConversationSearch): string | null {
	return newestInPlaces(options, place => join(options.folder, "sessions", encodeURIComponent(place)), (sessions, id) => {
		const summary = grokSummary(join(sessions, id, "summary.json"));
		return summary !== null && summary.id === id ? summary : null;
	});
}

/** A running agent's process, as the per-process lookups need it. */
export interface ConversationProcess {
	pid: number;
	/** When it started, as text: as /proc counts it (clock ticks after boot), or its creation FILETIME on Windows, as Claude Code writes either. */
	startTicks: string;
	cwd: string;
}

const PROCESS_FILE_LIMIT = 64 * 1024;

/**
 * The conversation a running Claude Code process is in, from
 * `<config>/sessions/<pid>.json`, which it writes for each interactive
 * process while it runs and updates when the conversation changes. Only
 * that one file is opened, never the folder listed. Taken only when the
 * file names the same pid, kind `interactive`, the same start (`procStart`,
 * so a file left by a crash for a pid used again does not count), the same
 * working folder, and a UUID. Verified with Claude Code 2.1.332 and
 * 2.1.346 on Linux, and 2.1.358 on Windows; any other shape is no answer.
 */
export function claudeConversationOfProcess(process: ConversationProcess, configFolder: string): string | null {
	if (!Number.isInteger(process.pid) || process.pid <= 0) return null;
	const text = smallFile(join(configFolder, "sessions", `${process.pid}.json`), PROCESS_FILE_LIMIT);
	if (text === null) return null;
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch {
		return null;
	}
	if (typeof data !== "object" || data === null) return null;
	const { pid, kind, procStart, cwd, sessionId } = data as Record<string, unknown>;
	if (pid !== process.pid || kind !== "interactive" || procStart !== process.startTicks || cwd !== process.cwd || !isConversationId(sessionId)) return null;
	return sessionId;
}

/** Whether a conversation is still there, for each layout of conversation folders an agent of the registry uses. */
export const conversationExists: Record<ConversationStore, (id: string, folder: string) => boolean> = {
	"claude-projects": claudeConversationExists,
	"codex-sessions": codexConversationExists,
	"grok-sessions": grokConversationExists,
	"cursor-chats": cursorConversationExists,
	"qwen-projects": qwenConversationExists,
	"pi-sessions": piConversationExists,
};

/** The search at quit, for each layout of an agent whose id is not known when it starts. */
export const conversationFinders: Partial<Record<ConversationStore, (options: ConversationSearch) => string | null>> = {
	"codex-sessions": findCodexConversation,
	"cursor-chats": findCursorConversation,
};

/** The search at quit for an agent typed into a terminal, for each layout: those above, and Grok Build's, whose id the app gives only when it starts it. */
export const typedConversationFinders: Partial<Record<ConversationStore, (options: ConversationSearch) => string | null>> = {
	...conversationFinders,
	"grok-sessions": findGrokConversation,
};

/** Every conversation that fits a search, with its start, for each layout whose sessions of one worktree are told apart by when they started (see ./conversation-matching.ts). */
export const conversationLists: Partial<Record<ConversationStore, (options: ConversationSearch) => Started[] | null>> = {
	"codex-sessions": listCodexConversations,
};

/** The exact lookup of a running process's conversation, for each layout that has one. */
export const conversationOfProcess: Partial<Record<ConversationStore, (process: ConversationProcess, folder: string) => string | null>> = {
	"claude-projects": claudeConversationOfProcess,
};
