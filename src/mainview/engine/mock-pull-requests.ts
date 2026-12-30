import type { Engine } from "../../shared/engine";
import type { Repository, TimberStatus } from "../../shared/model";
import type { CheckRun, PullRequest, PullRequestEntry, PullRequestFailureReason, PullRequestHost, PullRequestList, Reviewer } from "../../shared/pull-requests";
import { timberNotReady } from "./mock-timber-ready";

/** The part of the engine about pull requests. */
export type PullRequestCapabilities = Pick<Engine, "readPullRequests">;

export interface PullRequestControls {
	/**
	 * Decide what the pull requests of one repository, named by its primary
	 * checkout, answer from now on: an answer, or null for the sample.
	 */
	setPullRequests(repository: string, list: PullRequestList | null): void;
	/** How many times the pull requests of a repository were read. */
	pullRequestReads(repository: string): number;
	/** The entry a read would answer for one worktree now, without counting as a read: what the acted `timber done` looks up. */
	pullRequestEntryOf(repository: string, worktree: string): PullRequestEntry | null;
	/** What a read would answer now, without counting as one, or null for a repository not in the list. */
	listNow(repository: string): PullRequestList | null;
	/** From now on the pull request at `url` reads as merged (issue 1554). */
	mergedPull(repository: string, url: string): void;
}

/** How the acted `timber pr` tells the pretend GitHub about a pull request it opened or found. */
export interface PullRequestOpening {
	/** From now on, a worktree that has no pull request in the answer has this one. */
	openedPullRequest(repository: string, worktree: string, pull: PullRequest): void;
	/** From now on the pull request with this number is merged or closed, as when someone does it on the host. */
	setPullRequestState(repository: string, number: number, state: "merged" | "closed"): void;
}

type SampleFields = Partial<Omit<PullRequest, "checks">> & { summary?: PullRequest["checks"]["summary"]; runs?: CheckRun[] };

const run = (name: string, status: CheckRun["status"], link = true): CheckRun => ({
	name,
	status,
	url: link ? `https://github.com/example/checks/${encodeURIComponent(name)}` : null,
});

const reviewer = (name: string, state: Reviewer["state"], kind: Reviewer["kind"] = "user"): Reviewer => ({
	kind,
	name,
	state,
	url: kind === "bot" ? null : kind === "team" ? `https://github.com/orgs/${name.replace("/", "/teams/")}` : `https://github.com/${name}`,
});

/** A Bitbucket reviewer: a display name, which may hold spaces, and the account's page. */
const bitbucketReviewer = (name: string, state: Reviewer["state"], account: string): Reviewer => ({
	kind: "user",
	name,
	state,
	url: `https://bitbucket.org/${account}/`,
});

/** A Bitbucket build status on the head commit. */
const build = (name: string, status: CheckRun["status"]): CheckRun => ({
	name,
	status,
	url: `https://bitbucket.org/example/billing/pipelines/results/${encodeURIComponent(name)}`,
});

/** The end of the log every failing check has in the browser build (issue 1246). */
export const sampleCheckLog = "2026-01-05T10:00:00.0000000Z expected 2 to be 3\n2026-01-05T10:00:01.0000000Z ##[error]Process completed with exit code 1.";

const SAMPLE_RUNS: CheckRun[] = [run("test", "passing"), run("lint", "passing"), run("typecheck", "passing")];

/** A sample pull request. The check counts come from its runs, as the parser counts them. */
const pullRequest = (number: number, branch: string, title: string, fields: SampleFields = {}): PullRequest => {
	const { summary = "passing", runs = SAMPLE_RUNS, ...rest } = fields;
	const count = (status: CheckRun["status"]) => runs.filter(candidate => candidate.status === status).length;
	return {
		number,
		url: `https://github.com/example/${branch.split("/")[0]}/pull/${number}`,
		title,
		state: "open",
		baseBranch: "main",
		checks: { summary, passing: count("passing"), failing: count("failing"), pending: count("pending"), runs: structuredClone(runs) },
		review: "review-required",
		reviewers: [],
		reviewersComplete: true,
		description: "",
		// The browser build plays the signed-in login, who opened every sample unless it says otherwise.
		viewerIsAuthor: true,
		headCommit: number.toString(16).padStart(40, "a"),
		...rest,
	};
};

/** Sample pull requests by branch, in the repository the browser build calls timber, one in each state. */
export const samplePullRequests: Readonly<Record<string, PullRequest>> = {
	"feat/github-issue-lookup": pullRequest(42, "timber", "Look up GitHub issues by number", {
		review: "approved",
		reviewers: [reviewer("alice", "approved"), reviewer("copilot-pull-request-reviewer", "commented", "bot")],
		runs: [...SAMPLE_RUNS, run("docs", "skipped")],
		description: "Adds `timber new github:<n>`, which names the branch after the issue.\n\nCloses #41.\n\n<b>Markup</b> from GitHub shows as text.",
	}),
	"fix/macos-portability": pullRequest(38, "timber", "Run on macOS without GNU tools", {
		summary: "failing",
		runs: [run("test (ubuntu)", "passing"), run("test (macos)", "failing"), run("lint", "passing"), run("legacy status", "pending", false)],
		review: "changes-requested",
		reviewers: [reviewer("example/maintainers", "requested", "team"), reviewer("bob", "changes-requested"), reviewer("carol", "dismissed")],
		description: "Replaces `sed -i` and `readlink -f`, which differ on macOS.",
	}),
	"feat/rate-limit-headers": pullRequest(17, "api-server", "Send rate limit headers", {
		state: "merged",
		review: "none",
		reviewers: [reviewer("dana", "approved")],
		description: "Sends `RateLimit-Remaining` and `RateLimit-Reset` on every answer.",
	}),
	// billing is on Bitbucket, beside its Jira issue (see samplePullRequestHosts). Timber
	// says who opened each pull request there as on GitHub (Coding-M8s/timber#321):
	// this one is the signed-in account's own.
	"feat/invoices": pullRequest(8, "billing", "Draft invoices", {
		url: "https://bitbucket.org/example/billing/pull-requests/8",
		viewerIsAuthor: true,
		state: "draft",
		// Bitbucket says it conflicts with main (issue 1027).
		mergeable: "conflicting",
		summary: "pending",
		reviewers: [bitbucketReviewer("Erin Example", "requested", "erin-example")],
		reviewersComplete: false,
		runs: [build("test", "passing"), build("build", "pending"), build("deploy preview", "pending")],
	}),
	// The head branches of pull requests the sample trackers link to issues (./mock-issue-lists.ts), once checked out from the board.
	"feat/linked-issue-header": pullRequest(48, "timber", "Show the linked issue in the header", { description: "Closes #42." }),
	"fix/explain-arena": pullRequest(50, "timber", "Explain why New arena is disabled", { state: "draft", summary: "pending" }),
	// Who opened it is not known, as with a
	// Bitbucket token cannot read the signed-in account (no read:user:bitbucket scope).
	"release/2.4": pullRequest(5, "billing", "Release 2.4", { url: "https://bitbucket.org/example/billing/pull-requests/5", state: "closed", summary: "none", runs: [], review: "none", viewerIsAuthor: null }),
	// Someone else's pull request on Bitbucket.
	"fix/unreadable": pullRequest(9, "billing", "Read worktrees the app cannot open", {
		url: "https://bitbucket.org/example/billing/pull-requests/9",
		reviewers: [bitbucketReviewer("Erin Example", "approved", "erin-example")],
		review: "approved",
		runs: [build("test", "passing")],
		viewerIsAuthor: false,
	}),
	// Listed only by `bun run dev:web`: a merged worker on the Orchestration board (issue 1090).
	"fix/stale-fetch": pullRequest(57, "timber", "Fetch again after a stale answer", { state: "merged", review: "approved" }),
	// The storefront repository, after several pull requests merged (issue 162).
	"feat/coupons": pullRequest(61, "storefront", "Apply coupons at checkout", { state: "merged", review: "approved" }),
	"chore/ci-cache": pullRequest(62, "storefront", "Cache dependencies in CI", { state: "merged", review: "approved" }),
	"feat/cart-redesign": pullRequest(63, "storefront", "Redesign the cart", { state: "merged", review: "approved" }),
	"fix/currency-rounding": pullRequest(64, "storefront", "Round currencies half to even", { state: "merged", review: "approved" }),
	"feat/wishlist": pullRequest(65, "storefront", "Save items to a wishlist", { review: "review-required" }),
};

/** The pull request a mock agent's `gh pr create` opens from a branch: open, with its checks still running. */
export function agentPullRequest(owner: string, branch: string, number: number): PullRequest {
	return pullRequest(number, owner, `Work on ${branch}`, { summary: "pending", runs: [run("test", "pending"), run("lint", "passing")] });
}

/** Where Timber reads each sample repository's pull requests from, by primary checkout. Any other is on GitHub. */
export const samplePullRequestHosts: Readonly<Record<string, PullRequestHost>> = {
	"/work/billing": "bitbucket",
};

/** Sample failures by primary checkout: every branch in it gets the reason, as from Timber. */
export const samplePullRequestFailures: Readonly<Record<string, { reason: PullRequestFailureReason; diagnostic: string }>> = {
	"/work/docs-site": {
		reason: "not-github",
		diagnostic: "The selected remote is not a github.com or bitbucket.org repository. Pull requests are read from github.com and bitbucket.org only; check the remote setting or the origin fetch URL.",
	},
};

/** What Timber says of each worktree on bitbucket.org with no Bitbucket login. */
const NO_BITBUCKET_LOGIN = { reason: "sign-in-needed", diagnostic: "No usable Bitbucket login. Run timber setup to save an Atlassian email and Bitbucket API token, or set BITBUCKET_EMAIL and BITBUCKET_API_TOKEN." } as const;

/** What Timber would answer for a repository from the samples. One on bitbucket.org needs a Bitbucket login, which `bitbucketLogin` says is saved. */
export function sampleAnswer(repository: Repository, bitbucketLogin = true): PullRequestList {
	const loginNeeded = !bitbucketLogin && samplePullRequestHosts[repository.path] === "bitbucket";
	const failure = loginNeeded ? NO_BITBUCKET_LOGIN : samplePullRequestFailures[repository.path];
	const worktrees = repository.worktrees.map((worktree): PullRequestEntry => {
		const { path, branch } = worktree;
		if (branch === null) return { path, branch, outcome: "none" };
		if (failure) return { path, branch, outcome: "failed", ...failure };
		const found = samplePullRequests[branch];
		return found ? { path, branch, outcome: "found", pullRequest: found } : { path, branch, outcome: "none" };
	});
	// As Timber says it: the host of a remote on github.com or bitbucket.org, and none for any other.
	if (failure?.reason === "not-github") return { ok: true, worktrees };
	return { ok: true, host: samplePullRequestHosts[repository.path] ?? "github", worktrees };
}

/**
 * Pull requests acted out from sample data, for the browser build and tests.
 * As the main process does, a repository must be in the list and Timber must
 * be ready, with the main process's words for when it is not. A repository
 * on bitbucket.org reads as needing sign-in while `bitbucketLogin` says the
 * mock's Timber has no Bitbucket login, as Settings, Machine can save one.
 */
export function createMockPullRequests(listed: (path: string) => Repository | undefined, timber: () => TimberStatus, bitbucketLogin: () => boolean = () => true): PullRequestCapabilities & PullRequestControls & PullRequestOpening {
	const chosen = new Map<string, PullRequestList>();
	const reads = new Map<string, number>();
	// Pull requests the acted `timber pr` opened or found, by repository and then worktree path.
	const opened = new Map<string, Map<string, PullRequest>>();
	/** Pull requests merged or closed since, by repository and then number. */
	const states = new Map<string, Map<number, PullRequest["state"]>>();
	const withState = (repository: string, entry: PullRequestEntry): PullRequestEntry => {
		if (entry.outcome !== "found") return entry;
		const state = states.get(repository)?.get(entry.pullRequest.number);
		return state === undefined ? entry : { ...entry, pullRequest: { ...entry.pullRequest, state } };
	};
	// The addresses merged by the app (issue 1554).
	const merged = new Set<string>();
	const withOpened = (repository: string, list: PullRequestList): PullRequestList => {
		if (!list.ok) return list;
		const mine = opened.get(repository);
		return {
			...list,
			worktrees: list.worktrees.map((entry): PullRequestEntry => {
				const pull = entry.outcome === "none" ? mine?.get(entry.path) : undefined;
				const found = withState(repository, pull ? { path: entry.path, branch: entry.branch, outcome: "found", pullRequest: pull } : entry);
				return found.outcome === "found" && merged.has(found.pullRequest.url) ? { ...found, pullRequest: { ...found.pullRequest, state: "merged" } } : found;
			}),
		};
	};
	const listNow = (repository: string): PullRequestList | null => {
		const found = listed(repository);
		return found ? structuredClone(withOpened(repository, chosen.get(repository) ?? sampleAnswer(found, bitbucketLogin()))) : null;
	};
	return {
		async readPullRequests(repository) {
			reads.set(repository, (reads.get(repository) ?? 0) + 1);
			const found = listed(repository);
			if (!found) return { ok: false, message: `${repository} is not a repository in the app's list.` };
			const notReady = timberNotReady(timber());
			if (notReady !== null) return { ok: false, message: notReady };
			return structuredClone(withOpened(repository, chosen.get(repository) ?? sampleAnswer(found, bitbucketLogin())));
		},
		openedPullRequest(repository, worktree, pull) {
			const mine = opened.get(repository) ?? new Map<string, PullRequest>();
			mine.set(worktree, structuredClone(pull));
			opened.set(repository, mine);
		},
		setPullRequestState(repository, number, state) {
			states.set(repository, (states.get(repository) ?? new Map<number, PullRequest["state"]>()).set(number, state));
		},
		setPullRequests(repository, list) {
			if (list === null) chosen.delete(repository);
			else chosen.set(repository, structuredClone(list));
		},
		pullRequestReads: repository => reads.get(repository) ?? 0,
		pullRequestEntryOf(repository, worktree) {
			const list = listNow(repository);
			return list?.ok ? list.worktrees.find(entry => entry.path === worktree) ?? null : null;
		},
		listNow,
		mergedPull: (_repository, url) => void merged.add(url),
	};
}
