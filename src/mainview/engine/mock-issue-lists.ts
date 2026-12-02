import type { Engine } from "../../shared/engine";
import type { Blocker, LinkedPullRequest, SuggestedIssue } from "../../shared/issue-search";
import { type IssueList, type IssueListRequest, type IssueListResult, type Sprint, intersectMySprint, togglesOf } from "../../shared/issue-lists";
import type { Issue } from "../../shared/issues";
import type { IssueLink, IssueTracker, Repository, TimberStatus } from "../../shared/model";
import type { SavedFilter, SavedFiltersResult } from "../../shared/saved-filters";
import type { TimberValues } from "../../shared/timber-config";

/** The part of the engine about the issues board's lists. */
export type IssueListCapabilities = Pick<Engine, "listIssues" | "listSavedFilters">;

export interface IssueListControls {
	/** Decide what every list answers from now on, or only `list` when it is named; null for the samples. */
	setIssueList(result: IssueListResult | null, list?: IssueList): void;
	/**
	 * Act out a Timber without `sprint --assigned` (false), such as 0.1.4,
	 * or one with it (true, the default). Without it, no issue says whose it
	 * is, and my issues in the sprint are joined from the sprint and the
	 * assigned list, as the main process does.
	 */
	setAssignedOption(supported: boolean): void;
	/** How long each list takes to answer from now on, in milliseconds. */
	setIssueListDelay(milliseconds: number): void;
	/** Every list read that reached Timber, in order. */
	issueListReads(): IssueListRequest[];
	/** A found sprint of `count` issues, for trying a big board. */
	sampleBigSprint(count: number, tracker?: IssueTracker): IssueListResult;
	/** Decide what the saved filters answer from now on; null for the samples. An unsupported answer acts out a Timber without `filters`. */
	setSavedFilters(result: SavedFiltersResult | null): void;
	/** Every saved filters read that reached Timber, in order, by tracker. */
	savedFilterReads(): IssueTracker[];
}

const github = (key: string, title: string, closed: boolean, assignee: string | null): Issue => ({
	tracker: "github", key, url: `https://github.com/example/timber/issues/${key}`, title,
	status: closed ? { name: "Closed", category: "closed" } : { name: "Open", category: "open" }, assignee,
});
const jira = (key: string, title: string, status: Issue["status"], assignee: string | null): Issue => ({
	tracker: "jira", key, url: `https://example.atlassian.net/browse/${key}`, title, status, assignee,
});
const linear = (key: string, title: string, status: Issue["status"], assignee: string | null): Issue => ({
	tracker: "linear", key, url: `https://linear.app/example/issue/${key}`, title, status, assignee,
});

const TO_DO = { name: "To Do", category: "open" } as const;
const SELECTED = { name: "Selected for Dev", category: "open" } as const;
const IN_PROGRESS = { name: "In Progress", category: "in-progress" } as const;
const IN_REVIEW = { name: "In Review", category: "in-progress" } as const;
const DONE = { name: "Done", category: "closed" } as const;
const WONT_DO = { name: "Won't Do", category: "closed" } as const;

/** The sample sprint of each tracker. Linear's team is not set in the samples, so its sprint is not set up until one is saved. */
const sampleSprints: Readonly<Record<IssueTracker, { sprint: Sprint; issues: Issue[] } | null>> = {
	github: {
		sprint: { name: "v0.3", source: "github-milestone" },
		issues: [
			github("41", "Look up GitHub issues by number", false, "octo-sam"),
			github("42", "Show the linked issue in the header", false, null),
			github("44", "Explain why New arena is disabled", false, "jo-park"),
			github("7", "Fix the login redirect loop", true, "octo-sam"),
		],
	},
	jira: {
		sprint: { name: "TIM Sprint 14", source: "jira-board" },
		issues: [
			jira("TIM-91", "Login fails behind a proxy", TO_DO, null),
			jira("TIM-90", "Keep the filter text after a reload", SELECTED, "Sam Okafor"),
			jira("TIM-8", "Support Windows paths in the listing", TO_DO, "Alex Doe"),
			jira("TIM-88", "Timber fails on macOS without GNU tools", IN_REVIEW, "Alex Doe"),
			jira("TIM-80", "Read the base from the saved record", IN_PROGRESS, "Alex Doe"),
			jira("TIM-70", "Middle click closes a session chip", DONE, "Jo Park"),
			jira("TIM-71", "Remember the sidebar side", WONT_DO, null),
		],
	},
	linear: null,
};

const BACKLOG = { name: "Backlog", category: "open" } as const;

/** What is open in each sample tracker, newest first, beyond its sprint. */
const sampleOpen: Readonly<Record<IssueTracker, Issue[]>> = {
	github: [github("46", "Show the header's issue on the board", false, null), github("45", "Fold long diffs by default", false, null)],
	jira: [
		jira("TIM-96", "Retry the proxy login after a timeout", TO_DO, null),
		jira("TIM-95", "Ports list misses services started by a second Compose file in a nested folder of the worktree", TO_DO, null),
	],
	linear: [
		linear("API-23", "Sign webhook payloads", BACKLOG, null),
		linear("API-22", "Alert when webhooks keep failing", BACKLOG, null),
		linear("API-21", "Rotate login tokens", BACKLOG, null),
		linear("API-19", "Retry failed webhooks", { name: "In Progress", category: "in-progress" }, "Alex Doe"),
	],
};

const pr = (number: number, branch: string, fromFork: boolean | null = false, draft: boolean | null = false, repository = "example/timber"): LinkedPullRequest => ({
	number, url: `https://github.com/${repository}/pull/${number}`, branch, fromFork, draft,
});

/**
 * The open pull requests each sample tracker links to an issue, by key, as
 * Timber would list them. Every other issue has none (`[]`), except those
 * named in `UNREAD_LINKS`, whose links could not be read. 42 has one, 44 has
 * two, one of them from a fork, 41 has a worktree too, and 7 is done. Jira's
 * development panel cannot tell a draft or, here, a fork.
 */
export const sampleLinkedPullRequests: Readonly<Record<IssueTracker, Readonly<Record<string, LinkedPullRequest[]>>>> = {
	github: {
		"41": [pr(42, "feat/github-issue-lookup")],
		"42": [pr(48, "feat/linked-issue-header")],
		"44": [pr(50, "fix/explain-arena", false, true), pr(51, "patch-1", true)],
		"7": [pr(9, "fix/login-redirect")],
	},
	jira: {
		"TIM-80": [{ number: 12, url: "https://bitbucket.org/example/timber/pull-requests/12", branch: "TIM-80-saved-base", fromFork: null, draft: null }],
	},
	linear: {},
};
/** Issues whose links Timber could not read, by tracker and key. */
const UNREAD_LINKS = new Set(["github:45", "jira:TIM-95"]);

/** The links Timber would list for a sample issue. */
export function sampleLinks(issue: Pick<Issue, "tracker" | "key">): LinkedPullRequest[] | null {
	if (UNREAD_LINKS.has(`${issue.tracker}:${issue.key}`)) return null;
	return structuredClone(sampleLinkedPullRequests[issue.tracker][issue.key] ?? []);
}

/**
 * The open sample issues each sample tracker links as blocking another, by
 * the blocked issue's key: 46 waits on 42, TIM-96 on TIM-91, API-22 on
 * API-19. Every other issue has none, except where its links are unread.
 */
const SAMPLE_BLOCKERS: Readonly<Record<IssueTracker, Readonly<Record<string, readonly string[]>>>> = {
	github: { "46": ["42"] },
	jira: { "TIM-96": ["TIM-91"] },
	linear: { "API-22": ["API-19"] },
};
/** Issues with a `blocked` label. 45 and TIM-95 have unread links, so only the label shows the block. */
const LABELED_BLOCKED = new Set(["github:45", "jira:TIM-95", "linear:API-23"]);

/**
 * What Timber would say about a sample issue's blocks, by its rule: blocked
 * by an open blocker or the label, not blocked when the links were read
 * with neither, and unknown otherwise.
 */
export function sampleBlocks(issue: Pick<Issue, "tracker" | "key">): Pick<SuggestedIssue, "blockedBy" | "blocked"> {
	const unread = UNREAD_LINKS.has(`${issue.tracker}:${issue.key}`);
	const all = [...(sampleSprints[issue.tracker]?.issues ?? []), ...sampleOpen[issue.tracker]];
	const blockedBy: Blocker[] | null = unread ? null : (SAMPLE_BLOCKERS[issue.tracker][issue.key] ?? []).map(key => {
		const blocker = all.find(candidate => candidate.key === key)!;
		return { key, title: blocker.title, url: blocker.url };
	});
	const labeled = LABELED_BLOCKED.has(`${issue.tracker}:${issue.key}`);
	const blocked = labeled || (blockedBy !== null && blockedBy.length > 0) ? true : blockedBy === null ? null : false;
	return { blockedBy, blocked };
}

/** The sample issue a selector such as `jira:TIM-90` names, or null when the tracker has no such issue. */
export function sampleIssue(selector: string): Issue | null {
	const colon = selector.indexOf(":");
	const tracker = selector.slice(0, colon) as IssueTracker;
	const key = selector.slice(colon + 1).toUpperCase();
	const all = [...(sampleSprints[tracker]?.issues ?? []), ...(sampleOpen[tracker] ?? [])];
	return all.find(candidate => candidate.key === key) ?? null;
}

/**
 * The link `timber open --issue <selector>` would save for a sample issue,
 * or null when the tracker has no such issue, as Timber's one lookup finds.
 */
export function sampleIssueLink(selector: string): Extract<IssueLink, { kind: "linked" }> | null {
	const colon = selector.indexOf(":");
	const tracker = selector.slice(0, colon) as IssueTracker;
	const key = selector.slice(colon + 1);
	const all = [...(sampleSprints[tracker]?.issues ?? []), ...(sampleOpen[tracker] ?? [])];
	const issue = all.find(candidate => candidate.key === key);
	return issue ? { kind: "linked", tracker, key, url: issue.url } : null;
}

/** The signed-in person of each sample tracker. */
export const sampleLogin: Readonly<Record<IssueTracker, string>> = { github: "octo-sam", jira: "Alex Doe", linear: "Alex Doe" };

/** Whether a sample issue is assigned to the signed-in person of its tracker, as Timber's `assignedToMe` says. */
export const sampleAssignedToMe = (issue: Pick<Issue, "tracker" | "assignee">): boolean => issue.assignee === sampleLogin[issue.tracker];

/** A sample issue as a list holds it, before worktrees are marked. */
const listed = (issue: Issue): SuggestedIssue => ({ ...issue, worktree: null, pullRequests: sampleLinks(issue), assignedToMe: sampleAssignedToMe(issue), ...sampleBlocks(issue) });

/** Linear's sprint and open issues need its team, which the samples do not set until one is saved. */
const NOT_CONFIGURED: IssueListResult = { ok: true, outcome: "failed", reason: "not-configured", diagnostic: "No Linear team is configured. Set [linear].team to a team key." };
const NO_GITHUB_SPRINT: IssueListResult = { ok: true, outcome: "failed", reason: "not-configured", diagnostic: "No GitHub sprint is configured. Set [github].project to a Projects board, or [github].milestone." };
const NO_JIRA_SPRINT: IssueListResult = { ok: true, outcome: "failed", reason: "not-configured", diagnostic: "No Jira sprint is configured. Set [jira].board to a Scrum board, or [jira].sprint_jql." };

/**
 * The sample sprint of a tracker under the settings Timber would apply, as
 * Timber reads them: a Linear team sets up Linear's cycle, GitHub's sprint
 * needs a project or a milestone, and a Jira site with neither a board nor
 * sprint JQL has no sprint. Without settings, or without a Jira site, the
 * samples stand as they are.
 */
function sprintUnder(tracker: IssueTracker, settings: TimberValues | null): { sprint: Sprint; issues: Issue[] } | null | "no-jira-sprint" | "no-github-sprint" {
	if (settings === null) return sampleSprints[tracker];
	const { jira, github, linear } = settings;
	if (tracker === "github" && !(typeof github === "object" && (github.project !== undefined || github.milestone !== undefined))) return "no-github-sprint";
	if (tracker === "linear" && typeof linear === "object" && linear.team !== undefined) {
		return { sprint: { name: `${linear.team.toUpperCase()} Cycle 7`, source: "linear-cycle" }, issues: sampleOpen.linear };
	}
	if (tracker === "jira" && typeof jira === "object" && jira.board === undefined && jira.sprint_jql === undefined) return "no-jira-sprint";
	return sampleSprints[tracker];
}

type SprintUnder = ReturnType<typeof sprintUnder>;

/** What Timber would answer for the sprint, or my issues in it, of one sample tracker. */
export function sampleSprintList(list: "sprint" | "my-sprint", tracker: IssueTracker, under: SprintUnder): IssueListResult {
	if (under === "no-jira-sprint") return NO_JIRA_SPRINT;
	if (under === "no-github-sprint") return NO_GITHUB_SPRINT;
	if (under === null) return NOT_CONFIGURED;
	const issues = list === "my-sprint" ? under.issues.filter(issue => issue.assignee === sampleLogin[tracker]) : under.issues;
	return { ok: true, outcome: "found", issues: issues.map(listed), truncated: false, sprint: under.sprint };
}

/** What Timber would answer for the open issues, or those assigned to me, of one sample tracker. */
export function sampleOpenList(list: Exclude<IssueList, "sprint" | "my-sprint">, tracker: IssueTracker, under: SprintUnder): IssueListResult {
	const teamSet = tracker === "linear" && under !== null;
	const sprint = under === "no-jira-sprint" || under === "no-github-sprint" ? null : under;
	// The sprint's issues are still the tracker's open issues when no sprint is set up.
	const all = [...new Set([...sampleOpen[tracker], ...((sprint ?? sampleSprints[tracker])?.issues ?? [])])].filter(issue => issue.status.category !== "closed");
	if (list === "open" && tracker === "linear" && !teamSet) return NOT_CONFIGURED;
	const issues = list === "assigned" ? all.filter(issue => issue.assignee === sampleLogin[tracker]) : all;
	return { ok: true, outcome: "found", issues: issues.map(listed), truncated: false, sprint: null };
}

/** What Timber would answer for one list of one sample tracker, before worktrees are marked. `settings` are the repository's settings after inheritance. */
export function sampleIssueList(list: IssueList, tracker: IssueTracker, settings: TimberValues | null = null): IssueListResult {
	const under = sprintUnder(tracker, settings);
	if (list === "sprint" || list === "my-sprint") return sampleSprintList(list, tracker, under);
	return sampleOpenList(list, tracker, under);
}

const WORDS = ["Show", "Keep", "Read", "Fix", "Explain", "Fold", "Check", "Remember", "Quiet", "Ports", "Theme", "Sessions", "the", "base", "list", "header", "after", "reload"];
const STATUSES: readonly Issue["status"][] = [TO_DO, SELECTED, IN_PROGRESS, IN_REVIEW, DONE, WONT_DO];

/** A sprint of `count` made-up issues, for trying a big board. */
export function bigSprint(count: number, tracker: IssueTracker = "jira"): IssueListResult {
	const issues: SuggestedIssue[] = Array.from({ length: count }, (_, index) => {
		const number = 1000 - index;
		const title = Array.from({ length: 4 + (index % 6) }, (_, word) => WORDS[(index * 7 + word * 3) % WORDS.length]).join(" ");
		const status = tracker === "github" ? (index % 3 === 0 ? { name: "Closed", category: "closed" as const } : { name: "Open", category: "open" as const }) : STATUSES[index % STATUSES.length]!;
		const key = tracker === "github" ? String(number) : `TIM-${number}`;
		const url = tracker === "github" ? `https://github.com/example/timber/issues/${number}` : `https://example.atlassian.net/browse/TIM-${number}`;
		return { tracker, key, url, title, status, assignee: index % 4 === 0 ? null : ["Sam Okafor", "Jo Park", "Alex Doe"][index % 3]!, worktree: null, pullRequests: [], assignedToMe: null, blockedBy: [], blocked: false };
	});
	return { ok: true, outcome: "found", issues, truncated: false, sprint: { name: "Big sprint", source: tracker === "github" ? "github-milestone" : "jira-board" } };
}

/**
 * The sample account's saved Jira filters, as Timber lists them: starred
 * first, then the others owned. My team's bugs is both starred and owned,
 * so it is listed once.
 */
export const sampleSavedFilters: readonly SavedFilter[] = [
	{ id: "10010", name: "Release 3.2 blockers", owner: "Sam Okafor", starred: true, ownedByMe: false },
	{ id: "10011", name: "My team's bugs", owner: "Alex Doe", starred: true, ownedByMe: true },
	{ id: "10012", name: "Needs triage", owner: "Jo Park", starred: true, ownedByMe: false },
	{ id: "10020", name: "Flaky tests", owner: "Alex Doe", starred: false, ownedByMe: true },
	{ id: "10021", name: "Proxy and login work", owner: "Alex Doe", starred: false, ownedByMe: true },
];

/** The sample issues each saved filter matches, by key, in the filter's order. Done work is included, as a filter can match it. */
const FILTER_ISSUES: Readonly<Record<string, readonly string[]>> = {
	"10010": ["TIM-91", "TIM-95", "TIM-8", "TIM-88", "TIM-80", "TIM-70", "TIM-71"],
	"10011": ["TIM-91", "TIM-90", "TIM-96"],
	"10012": ["TIM-96", "TIM-95", "TIM-91"],
	"10020": ["TIM-88", "TIM-70"],
	"10021": ["TIM-96", "TIM-91"],
};

const FILTERS_JIRA_ONLY = "Saved filters are Jira only for now.";

/** What Timber would answer for the saved filters of one sample tracker. */
export function sampleSavedFilterList(tracker: IssueTracker): SavedFiltersResult {
	if (tracker !== "jira") return { ok: true, outcome: "failed", reason: "not-configured", diagnostic: FILTERS_JIRA_ONLY };
	return { ok: true, outcome: "found", filters: structuredClone([...sampleSavedFilters]) };
}

/**
 * What Timber would answer for one sample filter's issues, narrowed by the
 * toggles `list` stands for, before worktrees are marked: Current sprint
 * keeps the sample sprint's issues, and Assigned to me the signed-in
 * person's.
 */
export function sampleFilterList(list: IssueList, tracker: IssueTracker, filter: string, settings: TimberValues | null = null): IssueListResult {
	if (tracker !== "jira") return { ok: true, outcome: "failed", reason: "not-configured", diagnostic: FILTERS_JIRA_ONLY };
	const saved = sampleSavedFilters.find(candidate => candidate.id === filter);
	if (saved === undefined) return { ok: true, outcome: "failed", reason: "not-found", diagnostic: `Jira saved filter ${filter} does not exist or is not shared with you.` };
	const all = [...(sampleSprints.jira?.issues ?? []), ...sampleOpen.jira];
	let issues = FILTER_ISSUES[filter]!.map(key => all.find(issue => issue.key === key)!);
	const { sprint, assigned } = togglesOf(list);
	let named: Sprint | null = null;
	if (sprint) {
		const under = sprintUnder(tracker, settings);
		if (under === "no-jira-sprint") return NO_JIRA_SPRINT;
		if (under === null || under === "no-github-sprint") return NOT_CONFIGURED;
		named = under.sprint;
		issues = issues.filter(issue => under.issues.includes(issue));
	}
	if (assigned) issues = issues.filter(issue => issue.assignee === sampleLogin[tracker]);
	return { ok: true, outcome: "found", issues: issues.map(listed), truncated: false, sprint: named, filter: { id: saved.id, name: saved.name } };
}

/**
 * The board's lists acted out from sample data, for the browser build and
 * tests. As the main process does, a repository must be in the list and
 * Timber must be ready. As Timber does, an issue a worktree is linked to
 * says so.
 */
export function createMockIssueLists(
	listed: (path: string) => Repository | undefined,
	timber: () => TimberStatus,
	settings: (repository: string) => TimberValues | null = () => null,
): IssueListCapabilities & IssueListControls {
	const chosen = new Map<IssueList | "every", IssueListResult>();
	const reads: IssueListRequest[] = [];
	const filterReads: IssueTracker[] = [];
	let savedFilters: SavedFiltersResult | null = null;
	let delay = 0;
	let assignedOption = true;
	const answerOf = (list: IssueList, tracker: IssueTracker, repository: string, filter?: string): IssueListResult => {
		const sample = () => filter === undefined ? sampleIssueList(list, tracker, settings(repository)) : sampleFilterList(list, tracker, filter, settings(repository));
		const answer = structuredClone(chosen.get(list) ?? chosen.get("every") ?? sample());
		// A sample filter is named as the filters answered now name it, as Jira would, so a rename in the samples shows on both.
		const named = savedFilters?.ok && savedFilters.outcome === "found" ? savedFilters.filters.find(one => one.id === filter) : undefined;
		const sampled = !chosen.has(list) && !chosen.has("every");
		if (sampled && named !== undefined && answer.ok && answer.outcome === "found" && answer.filter !== undefined) answer.filter = { id: named.id, name: named.name };
		// An older Timber's records have no assignedToMe, and no blocks either.
		if (!assignedOption && answer.ok && answer.outcome === "found") for (const issue of answer.issues) Object.assign(issue, { assignedToMe: null, blockedBy: null, blocked: null });
		return answer;
	};
	/** Why Timber cannot answer for this repository now, as the main process says, or null when it can. */
	const refusal = (repository: string): string | null => {
		if (!listed(repository)) return `${repository} is not a repository in the app's list.`;
		const status = timber();
		if (status.state === "not-found") return "Timber was not found on PATH.";
		if (status.state === "too-old") return `Timber ${status.found} at ${status.path} is older than the required ${status.required}.`;
		return null;
	};
	return {
		async listIssues(request) {
			const { repository, list, tracker, filter } = request;
			if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
			const refused = refusal(repository);
			if (refused !== null) return { ok: false, unsupported: false, message: refused };
			const found = listed(repository)!;
			reads.push(filter === undefined ? { repository, list, tracker } : { repository, list, tracker, filter });
			const answer = filter === undefined && list === "my-sprint" && !assignedOption && !chosen.has("my-sprint")
				? intersectMySprint(answerOf("sprint", tracker, repository), answerOf("assigned", tracker, repository))
				: answerOf(list, tracker, repository, filter);
			if (!answer.ok || answer.outcome !== "found") return answer;
			for (const issue of answer.issues) {
				const tree = found.worktrees.find(candidate => candidate.issue?.kind === "linked" && candidate.issue.tracker === issue.tracker && candidate.issue.key === issue.key);
				issue.worktree = tree ? { path: tree.path, branch: tree.branch } : null;
			}
			return answer;
		},
		setIssueList(result, list) {
			const at = list ?? "every";
			if (result === null) chosen.delete(at);
			else chosen.set(at, structuredClone(result));
		},
		setAssignedOption(supported) {
			assignedOption = supported;
		},
		setIssueListDelay(milliseconds) {
			delay = Math.max(0, milliseconds);
		},
		async listSavedFilters({ repository, tracker }) {
			if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
			const refused = refusal(repository);
			if (refused !== null) return { ok: false, unsupported: false, message: refused };
			filterReads.push(tracker);
			return structuredClone(savedFilters ?? sampleSavedFilterList(tracker));
		},
		issueListReads: () => [...reads],
		sampleBigSprint: (count, tracker) => bigSprint(count, tracker),
		setSavedFilters(result) {
			savedFilters = result === null ? null : structuredClone(result);
		},
		savedFilterReads: () => [...filterReads],
	};
}
