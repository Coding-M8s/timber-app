import type { SavedDispatches } from "./dispatch-queue";
import type { DispatchParts } from "./dispatch-runner";
import { FOLLOW_UP_LIMIT, type FollowUp, type FollowUpProblem, type FollowUpTarget } from "./follow-up";

/**
 * The follow-up queue: the messages that wait for each worker (issue 1239),
 * kept as `followUps` with what Dispatch keeps. The list's rules are here, and
 * only this module writes it. Each rule is a plain change to the saved value,
 * so a writer saves its own record in the same write.
 *
 * At most `FOLLOW_UP_LIMIT` wait for one worker. The review loop's message is
 * exempt, so a round's points are never lost to a full queue. It does count
 * toward the limit for the others.
 */

/** The messages that wait, in the order they were written. */
export const followUpsOf = (saved: SavedDispatches): FollowUp[] => saved.followUps ?? [];

/** Why the queue takes no more of this kind for the worker, or null. */
export function whyNoRoom(saved: SavedDispatches, { worktree, from }: Pick<FollowUp, "worktree" | "from">): string | null {
	if (from === "review") return null;
	const waiting = followUpsOf(saved).filter(each => each.worktree === worktree).length;
	return waiting < FOLLOW_UP_LIMIT ? null : `${FOLLOW_UP_LIMIT} messages wait for this worker already.`;
}

/** What the person is told of a full queue. */
export const removeOneFirst = (full: string): string => `${full} Remove one first.`;

/**
 * Add one at the end, in one write with `also`, the writer's own record. With
 * no room nothing is changed, `also` included, and the reason is answered.
 */
export async function queueFollowUp(
	store: Pick<DispatchParts["saved"], "change">, repository: string, entry: FollowUp,
	also: (saved: SavedDispatches) => SavedDispatches = saved => saved,
): Promise<string | null> {
	let full: string | null = null;
	await store.change(repository, saved => {
		full = whyNoRoom(saved, entry);
		return full === null ? also({ ...saved, followUps: [...followUpsOf(saved), entry] }) : saved;
	});
	return full;
}

/** Without those `drops` names. */
export function withoutFollowUps(saved: SavedDispatches, drops: (entry: FollowUp) => boolean): SavedDispatches {
	return saved.followUps === undefined ? saved : { ...saved, followUps: saved.followUps.filter(each => !drops(each)) };
}

/** Whether it waits for a plan limit's reset that is still to come (issue 1247). `hasResetWait` also counts one whose reset has passed. */
export const isBeforeReset = ({ notBefore }: FollowUp, now: number): boolean => notBefore !== undefined && Date.parse(notBefore) > now;

/** Without the worker's waits for a reset that is still to come, but for the ids in `keep`. */
export const withoutResetWaits = (saved: SavedDispatches, worktree: string, now: number, keep: ReadonlySet<string>): SavedDispatches =>
	withoutFollowUps(saved, each => each.worktree === worktree && isBeforeReset(each, now) && !keep.has(each.id));

/** Without a review's points for the worker that are not being typed, as when the loop lets it go. */
export const withoutUntypedReview = (saved: SavedDispatches, worktree: string): SavedDispatches =>
	withoutFollowUps(saved, each => each.from === "review" && each.worktree === worktree && each.sending !== true);

function changed(saved: SavedDispatches, id: string, next: (entry: FollowUp) => FollowUp): SavedDispatches {
	return { ...saved, followUps: followUpsOf(saved).map(entry => entry.id === id ? next(entry) : entry) };
}

/** With one noted as being typed, into the session it goes to. */
export const withSending = (saved: SavedDispatches, id: string, target: FollowUpTarget): SavedDispatches =>
	changed(saved, id, entry => ({ ...entry, target, sending: true }));

/** With one that was not sent: waiting as before, or for the person because of `problem`. */
export const withNotSent = (saved: SavedDispatches, id: string, problem: FollowUpProblem | null): SavedDispatches =>
	changed(saved, id, ({ sending: _sending, ...kept }) => problem === null ? kept : { ...kept, problem });

/** With one as a press of Send lets it through: nothing holds it, and one the person did not write is approved. */
export const withReleased = (saved: SavedDispatches, id: string): SavedDispatches =>
	changed(saved, id, ({ held: _held, sending: _sending, problem: _problem, notBefore: _notBefore, ask, ...entry }) =>
		entry.from !== "person" || ask !== undefined ? { ...entry, approved: true } : entry);

/** With one held by the person, or let go. */
export const withHold = (saved: SavedDispatches, id: string, on: boolean): SavedDispatches =>
	changed(saved, id, entry => {
		const { held: _held, ...free } = entry;
		return on ? { ...entry, held: true } : free;
	});

/** With new words for one. They were not typed anywhere, and are the person's, so a check that passes does not drop them. */
export const withWords = (saved: SavedDispatches, id: string, text: string): SavedDispatches =>
	changed(saved, id, ({ problem: _problem, sending: _sending, ...entry }) => ({ ...entry, from: entry.from === "checks" ? "person" : entry.from, text }));
