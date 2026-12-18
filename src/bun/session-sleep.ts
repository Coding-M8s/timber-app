import type { Attention } from "../shared/attention";
import { type IdleCandidate, type IdleSleepMinutes, canSleepIdle } from "../shared/idle-sleep";
import type { SessionsLost, SessionsSlept, SleepOutcome, SleepRequest } from "../shared/sleep";
import type { SessionLayout } from "./session-layout";

/**
 * Putting sessions to sleep (issue 533), by the person or after a while
 * idle. Each session that can come back whole is kept by the session layout
 * as asleep (see ./session-layout.ts), told to the window, and then closed
 * as Close closes it, which frees its processes. The window is told first,
 * so it turns the chip into its sleeping chip in one step.
 *
 * The idle timer runs here, beside the sessions: output and typing reach
 * the main process whole, and a hidden window may not run its timers.
 */

/** How often the idle timer looks, in milliseconds. */
export const IDLE_CHECK_MILLISECONDS = 60_000;

export interface SessionSleepDependencies {
	layout: Pick<SessionLayout, "sleep" | "sleepable" | "lost">;
	terminals: {
		close(id: string): Promise<void>;
		activity(): Omit<IdleCandidate, "onScreen">[];
	};
	/** Tell the window, before the sessions close. */
	tell(slept: SessionsSlept): void;
	/** "Put idle agents to sleep" as saved now. */
	idleMinutes(): Promise<IdleSleepMinutes>;
	attention(): Attention;
	now?: () => number;
	warn?: (message: string) => void;
}

export interface SessionSleep {
	sleepable(ids: unknown): Record<string, string | null>;
	sleep(request: unknown): Promise<SleepOutcome[]>;
	/** Put to sleep every agent idle for longer than Settings allow. What it put to sleep, by id. */
	tick(): Promise<string[]>;
	/**
	 * These sessions' programs died (issue 953): `host`, the session host went
	 * away with them; `killed`, one agent was killed by a signal. Each agent
	 * that can come back whole is kept asleep and told to the window, with
	 * what happened, at once and in this call. Answers the ids put to sleep,
	 * which the caller forgets; the others end as before.
	 */
	lost(ids: readonly string[], cause: SessionsLost["cause"]): ReadonlySet<string>;
}

function idsOf(value: unknown): string[] {
	return Array.isArray(value) ? value.filter((id): id is string => typeof id === "string" && id !== "").slice(0, 200) : [];
}

export function createSessionSleep(dependencies: SessionSleepDependencies): SessionSleep {
	const { layout, terminals, tell, idleMinutes, attention, now = Date.now, warn = console.warn } = dependencies;
	/** One sleep at a time, so two never read and close the same session. */
	let queue: Promise<unknown> = Promise.resolve();
	/** Idle sessions the timer could not put to sleep, with when they were last active then: not tried again until they are active again. */
	const refused = new Map<string, number>();

	async function sleepNow(ids: string[], options: { snooze?: string; idle?: number; attempts?: boolean }): Promise<SleepOutcome[]> {
		const outcomes = layout.sleep(ids, options);
		const slept = outcomes.flatMap(outcome => outcome.outcome === "asleep" ? [{ id: outcome.id, tag: outcome.tag, saved: outcome.saved }] : []);
		const snoozed = options.snooze !== undefined && outcomes.every(outcome => outcome.outcome === "asleep") ? options.snooze : null;
		if (slept.length > 0 || snoozed !== null) tell({ slept, snoozed });
		await Promise.all(slept.map(async ({ id }) => {
			try {
				await terminals.close(id);
			} catch (error) {
				warn(`Could not close a session put to sleep: ${error instanceof Error ? error.message : String(error)}`);
			}
		}));
		return outcomes;
	}

	function inTurn<Value>(work: () => Promise<Value>): Promise<Value> {
		const next = queue.then(work, work);
		queue = next.catch(() => undefined);
		return next;
	}

	return {
		lost(ids, cause) {
			const { slept, unknown } = layout.lost(ids);
			// One agent killed with no conversation known goes on as a shell, with its own note: nothing to say.
			if (slept.length > 0 || (cause === "host" && unknown.length > 0)) tell({ slept, snoozed: null, lost: { cause, resumable: slept.length, unknown: unknown.length } });
			return new Set(slept.map(session => session.id));
		},
		sleepable: ids => layout.sleepable(idsOf(ids)),
		sleep(request) {
			const asked = (typeof request === "object" && request !== null ? request : {}) as Partial<SleepRequest>;
			const snooze = typeof asked.snooze === "string" && asked.snooze !== "" ? asked.snooze : undefined;
			const attempts = asked.attempts === true ? { attempts: true } : {};
			return inTurn(() => sleepNow(idsOf(asked.sessions), snooze === undefined ? attempts : { snooze, ...attempts }));
		},
		tick() {
			return inTurn(async () => {
				const minutes = await idleMinutes();
				if (minutes === 0) return [];
				const seen = attention();
				const at = now();
				const activity = terminals.activity();
				for (const id of refused.keys()) if (!activity.some(session => session.id === id && session.lastActive === refused.get(id))) refused.delete(id);
				const idle = activity
					.filter(session => !refused.has(session.id) && canSleepIdle({ ...session, onScreen: seen.visible && seen.session === session.id }, minutes, at));
				// Reading conversations takes a moment, so only when there is something to put to sleep.
				if (idle.length === 0) return [];
				const outcomes = await sleepNow(idle.map(session => session.id), { idle: minutes });
				for (const outcome of outcomes) {
					if (outcome.outcome === "kept") refused.set(outcome.id, idle.find(session => session.id === outcome.id)!.lastActive);
				}
				return outcomes.flatMap(outcome => outcome.outcome === "asleep" ? [outcome.id] : []);
			});
		},
	};
}
