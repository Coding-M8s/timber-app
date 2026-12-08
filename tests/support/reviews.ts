import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { git } from "./timber";

/**
 * A review commit as Timber stores one (issue 731): `rounds/<n>/review.json`
 * for each round, holding who ran it, and a decisions file, in a repository
 * of its own under `root`. Answers that repository, whose HEAD is the
 * commit, to push or fetch from.
 */
export function reviewCommit(root: string, rounds: Readonly<Record<number, string | null>>, decisions: Readonly<Record<string, string>> = {}): string {
	const folder = mkdtempSync(join(root, "review-"));
	git(folder, "init", "-q");
	for (const [round, ranBy] of Object.entries(rounds)) {
		mkdirSync(join(folder, "rounds", round), { recursive: true });
		writeFileSync(join(folder, "rounds", round, "review.json"), JSON.stringify(ranBy === null ? { version: 1 } : { version: 1, ranBy }));
	}
	for (const [login, text] of Object.entries(decisions)) {
		mkdirSync(join(folder, "decisions"), { recursive: true });
		writeFileSync(join(folder, "decisions", `${login}.json`), text);
	}
	git(folder, "add", ".");
	git(folder, "commit", "-q", "-m", "Review");
	return folder;
}

/** Put the HEAD of a review commit's repository (`reviewCommit`) on `ref` of `repository`, forced. Answers the commit. */
export function placeReview(repository: string, review: string, ref: string): string {
	git(repository, "fetch", "-q", review, `+HEAD:${ref}`);
	return git(review, "rev-parse", "HEAD").trim();
}
