/**
 * The crew folders of the app's terminal sessions, and the questions agents
 * leave there with `timber crew ask` (issue 1235; see ../shared/crew.ts).
 *
 * - The app, never the session host, makes one folder for each session it
 *   starts, under /tmp with `mkdtemp` and mode 0700, so a session kept by any
 *   host version has it in its environment.
 * - While the app can show a question it keeps an `app` file there and touches
 *   it every 2 seconds. It reads requests, refuses what it will not take, and
 *   writes at most one reply for each, so the first answer wins. It never
 *   changes or removes a request.
 * - A session that ends loses its folder. A kept one keeps it over a quit, and
 *   only kept ones are recorded, in `mapFile`, for the next run to take up.
 * - A request is only a request from some program of this user. Its text is
 *   shown as plain text and nothing in it is run.
 * - The orchestrator's commands (issue 1238) go to `command`, which is never
 *   waited for: a beat must keep touching the `app` files while it works.
 */
import { randomBytes } from "node:crypto";
import { chmodSync, constants, linkSync, lstatSync, mkdtempSync, readFileSync, renameSync, rmSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { lstat, open, readdir } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import {
	CREW_FOLDER_PREFIX, CREW_QUESTION_LIMIT, CREW_RECORD_LIMIT, type CrewAnswerRequest, type CrewAnswerResult, type CrewAnswerer, type CrewQuestion,
	type CrewCommandRequest, type CrewRequestReading, NOT_ORCHESTRATOR, crewAnswerFile, crewAppFile, crewRefusalFile, crewRequestId, parseCrewRequest, whyNotAnswer,
} from "../shared/crew";
import { messageOf } from "../shared/error-message";
import { isFields } from "../shared/timber-record";
import { type FindWaitingAsks, createWaitingAsks } from "./crew-waiting";

/** How often the folders are read and the `app` files touched. */
export const CREW_BEAT_MILLISECONDS = 2000;

/**
 * How long after its command was last seen waiting a question leaves the card.
 * One run of the command waits 100 seconds, and the agent takes a moment to
 * run it again.
 */
export const CREW_ENDED_MILLISECONDS = 30_000;

/** What the crew reads of a running session. */
export interface CrewSession {
	repository: string;
	worktree: string;
	name: string;
	/** It is the repository's orchestrator, and its agent runs (issue 1238). */
	orchestrator?: boolean;
}

export interface CrewAsksDependencies {
	/** Where the folders are made. Every agent's sandbox lets it read and write there. */
	root?: string;
	/** Where kept sessions' folders are recorded. */
	mapFile: string;
	/** A running session by its id, or null. */
	session(id: string): CrewSession | null;
	/**
	 * Act on one of the orchestrator's commands: the reply file's text, or null
	 * while there is none yet, to be asked again at the next beat. Left out,
	 * only questions are answered.
	 */
	command?(caller: CrewCaller, request: CrewCommandRequest): Promise<string | null>;
	/** The requests a session's folder holds now, answered or not. One gone was received. */
	present?(caller: CrewCaller, ids: ReadonlySet<string>): void;
	/** Whether the app can show a question now: Orchestration is on. */
	enabled(): boolean | Promise<boolean>;
	/** The questions that wait changed. */
	onChange(questions: CrewQuestion[]): void;
	waiting?: FindWaitingAsks;
	platform?: NodeJS.Platform;
	now?: () => number;
	/** Tests pass 0 to beat only when asked. */
	beatMilliseconds?: number;
}

/** The session that sent a command: the orchestrator of its repository. */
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
	/** Remove the recorded folders of sessions that are not alive. Only the copy that owns the sessions asks. */
	cleanup(alive: ReadonlySet<string>): void;
	/** Read the folders and touch the `app` files now. */
	beat(): Promise<void>;
	questions(): CrewQuestion[];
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
	answered: Set<string>;
	/** The questions a command waits for now, or null when that cannot be told. */
	waiting: Set<string> | null;
	/** Whether this run wrote the `app` file, so one an older run left, which may list fewer commands, is written over. */
	announced: boolean;
	/** The commands being acted on, by id. */
	acting: Set<string>;
}

/** What the map file holds of one kept session. */
interface Recorded {
	folder: string;
	cleared: string[];
}

const tracked = (folder: string, kept: boolean, cleared: readonly string[] = []): Tracked => ({
	folder, kept, agentGone: false, open: new Map(), seen: new Map(), cleared: new Set(cleared), answered: new Set(), waiting: null, announced: false, acting: new Set(),
});

const appOf = (folder: string) => join(folder, "app");
const replyOf = (folder: string, id: string) => join(folder, `${id}.reply.json`);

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
		root = "/tmp", mapFile, session: sessionOf, enabled, onChange, platform = process.platform, now = Date.now, beatMilliseconds = CREW_BEAT_MILLISECONDS,
	} = dependencies;
	const findWaiting = dependencies.waiting ?? createWaitingAsks({ platform });
	const sessions = new Map<string, Tracked>();
	let shows = false;
	let told = "[]";
	let running: Promise<void> | null = null;
	let warned = false;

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
				return [[id, { folder: entry.folder, cleared }]];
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
			writeWhole(mapFile, `${JSON.stringify({ sessions: Object.fromEntries(map) })}\n`);
		} catch (error) {
			console.warn(`Could not record the crew folders: ${messageOf(error)}`);
		}
	}

	const recordSession = (id: string, known: Tracked) => record(map => map.set(id, { folder: known.folder, cleared: [...known.cleared] }));

	/** Whether a recorded path is a folder this app could have made: the file outlives a restart, and `root` is shared. */
	function ours(folder: string): boolean {
		if (dirname(folder) !== root || !basename(folder).startsWith(CREW_FOLDER_PREFIX)) return false;
		try {
			const info = lstatSync(folder);
			return info.isDirectory() && info.uid === process.getuid?.() && (info.mode & 0o777) === 0o700;
		} catch {
			return false;
		}
	}

	/** Keep the `app` file there and touched while a question can be shown, and gone otherwise. */
	function beatApp(id: string, known: Tracked): void {
		const path = appOf(known.folder);
		try {
			if (!shows) {
				removeFile(path);
				return;
			}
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

	function questions(): CrewQuestion[] {
		const all: CrewQuestion[] = [];
		for (const [id, known] of sessions) {
			const record = sessionOf(id);
			if (record === null) continue;
			for (const [request, asked] of known.open) {
				if (known.cleared.has(request) || known.answered.has(request)) continue;
				all.push({
					session: id, id: request, repository: record.repository, worktree: record.worktree, name: record.name,
					text: asked.text, askedAt: asked.askedAt, waiting: known.waiting?.has(request) ?? null,
				});
			}
		}
		return all.sort((one, other) => one.askedAt - other.askedAt);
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
		return { held, present: new Set(held.map(each => each.reading.id)), unreadable: read.some(each => each.request === null) };
	}

	/** Read a session's requests: refuse what the app will not take, and keep the questions with no reply. */
	async function readRequests(id: string, known: Tracked): Promise<void> {
		const listed = await listRequests(id, known);
		if (listed === null) return;
		const found: (Asked & { id: string })[] = [];
		for (const { file, reading, askedAt } of listed.held) {
			if (await hasReply(known.folder, reading.id)) continue;
			// A session that ended or is not there yet is not answered: its folder goes, or the next beat looks again.
			if (sessions.get(id) !== known || sessionOf(id) === null) return;
			if (reading.kind === "refused") refuse(known.folder, reading.id, reading.reason);
			else if (reading.kind === "command") act(id, known, reading.request);
			else found.push({ id: reading.id, text: reading.text, askedAt, file });
		}
		// A request that could not be read may be any of them, so none is told gone.
		if (!listed.unreadable) tellPresent(id, listed.present);
		found.sort((one, other) => one.askedAt - other.askedAt);
		known.open = new Map(withinLimit(known, found).map(({ id: request, ...asked }) => [request, asked]));
	}

	function tellPresent(id: string, ids: ReadonlySet<string>): void {
		const record = sessionOf(id);
		if (record?.orchestrator === true) dependencies.present?.({ session: id, repository: record.repository }, ids);
	}

	/** Act on a command unless that is under way, and write its reply once there is one. */
	function act(id: string, known: Tracked, request: CrewCommandRequest): void {
		const record = sessionOf(id);
		if (record === null || known.acting.has(request.id) || !shows) return;
		if (record.orchestrator !== true) return refuse(known.folder, request.id, NOT_ORCHESTRATOR);
		if (dependencies.command === undefined) return refuse(known.folder, request.id, "This app does not answer this command yet.");
		known.acting.add(request.id);
		void dependencies.command({ session: id, repository: record.repository }, request)
			.then(reply => {
				if (reply !== null && sessions.get(id) === known) writeReply(known.folder, request.id, reply);
			})
			// The command keeps waiting; the next beat tries again.
			.catch(warnOnce)
			.finally(() => known.acting.delete(request.id));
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

	/** Whether the board is shown. A settings file that cannot be read for a moment leaves this as it was. */
	function readShows(): Promise<boolean> {
		return Promise.resolve().then(enabled).catch((error: unknown) => {
			warnOnce(error);
			return shows;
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
		shows = await readShows();
		// Touched even while the settings cannot be read, so a waiting command does not give up.
		for (const [id, known] of sessions) beatApp(id, known);
		await Promise.all([...sessions].map(([id, known]) => readRequests(id, known)));
		await settleAsking();
		publish();
	}

	function beat(): Promise<void> {
		running ??= look().finally(() => {
			running = null;
		});
		return running;
	}

	function add(id: string): string | null {
		if (platform === "win32") return null;
		try {
			const folder = mkdtempSync(join(root, CREW_FOLDER_PREFIX));
			// mkdtemp makes it 0700 already; this says so where a umask or platform might not.
			chmodSync(folder, 0o700);
			const known = tracked(folder, false);
			sessions.set(id, known);
			if (shows) beatApp(id, known);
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
		removeFolder(known.folder);
		if (known.kept) record(map => map.delete(id));
		publish();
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
			recordSession(id, known);
		},
		adopt(id) {
			const entry = readMap().get(id);
			if (entry === undefined || !ours(entry.folder)) return null;
			const known = tracked(entry.folder, true, entry.cleared);
			sessions.set(id, known);
			if (shows) beatApp(id, known);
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
			if (gone.length === 0) return;
			for (const [, entry] of gone) if (ours(entry.folder)) removeFolder(entry.folder);
			record(map => {
				for (const [id] of gone) map.delete(id);
			});
		},
		beat,
		questions,
		async answer({ session: id, id: request, text }, from = "person") {
			const refused = (message: string): CrewAnswerResult => ({ outcome: "refused", message });
			const known = sessions.get(id);
			if (!known || sessionOf(id) === null) return refused("The session has ended, so nobody waits for this answer.");
			const why = whyNotAnswer(text);
			if (why !== null) return refused(why);
			const already = "This question was answered already.";
			if (known.answered.has(request)) return refused(already);
			const asked = known.open.get(request);
			// Timber removes a request once its reply is received, so a second answer would otherwise find room.
			const still = asked === undefined ? null : await readRequest(asked.file, id);
			if (still?.reading.kind !== "question" || still.reading.id !== request) return refused("The agent no longer asks this question.");
			try {
				if (!writeReply(known.folder, request, crewAnswerFile(request, from, text.trim()))) return refused(already);
			} catch (error) {
				return refused(`Timber could not write the answer: ${messageOf(error)}`);
			}
			known.answered.add(request);
			publish();
			return { outcome: "sent" };
		},
		stop() {
			if (timer !== null) clearInterval(timer);
		},
	};
}
