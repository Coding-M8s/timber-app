import type { Engine } from "../../shared/engine";
import type { Repository, TimberStatus } from "../../shared/model";
import {
	type ReviewAction, type ReportDecision, type ReviewFailure, type ReviewLookup, type ReviewRequest, UNSUPPORTED_REVIEW_MESSAGE, decisionProblem,
	readReviewDocument, readReviewRecord,
} from "../../shared/review-artifact";
import { worktreeReadRefusal } from "./mock-timber-ready";

/** The part of the engine about a branch's review. */
export type ReviewArtifactCapabilities = Pick<Engine, "readReview" | "decideReview" | "syncReview" | "readReviewRound" | "readReviewShot">;

/** One decisions file, as Timber stores it. */
export interface MockDecisions {
	login: string;
	name?: string;
	picks?: Record<string, string>;
	notes?: Record<string, string>;
	answers?: Record<string, string>;
}

export interface ReviewArtifactControls {
	/** Publish a round on a worktree's branch, by its path, as `timber review publish` would on any machine: it shows once a sync brings it in. Null takes every round away. */
	publishReviewRound(worktree: string, review: Record<string, unknown> | null): void;
	/** Another viewer decides on a worktree's review on their own machine: it shows once a sync, or a decision, fetches it. */
	addReviewViewer(worktree: string, decisions: MockDecisions): void;
	/** Make pushes for a worktree's review fail with this reason from now on, or work again with null. A decision is still saved locally, as Timber does. */
	failReviewPush(worktree: string, reason: Extract<ReviewFailure, "offline" | "sign-in-needed"> | null): void;
	/** Make every later decision fail, saving nothing, with this message as Timber's reason (issue 951), or save again with null. */
	failReviewDecisions(message: string | null): void;
	/** Act out a Timber without `__app-review` (false), or with it (true, the default). */
	setReviewSupport(supported: boolean): void;
	/** Hold every decision and sync until `releaseReviewWrites`, as a slow remote would. */
	holdReviewWrites(): void;
	releaseReviewWrites(): void;
	/** Every run of `__app-review`, in order: the action, the worktree, and the decision. */
	reviewRuns(): { action: ReviewAction; worktree: string; decision: ReportDecision | null }[];
}

/** The signed-in account in the mock, as on the issues board. */
export const MOCK_REVIEW_LOGIN = "octo-sam";
/** The sample worktree whose branch has a review. */
export const MOCK_REVIEW_WORKTREE = "/work/timber-worktrees/feat-github-issue-lookup";

/** A small picture, for the evidence. */
const SAMPLE_SHOT = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAg0lEQVR4nA3JIQGFIQxG0Rfnr0EDNBp9zQwhvhCYNUBPrwFmYR7Hnt9HNWpQRolyKqhL/T6ykYM0UqSTQV7yxWmcwTGOOM4JzuW82I092MYW29nBvuwXamggQ0KOAl30YjXWYBlLLGcF67JezMYcTGOK6cxgXuaL3uiDbnTRnR70S/8DAtBg4X0OEKMAAAAASUVORK5CYII=";

const TARGET = {
	branch: "feat/github-issue-lookup",
	commit: "1f3c9a0b2d4e6f8a1b3c5d7e9f0a2b4c6d8e0f1a",
	base: "origin/main",
	mergeBase: "a1b2c3d4e5f60718293a4b5c6d7e8f9012345678",
	diff: { files: 4, additions: 96, deletions: 12 },
	pullRequest: { number: 128, url: "https://github.com/coding-m8s/timber/pull/128" },
};

/** The first round, whose deductions name no finding, as in a review from before Timber had the field; the second links them, with one that is for no finding. */
export function sampleReviewRound(round: 1 | 2): Record<string, unknown> {
	const first = {
		version: 1,
		verdict: { state: "blocked", text: "The retry count is read before the config loads, so every request fails at start." },
		score: { value: 54, deductions: [{ points: 30, reason: "Requests fail at start." }, { points: 16, reason: "No test reads the config." }] },
		target: TARGET,
		reviewers: [{ agent: "claude", model: "claude-opus-5-5" }],
		ranBy: "mona-lee",
		findings: [
			{ slug: "retries-before-config", label: "Retries read too early", severity: "blocking", path: "README.md", line: 3, problem: "retries is set before readConfig runs.", fix: "Read the config first." },
			{ slug: "backoff-name", label: "Unit in the name", severity: "nit", path: "src/changed-1.ts", line: 4, problem: "backoffMilliseconds is long.", fix: "Name it backoffMs." },
		],
	};
	if (round === 1) return first;
	return {
		...first,
		verdict: { state: "changes", text: "One blocking finding: the backoff grows without a limit. The rest are optional." },
		score: { value: 78, deductions: [
			{ points: 12, reason: "Backoff grows without a limit.", finding: "backoff-unbounded" },
			{ points: 3, reason: "A person cannot stop a retry that waits.", finding: "backoff-unbounded" },
			{ points: 4, reason: "No test covers a slow remote.", finding: "slow-remote-test" },
			{ points: 3, reason: "Retrying a slow remote is only partly done." },
		] },
		reviewers: [{ agent: "claude", model: "claude-opus-5-5" }, { agent: "codex" }],
		findings: [
			{
				slug: "backoff-unbounded", label: "Backoff without a limit", severity: "blocking", path: "README.md", line: 4, endLine: 4,
				problem: "The backoff doubles on every retry and never stops growing.\nAfter ten retries a request waits over four minutes.",
				fix: "Stop doubling at 30 seconds.", alternatives: [{ key: "jitter", label: "Add jitter and cap at 10 retries" }], confidence: 0.9,
			},
			{ slug: "slow-remote-test", label: "No test for a slow remote", severity: "issue", path: "src/changed-1.ts", line: 4, problem: "Nothing checks a remote that answers late.", fix: "Add a test with a remote that waits." },
			{ slug: "lookup-cache", label: "Lookups are not cached", severity: "issue", path: "src/changed-2.ts", problem: "Each lookup asks GitHub again." },
			{ slug: "backoff-name", label: "Unit in the name", severity: "nit", path: "src/changed-1.ts", line: 4, problem: "backoffMilliseconds is long.", fix: "Name it backoffMs." },
			{ slug: "error-wording", label: "Error wording", severity: "thought", path: "src/gone.ts", line: 9, problem: "The message says \"failed\" twice." },
		],
		questions: [
			{ slug: "offline-lookup", path: "src/changed-1.ts", line: 2, text: "Should an offline lookup keep the last answer, or fail?" },
		],
		requirements: [{ text: "Look up a GitHub issue by number.", state: "met" }, { text: "Retry a slow remote.", state: "partial" }],
		verification: [
			{ step: "Run the lookup tests", command: "bun test tests/lookup.test.ts", result: "18 pass, 0 fail", state: "passed" },
			{ step: "Look up an issue offline", result: "The app waited four minutes", state: "failed" },
			{ step: "Try GitHub Enterprise", result: "Not run: no Enterprise server", state: "skipped" },
		],
		dismissed: [{ check: "Windows paths", reason: "The change does not touch paths." }],
		followUps: ["Share the backoff with the fetcher."],
		evidence: [{ image: "slow-lookup.png", caption: "A lookup waiting on a slow remote" }],
	};
}

interface Side {
	rounds: Record<string, unknown>[];
	decisions: Map<string, Required<Omit<MockDecisions, "name">> & { name?: string; updated: Record<string, string>; updatedAt: string }>;
}

interface MockReview {
	/** What this machine has: the remote as last fetched, with local decisions over it. */
	local: Side;
	/** What the remote holds. */
	remote: Side;
	/** Local decisions not pushed yet, by login. */
	unshared: Set<string>;
	pushFails: Extract<ReviewFailure, "offline" | "sign-in-needed"> | null;
	/** Grows with every change, so each state has its own commit. */
	version: number;
}

const copySide = (side: Side): Side => ({ rounds: structuredClone(side.rounds), decisions: new Map([...side.decisions].map(([login, file]) => [login, structuredClone(file)])) });
const emptySide = (): Side => ({ rounds: [], decisions: new Map() });
const commitOf = (version: number) => version.toString(16).padStart(40, "c");
const failureText: Record<"offline" | "sign-in-needed", string> = {
	offline: "Could not fetch from the remote \"origin\": Could not resolve host: github.com",
	"sign-in-needed": "The remote \"origin\" needs a sign-in, and Timber never prompts. Sign in with a Git credential helper, an SSH agent or gh auth login, then try again.",
};

/** The sample: the second round published, with a teammate's decisions on it, already fetched here. */
function sampleReview(): MockReview {
	const side = emptySide();
	side.rounds = [sampleReviewRound(1), sampleReviewRound(2)];
	const at = "2026-03-01T12:00:00.000Z";
	side.decisions.set("mona-lee", { login: "mona-lee", picks: { "backoff-unbounded": "fix", "lookup-cache": "leave" }, notes: { "lookup-cache": "Not worth it for now." }, answers: { "offline-lookup": "Keep the last answer." }, updated: { "backoff-unbounded": at, "lookup-cache": at, "offline-lookup": at }, updatedAt: at });
	side.decisions.set("jo-park", { login: "jo-park", picks: { "backoff-unbounded": "jitter" }, notes: {}, answers: {}, updated: { "backoff-unbounded": at }, updatedAt: at });
	return { local: copySide(side), remote: side, unshared: new Set(), pushFails: null, version: 1 };
}

/**
 * Reviews on `refs/timber/reviews/<branch>`, acted out from sample data for
 * the browser build and tests. Answers go through the app's own record
 * reader, exactly as Timber's would. As Timber does: a read uses no
 * network; a sync brings in what the remote has and pushes local
 * decisions; a decision is saved locally first, and an unreachable remote
 * leaves it saved but not shared.
 */
export function createMockReviewArtifacts(listed: (path: string) => Repository | undefined, timber: () => TimberStatus,
	written: (change: { repository: string; worktree: string; login: string | null }) => void = () => {}): ReviewArtifactCapabilities & ReviewArtifactControls {
	/** The login each repository's last decision named: the app fills it in on answers that name none. */
	const logins = new Map<string, string>();
	const reviews = new Map<string, MockReview>([[MOCK_REVIEW_WORKTREE, sampleReview()]]);
	const runs: { action: ReviewAction; worktree: string; decision: ReportDecision | null }[] = [];
	const reads = new Map<string, number>();
	let supported = true;
	let held: (() => void)[] | null = null;
	let decisionsFail: string | null = null;
	let clock = Date.parse("2026-03-02T09:00:00.000Z");

	const reviewOf = (worktree: string): MockReview => {
		let review = reviews.get(worktree);
		if (!review) {
			review = { local: emptySide(), remote: emptySide(), unshared: new Set(), pushFails: null, version: 1 };
			reviews.set(worktree, review);
		}
		return review;
	};

	/** The record Timber would print for this state, read as the app reads Timber's. */
	const record = (action: ReviewAction, repository: Repository, worktree: string, outcome: string, me: string | null, warnings: string[] = []): ReviewLookup => {
		const tree = repository.worktrees.find(candidate => candidate.path === worktree)!;
		const review = reviewOf(worktree);
		const { rounds, decisions } = review.local;
		const latest = rounds.at(-1) ?? null;
		const slugs = new Set([...((latest?.findings ?? []) as { slug: string }[]), ...((latest?.questions ?? []) as { slug: string }[])].map(entry => entry.slug));
		const printed = {
			schemaVersion: 1, action,
			repository: { commonGitDir: `${repository.path}/.git`, primaryWorktreeRoot: repository.path, currentWorktreeRoot: repository.path },
			worktree: { path: tree.path, branch: tree.branch, isPrimary: tree.primary },
			remote: "origin", ref: `refs/timber/reviews/${tree.branch}`,
			commit: rounds.length === 0 && decisions.size === 0 ? null : commitOf(review.version),
			outcome: action === "read" && latest === null ? "none" : outcome,
			shared: review.unshared.size === 0,
			round: latest === null ? null : rounds.length, rounds: rounds.map((_, index) => index + 1),
			review: latest, shots: ((latest?.evidence ?? []) as { image: string }[]).map(item => item.image).sort(), problem: null,
			decisions: [...decisions.values()].sort((left, right) => left.login.localeCompare(right.login))
				.map(file => ({ version: 1, ...file, orphaned: [...Object.keys(file.picks), ...Object.keys(file.answers)].filter(slug => !slugs.has(slug)) })),
			me: me === null ? null : { login: me }, warnings, reason: null, diagnostic: null,
		};
		const answer = readReviewRecord(JSON.stringify(printed), "", 0, worktree, action);
		if (me !== null) logins.set(repository.path, me);
		const login = logins.get(repository.path);
		return answer.ok && answer.record.me === null && login !== undefined ? { ok: true, record: { ...answer.record, me: { login, name: null } } } : answer;
	};
	/** As the main process: told after each decision and sync, however it ended. */
	const told = async (request: ReviewRequest, run: () => Promise<ReviewLookup>): Promise<ReviewLookup> => {
		const answer = await run();
		written({ repository: request.repository, worktree: request.worktree, login: logins.get(request.repository) ?? null });
		return answer;
	};

	const failure = (reason: ReviewFailure, diagnostic: string): ReviewLookup => ({ ok: false, reason, message: diagnostic });

	/** Bring the remote's rounds and other people's decisions in; the person's own local ones win, as each login's file is merged per slug. */
	const fetchInto = (review: MockReview) => {
		const merged = copySide(review.remote);
		for (const login of review.unshared) {
			const mine = review.local.decisions.get(login);
			if (mine) merged.decisions.set(login, structuredClone(mine));
		}
		review.local = merged;
		review.version++;
	};

	const push = (review: MockReview) => {
		for (const login of review.unshared) review.remote.decisions.set(login, structuredClone(review.local.decisions.get(login)!));
		review.unshared.clear();
	};

	/** How a run begins: refused before Timber runs, refused by Timber, or the repository to act in. */
	type Started = { message: string; unsupported?: boolean } | { failed: ReviewLookup } | { repository: Repository };
	const start = async (request: ReviewRequest, action: ReviewAction, decision: ReportDecision | null): Promise<Started> => {
		const checked = worktreeReadRefusal(request, "a review", listed, timber, reads);
		if ("message" in checked) return { message: checked.message };
		runs.push({ action, worktree: request.worktree, decision: structuredClone(decision) });
		if (action !== "read" && held) await new Promise<void>(resolve => held!.push(resolve));
		if (!supported) return { message: UNSUPPORTED_REVIEW_MESSAGE, unsupported: true };
		if (!checked.repository.worktrees.some(candidate => candidate.path === request.worktree)) return { failed: failure("refused", "No registered worktree matches that path or branch. Pass an absolute worktree path or an exact branch name from timber ls --json.") };
		return { repository: checked.repository };
	};

	const decide = (review: MockReview, decision: ReportDecision) => {
		const file = review.local.decisions.get(MOCK_REVIEW_LOGIN) ?? { login: MOCK_REVIEW_LOGIN, picks: {}, notes: {}, answers: {}, updated: {}, updatedAt: new Date(0).toISOString() };
		const at = new Date(clock += 60_000).toISOString();
		if (decision.kind === "finding") {
			file.picks[decision.slug] = decision.pick;
			if (decision.note?.trim()) file.notes[decision.slug] = decision.note.trim();
			else delete file.notes[decision.slug];
		} else file.answers[decision.slug] = decision.answer.trim();
		file.updated[decision.slug] = at;
		file.updatedAt = at;
		review.local.decisions.set(MOCK_REVIEW_LOGIN, file);
		review.unshared.add(MOCK_REVIEW_LOGIN);
		review.version++;
	};

	return {
		async readReview(request) {
			const started = await start(request, "read", null);
			if ("message" in started) return { ok: false, reason: null, message: started.message, unsupported: started.unsupported ?? false };
			if ("failed" in started) return started.failed;
			return record("read", started.repository, request.worktree, "found", null);
		},
		syncReview: request => told(request, async () => {
			const started = await start(request, "sync", null);
			if ("message" in started) return { ok: false, reason: null, message: started.message, unsupported: started.unsupported ?? false };
			if ("failed" in started) return started.failed;
			const review = reviewOf(request.worktree);
			if (review.pushFails !== null) return failure(review.pushFails, failureText[review.pushFails]);
			fetchInto(review);
			push(review);
			return record("sync", started.repository, request.worktree, "synced", null);
		}),
		decideReview: request => told(request, async () => {
			const started = await start(request, "decide", request.decision);
			if ("message" in started) return { ok: false, reason: null, message: started.message, unsupported: started.unsupported ?? false };
			if ("failed" in started) return started.failed;
			if (decisionsFail !== null) return failure("failed", decisionsFail);
			const review = reviewOf(request.worktree);
			const latest = review.local.rounds.at(-1);
			const problem = decisionProblem(request.decision, latest ? readReviewDocument(latest) : null);
			if (problem !== null) return failure("refused", problem);
			// Saved locally first; then fetched, merged, and pushed when the remote answers.
			decide(review, request.decision);
			if (review.pushFails !== null) {
				return record("decide", started.repository, request.worktree, "saved", MOCK_REVIEW_LOGIN, [`${failureText[review.pushFails]} The decision is saved locally; run timber review sync to share it.`]);
			}
			fetchInto(review);
			push(review);
			return record("decide", started.repository, request.worktree, "saved", MOCK_REVIEW_LOGIN);
		}),
		async readReviewRound(request) {
			const review = reviews.get(request.worktree);
			const round = review?.local.rounds[request.round - 1];
			if (!review || request.commit !== commitOf(review.version) || !round) return { ok: false, message: `Round ${request.round} cannot be read. It is not on the review's ref.` };
			const parsed = readReviewDocument(round);
			return parsed === null ? { ok: false, message: `Round ${request.round} is not a review this app can read.` } : { ok: true, review: parsed, shots: parsed.evidence.map(item => item.image) };
		},
		async readReviewShot(request) {
			const round = reviews.get(request.worktree)?.local.rounds[request.round - 1];
			const named = ((round?.evidence ?? []) as { image: string }[]).some(item => item.image === request.name);
			return named ? { ok: true, url: SAMPLE_SHOT } : { ok: false, message: `${request.name} cannot be shown. It is not on the review's ref.` };
		},
		publishReviewRound(worktree, review) {
			const state = reviewOf(worktree);
			if (review === null) state.remote.rounds = [];
			else state.remote.rounds.push(structuredClone(review));
		},
		addReviewViewer(worktree, decisions) {
			const at = new Date(clock += 60_000).toISOString();
			const picks = decisions.picks ?? {};
			const answers = decisions.answers ?? {};
			const updated = Object.fromEntries([...Object.keys(picks), ...Object.keys(answers)].map(slug => [slug, at]));
			reviewOf(worktree).remote.decisions.set(decisions.login, { login: decisions.login, ...(decisions.name ? { name: decisions.name } : {}), picks, notes: decisions.notes ?? {}, answers, updated, updatedAt: at });
		},
		failReviewPush(worktree, reason) {
			reviewOf(worktree).pushFails = reason;
		},
		failReviewDecisions(message) {
			decisionsFail = message;
		},
		setReviewSupport(value) {
			supported = value;
		},
		holdReviewWrites() {
			held ??= [];
		},
		releaseReviewWrites() {
			const waiting = held ?? [];
			held = null;
			for (const resolve of waiting) resolve();
		},
		reviewRuns: () => structuredClone(runs),
	};
}
