import { isAbsolute } from "node:path";
import { messageOf } from "../shared/error-message";
import type { TimberStatus } from "../shared/model";
import {
	APP_REVIEW_COMMAND, type ReviewAction, type ReviewDecideRequest, type ReportDecision, type ReviewLookup, type ReviewRequest, type ReviewRoundLookup,
	type ReviewRoundRequest, type ReviewShotLookup, type ReviewShotRequest, SHOT_NAME, readReviewDocument, readReviewRecord, reviewArguments,
} from "../shared/review-artifact";
import { createRepositoryTurns } from "./repository-turns";
import type { WhyNot } from "./repository-list";
import { runTimberRecord, withReadyTimber } from "./timber-record";

/** A read uses no network: finding the worktree and reading the ref. */
export const READ_REVIEW_TIMEOUT_MS = 30_000;
/**
 * A decision reads the login from the host (10 seconds in Timber), then
 * fetches and pushes, which Timber gives two minutes each, up to three times
 * when the remote moves meanwhile. Stopping it early could cut a push short.
 */
export const WRITE_REVIEW_TIMEOUT_MS = 5 * 60_000;
/** Timber reads a round of up to 1 MB and decisions files of up to 1 MB each. */
const RECORD_LIMIT_BYTES = 16 * 1024 * 1024;
/** As Timber's own limits for a round's review.json and for one shot. */
const ROUND_LIMIT_BYTES = 1_000_000;
const SHOT_LIMIT_BYTES = 5_000_000;
const GIT_TIMEOUT_MS = 20_000;
const COMMIT = /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const MOST_ROUND = 999_999;

const IMAGE_TYPES: Readonly<Record<string, string>> = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif" };

export interface ReviewArtifactOptions {
	/** Where Timber is, as of the last look (see ./timber.ts). */
	timber: () => Promise<TimberStatus>;
	/** Whether a path is the primary checkout of a repository in the app's list. */
	isListed: (repository: string) => Promise<boolean>;
	environment?: Record<string, string | undefined>;
	/** The Git executable. Tests may pass another. */
	git?: string;
	readTimeoutMs?: number;
	writeTimeoutMs?: number;
	/** The login a repository's last decision named, as the window saved it, for answers that name none. */
	savedLogin?: (repository: string) => Promise<string | null>;
	/** A decision or sync ran in a worktree, however it ended. `login` is the one the repository's last decision named. */
	written?: (change: { repository: string; worktree: string; login: string | null }) => void;
}

export interface ReviewArtifacts {
	read(request: ReviewRequest): Promise<ReviewLookup>;
	/** `whyGone` is a phone's, asked once it is this one's turn, right before Timber runs. */
	decide(request: ReviewDecideRequest, whyGone?: WhyNot): Promise<ReviewLookup>;
	sync(request: ReviewRequest, whyGone?: WhyNot): Promise<ReviewLookup>;
	readRound(request: ReviewRoundRequest): Promise<ReviewRoundLookup>;
	readShot(request: ReviewShotRequest): Promise<ReviewShotLookup>;
}

/** Run `timber __app-review <action> -- <worktree>` in the repository's primary checkout and read its record. */
export async function runReview(executable: string, folder: string, worktree: string, action: ReviewAction, decision: ReportDecision | undefined,
	environment: Record<string, string | undefined>, timeoutMs: number): Promise<ReviewLookup> {
	const output = await runTimberRecord({
		executable, arguments: reviewArguments(action, worktree, decision), folder, environment, timeoutMs, limitBytes: RECORD_LIMIT_BYTES,
		command: APP_REVIEW_COMMAND, where: `for ${worktree}`, tooLong: "a review record holds. The review was not read.",
	});
	if (!output.ok) return { ok: false, reason: null, message: output.message, unsupported: false };
	return readReviewRecord(output.record, output.diagnostic, output.exitCode, worktree, action);
}

/** The bytes of one object, or a message: never more than `limit`. Run with an argument array, read-only. */
async function readBlob(git: string, folder: string, object: string, limit: number): Promise<{ ok: true; bytes: Uint8Array } | { ok: false; message: string }> {
	const run = async (args: string[]) => {
		const child = Bun.spawn([git, ...args], { cwd: folder, stdin: "ignore", stdout: "pipe", stderr: "ignore", env: { ...process.env, GIT_OPTIONAL_LOCKS: "0", LC_ALL: "C" }, timeout: GIT_TIMEOUT_MS });
		const [bytes] = await Promise.all([new Response(child.stdout).bytes(), child.exited]);
		return { exitCode: child.exitCode, bytes };
	};
	const size = await run(["cat-file", "-s", object]);
	const bytes = Number(new TextDecoder().decode(size.bytes).trim());
	if (size.exitCode !== 0 || !Number.isSafeInteger(bytes)) return { ok: false, message: "It is not on the review's ref." };
	if (bytes > limit) return { ok: false, message: `It is larger than ${limit / 1_000_000} MB.` };
	const blob = await run(["cat-file", "blob", object]);
	return blob.exitCode === 0 ? { ok: true, bytes: blob.bytes } : { ok: false, message: "Git could not read it." };
}

/** The shape of a request from the window, which comes over the bridge, checked and not assumed. */
function requestProblem(request: unknown): string | null {
	const { repository, worktree } = (typeof request === "object" && request !== null ? request : {}) as Partial<ReviewRequest>;
	if (typeof repository !== "string" || repository === "") return "The request for a review names no repository.";
	if (typeof worktree !== "string" || !isAbsolute(worktree)) return "The request for a review names no full worktree path.";
	return null;
}

function roundProblem(request: ReviewRoundRequest): string | null {
	if (typeof request.commit !== "string" || !COMMIT.test(request.commit)) return "The request names no review commit.";
	return Number.isSafeInteger(request.round) && request.round >= 1 && request.round <= MOST_ROUND ? null : "The request names no round.";
}

function decisionShapeProblem(decision: unknown): string | null {
	const value = (typeof decision === "object" && decision !== null ? decision : {}) as Record<string, unknown>;
	const text = (entry: unknown) => typeof entry === "string";
	if (value.kind === "finding" && text(value.slug) && text(value.pick) && (value.note === null || text(value.note))) return null;
	if (value.kind === "question" && text(value.slug) && text(value.answer)) return null;
	return "The decision is not complete.";
}

/**
 * Reading and deciding on a branch's review, only for a repository in the
 * app's list, a full worktree path, and while Timber is ready. Timber itself
 * refuses a path that is not a registered worktree of that repository, and a
 * decision the latest round does not offer. Older rounds and shots are read
 * with `git cat-file` from the commit Timber named, read-only.
 *
 * Decisions and syncs of one worktree run one at a time, whoever asked: the
 * window and the phones (issue 1520). Timber records each by moving the local
 * ref, so two at once would race.
 *
 * Nothing Timber or Git printed is logged here: reviews and decisions are
 * other people's text.
 */
export function createReviewArtifacts(options: ReviewArtifactOptions): ReviewArtifacts {
	const { timber, isListed, git = "git" } = options;
	const readTimeout = options.readTimeoutMs ?? READ_REVIEW_TIMEOUT_MS;
	const writeTimeout = options.writeTimeoutMs ?? WRITE_REVIEW_TIMEOUT_MS;
	const timberRun = (request: ReviewRequest, action: ReviewAction, decision?: ReportDecision): Promise<ReviewLookup> => {
		const problem = requestProblem(request) ?? (action === "decide" ? decisionShapeProblem(decision) : null);
		if (problem !== null) return Promise.resolve({ ok: false, reason: null, message: problem, unsupported: false });
		const { repository, worktree } = request;
		return withReadyTimber<ReviewLookup>({
			timber, isListed, repository, couldNot: `${action} the review of ${worktree}`,
			fail: message => ({ ok: false, reason: null, message, unsupported: false }),
			run: executable => runReview(executable, repository, worktree, action, decision, options.environment ?? process.env, action === "read" ? readTimeout : writeTimeout),
		});
	};
	/** A file of a round, once the request and the repository check out. */
	const roundFile = async (request: ReviewRoundRequest, file: string, limit: number) => {
		const problem = requestProblem(request) ?? roundProblem(request);
		if (problem !== null) return { ok: false as const, message: problem };
		try {
			if (!await isListed(request.repository)) return { ok: false as const, message: `${request.repository} is not a repository in the app's list.` };
			return await readBlob(git, request.repository, `${request.commit}:rounds/${request.round}/${file}`, limit);
		} catch (error) {
			return { ok: false as const, message: `Git could not read it: ${messageOf(error)}.` };
		}
	};
	const turns = createRepositoryTurns();
	/** The login each repository's last decision named, since the app started. */
	const logins = new Map<string, string>();
	const loginOf = async (repository: string) => logins.get(repository) ?? await options.savedLogin?.(repository) ?? null;
	/** An answer with the person's login, which Timber names only on a decision. */
	const named = async (repository: string, answer: ReviewLookup): Promise<ReviewLookup> => {
		if (!answer.ok) return answer;
		if (answer.record.me !== null) {
			logins.set(repository, answer.record.me.login);
			return answer;
		}
		const login = await loginOf(repository);
		return login === null ? answer : { ok: true, record: { ...answer.record, me: { login, name: null } } };
	};
	const write = (request: ReviewRequest, action: "decide" | "sync", decision?: ReportDecision, whyGone?: WhyNot): Promise<ReviewLookup> => {
		// Before the queue, which is kept by worktree: a request without one has no place in it.
		const problem = requestProblem(request);
		if (problem !== null) return Promise.resolve({ ok: false, reason: null, message: problem, unsupported: false });
		const { repository, worktree } = request;
		return turns.inTurn(worktree, async () => {
			const gone = whyGone?.() ?? null;
			if (gone !== null) return { ok: false, reason: null, message: `${gone} Nothing was saved.`, unsupported: false };
			const answer = await named(repository, await timberRun(request, action, decision));
			options.written?.({ repository, worktree, login: await loginOf(repository) });
			return answer;
		});
	};
	return {
		read: async request => named(request?.repository, await timberRun(request, "read")),
		decide: (request, whyGone) => write(request, "decide", (request as Partial<ReviewDecideRequest> | null)?.decision, whyGone),
		sync: (request, whyGone) => write(request, "sync", undefined, whyGone),
		async readRound(request) {
			const file = await roundFile(request, "review.json", ROUND_LIMIT_BYTES);
			if (!file.ok) return { ok: false, message: `Round ${request.round} cannot be read. ${file.message}` };
			let parsed: unknown;
			try {
				parsed = JSON.parse(new TextDecoder("utf-8", { fatal: false }).decode(file.bytes));
			} catch {
				parsed = null;
			}
			const review = readReviewDocument(parsed);
			if (review === null) return { ok: false, message: `Round ${request.round} is not a review this app can read.` };
			// Only the shots the round names are offered; any other file stays unread.
			return { ok: true, review, shots: review.evidence.map(item => item.image) };
		},
		async readShot(request) {
			if (typeof request?.name !== "string" || !SHOT_NAME.test(request.name)) return { ok: false, message: "The request names no shot." };
			const file = await roundFile(request, `shots/${request.name}`, SHOT_LIMIT_BYTES);
			if (!file.ok) return { ok: false, message: `${request.name} cannot be shown. ${file.message}` };
			const type = IMAGE_TYPES[request.name.split(".").at(-1)!.toLowerCase()]!;
			return { ok: true, url: `data:${type};base64,${Buffer.from(file.bytes).toString("base64")}` };
		},
	};
}
