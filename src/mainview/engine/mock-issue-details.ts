import type { Engine } from "../../shared/engine";
import { type IssueComment, type IssueDetailsRequest, type IssueDetailsResult, UNSUPPORTED_DETAILS_MESSAGE } from "../../shared/issue-details";
import { isIssueKeyOf } from "../../shared/issue-statuses";
import type { IssueTracker, Repository, TimberStatus } from "../../shared/model";
import type { Issue } from "../../shared/issues";
import type { TimberValues } from "../../shared/timber-config";
import { sampleIssue, sampleLogin } from "./mock-issue-lists";
import { sampleStatuses } from "./mock-issue-statuses";
import { timberNotReady } from "./mock-timber-ready";

/** The part of the engine about one issue's details. */
export type IssueDetailsCapabilities = Pick<Engine, "readIssueDetails">;

export interface IssueDetailsControls {
	/** Decide what every read answers from now on; null for the samples. */
	setIssueDetails(result: IssueDetailsResult | null): void;
	/** Every read that reached Timber, in order. */
	issueDetailsReads(): IssueDetailsRequest[];
}

/** What the engine tells this part: a comment the pretend tracker took, so the next read lists it. */
export interface IssueDetailsNotes {
	commented(repository: string, tracker: IssueTracker, key: string, body: string): void;
}

/** A time a few days before the samples' "now", so the panel says how long ago. */
const SAMPLE_TIMES = ["2026-11-28T09:12:00.000Z", "2026-11-29T16:40:00.000Z", "2026-12-01T08:05:00.000Z"];

/** What each sample tracker holds beyond the listed issue, by `tracker key`: a description and comments. Others have neither. */
const sampleTexts: Readonly<Record<string, { description: string; comments: Omit<IssueComment, "id" | "createdAt">[] }>> = {
	"github 41": {
		description: "Look up a GitHub issue by its number when a worktree is created.\n\n- Accept `#41` and `41`\n- Show the title before **Create**\n\nSee [the API](https://docs.github.com/en/rest/issues).",
		comments: [
			{ author: "jo-park", body: "The number field should also take a pasted link." },
			{ author: "octo-sam", body: "Agreed. I will read the number from the link's last part." },
		],
	},
	"jira TIM-90": {
		description: "The filter box empties after a reload.\n\n1. Type in the filter\n2. Reload the window\n\nThe text should stay.",
		comments: [{ author: "Sam Okafor", body: "Seen on Linux and macOS." }],
	},
	"jira TIM-91": { description: "Behind a proxy, the login page never answers.", comments: [] },
};

/** Sample priorities: Jira's and Linear's names, and none on GitHub without a Project's Priority field. */
const samplePriority = (tracker: IssueTracker, key: string): string | null =>
	tracker === "jira" ? (key === "TIM-91" ? "High" : "Medium") : tracker === "linear" ? "Low" : null;

/** The details Timber would read for a sample issue, with the comments posted here after its own. */
/** A sample issue, with the assignee set here when there is one (undefined keeps the sample's). */
function assignedSample(tracker: IssueTracker, key: string, assignee: string | null | undefined): Issue | null {
	const sample = sampleIssue(`${tracker}:${key}`);
	return sample === null || assignee === undefined ? sample : { ...sample, assignee };
}

function sampleDetails(tracker: IssueTracker, key: string, settings: TimberValues | null, posted: readonly IssueComment[], issue: Issue | null): IssueDetailsResult {
	if (issue === null) {
		return { ok: true, outcome: "failed", reason: "not-found", diagnostic: `${tracker === "github" ? "GitHub" : tracker === "jira" ? "Jira" : "Linear"} has no issue ${key}, or it is hidden from this login.` };
	}
	const texts = sampleTexts[`${tracker} ${issue.key}`];
	const own = (texts?.comments ?? []).map((comment, index): IssueComment => ({ ...comment, id: `${issue.key}-${index + 1}`, createdAt: SAMPLE_TIMES[index % SAMPLE_TIMES.length]! }));
	return {
		ok: true,
		outcome: "found",
		details: {
			...issue,
			description: texts?.description ?? null,
			projectStatus: null,
			priority: samplePriority(tracker, issue.key),
			allowedStatuses: sampleStatuses(tracker, settings),
			comments: [...own, ...posted],
			moreComments: false,
		},
	};
}

/**
 * One issue's details acted out from the sample lists (./mock-issue-lists.ts):
 * a sample issue is found with its description and comments, any other key
 * is not found. A comment the pretend tracker took is listed last from the
 * next read on, and an assignment made here shows. `detailsSupported` is the statuses part's switch, so one
 * `setDetailsOption` acts out an older Timber for both reads.
 */
export function createMockIssueDetails(
	listed: (path: string) => Repository | undefined,
	timber: () => TimberStatus,
	settings: (repository: string) => TimberValues | null,
	detailsSupported: () => boolean,
	/** Who a sample issue was assigned to here, when it was (./mock-issue-lists.ts). */
	assigneeOf: (repository: string, tracker: IssueTracker, key: string) => string | null | undefined = () => undefined,
): IssueDetailsCapabilities & IssueDetailsControls & IssueDetailsNotes {
	let chosen: IssueDetailsResult | null = null;
	const reads: IssueDetailsRequest[] = [];
	const posted = new Map<string, IssueComment[]>();
	const postedKey = (repository: string, tracker: IssueTracker, key: string) => `${repository}\0${tracker}\0${key.toUpperCase()}`;
	return {
		async readIssueDetails(request) {
			const { repository, tracker, key } = request;
			if (!listed(repository)) return { ok: false, unsupported: false, message: `${repository} is not a repository in the app's list.` };
			const notReady = timberNotReady(timber());
			if (notReady !== null) return { ok: false, unsupported: false, message: notReady };
			if (!isIssueKeyOf(tracker, key)) return { ok: false, unsupported: false, message: "The issue's details name no issue key of that tracker." };
			reads.push({ repository, tracker, key });
			if (!detailsSupported()) return { ok: false, unsupported: true, message: UNSUPPORTED_DETAILS_MESSAGE };
			return structuredClone(chosen ?? sampleDetails(tracker, key, settings(repository), posted.get(postedKey(repository, tracker, key)) ?? [], assignedSample(tracker, key, assigneeOf(repository, tracker, key))));
		},
		setIssueDetails(result) {
			chosen = result === null ? null : structuredClone(result);
		},
		issueDetailsReads: () => [...reads],
		commented(repository, tracker, key, body) {
			const list = posted.get(postedKey(repository, tracker, key)) ?? [];
			list.push({ id: `posted-${list.length + 1}`, author: sampleLogin[tracker], createdAt: new Date().toISOString(), body });
			posted.set(postedKey(repository, tracker, key), list);
		},
	};
}
