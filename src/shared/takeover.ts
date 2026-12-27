import { messageOf } from "./error-message";

/**
 * A takeover: another agent replaces the one a worker (issue 1247) or the
 * orchestrator (issue 1249) has. This owns the order of the steps and the
 * record of a switch that did not finish; what each step does is the caller's.
 * What the new agent is told is the handover (./handover.ts).
 *
 * - The switch is saved as pending before anything is closed, so one the app
 *   was closed in the middle of is known.
 * - Only a reason `close` answers keeps the old agent. Whatever is thrown,
 *   also by `close`, is a start that failed.
 * - How it went is saved once. Where that fails the switch stays pending, and
 *   a later look catches up with it.
 */

/** What a record of who worked says of a switch that did not finish. */
export interface Unfinished {
	/** A switch that began and did not finish: the app was closed, the start failed, or it runs now. */
	pending?: unknown;
	/** Why the last switch started no agent. */
	failed?: string;
}

export const CUT_SHORT = "The app closed before it started.";

/** Why a switch that is pending, and does not run now, started no agent. */
export const whyUnfinished = ({ failed }: Unfinished) => failed ?? CUT_SHORT;

/** The record with no switch left over. */
export function withoutSwitch<Kept extends Unfinished>({ pending: _pending, failed: _failed, ...kept }: Kept) {
	return kept;
}

export interface Takeover<Kept extends Unfinished> {
	/** What is switched: a worker's worktree, or the repository of an orchestrator. */
	key: string;
	/** The saved agent that takes over, by name. */
	to: string;
	/** The record as it was, put back when nothing was closed. */
	before: Kept | null;
	/** The record while the switch has not finished. */
	pending: Kept;
	save(record: Kept | null): Promise<void>;
	/** The record once the new agent runs, which was sent `handover`. */
	done(handover: string): Kept;
	/** Close the old agent, or answer why nothing was closed. */
	close(): Promise<string | null>;
	/** What the new agent is sent, from the work as the old one left it. */
	handover(): Promise<string>;
	/** Start the new agent, or answer why none started. What can still refuse it is asked here. */
	start(handover: string): Promise<string | null>;
	/** What the steps from `close` to `start` run inside, such as the crew plan's turn. */
	around?: <Value>(run: () => Promise<Value>) => Promise<Value>;
	/** A claim held for the new agent, such as a place in Dispatch. Exactly one of these is called. */
	place?: { started(): Promise<void>; failed(message: string): Promise<void>; undo(): Promise<void> };
	/** Says that the switch runs. */
	tell(): Promise<unknown>;
}

type Outcome = { sent: string } | { failed: string } | { kept: string };

async function replaced<Kept extends Unfinished>(takeover: Takeover<Kept>): Promise<Outcome> {
	const kept = await takeover.close();
	if (kept !== null) return { kept };
	const sent = await takeover.handover();
	const failed = await takeover.start(sent);
	return failed === null ? { sent } : { failed };
}

/** Keep how it went and settle the claim. Answers why the new agent does not run, or null. */
async function settled<Kept extends Unfinished>(takeover: Takeover<Kept>, outcome: Outcome): Promise<string | null> {
	const { before, pending, place } = takeover;
	const keep = (record: Kept | null) => takeover.save(record).catch(() => {});
	if ("kept" in outcome) {
		await keep(before);
		await place?.undo();
		return outcome.kept;
	}
	if ("failed" in outcome) {
		await keep({ ...pending, failed: outcome.failed });
		await place?.failed(outcome.failed);
		return outcome.failed;
	}
	await keep(takeover.done(outcome.sent));
	await place?.started();
	return null;
}

/** The switches one runner makes. */
export function createTakeovers() {
	const switching = new Map<string, string>();
	return {
		/** The agent a switch that runs now is to, or undefined with none running. */
		to: (key: string) => switching.get(key),
		/** Answers why the switch was refused or started no agent, or null once it did. */
		async run<Kept extends Unfinished>(takeover: Takeover<Kept>): Promise<string | null> {
			try {
				await takeover.save(takeover.pending);
			} catch (error) {
				await takeover.place?.undo();
				return `The switch could not be saved (${messageOf(error)}).`;
			}
			switching.set(takeover.key, takeover.to);
			try {
				await takeover.tell().catch(() => {});
				const steps = () => replaced(takeover);
				const outcome = await (takeover.around?.(steps) ?? steps()).catch((error: unknown): Outcome => ({ failed: messageOf(error) }));
				return await settled(takeover, outcome);
			} finally {
				switching.delete(takeover.key);
			}
		},
	};
}
