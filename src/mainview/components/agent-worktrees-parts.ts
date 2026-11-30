import { agentWorktreeCount } from "../../shared/agent-worktrees";
import { type ShownStatus, type ShownStatusKind, mostUrgent, summarizeStatuses } from "../../shared/session-status";

/** What the toggle line of a list of agent worktrees shows and says (issue 503). Pure. */
export interface AgentListLook {
	/** "8 agent worktrees". */
	label: string;
	/** While collapsed, the hidden rows' agents summed up, as a folded repository header does them: "1 needs you, 2 working". Empty otherwise. */
	summary: string;
	/** The most urgent of those, for the summary's color and mark, or null. */
	urgent: ShownStatus | null;
	/** Its description for assistive technology: the count, open or collapsed, and the summary in words. */
	description: string;
	/** Its tooltip: what a click does. */
	title: string;
}

export interface AgentListInput {
	count: number;
	open: boolean;
	/** The unseen states of the agents in the list's worktrees (see ../seen-status.ts). */
	statuses: readonly ShownStatus[];
	/** The name of the row the list is under. */
	parent: string;
}

export function describeAgentList({ count, open, statuses, parent }: AgentListInput): AgentListLook {
	const label = agentWorktreeCount(count);
	const summary = open ? "" : summarizeStatuses(statuses);
	const kind: ShownStatusKind | null = summary === "" ? null : mostUrgent(statuses);
	const urgent = kind === null ? null : statuses.find(status => status.kind === kind) ?? null;
	return {
		label,
		summary,
		urgent,
		description: `${label}, ${open ? "open" : "collapsed"}.${summary === "" ? "" : ` Agents: ${summary}.`}`,
		title: `${open ? "Hide" : "Show"} the ${label} made from ${parent}`,
	};
}
