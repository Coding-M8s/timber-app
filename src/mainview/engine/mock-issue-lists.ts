import type { Engine } from "../../shared/engine";
import type { Blocker, LinkedPullRequest, SuggestedIssue } from "../../shared/issue-search";
import { type IssueList, type IssueListRequest, type IssueListResult, type Sprint, UNSUPPORTED_LABEL_MESSAGE, intersectMySprint, isSprintList } from "../../shared/issue-lists";
import { sameLabel } from "../../shared/quick-filters";
import type { Issue } from "../../shared/issues";
import type { IssueLink, IssueTracker, Repository, TimberStatus } from "../../shared/model";
import type { BoardFilter, BoardFiltersResult, FilterRef } from "../../shared/board-filters";
import type { SavedFilter, SavedFiltersResult } from "../../shared/saved-filters";
import type { TimberValues } from "../../shared/timber-config";
import { type IssuePeopleRequest, type IssuePeopleResult, type IssuePerson, UNSUPPORTED_PEOPLE_MESSAGE } from "../../shared/issue-people";
import { type MilestonesResult, UNSUPPORTED_MILESTONES_MESSAGE } from "../../shared/issue-milestones";
import type { IssueCreateRequest } from "../../shared/issue-create";
import { inMilestone, sampleMilestoneList, sampleMilestoneOf } from "./mock-issue-milestones";

/** The part of the engine about the issues board's lists. */
export type IssueListCapabilities = Pick<Engine, "listIssues" | "listBoardFilters" | "listSavedFilters" | "listIssuePeople" | "listMilestones">;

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
	/** Decide what the board's custom filters answer from now on; null for the samples. An unsupported answer acts out a Timber without `board-filters`. */
	setBoardFilters(result: BoardFiltersResult | null): void;
	/** Every custom filters read that reached Timber, in order, by tracker. */
	boardFilterReads(): IssueTracker[];
	/** Decide what the saved filters answer from now on; null for the samples. An unsupported answer acts out a Timber without `filters` in this shape, such as 0.4.0. */
	setSavedFilters(result: SavedFiltersResult | null): void;
	/** Every saved filters read that reached Timber, in order, by tracker. */
	savedFilterReads(): IssueTracker[];
	/** Act out a Timber without `open --label` (false), such as 0.2.0, or one with it (true, the default). */
	setLabelOption(supported: boolean): void;
	/** Decide who can be assigned from now on; null for the sample people. */
	setIssuePeople(result: IssuePeopleResult | null): void;
	/** Every people read that reached Timber, in order. */
	issuePeopleReads(): IssuePeopleRequest[];
	/**
	 * Act out a Timber without `__app-issues people` and `__app-issue-update
	 * --assignee` (false), such as 0.4.0, or one with both (true, the
	 * default). One switch, since one Timber brought both.
	 */
	setPeopleOption(supported: boolean): void;
	/** Decide what the open milestones answer from now on; null for the samples. */
	setMilestones(result: MilestonesResult | null): void;
	/** Every milestones read that reached Timber, in order, by tracker. */
	milestoneReads(): IssueTracker[];
	/**
	 * Act out a Timber without `__app-issues milestones` and `--milestone`,
	 * nor `__app-issue-update --priority`, `--sprint`, and `--milestone`
	 * (false), such as 0.4.0, or one with them all (true, the default).
	 */
	setMilestoneOption(supported: boolean): void;
}

/** What the engine tells this part: an assignment the pretend tracker took, so the next read shows it. */
export interface IssueListNotes {
	/** Whether the Timber acted out has `--assignee`. */
	peopleSupported(): boolean;
	/** Whether the Timber acted out has `--priority`, `--sprint`, and `--milestone`, which came with the milestones list. */
	fieldsSupported(): boolean;
	/** An issue New issue made, listed by the next reads of its tracker's lists that would hold it. */
	made(repository: string, request: IssueCreateRequest, issue: { key: string; url: string; title: string; labels: string[] }): void;
	/**
	 * Assign a sample issue as `--assignee` would: `me`, `none`, or a sample
	 * person's ID. The person's ID, null for nobody, or undefined for an ID
	 * the tracker would not take, and then nothing changes.
	 */
	assigned(repository: string, tracker: IssueTracker, key: string, assignee: string): { id: string | null } | undefined;
	/** The assignee a sample issue has now in a repository, when one was set here; undefined when none was. */
	assigneeOf(repository: string, tracker: IssueTracker, key: string): string | null | undefined;
}

/**
 * A list narrowed to the issues carrying a label, as Timber's `open
 * --label` lists them: matched without case, none when no issue has it,
 * and whole, since the label's issues are fewer than the limit here.
 */
export function labelledList(answer: IssueListResult, label: string): IssueListResult {
	if (!answer.ok || answer.outcome !== "found") return answer;
	const issues = answer.issues.filter(issue => (issue.labels ?? []).some(one => sameLabel(one, label)));
	return issues.length === 0 ? { ok: true, outcome: "none" } : { ...answer, issues, truncated: false };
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

/** Whether a list read is narrowed by a label, a milestone, or a filter. */
const narrowed = ({ label, milestone, boardFilters, savedFilters }: IssueListRequest) =>
	label !== undefined || milestone !== undefined || (boardFilters?.length ?? 0) > 0 || (savedFilters?.length ?? 0) > 0;

/** Whether a list holds an issue made here: a sprint list only one put in the sprint, an assigned list only the person's. */
function listHolds(list: IssueList, { issue, inSprint }: { issue: SuggestedIssue; inSprint: boolean }): boolean {
	if (isSprintList(list) && !inSprint) return false;
	return list === "open" || list === "sprint" || issue.assignedToMe === true;
}

/** The status a new issue starts in, in each sample tracker. */
const NEW_STATUS: Readonly<Record<IssueTracker, Issue["status"]>> = { github: { name: "Open", category: "open" }, jira: TO_DO, linear: BACKLOG };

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

/**
 * The people each sample tracker allows as assignees, sorted by name as
 * Timber sorts them. The signed-in person is the one the sample issues call
 * theirs, so assigning them makes an issue the person's.
 */
export const samplePeople: Readonly<Record<IssueTracker, readonly IssuePerson[]>> = {
	github: [{ id: "jo-park", name: "jo-park", me: false }, { id: "mona-lee", name: "mona-lee", me: false }, { id: "octo-sam", name: "octo-sam", me: true }],
	jira: [
		{ id: "557058:alex", name: "Alex Doe", me: true },
		{ id: "557058:jo", name: "Jo Park", me: false },
		{ id: "557058:sam", name: "Sam Okafor", me: false },
	],
	linear: [
		{ id: "0f1e2d3c-0000-4000-8000-00000000a1ex", name: "Alex Doe", me: true },
		{ id: "0f1e2d3c-0000-4000-8000-0000000000j0", name: "Jo Park", me: false },
		{ id: "0f1e2d3c-0000-4000-8000-000000005a70", name: "Sam Okafor", me: false },
	],
};

/** Whether a sample issue is assigned to the signed-in person of its tracker, as Timber's `assignedToMe` says. */
export const sampleAssignedToMe = (issue: Pick<Issue, "tracker" | "assignee">): boolean => issue.assignee === sampleLogin[issue.tracker];

/** The labels of the sample issues, by tracker and key, besides `blocked`, which `LABELED_BLOCKED` adds. Every other issue has none. */
const SAMPLE_LABELS: Readonly<Record<string, readonly string[]>> = {
	"github:41": ["enhancement", "area: issues"],
	"github:42": ["ui"],
	"github:44": ["bug", "area: arena"],
	"github:7": ["bug"],
	"github:46": ["ui", "area: issues"],
	"github:45": ["area: diff"],
	"jira:TIM-91": ["proxy", "bug"],
	"jira:TIM-90": ["filters"],
	"jira:TIM-88": ["macos"],
	"jira:TIM-95": ["ports"],
	"jira:TIM-96": ["proxy"],
	"linear:API-23": ["webhooks"],
	"linear:API-22": ["webhooks"],
	"linear:API-21": ["security"],
	"linear:API-19": ["webhooks"],
};

/** The labels Timber would list for a sample issue, in the tracker's order. */
export function sampleLabels(issue: Pick<Issue, "tracker" | "key">): string[] {
	const key = `${issue.tracker}:${issue.key}`;
	return [...(SAMPLE_LABELS[key] ?? []), ...(LABELED_BLOCKED.has(key) ? ["blocked"] : [])];
}

/** The Status of the GitHub sample sprint's issues on the sample Project, for a sprint read from a Project iteration. 42 has none. */
const SAMPLE_PROJECT_STATUS: Readonly<Record<string, string>> = { "41": "In progress", "44": "In review", "7": "Done" };

/** Issues whose generated name Timber would ask about, so it reports none: a pick falls back to the selector. */
const UNNAMED_BRANCH = new Set(["jira:TIM-95"]);

/** The branch the pretend `timber new` makes for an issue. Only the mock names branches: the app takes Timber's `branch` as it is. */
export function mockIssueBranch({ tracker, key, title }: Pick<Issue, "tracker" | "key" | "title">): string {
	const slug = title.toLowerCase().replaceAll(/[^a-z0-9]+/g, "-").replaceAll(/^-|-$/g, "");
	return `${tracker === "github" ? `GH-${key}` : key}-${slug === "" ? "issue" : slug}`;
}

/** The name Timber would report for a sample issue, or null. */
export const sampleBranch = (issue: Pick<Issue, "tracker" | "key" | "title">): string | null =>
	UNNAMED_BRANCH.has(`${issue.tracker}:${issue.key}`) ? null : mockIssueBranch(issue);

/** A sample issue as a list holds it, before worktrees are marked. `fromProject` is a GitHub sprint read from a Project iteration, whose issues carry their Project Status. */
const listed = (issue: Issue, fromProject = false): SuggestedIssue => ({
	...issue, worktree: null, pullRequests: sampleLinks(issue), assignedToMe: sampleAssignedToMe(issue), ...sampleBlocks(issue),
	labels: sampleLabels(issue), projectStatus: fromProject ? SAMPLE_PROJECT_STATUS[issue.key] ?? null : null, milestone: sampleMilestoneOf(issue), generatedBranch: sampleBranch(issue),
});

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
/** The sample GitHub sprint under these settings: a Project's iteration before a milestone, as Timber reads them. */
function githubSprintUnder(github: TimberValues["github"]): { sprint: Sprint; issues: Issue[] } | null | "no-github-sprint" {
	if (typeof github !== "object") return "no-github-sprint";
	if (github.project !== undefined) return { sprint: { name: "Iteration 3", source: "github-iteration" }, issues: sampleSprints.github!.issues };
	return github.milestone !== undefined ? sampleSprints.github : "no-github-sprint";
}

function sprintUnder(tracker: IssueTracker, settings: TimberValues | null): { sprint: Sprint; issues: Issue[] } | null | "no-jira-sprint" | "no-github-sprint" {
	if (settings === null) return sampleSprints[tracker];
	const { jira, github, linear } = settings;
	if (tracker === "github") return githubSprintUnder(github);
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
	const fromProject = under.sprint.source === "github-iteration";
	return { ok: true, outcome: "found", issues: issues.map(issue => listed(issue, fromProject)), truncated: false, sprint: under.sprint };
}

/** What Timber would answer for the open issues, or those assigned to me, of one sample tracker. */
export function sampleOpenList(list: Exclude<IssueList, "sprint" | "my-sprint">, tracker: IssueTracker, under: SprintUnder): IssueListResult {
	const teamSet = tracker === "linear" && under !== null;
	const sprint = under === "no-jira-sprint" || under === "no-github-sprint" ? null : under;
	// The sprint's issues are still the tracker's open issues when no sprint is set up.
	const all = [...new Set([...sampleOpen[tracker], ...((sprint ?? sampleSprints[tracker])?.issues ?? [])])].filter(issue => issue.status.category !== "closed");
	if (list === "open" && tracker === "linear" && !teamSet) return NOT_CONFIGURED;
	const issues = list === "assigned" ? all.filter(issue => issue.assignee === sampleLogin[tracker]) : all;
	return { ok: true, outcome: "found", issues: issues.map(issue => listed(issue)), truncated: false, sprint: null };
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
		return { tracker, key, url, title, status, assignee: index % 4 === 0 ? null : ["Sam Okafor", "Jo Park", "Alex Doe"][index % 3]!, worktree: null, pullRequests: [], assignedToMe: null, blockedBy: [], blocked: false, labels: index % 5 === 0 ? [] : [WORDS[index % WORDS.length]!.toLowerCase()], projectStatus: null, milestone: "none", generatedBranch: mockIssueBranch({ tracker, key, title }) };
	});
	return { ok: true, outcome: "found", issues, truncated: false, sprint: { name: "Big sprint", source: tracker === "github" ? "github-milestone" : "jira-board" } };
}

/** The sample Jira board's custom filters, in board order, as Timber lists them. */
export const sampleBoardFilters: readonly BoardFilter[] = [
	{ id: "101", name: "To Do", description: "Issues not started yet" },
	{ id: "102", name: "In Progress", description: null },
	{ id: "103", name: "I am a Stakeholder", description: "Issues that name me as a stakeholder" },
	{ id: "104", name: "Needs my attention", description: "Mine, or nobody's" },
	{ id: "105", name: "Bugs", description: null },
];

/** What each sample custom filter matches, as its JQL would. */
const BOARD_FILTER_MATCHES: Readonly<Record<string, (issue: Issue) => boolean>> = {
	"101": issue => issue.status.category === "open",
	"102": issue => issue.status.category === "in-progress",
	"103": issue => ["TIM-91", "TIM-88", "TIM-96", "TIM-70"].includes(issue.key),
	"104": issue => issue.assignee === null || issue.assignee === sampleLogin.jira,
	"105": issue => ["TIM-91", "TIM-88", "TIM-8", "TIM-96", "TIM-70"].includes(issue.key),
};

/**
 * The saved Jira filters the sample login can see, as Timber lists them:
 * starred first, then owned, then shared, each group by name.
 */
export const sampleSavedFilters: readonly SavedFilter[] = [
	{ id: "10174", name: "Needs My attention", owner: "Alex Doe", mine: true, starred: true },
	{ id: "10300", name: "Release blockers", owner: "Sam Okafor", mine: false, starred: true },
	{ id: "10009", name: "My bugs", owner: "Alex Doe", mine: true, starred: false },
	{ id: "10301", name: "Team triage", owner: "Priya Raman", mine: false, starred: false },
];

/** What each sample saved filter matches, as its JQL would. */
const SAVED_FILTER_MATCHES: Readonly<Record<string, (issue: Issue) => boolean>> = {
	"10174": issue => issue.assignee === null || issue.assignee === sampleLogin.jira,
	"10300": issue => ["TIM-91", "TIM-96"].includes(issue.key),
	"10009": issue => issue.assignee === sampleLogin.jira && ["TIM-91", "TIM-88", "TIM-8", "TIM-96", "TIM-70"].includes(issue.key),
	"10301": issue => issue.status.category === "open",
};

const SAVED_JIRA_ONLY = (tracker: IssueTracker): IssueListResult & SavedFiltersResult =>
	({ ok: true, outcome: "failed", reason: "not-configured", diagnostic: `Saved filters are a Jira feature; Timber reads none from ${tracker === "github" ? "GitHub" : "Linear"}.` });

/** What Timber would answer for the saved filters of one sample tracker. */
export function sampleSavedFilterList(tracker: IssueTracker): SavedFiltersResult {
	if (tracker !== "jira") return SAVED_JIRA_ONLY(tracker);
	return { ok: true, outcome: "found", filters: structuredClone([...sampleSavedFilters]), truncated: false };
}

/** The sample issue that is in the Jira project but on no column of the board, so a list narrowed by custom filters leaves it out. */
const OFF_THE_BOARD = new Set(["TIM-95"]);

const NO_BOARD: IssueListResult & BoardFiltersResult = { ok: true, outcome: "failed", reason: "not-configured", diagnostic: "No Jira board is configured. Set [jira].board to a board to use its custom filters." };
const FILTERS_JIRA_ONLY = (tracker: IssueTracker): IssueListResult & BoardFiltersResult =>
	({ ok: true, outcome: "failed", reason: "not-configured", diagnostic: `Board custom filters are a Jira feature; Timber reads none from ${tracker === "github" ? "GitHub" : "Linear"}.` });

/** Whether the settings Timber would apply leave Jira without a board. Without settings, the samples have one. */
const noBoard = (settings: TimberValues | null) => settings !== null && !(typeof settings.jira === "object" && settings.jira.board !== undefined);

/** What Timber would answer for the custom filters of one sample tracker. */
export function sampleBoardFilterList(tracker: IssueTracker, settings: TimberValues | null = null): BoardFiltersResult {
	if (tracker !== "jira") return FILTERS_JIRA_ONLY(tracker);
	if (noBoard(settings)) return NO_BOARD;
	return { ok: true, outcome: "found", filters: structuredClone([...sampleBoardFilters]) };
}

/** The filter IDs a sample list is narrowed by: the board's custom filters and saved filters. */
export interface SampleFilters {
	board: readonly string[];
	saved: readonly string[];
}

/** Why Timber would refuse these filters for a sample tracker, or null when it takes them; board filters are checked first, as Timber does. */
function filtersRefused(tracker: IssueTracker, filters: SampleFilters, settings: TimberValues | null): IssueListResult | null {
	if (filters.board.length > 0) {
		if (tracker !== "jira") return FILTERS_JIRA_ONLY(tracker);
		if (noBoard(settings)) return NO_BOARD;
		const unknown = filters.board.find(id => BOARD_FILTER_MATCHES[id] === undefined);
		if (unknown !== undefined) return { ok: true, outcome: "failed", reason: "not-found", diagnostic: `The Jira board has no custom filter ${unknown}.` };
	}
	if (filters.saved.length === 0) return null;
	if (tracker !== "jira") return SAVED_JIRA_ONLY(tracker);
	const unknown = filters.saved.find(id => SAVED_FILTER_MATCHES[id] === undefined);
	return unknown === undefined ? null : { ok: true, outcome: "failed", reason: "not-found", diagnostic: `Jira has no saved filter with ID ${unknown}, or it is not shared with this login; list them with filters.` };
}

/**
 * What Timber would answer for one list of a sample tracker narrowed by
 * custom filters, saved filters, or both, before worktrees are marked: the
 * list's own issues that match every filter, and, with custom filters, are
 * on the board, with the filters applied named: custom ones in board order,
 * saved ones in the order given. An unknown ID is not found.
 */
export function sampleFilteredList(list: IssueList, tracker: IssueTracker, filters: SampleFilters, settings: TimberValues | null = null): IssueListResult {
	const refused = filtersRefused(tracker, filters, settings);
	if (refused !== null) return refused;
	// The board, or the saved filters, stand in for the project, so Open issues need no [jira].project here.
	const answer = sampleIssueList(list, tracker, settings);
	if (!answer.ok || answer.outcome !== "found") return answer;
	const onBoard = (issue: Issue) => filters.board.length === 0 || !OFF_THE_BOARD.has(issue.key);
	const matches = (issue: Issue) => filters.board.every(id => BOARD_FILTER_MATCHES[id]!(issue)) && filters.saved.every(id => SAVED_FILTER_MATCHES[id]!(issue));
	const issues = answer.issues.filter(issue => onBoard(issue) && matches(issue));
	const board = sampleBoardFilters.filter(filter => filters.board.includes(filter.id)).map(({ id, name }) => ({ id, name }));
	const saved = [...new Set(filters.saved)].map(id => sampleSavedFilters.find(filter => filter.id === id)!).map(({ id, name }) => ({ id, name }));
	return { ...answer, issues, ...(board.length === 0 ? {} : { boardFilters: board }), ...(saved.length === 0 ? {} : { savedFilters: saved }) };
}

/** Applied filters named as a filters answer names them now, when it found them. */
function namedAs(applied: FilterRef[] | undefined, filters: BoardFiltersResult | SavedFiltersResult | null): FilterRef[] | undefined {
	if (applied === undefined || !filters?.ok || filters.outcome !== "found") return applied;
	return applied.map(filter => {
		const named = (filters.filters as readonly FilterRef[]).find(one => one.id === filter.id);
		return named === undefined ? filter : { id: named.id, name: named.name };
	});
}

/** The filters a sample list applied, named as the filters answered now name them. */
function nameAsListed(answer: IssueListResult, board: BoardFiltersResult | null, saved: SavedFiltersResult | null): void {
	if (!answer.ok || answer.outcome !== "found") return;
	const boardFilters = namedAs(answer.boardFilters, board);
	const savedFilters = namedAs(answer.savedFilters, saved);
	if (boardFilters !== undefined) answer.boardFilters = boardFilters;
	if (savedFilters !== undefined) answer.savedFilters = savedFilters;
}

/** A list request as the mock keeps it among its reads: each optional part only when the request named it. */
function readOf({ repository, list, tracker, boardFilters, savedFilters, label, milestone }: IssueListRequest): IssueListRequest {
	return {
		repository, list, tracker,
		...(boardFilters === undefined ? {} : { boardFilters: [...boardFilters] }),
		...(savedFilters === undefined ? {} : { savedFilters: [...savedFilters] }),
		...(label === undefined ? {} : { label }),
		...(milestone === undefined ? {} : { milestone }),
	};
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
	/** Each issue as the tracker has it now, after the moves made on the board (./mock-issue-moves.ts). */
	asMoved: (issue: SuggestedIssue) => SuggestedIssue = issue => issue,
	/** Each issue's fields as set on the board, and whether it was taken out of the sprint there (./mock-issue-fields.ts). */
	fields: { listed: (issue: SuggestedIssue) => SuggestedIssue; outOfSprint: (issue: SuggestedIssue) => boolean } = { listed: issue => issue, outOfSprint: () => false },
): IssueListCapabilities & IssueListControls & IssueListNotes {
	const chosen = new Map<IssueList | "every", IssueListResult>();
	const reads: IssueListRequest[] = [];
	const filterReads: IssueTracker[] = [];
	let boardFilters: BoardFiltersResult | null = null;
	const savedReads: IssueTracker[] = [];
	let savedFilters: SavedFiltersResult | null = null;
	let delay = 0;
	let assignedOption = true;
	let labelOption = true;
	let peopleOption = true;
	let people: IssuePeopleResult | null = null;
	const peopleReads: IssuePeopleRequest[] = [];
	let milestones: MilestonesResult | null = null;
	let milestoneOption = true;
	const milestoneReadsMade: IssueTracker[] = [];
	/** The issues New issue made, newest first, each with whether it was put in the sprint, by repository. */
	const madeIssues = new Map<string, { issue: SuggestedIssue; inSprint: boolean }[]>();
	/**
	 * The issues made here that a read lists, as the tracker would: every
	 * open list holds them, Assigned to me those assigned to the person, the
	 * sprint those put in it. A read narrowed by a label, a milestone, or a
	 * filter leaves them out.
	 */
	const madeFor = (request: IssueListRequest): SuggestedIssue[] => {
		if (narrowed(request)) return [];
		return (madeIssues.get(request.repository) ?? []).filter(made => made.issue.tracker === request.tracker && listHolds(request.list, made)).map(({ issue }) => structuredClone(issue));
	};
	/** Who each sample issue was assigned to here, by repository, tracker, and key: a name, or null for nobody. */
	const assignments = new Map<string, string | null>();
	const assignmentKey = (repository: string, tracker: IssueTracker, key: string) => `${repository}\0${tracker}\0${key.toUpperCase()}`;
	/** The issues of a found list as assigned here, as the tracker would list them after `--assignee`. */
	const withAssignments = (answer: IssueListResult, repository: string) => {
		if (!answer.ok || answer.outcome !== "found") return;
		for (const issue of answer.issues) {
			const key = assignmentKey(repository, issue.tracker, issue.key);
			if (!assignments.has(key)) continue;
			const assignee = assignments.get(key) ?? null;
			Object.assign(issue, { assignee, assignedToMe: sampleAssignedToMe({ tracker: issue.tracker, assignee }) });
		}
	};
	/** The sample answer of a list, narrowed when any filter is named. */
	const sampleOf = (list: IssueList, tracker: IssueTracker, repository: string, filters: SampleFilters): IssueListResult =>
		filters.board.length > 0 || filters.saved.length > 0 ? sampleFilteredList(list, tracker, filters, settings(repository)) : sampleIssueList(list, tracker, settings(repository));
	/** An older Timber's records have no assignedToMe, and no blocks, labels, Project status, milestone, or branch either. */
	const asOlderTimber = (answer: IssueListResult) => {
		if (assignedOption || !answer.ok || answer.outcome !== "found") return;
		for (const issue of answer.issues) Object.assign(issue, { assignedToMe: null, blockedBy: null, blocked: null, labels: null, projectStatus: null, milestone: null, generatedBranch: null });
	};
	const answerOf = (list: IssueList, tracker: IssueTracker, repository: string, filters: SampleFilters = { board: [], saved: [] }): IssueListResult => {
		const picked = chosen.get(list) ?? chosen.get("every");
		const answer = structuredClone(picked ?? sampleOf(list, tracker, repository, filters));
		// A sample filter is named as the filters answered now name it, as Jira would, so a rename in the samples shows on both.
		if (picked === undefined) nameAsListed(answer, boardFilters, savedFilters);
		withAssignments(answer, repository);
		asOlderTimber(answer);
		return answer;
	};
	/** A list's answer, joined from two lists for my issues in the sprint as the main process does for a Timber without `--assigned`. */
	const listAnswer = (list: IssueList, tracker: IssueTracker, repository: string, filters: SampleFilters): IssueListResult =>
		filters.board.length === 0 && filters.saved.length === 0 && list === "my-sprint" && !assignedOption && !chosen.has("my-sprint")
			? intersectMySprint(answerOf("sprint", tracker, repository), answerOf("assigned", tracker, repository))
			: answerOf(list, tracker, repository, filters);
	/** The open issues carrying a label, or what a Timber without `--label` answers. */
	const labelAnswer = (tracker: IssueTracker, repository: string, label: string, filters: SampleFilters): IssueListResult =>
		labelOption ? labelledList(answerOf("open", tracker, repository, filters), label) : { ok: false, unsupported: true, message: UNSUPPORTED_LABEL_MESSAGE };
	/**
	 * The answer of a list request before worktrees are marked: of the label
	 * when one is asked, narrowed to the milestone when one is. A Timber
	 * without milestones refuses `--milestone` before reading anything, with
	 * no record, which the main process reports as a failure.
	 */
	const requestAnswer = ({ list, tracker, repository, label, milestone }: IssueListRequest, filters: SampleFilters): IssueListResult => {
		if (milestone !== undefined && !milestoneOption) return { ok: false, unsupported: false, message: "timber __app-issues exited with code 1 and printed nothing on standard output: error: unknown option '--milestone'" };
		const whole = label === undefined ? listAnswer(list, tracker, repository, filters) : labelAnswer(tracker, repository, label, filters);
		return milestone === undefined ? whole : inMilestone(whole, tracker, milestone);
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
			const { repository, list, boardFilters: board, savedFilters: saved } = request;
			if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
			const refused = refusal(repository);
			if (refused !== null) return { ok: false, unsupported: false, message: refused };
			const found = listed(repository)!;
			reads.push(readOf(request));
			const filters: SampleFilters = { board: board ?? [], saved: saved ?? [] };
			const answer = requestAnswer(request, filters);
			if (!answer.ok || answer.outcome !== "found") return answer;
			answer.issues = [...madeFor(request), ...answer.issues];
			// A list of open issues no longer holds one moved to a closed status. Anything else is listed as answered.
			// A sprint list no longer holds one taken out of the sprint. Fields set on the board show; an older Timber lists no priority.
			answer.issues = answer.issues.flatMap(issue => {
				const moved = asMoved(issue);
				if (isSprintList(list) && fields.outOfSprint(issue)) return [];
				const shown = fields.listed(moved);
				if (!assignedOption) delete shown.priority;
				return moved !== issue && !isSprintList(list) && moved.status.category === "closed" ? [] : [shown];
			});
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
		async listBoardFilters({ repository, tracker }) {
			if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
			const refused = refusal(repository);
			if (refused !== null) return { ok: false, unsupported: false, message: refused };
			filterReads.push(tracker);
			return structuredClone(boardFilters ?? sampleBoardFilterList(tracker, settings(repository)));
		},
		issueListReads: () => [...reads],
		sampleBigSprint: (count, tracker) => bigSprint(count, tracker),
		setBoardFilters(result) {
			boardFilters = result === null ? null : structuredClone(result);
		},
		boardFilterReads: () => [...filterReads],
		async listSavedFilters({ repository, tracker }) {
			if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
			const refused = refusal(repository);
			if (refused !== null) return { ok: false, unsupported: false, message: refused };
			savedReads.push(tracker);
			return structuredClone(savedFilters ?? sampleSavedFilterList(tracker));
		},
		setSavedFilters(result) {
			savedFilters = result === null ? null : structuredClone(result);
		},
		savedFilterReads: () => [...savedReads],
		setLabelOption(supported) {
			labelOption = supported;
		},
		async listIssuePeople({ repository, tracker }) {
			if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
			const refused = refusal(repository);
			if (refused !== null) return { ok: false, unsupported: false, message: refused };
			peopleReads.push({ repository, tracker });
			if (!peopleOption) return { ok: false, unsupported: true, message: UNSUPPORTED_PEOPLE_MESSAGE };
			return structuredClone(people ?? { ok: true, outcome: "found", people: [...samplePeople[tracker]], truncated: false });
		},
		setIssuePeople(result) {
			people = result === null ? null : structuredClone(result);
		},
		issuePeopleReads: () => [...peopleReads],
		setPeopleOption(supported) {
			peopleOption = supported;
		},
		peopleSupported: () => peopleOption,
		async listMilestones({ repository, tracker }) {
			if (delay > 0) await new Promise(resolve => setTimeout(resolve, delay));
			const refused = refusal(repository);
			if (refused !== null) return { ok: false, unsupported: false, message: refused };
			milestoneReadsMade.push(tracker);
			if (!milestoneOption) return { ok: false, unsupported: true, message: UNSUPPORTED_MILESTONES_MESSAGE };
			if (milestones !== null) return structuredClone(milestones);
			const open = sampleIssueList("open", tracker, settings(repository));
			return sampleMilestoneList(tracker, open.ok && open.outcome === "found" ? open.issues : [], settings(repository));
		},
		setMilestones(result) {
			milestones = result === null ? null : structuredClone(result);
		},
		milestoneReads: () => [...milestoneReadsMade],
		setMilestoneOption(supported) {
			milestoneOption = supported;
		},
		assigned(repository, tracker, key, assignee) {
			const all = samplePeople[tracker];
			const person = assignee === "me" ? all.find(one => one.me === true) : all.find(one => one.id === assignee);
			if (assignee === "none") {
				assignments.set(assignmentKey(repository, tracker, key), null);
				return { id: null };
			}
			if (person === undefined) return undefined;
			assignments.set(assignmentKey(repository, tracker, key), person.name);
			return { id: person.id };
		},
		fieldsSupported: () => milestoneOption,
		made(repository, request, { key, url, title, labels }) {
			const tracker = request.tracker ?? "github";
			const person = request.assignee === undefined ? undefined : samplePeople[tracker].find(one => request.assignee === "me" ? one.me === true : one.id === request.assignee);
			const assignee = person?.name ?? null;
			const issue: SuggestedIssue = {
				tracker, key, url, title, status: NEW_STATUS[tracker], assignee, worktree: null, pullRequests: [], assignedToMe: sampleAssignedToMe({ tracker, assignee }),
				blockedBy: [], blocked: false, labels, projectStatus: null, milestone: null, priority: request.priority ?? null, generatedBranch: mockIssueBranch({ tracker, key, title }),
			};
			madeIssues.set(repository, [{ issue, inSprint: request.sprint === "current" }, ...madeIssues.get(repository) ?? []]);
		},
		assigneeOf(repository, tracker, key) {
			const at = assignmentKey(repository, tracker, key);
			return assignments.has(at) ? assignments.get(at)! : undefined;
		},
	};
}
