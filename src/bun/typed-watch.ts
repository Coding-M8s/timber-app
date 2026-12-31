import { type AgentSetting } from "../shared/agent";
import { type Schedule, scheduleWithTimer } from "../shared/schedule";
import { type TypedMark, sameTypedMark } from "../shared/terminal";
import { type ForegroundProcess, typedAgent } from "../shared/typed-agent";

/**
 * Watches the Terminal chips for an agent the person typed, so the chip can
 * show its mark while it runs and `>_` again once it ends. A shell's
 * foreground is checked only when the shell is active (issue 732): when it
 * printed something or was typed into (`active`), at most once every
 * `ACTIVE_CHECK_MS` per shell, and once more `QUIET_CHECK_MS` after its last
 * activity, so a program that ended shows `>_` again. A slow safety check of
 * every shell, every `SAFETY_CHECK_MS`, catches anything missed. A shell
 * that stays idle gets only the safety check.
 *
 * Each check gets the foreground from `foreground`, which the app gives as
 * `createForegroundWatch` (see ./foreground.ts): it reads only the shells'
 * own stat files while nothing changed in front of them. On Windows it is
 * `createWindowsForegroundWatch` (see ./windows-foreground.ts), one snapshot
 * of the processes a check. It decides with
 * `typedAgent` and tells only what changed since the last check. Nothing
 * names an agent here.
 */
export interface TypedWatchDependencies {
	/** The shells of the running Terminal chips. */
	sessions: () => readonly { id: string; pid: number }[];
	/** The programs in front of each shell asked for, by the shell's process id. */
	foreground: (leaders: readonly number[]) => ReadonlyMap<number, readonly ForegroundProcess[]>;
	/** The agent rows in Settings as last read. */
	agents: () => readonly AgentSetting[];
	/** Called when a chip's typed agent changed: the agent, or null once none runs. */
	mark: (id: string, typed: TypedMark | null) => void;
	/** Runs a check later; real timers when left out. */
	schedule?: Schedule;
	/** The time now in milliseconds; `performance.now` when left out. */
	now?: () => number;
}

export interface TypedWatch {
	/** Read every shell's foreground and mark the chips whose agent changed. */
	check(): void;
	/** A session printed something or was typed into: check its shell soon, if it is a Terminal chip's. */
	active(id: string): void;
	/** Check every shell every `safetyMs` and each active shell as `active` says, until the returned function is called. */
	start(safetyMs?: number): () => void;
}

/** The shortest time between two checks of one shell, in milliseconds: at most two a second while it streams output. */
export const ACTIVE_CHECK_MS = 500;
/** How long after a shell's last activity it is checked once more, in milliseconds, so an agent that quit shows `>_` again. */
export const QUIET_CHECK_MS = 1500;
/** How often every shell is checked, active or not, in milliseconds. */
export const SAFETY_CHECK_MS = 30_000;

/** The agent in front of a shell, if its foreground is one. */
function markOf(processes: readonly ForegroundProcess[], rows: readonly AgentSetting[]): TypedMark | null {
	const found = processes.length === 0 ? null : typedAgent(processes, rows);
	return found === null ? null : { program: found.program, executable: found.executable };
}

/** One shell's checks: when it was last checked and last active, and its one waiting check, if any (`quiet` when it is the check after the activity ended). */
interface Pace {
	lastCheck: number;
	lastActivity: number;
	cancel: (() => void) | null;
	quiet: boolean;
}

export function createTypedWatch(deps: TypedWatchDependencies): TypedWatch {
	const { schedule = scheduleWithTimer, now = () => performance.now() } = deps;
	/** What each chip was last marked as, by session id. A chip with no agent is not kept. */
	const marked = new Map<string, TypedMark>();
	/** Each shell's checks, by session id, while it is watched. */
	const paces = new Map<string, Pace>();
	let running = false;
	let cancelSafety: (() => void) | null = null;

	/** Stop watching a session: its waiting check, its pace, and its mark. */
	function drop(id: string): void {
		paces.get(id)?.cancel?.();
		paces.delete(id);
		marked.delete(id);
	}

	/** Mark a chip, only when its agent changed. */
	function update(id: string, typed: TypedMark | null): void {
		if (sameTypedMark(typed, marked.get(id))) return;
		if (typed === null) marked.delete(id);
		else marked.set(id, typed);
		deps.mark(id, typed);
	}

	/** Read the foreground of these shells and mark their chips. */
	function read(sessions: readonly { id: string; pid: number }[]): void {
		const time = now();
		for (const { id } of sessions) {
			const pace = paces.get(id);
			if (pace === undefined) paces.set(id, { lastCheck: time, lastActivity: Number.NEGATIVE_INFINITY, cancel: null, quiet: false });
			else pace.lastCheck = time;
		}
		if (sessions.length === 0) return;
		const programs = deps.foreground(sessions.map(session => session.pid));
		const rows = deps.agents();
		for (const session of sessions) update(session.id, markOf(programs.get(session.pid) ?? [], rows));
	}

	function check(): void {
		const sessions = deps.sessions();
		const seen = new Set(sessions.map(session => session.id));
		for (const id of new Set([...marked.keys(), ...paces.keys()])) if (!seen.has(id)) drop(id);
		read(sessions);
	}

	/** Set one shell's waiting check: at once or when the last one is `ACTIVE_CHECK_MS` old, or the quiet check after its last activity. */
	function wait(id: string, pace: Pace, quiet: boolean): void {
		const at = quiet ? pace.lastActivity + QUIET_CHECK_MS : pace.lastCheck + ACTIVE_CHECK_MS;
		pace.quiet = quiet;
		pace.cancel = schedule(() => checkOne(id), Math.max(0, at - now()));
	}

	/** The waiting check of one shell: read it, then wait for the quiet check unless this was it. */
	function checkOne(id: string): void {
		const pace = paces.get(id);
		if (pace === undefined) return;
		pace.cancel = null;
		const quiet = pace.quiet;
		const session = deps.sessions().find(candidate => candidate.id === id);
		// Gone, or no longer a shell the watch reads (an agent chip, or a typed agent the app started again).
		if (session === undefined) return drop(id);
		try {
			read([session]);
		} finally {
			// Any activity since cancelled the quiet check, so after it ran there is nothing more to wait for, even when its timer fired a little early.
			if (running && !quiet && paces.get(id) === pace && pace.cancel === null) wait(id, pace, true);
		}
	}

	function active(id: string): void {
		if (!running) return;
		let pace = paces.get(id);
		if (pace === undefined) {
			pace = { lastCheck: Number.NEGATIVE_INFINITY, lastActivity: 0, cancel: null, quiet: false };
			paces.set(id, pace);
		}
		pace.lastActivity = now();
		// A check waits already: it comes soon enough, and a shell that streams costs no timer per part of output.
		if (pace.cancel !== null && !pace.quiet) return;
		pace.cancel?.();
		wait(id, pace, false);
	}

	function safety(safetyMs: number): void {
		// Set before checking, so a check that throws does not end the safety checks.
		cancelSafety = schedule(() => safety(safetyMs), safetyMs);
		check();
	}

	function start(safetyMs = SAFETY_CHECK_MS): () => void {
		running = true;
		cancelSafety = schedule(() => safety(safetyMs), safetyMs);
		return () => {
			running = false;
			cancelSafety?.();
			cancelSafety = null;
			for (const pace of paces.values()) pace.cancel?.();
			paces.clear();
		};
	}

	return { check, active, start };
}
