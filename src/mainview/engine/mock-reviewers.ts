import type { Engine } from "../../shared/engine";
import type { Repository, TimberStatus } from "../../shared/model";
import type { IncompleteReviewerList, ReviewerCandidate, ReviewersLookup } from "../../shared/reviewers";
import { worktreeReadRefusal } from "./mock-timber-ready";

/** The part of the engine about who can review. */
export type ReviewerCapabilities = Pick<Engine, "readReviewers">;

export interface ReviewerControls {
	/** Decide what reading who can review one worktree, by its path, answers from now on: an answer, or null for the sample. */
	setReviewers(worktree: string, lookup: ReviewersLookup | null): void;
	/** Hold every read of who can review until `releaseReviewers`, as a slow host would. */
	holdReviewers(): void;
	/** Answer every held read, and stop holding. */
	releaseReviewers(): void;
	/** How many times who can review a worktree was read. */
	reviewerReads(worktree: string): number;
}

const user = (id: string, marks: Partial<Pick<ReviewerCandidate, "codeOwner" | "defaultReviewer">> = {}, name = id): ReviewerCandidate => ({ kind: "user", id, name, codeOwner: false, defaultReviewer: false, ...marks });
const team = (id: string, codeOwner = false): ReviewerCandidate => ({ kind: "team", id, name: id, codeOwner, defaultReviewer: false });
/** A Bitbucket account: an account ID, which `timber pr --reviewer` takes, and a display name, which is not unique. */
const member = (name: string, id: string, defaultReviewer = false): ReviewerCandidate => user(id, { defaultReviewer }, name);
const offline = (list: IncompleteReviewerList["list"]): IncompleteReviewerList => ({ list, reason: "offline", diagnostic: "GitHub could not be reached; check connectivity and try again." });

/** The account IDs of the sample Bitbucket workspace's members, by display name. Two people share a name, as Bitbucket allows. */
export const sampleBitbucketMembers: readonly ReviewerCandidate[] = [
	member("Priya Natarajan", "557058:0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0", true),
	member("Alex Doe", "557058:11111111-2222-3333-4444-555555555555"),
	member("Alex Doe", "712020:99999999-8888-7777-6666-4444440a1b2c"),
	member("Erin Example", "557058:e7e7e7e7-0000-4000-8000-000000000001"),
	member("Sam Lee", "557058:5a5a5a5a-0000-4000-8000-000000000002"),
];

/**
 * What Timber would answer for each sample repository, by primary checkout:
 * GitHub with code owners, an incomplete GitHub list, Bitbucket, GitHub
 * offline, and a remote on neither host. Any other answers an empty GitHub list.
 */
const sampleReviewers: Readonly<Record<string, ReviewersLookup>> = {
	"/work/timber": {
		ok: true, outcome: "found", host: "github", incomplete: [],
		// Marked ones first, then by name, as Timber orders them.
		reviewers: [user("alice", { codeOwner: true }), team("example/core", true), user("bob"), user("carol"), team("example/docs"), team("example/maintainers"), user("octo-sam")],
	},
	"/work/api-server": {
		ok: true, outcome: "found", host: "github",
		reviewers: [user("dana"), user("erin"), user("frank")],
		incomplete: [{ list: "teams", reason: "forbidden", diagnostic: "GitHub did not let this login read the list; check its access to the repository." }],
	},
	"/work/billing": {
		ok: true, outcome: "found", host: "bitbucket", incomplete: [],
		reviewers: [...sampleBitbucketMembers],
	},
	"/work/storefront": {
		ok: true, outcome: "found", host: "github",
		// Code owners come from local Git, so they are listed offline.
		reviewers: [team("example/payments", true)],
		incomplete: [offline("collaborators"), offline("teams"), offline("account")],
	},
	"/work/docs-site": {
		ok: true, outcome: "failed", reason: "not-supported",
		diagnostic: "The worktree's remote is not a github.com or bitbucket.org repository. Check its saved base, the remote setting or the origin fetch URL.",
	},
};

const EMPTY: ReviewersLookup = { ok: true, outcome: "found", host: "github", reviewers: [], incomplete: [] };

/**
 * Who can review, acted out from sample data, for the browser build and
 * tests. As the main process does, a repository must be in the list and
 * Timber must be ready, with the main process's words for when it is not.
 * As Timber does, a path that is no worktree of the repository is a failure.
 */
export function createMockReviewers(listed: (path: string) => Repository | undefined, timber: () => TimberStatus): ReviewerCapabilities & ReviewerControls {
	const chosen = new Map<string, ReviewersLookup>();
	const reads = new Map<string, number>();
	let held: (() => void)[] | null = null;
	const answer = (repository: Repository, worktree: string): ReviewersLookup => {
		const set = chosen.get(worktree);
		if (set) return structuredClone(set);
		if (!repository.worktrees.some(candidate => candidate.path === worktree)) {
			return { ok: true, outcome: "failed", reason: "failed", diagnostic: "No registered worktree matches that path or branch. Pass an absolute worktree path or an exact branch name from timber ls --json." };
		}
		return structuredClone(sampleReviewers[repository.path] ?? EMPTY);
	};
	return {
		async readReviewers(request) {
			// In the main process's order: the request's shape, the list, then Timber. Only a read that reaches Timber counts.
			const checked = worktreeReadRefusal(request, "reviewers", listed, timber, reads);
			if ("message" in checked) return { ok: false, message: checked.message };
			if (held) await new Promise<void>(resolve => held!.push(resolve));
			return answer(checked.repository, request.worktree);
		},
		setReviewers(worktree, lookup) {
			if (lookup === null) chosen.delete(worktree);
			else chosen.set(worktree, structuredClone(lookup));
		},
		holdReviewers() {
			held ??= [];
		},
		releaseReviewers() {
			const waiting = held ?? [];
			held = null;
			for (const resolve of waiting) resolve();
		},
		reviewerReads: worktree => reads.get(worktree) ?? 0,
	};
}
