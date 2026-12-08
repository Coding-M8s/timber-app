import { parseRemoteNames } from "../shared/fallback-base";
import type { ReviewRound, SetupState } from "../shared/model";
import { REVIEW_REF_FORMAT, latestRound, parseReviewRefs, reviewRefPatterns, reviewRemoteOf, roundAuthor } from "../shared/review-rounds";
import type { ConfiguredBaseReader } from "./configured-base";
import { type ReadGitOptions, type ReadGitRun, readGit } from "./read-git";

/** These queries take well under a second. One this slow is stuck, and answers as if Git could not. */
const GIT_TIMEOUT_MS = 20_000;
/** Timber's own limit for a round's review.json. */
const ROUND_LIMIT_BYTES = 1_000_000;
/** Up to 999,999 round names of a few bytes each; a listing longer than this is not Timber's. */
const LISTING_LIMIT_BYTES = 16 * 1024 * 1024;
/** Commits remembered: far more than the reviews of every listed branch. */
const MOST_REMEMBERED = 2000;

export type ReadReviewGit = (args: readonly string[], options: ReadGitOptions) => Promise<ReadGitRun>;

/**
 * Reads the latest review round of each listed branch (issue 731), from the
 * local review ref and the review remote's copy the background fetch keeps
 * (see src/shared/review-rounds.ts), read-only, with no network. A commit's
 * round never changes, so each commit is read once and remembered.
 */
export interface ReviewRoundsReader {
	/**
	 * The latest round of each of `branches`, or null for one with no review.
	 * A branch whose review Git could not read is left out. Null as a whole
	 * when Git could not list the review refs.
	 */
	read(commonGitDir: string, branches: readonly string[], remote: string | null): Promise<Map<string, ReviewRound | null> | null>;
}

export function createReviewRoundsReader(git: ReadReviewGit = readGit): ReviewRoundsReader {
	/** By commit: its latest round, or null when it has none. */
	const remembered = new Map<string, ReviewRound | null>();

	async function ask(commonGitDir: string, args: readonly string[], limitBytes?: number): Promise<string | null> {
		try {
			const answer = await git(["--git-dir", commonGitDir, ...args], { timeoutMs: GIT_TIMEOUT_MS, ...(limitBytes === undefined ? {} : { limitBytes }) });
			return answer.started && answer.exitCode === 0 && !answer.truncated ? answer.stdout : null;
		} catch {
			return null;
		}
	}

	/** The latest round a commit holds, null when none, or undefined when Git could not say. */
	async function roundOf(commonGitDir: string, commit: string): Promise<ReviewRound | null | undefined> {
		if (remembered.has(commit)) return remembered.get(commit);
		const names = await ask(commonGitDir, ["ls-tree", "--name-only", commit, "rounds/"], LISTING_LIMIT_BYTES);
		if (names === null) return undefined;
		const round = latestRound(names);
		let answer: ReviewRound | null = null;
		let whole = true;
		if (round !== null) {
			// A document that cannot be read still counts as a round: only who ran it goes unsaid.
			const document = await ask(commonGitDir, ["cat-file", "blob", `${commit}:rounds/${round}/review.json`], ROUND_LIMIT_BYTES);
			answer = { round, by: document === null ? null : roundAuthor(document) };
			whole = document !== null;
		}
		// Only what was read whole is remembered: a read that failed, such as one that timed out, is tried again next time.
		if (whole) {
			if (remembered.size >= MOST_REMEMBERED) remembered.delete(remembered.keys().next().value!);
			remembered.set(commit, answer);
		}
		return answer;
	}

	/** The latest round among a branch's review commits, null when none has one, or undefined when one could not be read. */
	async function latestOf(commonGitDir: string, commits: readonly string[]): Promise<ReviewRound | null | undefined> {
		let latest: ReviewRound | null = null;
		for (const commit of commits) {
			const round = await roundOf(commonGitDir, commit);
			if (round === undefined) return undefined;
			if (round !== null && (latest === null || round.round > latest.round)) latest = round;
		}
		return latest;
	}

	return {
		async read(commonGitDir, branches, remote) {
			const listed = await ask(commonGitDir, ["for-each-ref", `--format=${REVIEW_REF_FORMAT}`, ...reviewRefPatterns(remote)]);
			if (listed === null) return null;
			const refs = parseReviewRefs(listed, remote);
			const rounds = new Map<string, ReviewRound | null>();
			for (const branch of new Set(branches)) {
				const latest = await latestOf(commonGitDir, refs.get(branch) ?? []);
				// Part of it unread could hide a newer round, so the branch is not judged at all.
				if (latest !== undefined) rounds.set(branch, latest);
			}
			return rounds;
		},
	};
}

/** Where the review remote of one repository is read from. */
export interface ReviewRemoteSources {
	/** The Timber executable, or null when Timber is not ready: then only `origin` or the only remote can be chosen while no settings file exists. */
	timber: string | null;
	commonGitDir: string;
	primaryRoot: string;
	/** Whether Timber's settings files exist (see ./setup-state.ts). */
	setup: SetupState;
	configuredBase: ConfiguredBaseReader;
	git?: ReadReviewGit;
}

/**
 * The repository's review remote, as Timber chooses it (`reviewRemoteOf`):
 * Timber's effective `remote` setting, read only when one of its settings
 * files exists, else `origin`, else the only remote. Null when it cannot be
 * told, such as when the settings could not be read.
 */
export async function readReviewRemote(sources: ReviewRemoteSources): Promise<string | null> {
	const git = sources.git ?? readGit;
	let names: string;
	try {
		const answer = await git(["--git-dir", sources.commonGitDir, "remote"], { timeoutMs: GIT_TIMEOUT_MS });
		if (!answer.started || answer.exitCode !== 0) return null;
		names = answer.stdout;
	} catch {
		return null;
	}
	const remotes = parseRemoteNames(names);
	if (sources.setup === "unknown") return null;
	if (sources.setup === "none") return reviewRemoteOf(null, remotes);
	if (sources.timber === null) return null;
	const configured = await sources.configuredBase(sources.timber, sources.primaryRoot);
	return configured === null ? null : reviewRemoteOf(configured.remote, remotes);
}
