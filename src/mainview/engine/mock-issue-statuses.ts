import type { Engine } from "../../shared/engine";
import { type AllowedStatus, type IssueStatusesRequest, type IssueStatusesResult, UNSUPPORTED_STATUSES_MESSAGE, isIssueKeyOf } from "../../shared/issue-statuses";
import type { IssueTracker, Repository, TimberStatus } from "../../shared/model";
import type { TimberValues } from "../../shared/timber-config";
import { timberNotReady } from "./mock-timber-ready";

/** The part of the engine about the statuses an issue can move to. */
export type IssueStatusCapabilities = Pick<Engine, "readIssueStatuses">;

export interface IssueStatusControls {
	/** Decide what every read answers from now on; null for the samples. */
	setIssueStatuses(result: IssueStatusesResult | null): void;
	/** Act out a Timber without `__app-issue --details` (false), such as 0.4.0, or one with it (true, the default). */
	setDetailsOption(supported: boolean): void;
	/** Every read that reached Timber, in order. */
	issueStatusReads(): IssueStatusesRequest[];
	/** Whether the pretend Timber has `__app-issue --details`, as last set; the details panel's read (./mock-issue-details.ts) follows it too. */
	detailsSupported(): boolean;
}

/** Statuses named in order, the first open, the last closed, and those between in progress, as Timber says a GitHub Project's options. */
function inOrder(names: readonly string[]): AllowedStatus[] {
	return names.map((name, index) => ({ name, category: index === 0 ? "open" : index === names.length - 1 ? "closed" : "in-progress" }));
}

/** The sample Project's Status options, which the sample sprint's Project statuses are among (./mock-issue-lists.ts). */
export const SAMPLE_PROJECT_STATUSES: readonly AllowedStatus[] = inOrder(["Todo", "In progress", "In review", "Done"]);

/** What Timber would allow for an issue of a sample tracker, under the repository's settings. */
export function sampleStatuses(tracker: IssueTracker, settings: TimberValues | null): AllowedStatus[] {
	if (tracker === "github") {
		const project = typeof settings?.github === "object" && settings.github.project !== undefined;
		return project ? structuredClone([...SAMPLE_PROJECT_STATUSES]) : inOrder(["Open", "Closed"]);
	}
	if (tracker === "jira") return [{ name: "To Do", category: "open" }, { name: "In Progress", category: "in-progress" }, { name: "In Review", category: "in-progress" }, { name: "Done", category: "closed" }];
	return [{ name: "Backlog", category: "open" }, { name: "In Progress", category: "in-progress" }, { name: "Done", category: "closed" }];
}

/**
 * Statuses acted out from the mock's Timber settings
 * (./mock-timber-config.ts): with `[github].project` set, the sample
 * Project's options; without, GitHub's Open and Closed.
 */
export function createMockIssueStatuses(
	listed: (path: string) => Repository | undefined,
	timber: () => TimberStatus,
	settings: (repository: string) => TimberValues | null = () => null,
): IssueStatusCapabilities & IssueStatusControls {
	let chosen: IssueStatusesResult | null = null;
	let detailsOption = true;
	const reads: IssueStatusesRequest[] = [];
	return {
		async readIssueStatuses(request) {
			const { repository, tracker, key } = request;
			if (!listed(repository)) return { ok: false, unsupported: false, message: `${repository} is not a repository in the app's list.` };
			const notReady = timberNotReady(timber());
			if (notReady !== null) return { ok: false, unsupported: false, message: notReady };
			if (!isIssueKeyOf(tracker, key)) return { ok: false, unsupported: false, message: "The issue's statuses name no issue key of that tracker." };
			reads.push({ repository, tracker, key });
			if (!detailsOption) return { ok: false, unsupported: true, message: UNSUPPORTED_STATUSES_MESSAGE };
			return structuredClone(chosen ?? { ok: true, outcome: "found", statuses: sampleStatuses(tracker, settings(repository)) });
		},
		setIssueStatuses(result) {
			chosen = result === null ? null : structuredClone(result);
		},
		setDetailsOption(supported) {
			detailsOption = supported;
		},
		issueStatusReads: () => [...reads],
		detailsSupported: () => detailsOption,
	};
}
