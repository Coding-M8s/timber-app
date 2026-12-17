import type { Worktree } from "../shared/model";
import type { PullRequestEntry, PullRequestHost, PullRequestList } from "../shared/pull-requests";
import { pullRequestOf } from "../shared/pull-requests";
import type { TerminalSession } from "../shared/terminal";
import { type RowLook, describeWorktreeRow, syncMarker, withRowDefaults } from "../mainview/components/WorktreeRow";
import type { RowMarker, RowMarkerKind } from "../mainview/format";
import { describePullRequestMarkers, describeWorktreePullRequestProblem, type PullRequestProblem, pullRequestLabel } from "../mainview/pull-request-format";
import { seenIn } from "../mainview/seen-status";
import { markersBesideLead, pullRequestLead } from "../mainview/row-lead-format";
import { type RowProgress, pullRequestStateWord } from "../mainview/row-progress-format";
import { TAB_LABELS } from "../mainview/shell";
import { type SyncControl, describeSyncControls } from "../mainview/sync-action-format";
import { type SyncButton, syncButtons } from "./commit-plan";
import { sessionsIn } from "./phone-format";

/**
 * What a row of the Workspace list shows, worked out by the desktop's own
 * `describeWorktreeRow` (issue 464): its name, lead, markers, and session
 * marks. This only chooses its inputs, and the one control the phone offers,
 * Push; nothing of the sidebar's wording is written here. The inputs only the
 * desktop has stay as the row defaults them: snooze, removals, sleeping agents'
 * chips, port clashes, bots, and arena labels. What has been seen comes from the
 * sessions' own `seen` mark (`seenIn`), set on the desktop or a phone.
 */

export interface PhoneRowLook {
	look: RowLook;
	/** The desktop's push control and the phone's button for it, or null when the branch has nothing to push or publish. */
	push: { control: SyncControl; button: SyncButton } | null;
	/** The markers that are not drawn beside the name or the line below, since the push box takes the place of the ahead count. Behind stays: Pull is on the Commit screen. */
	replaced: ReadonlySet<RowMarkerKind>;
	/** Why pull requests could not be read for this worktree, or null. */
	problem: PullRequestProblem | null;
	entry: PullRequestEntry | null;
	host: PullRequestHost | undefined;
	sessions: TerminalSession[];
}

const noneReplaced: ReadonlySet<RowMarkerKind> = new Set();

/** `label` is the name an arena attempt's row shows in place of its branch (issue 920). */
export function phoneRowLook(worktree: Worktree, list: PullRequestList | undefined, sessions: readonly TerminalSession[], label?: string): PhoneRowLook {
	const entry = pullRequestOf(list, worktree.path);
	const host = list?.ok ? list.host : undefined;
	const mine = sessionsIn(sessions, worktree);
	// The desktop's look, as its row asks for one with no sync controls; the push control comes from its own function.
	const look = describeWorktreeRow(withRowDefaults({ worktree, selected: false, onSelect: () => undefined, pullRequest: entry, pullRequestHost: host, sessions: mine, seen: seenIn(mine), label }));
	const control = describeSyncControls(worktree).find(each => each.action === "push") ?? null;
	const button = syncButtons(worktree).find(each => each.action === "push") ?? null;
	const push = control !== null && button !== null ? { control, button } : null;
	return { look, push, replaced: push === null ? noneReplaced : new Set([syncMarker.push]), problem: describeWorktreePullRequestProblem(list, entry), entry, host, sessions: mine };
}

/** The line under the Worktree screen's header (issue 819): the pull request's number and markers, or the quiet word when it could not be read. */
export interface PhonePullLine {
	progress: RowProgress | null;
	/** "PR #42", or null when only the problem shows. */
	text: string | null;
	markers: RowMarker[];
	/** The quiet word, in place of the pull request's, or null. */
	problem: string | null;
	/** What a screen reader hears, since the markers are hidden from it. */
	label: string;
}

/**
 * The line for a worktree, or null when it has no pull request and none was unreadable. The markers are the row's own,
 * as they read beside the lead `PR #42`, so the primary checkout, whose row leads with its kind, reads the same.
 */
export function phonePullLine(row: PhoneRowLook): PhonePullLine | null {
	const { entry, host, look, problem } = row;
	if (entry?.outcome === "found") {
		const pull = entry.pullRequest;
		const lead = pullRequestLead(pull, host);
		const markers = markersBesideLead(describePullRequestMarkers(entry, host), lead, pullRequestStateWord(pull.state, look.progress));
		return { progress: look.progress, text: lead.text, markers, problem: null, label: [pullRequestLabel(pull.number), ...markers.map(marker => marker.text)].join(", ") };
	}
	if (problem === null) return null;
	return { progress: look.progress, text: null, markers: [], problem: problem.text, label: `${TAB_LABELS["pull-request"]}, ${problem.text}` };
}
