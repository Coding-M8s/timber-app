import { messageOf } from "../shared/error-message";
import type { IssueAttempt } from "../shared/phone/issue-params";

/**
 * The issues and comments phones asked for (issue 1166), each by the id its
 * page made for one press of the button, so none is made twice: a phone
 * often loses its connection before the answer comes. An attempt runs once.
 * The same one again is answered with the first's answer, also while it
 * runs. Kept in memory only, so after the app starts again an attempt is
 * unknown, and the page then says to look in the tracker.
 *
 * An id is random and never told to another phone, so it is not tied to one.
 */
export interface PhoneAttempts {
	/** Run `work` as this attempt, or answer how it went when it ran before. */
	run<Result>(attempt: string, work: () => Promise<Result>): Promise<Result>;
	/** How an attempt went, once it ended. */
	read(attempt: string): Promise<IssueAttempt>;
}

/** The most attempts kept. The oldest that ended go first, never one that runs. */
export const MAX_ATTEMPTS = 200;

export function createPhoneAttempts(limit = MAX_ATTEMPTS): PhoneAttempts {
	const attempts = new Map<string, { answer: Promise<unknown>; ended: boolean }>();
	function forgetOldest(): void {
		for (const [id, { ended }] of attempts) {
			if (attempts.size <= limit) return;
			if (ended) attempts.delete(id);
		}
	}
	return {
		run<Result>(attempt: string, work: () => Promise<Result>): Promise<Result> {
			const known = attempts.get(attempt);
			if (known !== undefined) return known.answer as Promise<Result>;
			const answer = work();
			const kept = { answer, ended: false };
			attempts.set(attempt, kept);
			const end = () => {
				kept.ended = true;
				forgetOldest();
			};
			answer.then(end, end);
			return answer;
		},
		async read(attempt) {
			const known = attempts.get(attempt);
			if (known === undefined) return { state: "unknown" };
			try {
				return { state: "ended", result: await known.answer as Extract<IssueAttempt, { state: "ended" }>["result"] };
			} catch (error) {
				return { state: "failed", message: messageOf(error) };
			}
		},
	};
}
