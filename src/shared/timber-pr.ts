import type { SavedBase, TimberFailure } from "./model";
import { type Fields, isFields, isTextOrNull } from "./timber-ls";
import { type TimberRun, failureOf } from "./timber-result";
import { displayText } from "./timber-record";

/**
 * `timber pr` with a result file, and what its record means to the
 * interface. Pure: the interface words the command from the same function the
 * main process runs it from (see src/bun/worktree-commands.ts), so the
 * command shown is the command that runs.
 *
 * Timber owns every rule about publishing a branch and opening a pull
 * request: the title, the base, the remote, the login, and the push. Nothing
 * here repeats one. The app never pushes or calls GitHub on its own.
 */

/** A worktree whose last commit's subject to read, for the title a pull request starts with. */
export interface HeadSubjectRequest {
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The worktree's registered path, exactly as Timber lists it. */
	worktree: string;
}

/** Publish a worktree's branch and open a pull request for it. */
export interface CreatePullRequestRequest {
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The worktree's registered path, exactly as Timber lists it. It is the selector given to Timber. */
	worktree: string;
	/** Always passed, even when empty: Timber says what a title needs. */
	title: string;
	/** Passed as `--body` unless it is empty. */
	body: string;
	/** Passed as `--base`. Null for the base Timber saved for the worktree. */
	base: string | null;
	draft: boolean;
	/** Each one is passed as its own `--reviewer`, in this order: a login or `org/team`. Timber checks, trims, and deduplicates them. */
	reviewers: string[];
}

/**
 * Everything after `timber`: the options first, then `--`, then the
 * worktree's registered path as one argument, so a path that starts with a
 * dash is never read as an option. Each value is its own argument after its
 * option, so a title or a description that starts with a dash stays text.
 * `resultFile` is put in as it is.
 */
export function prResultArguments(request: Pick<CreatePullRequestRequest, "worktree" | "title" | "body" | "base" | "draft" | "reviewers">, resultFile: string): string[] {
	return [
		"pr",
		"--title", request.title,
		...(request.body === "" ? [] : ["--body", request.body]),
		...(request.base === null ? [] : ["--base", request.base]),
		...(request.draft ? ["--draft"] : []),
		...request.reviewers.flatMap(reviewer => ["--reviewer", reviewer]),
		"--result-file", resultFile,
		"--", request.worktree,
	];
}

/**
 * The Base field's text as Timber takes it: the spaces around it are left
 * off, and empty means the base Timber saved for the worktree.
 */
export function pullRequestBaseFromText(text: string): string | null {
	const trimmed = text.trim();
	return trimmed === "" ? null : trimmed;
}

/**
 * The Reviewers field's text as Timber takes it: each name between commas or
 * spaces, in the order chosen, with empty ones left out and each once
 * whatever its case, the first kept, so the command shown and the one run
 * list each reviewer once. Nothing else is checked here: Timber trims,
 * deduplicates, and refuses what it cannot request, before it reads a
 * login or pushes.
 */
export function pullRequestReviewersFromText(text: string): string[] {
	const seen = new Set<string>();
	return text.split(/[\s,]+/).filter(name => {
		if (name === "" || seen.has(name.toLowerCase())) return false;
		seen.add(name.toLowerCase());
		return true;
	});
}

/**
 * What the Base field starts as: the saved base in the form `timber pr
 * --base` takes, `<remote>/<branch>`. A saved local branch or commit is not
 * a base Timber opens a pull request into, and nothing saved is not one
 * either, so those leave the field empty and Timber says what it needs.
 */
export function initialPullRequestBase(base: SavedBase | null): string {
	if (base?.kind !== "assigned" || !base.ref.startsWith("refs/remotes/")) return "";
	return base.ref.slice("refs/remotes/".length);
}

/** A pull request Timber reported, with what this run did to the branch. */
export interface ReportedPullRequest {
	number: number;
	/**
	 * `https://github.com/<owner>/<repo>/pull/<number>`, or since Timber 0.1.4
	 * `https://bitbucket.org/<workspace>/<repo>/pull-requests/<id>`, built by
	 * Timber from the validated repository.
	 */
	url: string;
	/** The base branch as the host names it, such as `main`. */
	base: string | null;
	/** This run pushed commits to the remote. */
	published: boolean;
	/** What became of each `--reviewer`, in the order given. Empty when none was given. */
	reviewers: ReviewerRequestOutcome[];
}

/** What Timber did with one `--reviewer` once the pull request was created or found. */
export interface ReviewerRequestOutcome {
	/** The login, or `org/team`, as Timber took it. Made safe to show. */
	name: string;
	kind: "user" | "team";
	result: "requested" | "failed";
	/** Timber's fixed wording when the request failed, made safe to show; never GitHub's text. Null when requested. */
	diagnostic: string | null;
}

/** How one `timber pr` ended. */
export type CreatePullRequestResult =
	/** This run opened the pull request. */
	| ({ outcome: "created" } & ReportedPullRequest)
	/** One from the branch into the same base was already open. Nothing was created, though the branch may have been published. */
	| ({ outcome: "exists" } & ReportedPullRequest)
	/** Timber declined, or the push was refused because the remote branch moved on. Nothing was pushed. */
	| { outcome: "refused"; failure: TimberFailure }
	/**
	 * Something broke. `ran` is false only when the app refused before it ran
	 * anything. `published` is true when this run pushed before it failed,
	 * and null when what it did is unknown.
	 */
	| { outcome: "failed"; ran: boolean; published: boolean | null; failure: TimberFailure };

type Kind = "created" | "exists" | "refused" | "failed";

const KINDS: readonly string[] = ["created", "exists", "refused", "failed"];

interface PrFields {
	result: Kind;
	number: number | null;
	url: string | null;
	base: string | null;
	published: boolean;
	reviewers: ReviewerRequestOutcome[];
}

const REVIEWER_KINDS: readonly string[] = ["user", "team"];
const REVIEWER_RESULTS: readonly string[] = ["requested", "failed"];

/**
 * The `reviewers` list of a record, or null when it is not one: every entry
 * a name, a kind, and a result, with a diagnostic exactly when the request
 * failed. Timber leaves no entry out, so the list is required, even empty.
 */
function readReviewerOutcomes(value: unknown): ReviewerRequestOutcome[] | null {
	if (!Array.isArray(value)) return null;
	const outcomes: ReviewerRequestOutcome[] = [];
	for (const entry of value) {
		const outcome = readReviewerOutcome(entry);
		if (outcome === null) return null;
		outcomes.push(outcome);
	}
	return outcomes;
}

/** One entry of the `reviewers` list, or null when it is not one. */
function readReviewerOutcome(entry: unknown): ReviewerRequestOutcome | null {
	if (!isFields(entry)) return null;
	const { name, kind, result, diagnostic } = entry;
	if (typeof name !== "string" || name.trim() === "" || typeof kind !== "string" || !REVIEWER_KINDS.includes(kind)) return null;
	if (typeof result !== "string" || !REVIEWER_RESULTS.includes(result)) return null;
	const failed = result === "failed";
	if (failed !== (typeof diagnostic === "string") || (failed ? (diagnostic as string).trim() === "" : diagnostic !== null)) return null;
	return {
		// Up to the longest org/team Timber takes: 100 characters, a slash, and 100 more.
		name: displayText(name.trim(), 201),
		kind: kind as ReviewerRequestOutcome["kind"],
		result: result as ReviewerRequestOutcome["result"],
		diagnostic: typeof diagnostic === "string" ? displayText(diagnostic.trim()) : null,
	};
}

/** The `pr` object of a record, or why it cannot be used. */
function readFields(value: unknown): PrFields | string {
	if (!isFields(value)) return "it has no pr object";
	const { result, number, url, base, published } = value as Fields;
	if (typeof result !== "string" || !KINDS.includes(result)) return "its pr result is not one this app knows";
	if (number !== null && (typeof number !== "number" || !Number.isSafeInteger(number) || number <= 0)) return "its pull request number is not a number";
	if (!isTextOrNull(url) || !isTextOrNull(base)) return "its link or base is not text";
	if (typeof published !== "boolean") return "it does not say whether the branch was published";
	const reviewers = readReviewerOutcomes((value as Fields).reviewers);
	if (reviewers === null) return "its reviewers are not a list this app can read";
	return { result: result as Kind, number, url, base, published, reviewers };
}

function isPullRequestLink(url: string): boolean {
	try {
		const parsed = new URL(url);
		return parsed.protocol === "https:" && (parsed.hostname === "github.com" || parsed.hostname === "bitbucket.org");
	} catch {
		return false;
	}
}

/**
 * What one run of `timber pr --result-file` came to. `worktreePath` is the
 * registered path the pull request was asked for: a record about another
 * worktree is not used. A record counts only when its pr object is complete
 * and goes with Timber's outcome. Anything else is a failure whose effect is
 * unknown, since the branch may have been published. What Timber printed is
 * passed on for the details area and never read here.
 */
export function readPrResult(run: TimberRun, worktreePath: string): CreatePullRequestResult {
	const { result } = run;
	if (result.outcome === "failed" && result.record === null) {
		return { outcome: "failed", ran: true, published: null, failure: failureOf(run)! };
	}
	const { record } = result;
	const unreadable = (detail: string) => unknownResult(run, detail, record?.fields.exitCode as number | undefined);
	if (record === null) return unreadable("there is no record");
	if (result.outcome === "cancelled") return unreadable("it says it was cancelled, which timber pr never is");

	if (record.worktree !== null && record.worktree.path !== worktreePath) {
		return {
			outcome: "failed",
			ran: true,
			published: null,
			failure: { command: run.command, diagnostic: `Timber answered with a result for ${record.worktree.path}, not for ${worktreePath}. It was not used, so what it did is unknown. Check the branch and its pull requests before trying again.`, output: run.output },
		};
	}
	const fields = readFields(record.fields.pr);
	if (typeof fields === "string") return unreadable(fields);

	const mismatch = prMismatch(fields, result.outcome);
	if (mismatch !== null) return unreadable(mismatch);

	const { result: kind } = fields;
	if (kind === "created" || kind === "exists") return { outcome: kind, number: fields.number!, url: fields.url!, base: fields.base, published: fields.published, reviewers: fields.reviewers };
	const failure = failureOf(run)!;
	if (kind === "refused") return { outcome: "refused", failure };
	return { outcome: "failed", ran: true, published: fields.published, failure };
}

/** Why a pr object does not go with Timber's outcome, or null when it does. */
function prMismatch(fields: PrFields, outcome: string): string | null {
	const { result: kind } = fields;
	const reported = kind === "created" || kind === "exists";
	if (reported !== (outcome === "succeeded")) return `its result "${kind}" does not go with its outcome "${outcome}"`;
	if (reported !== (fields.number !== null) || reported !== (fields.url !== null)) {
		return reported ? `it reports "${kind}" without a pull request` : `it names a pull request for a result of "${kind}"`;
	}
	if (fields.url !== null && !isPullRequestLink(fields.url)) return "its link is not a GitHub or Bitbucket link";
	if (kind === "refused" && fields.published) return "it says a refused run published the branch";
	if (!reported && fields.reviewers.length > 0) return `it lists reviewers for a result of "${kind}"`;
	return null;
}

/** A record this app cannot use, in the voice of `readTimberResult`: what the command did is unknown. */
function unknownResult(run: TimberRun, detail: string, exitCode: number | undefined): CreatePullRequestResult {
	const exited = exitCode === undefined ? "ended" : `exited with code ${exitCode}`;
	return {
		outcome: "failed",
		ran: true,
		published: null,
		failure: {
			command: run.command,
			diagnostic: `timber pr ${exited} and left a result this app cannot read (${detail}), so what it did is unknown. The details below show what it printed.`,
			output: run.output,
		},
	};
}
