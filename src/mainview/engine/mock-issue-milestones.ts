import type { IssueListResult } from "../../shared/issue-lists";
import type { IssueMilestoneField } from "../../shared/issue-milestone";
import { type Milestone, type MilestonesResult, NO_MILESTONE } from "../../shared/issue-milestones";
import type { Issue } from "../../shared/issues";
import type { IssueTracker } from "../../shared/model";
import type { TimberValues } from "../../shared/timber-config";

/**
 * The sample milestones the mock engine acts out (issue 636): a GitHub
 * milestone, a Jira fix version, or a Linear project, the milestone of
 * each sample issue, and a list narrowed by `--milestone`, as Timber would
 * answer them.
 */

const LINEAR_WEBHOOKS = "6f1c2e3a-4b5d-4e6f-8a7b-9c0d1e2f3a4b";
const LINEAR_SECURITY = "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";

/** The open milestones of each sample tracker, in Timber's order: by due date, undated last. */
export const sampleMilestones: Readonly<Record<IssueTracker, readonly Omit<Milestone, "openIssues">[]>> = {
	github: [{ id: "3", name: "v0.3", dueOn: "2026-12-18" }, { id: "4", name: "v0.4", dueOn: null }],
	jira: [{ id: "10042", name: "1.2", dueOn: "2026-12-20" }, { id: "10043", name: "1.3", dueOn: null }],
	linear: [{ id: LINEAR_SECURITY, name: "Security review", dueOn: "2027-01-15" }, { id: LINEAR_WEBHOOKS, name: "Webhooks", dueOn: null }],
};

/** The milestone of each sample issue that has one, by tracker and key. Every other is in none. */
const SAMPLE_ISSUE_MILESTONES: Readonly<Record<string, string>> = {
	"github:41": "3", "github:42": "3", "github:44": "3", "github:7": "3", "github:46": "4",
	"jira:TIM-91": "10042", "jira:TIM-90": "10042", "jira:TIM-88": "10042", "jira:TIM-80": "10042", "jira:TIM-70": "10042", "jira:TIM-96": "10043",
	"linear:API-23": LINEAR_WEBHOOKS, "linear:API-22": LINEAR_WEBHOOKS, "linear:API-19": LINEAR_WEBHOOKS, "linear:API-21": LINEAR_SECURITY,
};

/** The milestone Timber would list for a sample issue. */
export function sampleMilestoneOf(issue: Pick<Issue, "tracker" | "key">): IssueMilestoneField {
	const id = SAMPLE_ISSUE_MILESTONES[`${issue.tracker}:${issue.key}`];
	const milestone = id === undefined ? undefined : sampleMilestones[issue.tracker].find(one => one.id === id);
	return milestone === undefined ? "none" : { id: milestone.id, name: milestone.name };
}

const NO_LINEAR_TEAM: MilestonesResult & IssueListResult = { ok: true, outcome: "failed", reason: "not-configured", diagnostic: "No Linear team is configured. Set [linear].team to a team key." };

/** Whether the settings Timber would apply give Linear a team. The samples set none until one is saved. */
const linearTeamSet = (settings: TimberValues | null) => settings !== null && typeof settings.linear === "object" && settings.linear.team !== undefined;

/**
 * What Timber would answer for the open milestones of a sample tracker,
 * each counted from `open`, the tracker's open issues. Linear's projects
 * are its team's, so they are not set up until a team is saved.
 */
export function sampleMilestoneList(tracker: IssueTracker, open: readonly Issue[], settings: TimberValues | null = null): MilestonesResult {
	if (tracker === "linear" && !linearTeamSet(settings)) return NO_LINEAR_TEAM;
	const milestones = sampleMilestones[tracker].map(one => ({
		...one, openIssues: open.filter(issue => { const of = sampleMilestoneOf(issue); return of !== "none" && of !== null && of.id === one.id; }).length,
	}));
	return { ok: true, outcome: "found", milestones, truncated: false };
}

/**
 * A found list narrowed to one milestone, or to none, as Timber's
 * `--milestone` lists it: found even when empty. An ID the tracker does
 * not know is not found, as GitHub and Jira answer it.
 */
export function inMilestone(answer: IssueListResult, tracker: IssueTracker, milestone: string): IssueListResult {
	if (!answer.ok || answer.outcome === "failed") return answer;
	if (milestone !== NO_MILESTONE && !sampleMilestones[tracker].some(one => one.id === milestone)) {
		return { ok: true, outcome: "failed", reason: "not-found", diagnostic: `The tracker has no milestone with the --milestone ID ${milestone}; list them with milestones.` };
	}
	if (answer.outcome === "none") return answer;
	const wanted = (field: IssueMilestoneField) => milestone === NO_MILESTONE ? field === "none" : field !== "none" && field !== null && field.id === milestone;
	return { ...answer, issues: answer.issues.filter(issue => wanted(issue.milestone)) };
}
