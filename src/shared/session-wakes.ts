import type { ChopInput } from "./open-request";
import type { ConversationLoss, SleepingSession, SleepingSessionsRequest, StartGate, StartPreview, WakeSessionRequest } from "./sleeping-sessions";
import { SLEEPING_NOTE, asleepNote, describeSleepingChip, savedRequest, sleepingAgentName, sleepingChipName } from "./sleeping-sessions";
import { conversationMissingText, typedShellText } from "./agent-resume";
import { agentById } from "./agent-registry";
import { messageOf } from "./error-message";
import type { OpenRefusal } from "./open-request";
import { withoutLostPlan } from "./orchestrator";
import { type RestoreTag, type SavedSession, isRestoreTag } from "./saved-sessions";
import type { SleepOutcome, SleepRequest } from "./sleep";
import type { OpenTerminalRequest, OpenTerminalResult, TerminalSession } from "./terminal";

/**
 * Starting saved sessions again, whoever asks: the window's sleeping chips
 * through `openTerminal`, and the phones through `wakeSession` (issue 1164).
 * There is one of these for the whole app, so one saved session never starts
 * twice. A wake from a phone runs the very same `openTerminal`, and right
 * before the program starts it is asked once more, with nothing waited for in
 * between, whether what starts is what the phone showed.
 *
 * The main process and the mock engine both use it, each with its own parts.
 */
export interface SessionWakes {
	/**
	 * Start a session, telling the saved sessions what came of it. One with a restore tag joins a start of that tag under way, and
	 * is answered the running session when it was started already. `gate` is asked right before the program starts.
	 */
	open(request: OpenTerminalRequest, gate?: StartGate, chop?: ChopInput): Promise<OpenTerminalResult>;
	/** The sleeping sessions of a listed worktree, as a phone shows them. Starts nothing. Empty for a worktree that is not listed, and throws when its repository or folder could not be read, which says nothing of what sleeps there. */
	list(request: SleepingSessionsRequest): Promise<SleepingSession[]>;
	/** Wake a session as it was listed. `whyGone` says why the one who asks may not go on, or null. */
	wake(request: WakeSessionRequest, whyGone: () => string | null): Promise<OpenTerminalResult>;
	/** Run an arena's pick, which may move a worktree's folder: no phone wakes a session in its repository meanwhile. The window holds its own chips. */
	duringPick<Result>(repository: string, pick: () => Promise<Result>): Promise<Result>;
	/**
	 * Put the window's sessions to sleep. When they are a pick's winner's (`attempts` with `snooze`), no phone wakes one in
	 * that worktree from then until the pick ran. Let go when one stayed awake, so that the pick does not run, and when no
	 * pick begins (`PICK_HOLD_MS`).
	 */
	sleeping(request: SleepRequest, sleep: () => Promise<SleepOutcome[]>): Promise<SleepOutcome[]>;
}

/** One saved session that sleeps, and whether its chip stays asleep when it is shown. */
export interface SavedEntry {
	index: number;
	session: SavedSession;
	snoozed: boolean;
}

export interface SessionWakesDependencies {
	/** The saved sessions (see src/bun/session-layout.ts). */
	saved: {
		sleepingIn(worktree: string): SavedEntry[];
		restored(tag: unknown, outcome: OpenTerminalResult["outcome"]): void;
		/** A typed agent handed out for a start that was called off sleeps on. */
		giveBack(tag: RestoreTag): void;
		snooze(worktree: string, snoozed: boolean): void;
	};
	terminals: { list(): readonly TerminalSession[]; close(id: string): Promise<void> };
	/** Start a session. `gate` is asked right before its program starts, and its reason not to is answered as a failure. */
	start(request: OpenTerminalRequest, gate?: StartGate, chop?: ChopInput): Promise<OpenTerminalResult>;
	/** What a request would start now. Starts nothing. */
	preview(request: OpenTerminalRequest): Promise<{ ok: true; start: StartPreview } | OpenRefusal>;
	/** The listed worktree at a path of a listed repository. */
	find(request: SleepingSessionsRequest): Promise<{ ok: true; worktree: { id: string } } | { ok: false; message: string; unread?: boolean }>;
	/** Makes the opaque word of a listed session (`SleepingSession.key`) from what it stands for. */
	digest(text: string): string;
	/** The time, in milliseconds. */
	now?: () => number;
}

/** Said when the session sleeps no more and does not run either, such as one closed on the desktop. */
export const NOT_ASLEEP = "This session is not asleep any more. Nothing was started.";
/** Said when what sleeps there, or the command it would run, is not what was shown. */
export const WAKE_CHANGED = "This session or its command changed since it was shown. Look at it again. Nothing was started.";
/** Said when its chip was closed on the desktop while it started. */
export const CLOSED_MEANWHILE = "This session was closed on the desktop while it started.";
/** Said while an arena's pick may move the worktree's folder. */
export const PICK_RUNS = "An arena's pick runs in this repository. Try again once it ends. Nothing was started.";

/** How long a winner put to sleep waits for its pick to begin. The window asks for it at once, unless it did not hear that they sleep: then no pick comes. */
export const PICK_HOLD_MS = 60_000;

const failed = (message: string): OpenTerminalResult => ({ outcome: "failed", message });
const tagKey = (tag: RestoreTag) => `${tag.index}\0${tag.worktree}`;

/** The words of a start that was refused. */
const refusalText = (result: OpenTerminalResult): string | null => result.outcome === "opened" ? null : result.message;

/** What a saved session is, without the marks that change while it is the same one: its misses, and how it was put to sleep. */
function identityOf({ missed: _missed, kept: _kept, asleep: _asleep, idle: _idle, ...session }: SavedSession): string {
	return JSON.stringify(session);
}

/** The words of the desktop for an agent that will not be back in its conversation, or null. */
function lossText(saved: SavedSession, loss: ConversationLoss | null): string | null {
	if (loss === "lost" && saved.kind === "agent") return conversationMissingText(saved.agent);
	if (loss === "shell" && saved.kind === "terminal" && saved.typed !== undefined) return typedShellText(agentById(saved.typed.program).name);
	return null;
}

/** What will start, with a conversation that is gone left out, so the words never promise it. */
function whatStarts(saved: SavedSession, path: string, loss: ConversationLoss | null): string {
	if (loss !== "lost" || saved.kind !== "agent") return describeSleepingChip(saved, path);
	const { conversation: _gone, ...fresh } = saved;
	return describeSleepingChip(fresh, path);
}

/** How one start ended: `calledOff` when the one who asked for it may not go on, which says nothing to anyone else who waited for it. */
interface Ended {
	calledOff: boolean;
	result: OpenTerminalResult;
}

export function createSessionWakes({ saved, terminals, start, preview, find, digest, now = Date.now }: SessionWakesDependencies): SessionWakes {
	/** The starts under way, by the tag of their saved session. */
	const starting = new Map<string, Promise<Ended>>();
	/** How many picks run in each repository. */
	const picks = new Map<string, number>();
	/** The worktrees whose sessions sleep for a pick that has not begun: their repository, and until when. */
	const held = new Map<string, { repository: string; until: number }>();
	const isHeld = (worktree: string) => (held.get(worktree)?.until ?? 0) > now();

	const entryAt = (tag: RestoreTag): SavedEntry | null => saved.sleepingIn(tag.worktree).find(entry => entry.index === tag.index) ?? null;
	const running = (tag: RestoreTag): TerminalSession | null =>
		terminals.list().find(session => session.state.kind === "running" && session.restored?.worktree === tag.worktree && session.restored.index === tag.index) ?? null;
	const keyOf = (session: SavedSession, start: StartPreview | null) => digest(JSON.stringify([identityOf(session), start?.identity ?? null]));

	/** Start `tag`'s saved session, unless `gate` calls it off, and tell the saved sessions. A window looks after a chip closed meanwhile itself; a session a phone's wake (`gate`) started is ended here, never one that ran before. */
	async function run(tag: RestoreTag, request: OpenTerminalRequest, gate: StartGate | undefined, chop: ChopInput | undefined): Promise<Ended> {
		const entry = entryAt(tag);
		const same = () => {
			const there = entryAt(tag);
			return entry === null || (there !== null && identityOf(there.session) === identityOf(entry.session));
		};
		let calledOff = false;
		// The gate is asked right before a program starts, so a session answered without it runs already: one the session host kept, taken over meanwhile.
		let started = false;
		const asked: StartGate | undefined = gate === undefined ? undefined : shown => {
			const refusal = same() ? gate(shown) : NOT_ASLEEP;
			calledOff = refusal !== null;
			started = refusal === null;
			return refusal;
		};
		let result: OpenTerminalResult;
		try {
			result = await start(request, asked, chop);
		} catch (error) {
			if (same()) saved.restored(tag, "failed");
			throw error;
		}
		if (calledOff) {
			saved.giveBack(tag);
			return { calledOff, result };
		}
		// Its chip was closed meanwhile, and another session may sleep at its index by now: that one is left alone.
		if (!same()) {
			if (!started || result.outcome !== "opened") return { calledOff, result };
			await terminals.close(result.session.id);
			return { calledOff, result: failed(CLOSED_MEANWHILE) };
		}
		saved.restored(tag, result.outcome);
		return { calledOff, result };
	}

	async function open(request: OpenTerminalRequest, gate?: StartGate, chop?: ChopInput): Promise<OpenTerminalResult> {
		const tag = request.restore;
		if (!isRestoreTag(tag)) return start(request, gate, chop);
		const key = tagKey(tag);
		for (let going = starting.get(key); going !== undefined; going = starting.get(key)) {
			const ended = await going;
			// One called off was refused to the one who asked for it only: this one makes its own.
			if (!ended.calledOff) return withoutLostPlan(request, ended.result);
		}
		if (entryAt(tag) === null) {
			const already = running(tag);
			if (already !== null) return withoutLostPlan(request, { outcome: "opened", session: { ...already } });
			// The window still has a chip for one no longer carried, and Start there tries again.
			if (gate !== undefined) return failed(NOT_ASLEEP);
		}
		const going = run(tag, request, gate, chop);
		starting.set(key, going);
		try {
			return (await going).result;
		} finally {
			starting.delete(key);
		}
	}

	return {
		open,
		async list(request) {
			const listed = await find(request);
			if (!listed.ok) {
				if (listed.unread === true) throw new Error(listed.message);
				return [];
			}
			const { id } = listed.worktree;
			return Promise.all(saved.sleepingIn(id).map(async ({ index, session, snoozed }): Promise<SleepingSession> => {
				// One that cannot be looked at says why in its own row, and hides none of the others.
				const looked = await preview(savedRequest({ repository: request.repository, path: request.worktree }, { worktree: id, index }, session))
					.catch((error: unknown): OpenRefusal => ({ ok: false, result: failed(messageOf(error)) }));
				const start = looked.ok ? looked.start : null;
				const loss = start?.loss ?? null;
				const program = start?.program ?? (session.kind === "terminal" ? session.typed?.program : undefined) ?? null;
				return {
					index, key: keyOf(session, start), name: sleepingChipName(session), agent: sleepingAgentName(session), program,
					what: whatStarts(session, request.worktree, loss),
					note: lossText(session, loss) ?? (session.asleep === true || snoozed ? asleepNote(session) : SLEEPING_NOTE),
					lost: lossText(session, loss) !== null,
					command: start?.command ?? null, problem: looked.ok ? null : refusalText(looked.result),
				};
			}));
		},
		async wake(request, whyGone) {
			const listed = await find(request);
			if (!listed.ok) return { outcome: "not-listed", message: listed.message };
			const refusal = () => whyGone() ?? ((picks.get(request.repository) ?? 0) > 0 || isHeld(listed.worktree.id) ? PICK_RUNS : null);
			const gone = refusal();
			if (gone !== null) return failed(gone);
			const tag = { worktree: listed.worktree.id, index: request.index };
			const entry = entryAt(tag);
			if (entry === null) {
				const already = running(tag);
				return already === null ? failed(NOT_ASLEEP) : { outcome: "opened", session: { ...already } };
			}
			const asked = savedRequest({ repository: request.repository, path: request.worktree }, tag, entry.session);
			// One that cannot start is refused before anything is told of it, so it counts no miss.
			if (!starting.has(tagKey(tag))) {
				const looked = await preview(asked);
				if (!looked.ok) return looked.result;
			}
			const gate: StartGate = shown => refusal() ?? (keyOf(entry.session, shown) === request.key ? null : WAKE_CHANGED);
			const result = await open(asked, gate);
			// As the window does: a session started in a snoozed worktree wakes the worktree.
			if (result.outcome === "opened") saved.snooze(tag.worktree, false);
			return result;
		},
		async duringPick(repository, pick) {
			picks.set(repository, (picks.get(repository) ?? 0) + 1);
			// The pick itself holds its repository from here.
			for (const [worktree, hold] of held) if (hold.repository === repository) held.delete(worktree);
			try {
				return await pick();
			} finally {
				picks.set(repository, picks.get(repository)! - 1);
			}
		},
		async sleeping({ sessions, snooze: worktree, attempts }, sleep) {
			const repository = terminals.list().find(({ id }) => sessions.includes(id))?.repository;
			if (attempts !== true || worktree === undefined || repository === undefined) return sleep();
			held.set(worktree, { repository, until: Infinity });
			let slept = false;
			try {
				const outcomes = await sleep();
				slept = outcomes.every(({ outcome }) => outcome === "asleep");
				return outcomes;
			} finally {
				if (slept) held.set(worktree, { repository, until: now() + PICK_HOLD_MS });
				else held.delete(worktree);
			}
		},
	};
}
