import type { Repository } from "../shared/model";
import { type SeenReviews, withNewReviews } from "../shared/review-rounds";
import type { SettingsHolder } from "./settings";
import { messageOf } from "../shared/error-message";

/**
 * The last review round the person saw of each branch (issue 731), kept in
 * the settings file so it outlives a restart, and the listings marked with
 * each round newer than that (`Worktree.newReview`). The window says a round
 * was seen when its Review tab showed it.
 */
export interface ReviewsSeen {
	/** A repository as read, with its new rounds marked. Entries that no longer apply are forgotten (see `withNewReviews`). */
	mark(repository: Repository): Repository;
	/** The person saw this round of a branch's review. Never lowers a round seen already. Answers whether anything changed. */
	see(repository: string, branch: string, round: number): boolean;
	/** Forget a repository that left the list. */
	remove(repository: string): void;
}

const sameRounds = (one: Readonly<Record<string, number>>, other: Readonly<Record<string, number>>): boolean => {
	const keys = Object.keys(one);
	return keys.length === Object.keys(other).length && keys.every(key => one[key] === other[key]);
};

/** Whether the window named a round that can be one: a repository, a branch, and a whole round from 1. */
const isRound = (repository: string, branch: string, round: number): boolean =>
	repository !== "" && repository !== "__proto__" && branch !== "" && Number.isSafeInteger(round) && round >= 1;

export function createReviewsSeen(settings: SettingsHolder, initial: SeenReviews, warn: (message: string) => void = console.warn): ReviewsSeen {
	const seen: SeenReviews = structuredClone(initial);

	/** Save every repository's rounds, leaving every other part of the settings as it is. A failure is logged and changes nothing. */
	const save = () => void settings.inTurn(async () => {
		const current = await settings.current();
		const next = { ...current };
		if (Object.keys(seen).length > 0) next.reviewsSeen = structuredClone(seen);
		else delete next.reviewsSeen;
		if (current.reviewsSeen === undefined && next.reviewsSeen === undefined) return;
		try {
			await settings.save(next);
		} catch (error) {
			// Only the file and the reason: branch names stay out of the log.
			warn(`Could not save which review rounds were seen to ${settings.file}: ${messageOf(error)}`);
		}
	});

	const keep = (repository: string, rounds: Record<string, number>): boolean => {
		const before = Object.hasOwn(seen, repository) ? seen[repository]! : {};
		if (sameRounds(before, rounds)) return false;
		if (Object.keys(rounds).length > 0) seen[repository] = rounds;
		else delete seen[repository];
		return true;
	};

	return {
		mark(repository) {
			const { repository: shown, seen: rounds } = withNewReviews(repository, Object.hasOwn(seen, repository.path) ? seen[repository.path] : undefined);
			if (keep(repository.path, rounds)) save();
			return shown;
		},
		see(repository, branch, round) {
			if (!isRound(repository, branch, round)) return false;
			const rounds = Object.hasOwn(seen, repository) ? seen[repository]! : {};
			if (Object.hasOwn(rounds, branch) && rounds[branch]! >= round) return false;
			if (!keep(repository, { ...rounds, [branch]: round })) return false;
			save();
			return true;
		},
		remove(repository) {
			if (keep(repository, {})) save();
		},
	};
}
