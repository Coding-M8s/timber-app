import { isRepositoryPath, tidyPaths } from "./repository-paths";

/**
 * The "Delete my review on Done" setting (issue 688): where the Done
 * dialog's "Delete the review for everyone" switch starts for the pull
 * request's author. Pure. Kept in the app's preferences (the `reviewDelete`
 * preference), by the primary checkout of each repository, never in the
 * repository itself.
 *
 * "When the PR merged" is the default: the switch starts on only when the
 * pull request merged. "Always" starts it on whether it merged or not. It
 * never applies to anyone but the pull request's author, who can still flip
 * the switch in the dialog.
 *
 * A saved value that cannot be read, any part of it, takes the default:
 * nothing here ever turns "Always" on by accident.
 */
export interface ReviewDeleteSetting {
	/** The primary checkouts set to "Always", sorted, each once. */
	always: readonly string[];
}

export type ReviewDeleteChoice = "merged" | "always";

/** The most repositories set to "Always". An entry goes when its repository leaves the app, so this only stops a hand-edited file from growing without end. */
export const REVIEW_DELETE_LIMIT = 500;

export function defaultReviewDeleteSetting(): ReviewDeleteSetting {
	return { always: [] };
}

/** The setting from a value that came from outside, or undefined when any of it cannot be read. */
export function readReviewDeleteSetting(value: unknown): ReviewDeleteSetting | undefined {
	if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
	const { always } = value as { always?: unknown };
	if (!Array.isArray(always) || !always.every(isRepositoryPath)) return undefined;
	const paths = tidyPaths(always);
	return paths.length > REVIEW_DELETE_LIMIT ? undefined : { always: paths };
}

export function sameReviewDeleteSetting(one: ReviewDeleteSetting, other: ReviewDeleteSetting): boolean {
	return one.always.length === other.always.length && one.always.every((path, index) => path === other.always[index]);
}

export function writeReviewDeleteSetting(setting: ReviewDeleteSetting): unknown {
	return { always: [...setting.always] };
}

/** One repository's choice, by its primary checkout. */
export function reviewDeleteChoice(setting: ReviewDeleteSetting, repository: string): ReviewDeleteChoice {
	return setting.always.includes(repository) ? "always" : "merged";
}

/** The setting with one repository's choice made. */
export function withReviewDeleteChoice(setting: ReviewDeleteSetting, repository: string, choice: ReviewDeleteChoice): ReviewDeleteSetting {
	const others = setting.always.filter(path => path !== repository);
	return { always: choice === "always" ? tidyPaths([...others, repository]) : others };
}

/** The setting without a repository that left the app. */
export function forgetReviewDeleteRepository(setting: ReviewDeleteSetting, repository: string): ReviewDeleteSetting {
	return withReviewDeleteChoice(setting, repository, "merged");
}
