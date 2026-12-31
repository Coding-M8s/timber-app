/**
 * The crew folders of the app's terminal sessions, and the questions agents
 * leave there with `timber crew ask` (issue 1235; see ../shared/crew.ts).
 *
 * - The app, never the session host, makes one folder for each session it
 *   starts, under /tmp with `mkdtemp` and mode 0700, so a session kept by any
 *   host version has it in its environment. On Windows they go under
 *   %LOCALAPPDATA%\timber-app\crew, which only the person, SYSTEM, and
 *   Administrators may open (issue 1591; see ./windows-crew-folder.ts).
 * - At each launch, the copy that owns the sessions removes the folders a
 *   killed or crashed run left behind (issue 1591).
 * - While the app can show a question it keeps an `app` file there and touches
 *   it every 2 seconds. It reads requests, refuses what it will not take, and
 *   writes at most one reply for each, so the first answer wins. It never
 *   changes or removes a request.
 * - While a `send` or `delegate` waits for the person, a note beside it says
 *   why (issue 1555). It is rewritten only when that changes, and removed with
 *   the reply or once the request is gone.
 * - A session that ends loses its folder. A kept one keeps it over a quit, and
 *   only kept ones are recorded, in `mapFile`, for the next run to take up.
 * - A request is only a request from some program of this user. Its text is
 *   shown as plain text and nothing in it is run.
 * - A worker's report (issue 1242) is a file in the same folder, read at each
 *   beat and before the folder goes, never following a link.
 * - A folder that goes is listed one last time, so a reply its command already
 *   received is not given again to the next orchestrator (issue 1249).
 * - The orchestrator's commands (issue 1238), and any session's `add` (issue
 *   1343), go to `command`, which is never waited for: a beat must keep
 *   touching the `app` files while it works.
 * - The `app` file stays while Orchestration is off (issue 1343), so a command
 *   is told that it is off, not that no app runs.
 */
import { randomBytes } from "node:crypto";
import { chmodSync, closeSync, constants, fstatSync, linkSync, lstatSync, mkdtempSync, openSync, readFileSync, readSync, readdirSync, renameSync, rmSync, unlinkSync, utimesSync, writeFileSync, type Stats } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import {
	CREW_FOLDER_PREFIX, CREW_NOTE_LIMIT, CREW_OFF, CREW_QUESTION_LIMIT, CREW_RECORD_LIMIT, type CrewAnswerRequest, type CrewAnswerResult, type CrewAnswerer, type CrewQuestion, type CrewQuestionJudgment,
	type CrewCommandRequest, type CrewRequestReading, HELD_FOR_ORCHESTRATOR, NOT_ORCHESTRATOR, REPORT_FILE, REPORT_LIMIT, answeredAlready, crewAnswerFile, crewAppFile, crewNoteFile, crewRefusalFile, crewRequestId,
	parseCrewRequest, reportText, whyNotAnswer,
} from "../shared/crew";
import { messageOf } from "../shared/error-message";
import { MOVED_ORCHESTRATOR } from "../shared/orchestrator";
import { isFields } from "../shared/timber-record";
import { type FindWaitingAsks, createWaitingAsks } from "./crew-waiting";
import { lockWindowsCrewRoot, windowsCrewRoot } from "./windows-crew-folder";

/** How often the folders are read and the `app` files touched. */
export const CREW_BEAT_MILLISECONDS = 2000;

/**
 * How long after its command was last seen waiting a question leaves the card.
 * One run of the command waits 100 seconds, and the agent takes a moment to
 * run it again.
 */
export const CREW_ENDED_MILLISECONDS = 30_000;

/** How lately a folder's `app` file was touched when a running copy of the app holds it. */
const LIVE_MILLISECONDS = 10 * CREW_BEAT_MILLISECONDS;

/** What the crew reads of a running session. */
export interface CrewSession {
	repository: string;
	worktree: string;
	/** The worktree's path. */
	path: string;
	name: string;
	/** It is the repository's orchestrator, and its agent runs (issue 1238). */
	orchestrator?: boolean;
	/** Another session took over from it as the orchestrator (issue 1557). */
	moved?: true;
}

export interface CrewAsksDependencies {
	/** Where the folders are made: /tmp, where every agent's sandbox on Linux lets it read and write, and on Windows the folder `windowsCrewRoot` names. */
	root?: string;
	/**
	 * Make `root` ready before the first folder, and say why it cannot be used,
	 * or null. On Windows it is made and kept to the person (issue 1591).
	 */
	prepareRoot?: (root: string) => string | null;
	/** Where kept sessions' folders are recorded. */
	mapFile: string;
	/** A running session by its id, or null. */
	session(id: string): CrewSession | null;
	/**
	 * Act on one of the orchestrator's commands, or an `add`: the reply file's text, or null
	 * while there is none yet, to be asked again at the next beat. Left out,
	 * only questions are answered.
	 */
	command?(caller: CrewCaller, request: CrewCommandRequest): Promise<string | null>;
	/** Why a `send` or `delegate` with no reply waits for the person, or null (issue 1555). */
	note?(caller: CrewCaller, request: CrewCommandRequest): Promise<string | null>;
	/** The requests a session's folder holds now, answered or not. One gone was received. */
	present?(caller: CrewCaller, ids: ReadonlySet<string>): void | Promise<void>;
	/** Whether Orchestration is on. While it is off, a new question is refused, and `command` says so to the rest. */
	enabled(): boolean | Promise<boolean>;
	/** The questions that wait changed. */
	onChange(questions: CrewQuestion[]): void;
	/** Who may answer a question now (issue 1242). Left out, the person may. */
	judge?(question: CrewQuestion): Promise<CrewQuestionJudgment>;
	/** A question was answered. */
	answered?(question: CrewQuestion, from: CrewAnswerer, text: string): Promise<void>;
	/** A session's worker wrote its report, or wrote it again. */
	report?(place: Place, text: string): Promise<void>;
	waiting?: FindWaitingAsks;
	platform?: NodeJS.Platform;
	now?: () => number;
	/** Tests pass 0 to beat only when asked. */
	beatMilliseconds?: number;
}

/** Where a session works: its repository and its worktree, each by its path. */
export interface Place {
	repository: string;
	path: string;
}

/** The session that sent a command, in its repository. */
export interface CrewCaller {
	session: string;
	repository: string;
}

export interface CrewAsks {
	/** Whether the app holds a session's folder: it runs, or is kept. */
	has(session: string): boolean;
	/** Make a session's folder, before its program starts, and answer its path; null where there is none. */
	add(session: string): string | null;
	/** The session is kept by the session host: record its folder for the next run. */
	keep(session: string): void;
	/** Take up the folder of a kept session found at the host; null without one. */
	adopt(session: string): string | null;
	/** The session is over: its folder and questions go. */
	remove(session: string): void;
	/** The app lets go of the session: a kept one keeps its folder, without `app`; any other loses it. */
	release(session: string): void;
	/** Another copy of the app took the session: nothing of it is touched any more. */
	abandon(session: string): void;
	/** A shell took over from the session's agent: what it asked and no longer waits for leaves the card. */
	agentEnded(session: string): void;
	/** Remove the recorded folders of sessions that are not alive, and those a killed or crashed run left. Only the copy that owns the sessions asks. */
	cleanup(alive: ReadonlySet<string>): void;
	/** Read the folders and touch the `app` files now. */
	beat(): Promise<void>;
	questions(): CrewQuestion[];
	/** Resolves once every report read so far, and what a folder that went still held, is saved. */
	reportsSaved(): Promise<void>;
	answer(request: CrewAnswerRequest, from?: CrewAnswerer): Promise<CrewAnswerResult>;
	stop(): void;
}

interface Asked {
	text: string;
	askedAt: number;
	file: string;
}

interface Tracked {
	folder: string;
	kept: boolean;
	agentGone: boolean;
	/** The requests with no reply, by id. */
	open: Map<string, Asked>;
	/** When each question's command was last seen waiting in this run. */
	seen: Map<string, number>;
	/** The questions that left the card with their command, kept over a restart. */
	cleared: Set<string>;
	/** Who answered each question this run. */
	answered: Map<string, CrewAnswerer>;
	/** Who may answer each open question, as last judged. */
	judged: Map<string, CrewQuestionJudgment>;
	/** Where it works, known while it ran, so its report is kept also once it is gone. */
	place: Place | null;
	/** The report as last read: its time and size. */
	reported: string;
	/** The questions a command waits for now, or null when that cannot be told. */
	waiting: Set<string> | null;
	/** Whether this run wrote the `app` file, so one an older run left, which may list fewer commands, is written over. */
	announced: boolean;
	/** The commands being acted on, by id. */
	acting: Set<string>;
	/**
	 * It sent an `add` in this run, so `present` is told of its requests and a
	 * reply it read is forgotten. After a restart, the folder's going does that.
	 */
	added: boolean;
}

/** What the map file holds of one kept session. */
interface Recorded {
	folder: string;
	cleared: string[];
	/** Left out by an older version of the app. */
	place?: Place;
}

const tracked = (folder: string, kept: boolean, cleared: readonly string[] = [], place: Place | null = null): Tracked => ({
	folder, kept, agentGone: false, open: new Map(), seen: new Map(), cleared: new Set(cleared), answered: new Map(), judged: new Map(), place, reported: "", waiting: null, announced: false, acting: new Set(), added: false,
});

const appOf = (folder: string) => join(folder, "app");
const replyOf = (folder: string, id: string) => join(folder, `${id}.reply.json`);
const noteOf = (folder: string, id: string) => join(folder, `${id}.note.json`);
const NOTE_FILE = /^([0-9a-f]{32})\.note\.json$/;

function removeFile(path: string): void {
	try {
		unlinkSync(path);
	} catch {
		// Gone already.
	}
}

function removeFolder(folder: string): void {
	try {
		rmSync(folder, { recursive: true, force: true });
	} catch {
		// A folder left behind is private and holds nothing that runs.
	}
}

/** Write a whole file at once, under a name of its own first. */
function writeWhole(path: string, text: string): void {
	const temporary = join(dirname(path), `.${randomBytes(8).toString("hex")}.tmp`);
	try {
		writeFileSync(temporary, text, { mode: 0o600, flag: "wx" });
		renameSync(temporary, path);
	} finally {
		removeFile(temporary);
	}
}

/** Put a reply in place when there is none; false when there is one, so the first answer wins. */
function writeReply(folder: string, id: string, text: string): boolean {
	const temporary = join(folder, `.${randomBytes(8).toString("hex")}.tmp`);
	try {
		writeFileSync(temporary, text, { mode: 0o600, flag: "wx" });
		linkSync(temporary, replyOf(folder, id));
		return true;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
		throw error;
	} finally {
		removeFile(temporary);
	}
}

/** The first bytes of a regular file, and what is known of it; null without one. Never follows a link, and never waits on a pipe. */
function readHead(path: string, limit: number): { head: Buffer; info: Stats } | null {
	let file: number | null = null;
	try {
		file = openSync(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
		const info = fstatSync(file);
		if (!info.isFile()) return null;
		const head = Buffer.alloc(Math.min(info.size, limit));
		return { head: head.subarray(0, readSync(file, head, 0, head.length, 0)), info };
	} catch {
		return null;
	} finally {
		if (file !== null) closeSync(file);
	}
}

/** A folder's report as it is kept, and what tells its file apart; null without one. */
function readReport(folder: string): { mark: string; at: number; text: string } | null {
	const read = readHead(join(folder, REPORT_FILE), REPORT_LIMIT);
	if (read === null) return null;
	const { head, info } = read;
	const text = reportText(head, info.size);
	return text === null ? null : { mark: `${info.mtimeMs} ${info.size}`, at: info.mtimeMs, text };
}

/** Write, replace or remove the note beside an open request, as its reason is now; null for none. */
function keepNote(folder: string, id: string, reason: string | null): void {
	const path = noteOf(folder, id);
	if (reason === null) return removeFile(path);
	const text = crewNoteFile(id, reason);
	if (readHead(path, CREW_NOTE_LIMIT)?.head.toString("utf8") === text) return;
	try {
		writeWhole(path, text);
	} catch {
		// The request is held all the same; the next beat tries again.
	}
}

/** Remove the notes whose request is gone or has its reply. */
function sweepNotes(folder: string, names: readonly string[], present: ReadonlySet<string>): void {
	for (const name of names) {
		const id = NOTE_FILE.exec(name)?.[1];
		if (id !== undefined && (!present.has(id) || names.includes(`${id}.reply.json`))) removeFile(join(folder, name));
	}
}

/**
 * The ids of the requests a folder holds, read at once before it goes; null
 * when one cannot be read, as it may be any of them. Never follows a link.
 */
function lastRequests(folder: string, session: string): Set<string> | null {
	try {
		const ids = new Set<string>();
		for (const name of readdirSync(folder).filter(each => !each.startsWith(".") && each.endsWith(".request.json"))) {
			const file = openSync(join(folder, name), constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
			try {
				if (!fstatSync(file).isFile()) continue;
				const head = Buffer.alloc(CREW_RECORD_LIMIT);
				const reading = parseCrewRequest(head.subarray(0, readSync(file, head, 0, head.length, 0)).toString("utf8"), session);
				if (reading.kind !== "ignored") ids.add(reading.id);
			} finally {
				closeSync(file);
			}
		}
		return ids;
	} catch {
		return null;
	}
}

/** A request file's reading, and when it was left; null for anything that is not a readable regular file. */
async function readRequest(path: string, session: string): Promise<{ reading: CrewRequestReading; askedAt: number } | null> {
	// Never follows a link, and never waits on a pipe.
	const file = await open(path, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0)).catch(() => null);
	if (file === null) return null;
	try {
		const info = await file.stat();
		if (!info.isFile()) return null;
		const large = info.size > CREW_RECORD_LIMIT;
		const buffer = Buffer.alloc(large ? 4096 : info.size);
		const { bytesRead } = await file.read(buffer, 0, buffer.length, 0);
		const text = buffer.subarray(0, bytesRead).toString("utf8");
		if (!large) return { reading: parseCrewRequest(text, session), askedAt: info.mtimeMs };
		const id = crewRequestId(text);
		return { reading: id === null ? { kind: "ignored" } : { kind: "refused", id, reason: "The request is over 128 KiB." }, askedAt: info.mtimeMs };
	} catch {
		return null;
	} finally {
		await file.close();
	}
}

/**
 * Whether a folder, never followed if it is a link, is private as this app
 * makes its crew folders: the user's with mode 0700. Windows has no owner or
 * mode here: its crew parent is the person's alone, and all in it inherits that.
 */
function privateFolder(info: Stats, windows: boolean): boolean {
	if (!info.isDirectory() || info.isSymbolicLink()) return false;
	return windows || (info.uid === process.getuid?.() && (info.mode & 0o777) === 0o700);
}

/**
 * Whether this launch knows every session the host keeps, so that the folders
 * of the others may go: no other copy of the app owns them, and the host
 * answered, or none listens, and none of them is of a version it cannot read.
 */
export function knowsKeptSessions(seen: { elsewhere: boolean; attached: boolean; hostListens: boolean; otherVersion: boolean; foreign: number }): boolean {
	return !seen.elsewhere && (seen.attached || !seen.hostListens) && !seen.otherVersion && seen.foreign === 0;
}

/** The questions waited for in one folder: none where no command was seen, null where that cannot be told. */
function waitingIn(waiting: Map<string, string[] | null> | null, folder: string): readonly string[] | null {
	if (waiting === null) return null;
	const texts = waiting.get(folder);
	return texts === undefined ? [] : texts;
}

export function createCrewAsks(dependencies: CrewAsksDependencies): CrewAsks {
	const {
		mapFile, session: sessionOf, enabled, onChange, platform = process.platform, now = Date.now, beatMilliseconds = CREW_BEAT_MILLISECONDS,
	} = dependencies;
	const windows = platform === "win32";
	const root = dependencies.root ?? (windows ? windowsCrewRoot() : "/tmp");
	const prepareRoot = dependencies.prepareRoot ?? (windows ? lockWindowsCrewRoot : () => null);
	/** Why `root` cannot be used, once it was made ready or found unusable; undefined before the first folder. */
	let rootProblem: string | null | undefined;
	const findWaiting = dependencies.waiting ?? createWaitingAsks({ platform });
	const sessions = new Map<string, Tracked>();
	/** The settings were read and say Orchestration is off. */
	let off = false;
	let told = "[]";
	let running: Promise<void> | null = null;
	let warned = false;
	/** The reports being saved, one after another. */
	let saving: Promise<void> = Promise.resolve();
	/** When the newest report heard from each worktree was written. */
	const newest = new Map<string, number>();

	/** Say once that something stopped a beat, not every 2 seconds. */
	function warnOnce(error: unknown): void {
		if (warned) return;
		warned = true;
		console.warn(`Could not read the crew folders: ${messageOf(error)}`);
	}

	function readMap(): Map<string, Recorded> {
		try {
			const value: unknown = JSON.parse(readFileSync(mapFile, "utf8"));
			if (!isFields(value) || !isFields(value.sessions)) return new Map();
			return new Map(Object.entries(value.sessions).flatMap(([id, entry]): [string, Recorded][] => {
				if (!isFields(entry) || typeof entry.folder !== "string") return [];
				const cleared = Array.isArray(entry.cleared) ? entry.cleared.filter((each): each is string => typeof each === "string") : [];
				const { repository, path } = entry;
				const place = typeof repository === "string" && typeof path === "string" ? { place: { repository, path } } : {};
				return [[id, { folder: entry.folder, cleared, ...place }]];
			}));
		} catch {
			return new Map();
		}
	}

	/** Change the map file, read again first, as another copy of the app may have written it. */
	function record(change: (map: Map<string, Recorded>) => void): void {
		const map = readMap();
		change(map);
		try {
			const sessions = [...map].map(([id, { place, ...entry }]) => [id, { ...entry, ...place }]);
			writeWhole(mapFile, `${JSON.stringify({ sessions: Object.fromEntries(sessions) })}\n`);
		} catch (error) {
			console.warn(`Could not record the crew folders: ${messageOf(error)}`);
		}
	}

	const recordSession = (id: string, known: Tracked) => record(map => map.set(id, { folder: known.folder, cleared: [...known.cleared], ...(known.place === null ? {} : { place: known.place }) }));

	/** Note where a running session works. */
	function place(id: string, known: Tracked): void {
		const running = known.place === null ? sessionOf(id) : null;
		if (running === null) return;
		known.place = { repository: running.repository, path: running.path };
		if (known.kept) recordSession(id, known);
	}

	/** Save a folder's report once it changed. */
	function hear(known: Pick<Tracked, "folder" | "place" | "reported">): void {
		const { place: at } = known;
		const read = at === null || dependencies.report === undefined ? null : readReport(known.folder);
		if (read === null || read.mark === known.reported) return;
		known.reported = read.mark;
		// Two sessions share a worktree: an older one's report does not replace a newer one.
		if (read.at < (newest.get(at!.path) ?? 0)) return;
		newest.set(at!.path, read.at);
		saving = saving.then(() => dependencies.report!(at!, read.text)).catch((error: unknown) => {
			// Read again at the next beat.
			known.reported = "";
			warnOnce(error);
		});
	}

	/** Say what a folder held as it went, so what its commands had received is known (issue 1249). */
	function tellLast(id: string, folder: string, at: Place | null): void {
		const ids = at === null || dependencies.present === undefined ? null : lastRequests(folder, id);
		if (ids === null) return;
		saving = saving.then(() => dependencies.present!({ session: id, repository: at!.repository }, ids)).catch(warnOnce);
	}

	/** Whether a recorded path is a folder this app could have made: the file outlives a restart, and `root` is shared. */
	function ours(folder: string): boolean {
		if (root === null || dirname(folder) !== root || !basename(folder).startsWith(CREW_FOLDER_PREFIX)) return false;
		try {
			return privateFolder(lstatSync(folder), windows);
		} catch {
			return false;
		}
	}

	/** Whether a folder's `app` file was touched lately, as a running copy of the app does every beat. */
	function touchedLately(folder: string): boolean {
		try {
			return Date.now() - lstatSync(appOf(folder)).mtimeMs < LIVE_MILLISECONDS;
		} catch {
			return false;
		}
	}

	/**
	 * Remove the folders a run left behind when it ended without letting go,
	 * killed or crashed (issue 1591): this app's, in `root`, that no session
	 * here holds and no kept session has recorded. One another copy of the app
	 * still touches is left alone. Nothing says where such a folder's session
	 * worked, so a report in it has nowhere to go.
	 */
	function removeLeftovers(): void {
		if (root === null) return;
		let names: string[];
		try {
			names = readdirSync(root);
		} catch {
			return;
		}
		const held = new Set([...sessions.values()].map(known => known.folder));
		for (const { folder } of readMap().values()) held.add(folder);
		for (const name of names) {
			const folder = join(root, name);
			if (name.startsWith(CREW_FOLDER_PREFIX) && !held.has(folder) && ours(folder) && !touchedLately(folder)) removeFolder(folder);
		}
	}

	/** Keep the `app` file there and touched. */
	function beatApp(id: string, known: Tracked): void {
		const path = appOf(known.folder);
		try {
			const at = new Date();
			try {
				if (!known.announced) throw new Error("not written by this run");
				utimesSync(path, at, at);
			} catch {
				writeWhole(path, crewAppFile(id));
				known.announced = true;
			}
		} catch {
			// The folder is gone, or cannot be written: Timber then says the app is not running.
		}
	}

	const questionOf = (id: string, known: Tracked, record: CrewSession, request: string, asked: Asked): CrewQuestion => ({
		session: id, id: request, repository: record.repository, worktree: record.worktree, path: record.path, name: record.name,
		text: asked.text, askedAt: asked.askedAt, waiting: known.waiting?.has(request) ?? null,
	});

	/** The questions of one session that wait for an answer. */
	function waitingOf(id: string, known: Tracked): CrewQuestion[] {
		const record = sessionOf(id);
		if (record === null) return [];
		return [...known.open]
			.filter(([request]) => !known.cleared.has(request) && !known.answered.has(request))
			.map(([request, asked]) => questionOf(id, known, record, request, asked));
	}

	/** Who may answer a question; the person when that cannot be told, so none is stuck. */
	const judge = async (question: CrewQuestion): Promise<CrewQuestionJudgment> => await dependencies.judge?.(question).catch((error: unknown) => {
		warnOnce(error);
		return {};
	}) ?? {};

	function questions(): CrewQuestion[] {
		const all = [...sessions].flatMap(([id, known]) => waitingOf(id, known).flatMap(question => {
			// One not judged yet waits a moment, so its answer controls never show and then go.
			const judged = known.judged.get(question.id);
			return judged === undefined && dependencies.judge !== undefined ? [] : [{ ...question, ...judged }];
		}));
		return all.sort((one, other) => one.askedAt - other.askedAt);
	}

	async function judgeAll(): Promise<void> {
		for (const [id, known] of sessions) {
			const judged = await Promise.all(waitingOf(id, known).map(async question => [question.id, await judge(question)] as const));
			known.judged = new Map(judged);
		}
	}

	function publish(): void {
		const next = questions();
		const text = JSON.stringify(next);
		if (text === told) return;
		told = text;
		onChange(next);
	}

	/** Refuse a request, unless something answered it already. */
	function refuse(folder: string, id: string, reason: string): void {
		try {
			writeReply(folder, id, crewRefusalFile(id, reason));
		} catch {
			// The command keeps waiting; the next beat tries again.
		}
	}

	const hasReply = (folder: string, id: string) => lstat(replyOf(folder, id)).then(() => true, () => false);

	/** The requests a session's folder holds. One that cannot be read may be any of them. */
	async function listRequests(id: string, known: Tracked) {
		const names = await readdir(known.folder).catch(() => null);
		if (names === null) return null;
		const files = names.filter(each => !each.startsWith(".") && each.endsWith(".request.json")).map(name => join(known.folder, name));
		const read = await Promise.all(files.map(async file => ({ file, request: await readRequest(file, id) })));
		const held = read.flatMap(({ file, request }) => request === null || request.reading.kind === "ignored" ? [] : [{ file, reading: request.reading, askedAt: request.askedAt }]);
		return { names, held, present: new Set(held.map(each => each.reading.id)), unreadable: read.some(each => each.request === null) };
	}

	/**
	 * Read a session's requests: refuse what the app will not take, and keep the
	 * questions with no reply. Answers the commands to act on, once every
	 * session's questions are read, so a `wait` sees them all.
	 */
	async function readRequests(id: string, known: Tracked): Promise<(() => void)[]> {
		const listed = await listRequests(id, known);
		if (listed === null) return [];
		const commands: (() => void)[] = [];
		const found: (Asked & { id: string })[] = [];
		known.added ||= listed.held.some(({ reading }) => reading.kind === "command" && reading.request.command === "add");
		for (const { file, reading, askedAt } of listed.held) {
			if (await hasReply(known.folder, reading.id)) continue;
			// A session that ended or is not there yet is not answered: its folder goes, or the next beat looks again.
			if (sessions.get(id) !== known || sessionOf(id) === null) return commands;
			if (reading.kind === "refused") refuse(known.folder, reading.id, reading.reason);
			else if (reading.kind === "command") commands.push(() => act(id, known, reading.request));
			// One that waited already stays, and shows again once it is on.
			else if (off && !known.open.has(reading.id)) refuse(known.folder, reading.id, CREW_OFF);
			else found.push({ id: reading.id, text: reading.text, askedAt, file });
		}
		// A request that could not be read may be any of them, so none is told gone.
		if (!listed.unreadable) {
			sweepNotes(known.folder, listed.names, listed.present);
			tellPresent(id, listed.present);
		}
		found.sort((one, other) => one.askedAt - other.askedAt);
		known.open = new Map(withinLimit(known, found).map(({ id: request, ...asked }) => [request, asked]));
		return commands;
	}

	function tellPresent(id: string, ids: ReadonlySet<string>): void {
		const record = sessionOf(id);
		if (record !== null && (record.orchestrator === true || sessions.get(id)?.added === true)) dependencies.present?.({ session: id, repository: record.repository }, ids);
	}

	/** Act on a command unless that is under way, and write its reply once there is one, or else why it waits. */
	function act(id: string, known: Tracked, request: CrewCommandRequest): void {
		const record = sessionOf(id);
		if (record === null || known.acting.has(request.id)) return;
		if (record.orchestrator !== true && request.command !== "add") return refuse(known.folder, request.id, record.moved ? MOVED_ORCHESTRATOR : NOT_ORCHESTRATOR);
		if (dependencies.command === undefined) return refuse(known.folder, request.id, "This app does not answer this command yet.");
		known.acting.add(request.id);
		const caller = { session: id, repository: record.repository };
		void dependencies.command(caller, request)
			.then(async reply => {
				if (sessions.get(id) !== known) return;
				if (reply === null) return noteWaiting(id, known, caller, request);
				writeReply(known.folder, request.id, reply);
				removeFile(noteOf(known.folder, request.id));
			})
			// The command keeps waiting; the next beat tries again.
			.catch(warnOnce)
			.finally(() => known.acting.delete(request.id));
	}

	async function noteWaiting(id: string, known: Tracked, caller: CrewCaller, request: CrewCommandRequest): Promise<void> {
		if (dependencies.note === undefined || (request.command !== "send" && request.command !== "delegate")) return;
		const reason = await dependencies.note(caller, request);
		if (sessions.get(id) === known) keepNote(known.folder, request.id, reason);
	}

	/**
	 * The questions a session may have, the oldest, with the rest refused. One
	 * that left its card takes no place, and stays, so asking it again brings it back.
	 */
	function withinLimit<Found extends { id: string }>(known: Tracked, found: readonly Found[]): Found[] {
		let waits = 0;
		return found.filter(each => {
			if (known.cleared.has(each.id)) return true;
			if (++waits <= CREW_QUESTION_LIMIT) return true;
			refuse(known.folder, each.id, "Too many questions are waiting.");
			return false;
		});
	}

	/** Which questions a command waits for, and so which left the card with theirs. True when what left changed. */
	function settle(known: Tracked, texts: readonly string[] | null): boolean {
		if (texts === null) {
			known.waiting = null;
			return false;
		}
		const before = [...known.cleared].join();
		known.waiting = new Set();
		for (const [request, asked] of known.open) {
			const seen = known.seen.get(request);
			if (texts.includes(asked.text)) {
				known.waiting.add(request);
				known.seen.set(request, now());
				known.cleared.delete(request);
			} else if (known.agentGone || (seen !== undefined && now() - seen >= CREW_ENDED_MILLISECONDS)) known.cleared.add(request);
		}
		known.agentGone = false;
		return [...known.cleared].join() !== before;
	}

	/** Whether Orchestration is off. A settings file that cannot be read for a moment leaves this as it was. */
	function readOff(): Promise<boolean> {
		return Promise.resolve().then(enabled).then(on => !on, (error: unknown) => {
			warnOnce(error);
			return off;
		});
	}

	/** Look for the commands behind each session's questions, and take off the ones that ended. */
	async function settleAsking(): Promise<void> {
		// An agent that ended with nothing asked leaves nothing to take off a later question.
		for (const known of sessions.values()) if (known.open.size === 0) known.agentGone = false;
		const asking = [...sessions].filter(([, known]) => known.open.size > 0);
		if (asking.length === 0) return;
		const waiting = await findWaiting(new Set(asking.map(([, known]) => known.folder)));
		for (const [id, known] of asking) {
			if (sessions.get(id) !== known) continue;
			if (settle(known, waitingIn(waiting, known.folder)) && known.kept) recordSession(id, known);
		}
	}

	async function look(): Promise<void> {
		off = await readOff();
		// Touched even while the settings cannot be read, so a waiting command does not give up.
		for (const [id, known] of sessions) beatApp(id, known);
		const commands = await Promise.all([...sessions].map(([id, known]) => readRequests(id, known)));
		for (const [id, known] of sessions) {
			place(id, known);
			hear(known);
		}
		await settleAsking();
		await judgeAll();
		publish();
		// A `wait` answered now tells of the reports just read.
		await saving;
		for (const act of commands.flat()) act();
	}

	function beat(): Promise<void> {
		running ??= look().finally(() => {
			running = null;
		});
		return running;
	}

	function add(id: string): string | null {
		if (rootProblem === undefined) {
			rootProblem = root === null ? "there is no %LOCALAPPDATA%" : prepareRoot(root);
			if (rootProblem !== null) console.warn(`timber crew finds no app in this app's sessions: ${rootProblem}.`);
		}
		if (rootProblem !== null) return null;
		try {
			const folder = mkdtempSync(join(root!, CREW_FOLDER_PREFIX));
			// mkdtemp makes it 0700 already; this says so where a umask or platform might not.
			chmodSync(folder, 0o700);
			const known = tracked(folder, false);
			sessions.set(id, known);
			beatApp(id, known);
			return folder;
		} catch (error) {
			console.warn(`Could not make a crew folder, so timber crew finds no app in this session: ${messageOf(error)}`);
			return null;
		}
	}

	function forget(id: string): Tracked | null {
		const known = sessions.get(id);
		if (known === undefined) return null;
		sessions.delete(id);
		return known;
	}

	function remove(id: string): void {
		const known = forget(id);
		if (known === null) return;
		hear(known);
		tellLast(id, known.folder, known.place);
		removeFolder(known.folder);
		if (known.kept) record(map => map.delete(id));
		publish();
	}

	/** The question a session still asks, as its request file says now. */
	async function stillAsked(id: string, known: Tracked, request: string): Promise<CrewQuestion | null> {
		const record = sessionOf(id);
		const asked = known.open.get(request);
		// Timber removes a request once its reply is received, so a second answer would otherwise find room.
		const still = asked === undefined ? null : await readRequest(asked.file, id);
		return record !== null && still?.reading.kind === "question" && still.reading.id === request ? questionOf(id, known, record, request, asked!) : null;
	}

	/** Why an answer is not taken, after all that could be awaited: the first answer wins. */
	const taken = (known: Tracked, request: string) => known.answered.has(request) ? answeredAlready(known.answered.get(request)) : null;

	/** Write the reply unless one won meanwhile, with nothing awaited between the two. Why it was not written, or null. */
	function writeAnswer(known: Tracked, request: string, from: CrewAnswerer, text: string): string | null {
		const already = taken(known, request);
		if (already !== null) return already;
		try {
			if (!writeReply(known.folder, request, crewAnswerFile(request, from, text))) return answeredAlready(undefined);
		} catch (error) {
			return `Timber could not write the answer: ${messageOf(error)}`;
		}
		known.answered.set(request, from);
		return null;
	}

	async function answer(id: string, request: string, text: string, from: CrewAnswerer): Promise<CrewAnswerResult> {
		const refused = (message: string): CrewAnswerResult => ({ outcome: "refused", message });
		const known = sessions.get(id);
		if (!known || sessionOf(id) === null) return refused("The session has ended, so nobody waits for this answer.");
		const why = whyNotAnswer(text) ?? taken(known, request);
		if (why !== null) return refused(why);
		const question = await stillAsked(id, known, request);
		if (question === null) return refused(taken(known, request) ?? "The agent no longer asks this question.");
		if (from === "person" && (await judge(question)).held) return refused(HELD_FOR_ORCHESTRATOR);
		const failed = writeAnswer(known, request, from, text.trim());
		if (failed !== null) return refused(failed);
		publish();
		// The answer is sent whether or not the card can keep it.
		await dependencies.answered?.(question, from, text.trim()).catch(warnOnce);
		return { outcome: "sent" };
	}

	const tick = () => void beat().catch(warnOnce);
	const timer = beatMilliseconds > 0 ? setInterval(tick, beatMilliseconds) : null;
	timer?.unref?.();
	if (timer !== null) tick();

	return {
		add,
		has: id => sessions.has(id),
		keep(id) {
			const known = sessions.get(id);
			if (!known) return;
			known.kept = true;
			place(id, known);
			recordSession(id, known);
		},
		adopt(id) {
			const entry = readMap().get(id);
			if (entry === undefined || !ours(entry.folder)) return null;
			const known = tracked(entry.folder, true, entry.cleared, entry.place);
			sessions.set(id, known);
			beatApp(id, known);
			return entry.folder;
		},
		remove,
		release(id) {
			const known = sessions.get(id);
			if (!known) return;
			if (!known.kept) {
				remove(id);
				return;
			}
			removeFile(appOf(known.folder));
			recordSession(id, known);
			forget(id);
		},
		abandon(id) {
			if (forget(id) !== null) publish();
		},
		agentEnded(id) {
			const known = sessions.get(id);
			if (known) known.agentGone = true;
		},
		cleanup(alive) {
			const gone = [...readMap()].filter(([id]) => !alive.has(id) && !sessions.has(id));
			for (const [id, entry] of gone) {
				if (!ours(entry.folder)) continue;
				// It ended while the app was closed: what it reported is read first.
				hear({ folder: entry.folder, place: entry.place ?? null, reported: "" });
				tellLast(id, entry.folder, entry.place ?? null);
				removeFolder(entry.folder);
			}
			if (gone.length > 0) {
				record(map => {
					for (const [id] of gone) map.delete(id);
				});
			}
			removeLeftovers();
		},
		beat,
		questions,
		reportsSaved: () => saving,
		answer: ({ session, id, text }, from = "person") => answer(session, id, text, from),
		stop() {
			if (timer !== null) clearInterval(timer);
		},
	};
}
