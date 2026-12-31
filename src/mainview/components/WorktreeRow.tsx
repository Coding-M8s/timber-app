import { type FocusEvent, type KeyboardEvent, type MouseEvent, type ReactNode, type RefObject, useEffect, useId, useRef, useState } from "react";
import type { Worktree } from "../../shared/model";
import type { MergeEntry } from "../merge-format";
import type { PullRequest, PullRequestEntry, PullRequestHost } from "../../shared/pull-requests";
import type { IssueEntry, RemovalStatus } from "../store/state";
import { describeRowTitle } from "../base-format";
import { describeBotBadge } from "../bots-format";
import { describeIssue, issueTitlePart } from "../issue-format";
import { type RowMarker, type RowMarkerKind, describeRow, describeRowMarkers, describeWorktreeKind, worktreeLabel } from "../format";
import type { SeenStatuses } from "../seen-status";
import { type RowSession, type RowSessionMark, describeRowSessions } from "../terminal-format";
import { PINNED_DESCRIPTION, SNOOZED_DESCRIPTION, SNOOZED_WORD, type SnoozeEntry, WORKTREE_MENU_SHORTCUTS, type WorktreeMenuItem, type WorktreeMenuItemId, describeWorktreeMenu, opensWorktreeMenu, worktreeMenuItems } from "../worktree-menu-format";
import { DEFAULT_TAGS, type Tag, describeTag } from "../../shared/worktree-tags";
import { useTagStyle } from "../tag-style";
import { MOVE_WORKTREE_HINT, MOVE_WORKTREE_SHORTCUTS } from "../repository-drag";
import { AgentIcon } from "./AgentIcon";
import { EditingMark, LensGlyph, ReviewMark, SubagentsMark } from "./ActivityMarks";
import { describeOpenPullRequest, pullRequestLabel } from "../pull-request-format";
import { type RowLead, describeRowLead, markersBesideLead } from "../row-lead-format";
import { type RowProgress, describeRowProgress, pullRequestStateWord } from "../row-progress-format";
import { ProgressMark } from "./ProgressMark";
import { describeEditing } from "../row-activity-format";
import { NotStartedGlyph, StatusGlyph } from "./StatusGlyph";
import { WorktreeMenu } from "./WorktreeMenu";
import type { SyncActionKind } from "../../shared/sync-actions";
import { PICKED_DESCRIPTION, PICK_SHORTCUTS, type PickMode, pickModeOf, rowKeyHandler } from "../sidebar-picks";
import { isMac } from "../platform";
import { ASKING_SYNC, type SyncControl, type SyncMenuEntry, type SyncOptions, describeRowSyncControls, runningMarks, syncMenuEntries } from "../sync-action-format";

export function Arrow({ direction }: { direction: "up" | "down" }) {
	return (
		<svg aria-hidden="true" width="9" height="10" viewBox="0 0 9 10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
			<path d={direction === "down" ? "M4.5 1.5v7M1.5 5.5l3 3 3-3" : "M4.5 8.5v-7M1.5 4.5l3-3 3 3"} />
		</svg>
	);
}

/** How each marker looks. Every color comes with a text or a shape, so none carries meaning alone. */
const markerClass: Record<RowMarkerKind, string> = {
	"behind": "sync behind",
	"ahead": "sync ahead",
	"local-only": "sync-note",
	"upstream-gone": "sync-note",
	"force-pushed": "sync-note rewritten",
	"sync-unknown": "sync-note",
	"not-from-timber": "row-flag",
	"removing": "row-flag removing",
	"removal-waiting": "row-flag removing",
	"removal-failed": "row-flag failing",
	"merge-conflicts": "row-flag failing",
	"detached": "row-flag",
	"rebasing": "row-flag",
	"folder-missing": "row-flag",
	"status-unknown": "row-flag",
	"locked": "row-flag",
	"prunable": "row-flag",
	"base-unknown": "row-flag",
	"base-counts": "row-flag base-counts",
	"pull-request": "row-flag pr",
	"checks-passing": "row-flag pr",
	"checks-failing": "row-flag pr failing",
	"checks-pending": "row-flag pr",
	"review-approved": "row-flag pr",
	"review-changes": "row-flag pr failing",
	"review-required": "row-flag pr",
	"modified": "count modified",
	"untracked": "count untracked",
	"new-review": "row-new-review",
};

/**
 * One marker. Its tooltip shows on hover. The row is a button, so a marker
 * cannot take focus or a role of its own: it is hidden from assistive
 * technology, which gets every marker's sentence as the row's description.
 */
export function Marker({ marker }: { marker: RowMarker }) {
	return (
		<span className={markerClass[marker.kind]} title={marker.tooltip} aria-hidden="true">
			{marker.kind === "behind" && <Arrow direction="down" />}
			{marker.kind === "ahead" && <Arrow direction="up" />}
			{marker.kind === "new-review" && <LensGlyph />}
			{marker.text}
		</span>
	);
}

/** The small arrow after a pull request's or issue's number: it opens elsewhere, in the browser. */
export function OutArrow() {
	return (
		<svg aria-hidden="true" width="8" height="8" viewBox="0 0 8 8" fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round">
			<path d="M2.5 1.5h4v4M6.5 1.5 1.5 6.5" />
		</svg>
	);
}

/**
 * The pull request among the primary checkout's flags: its number as a
 * button that opens it in the browser, then the word for its state with the
 * state's sentence as its tooltip. Another worktree's pull request leads its
 * second line instead (see RowLeadPart). The number is a real button because it sits on the row's second
 * line, outside the row's own button. Without a way to open it, the number
 * and word are one marker, as any other. `inApp` is for the phone (issue
 * 819): the button opens the pull request in the app, so it has no arrow, no
 * tooltip, and no word about the browser.
 */
export function PullRequestMarker({ marker, pull, host, progress, onOpen, inApp = false }: { marker: RowMarker; pull: PullRequest; host: PullRequestHost | undefined; progress: RowProgress | null; onOpen: ((url: string) => void) | undefined; inApp?: boolean }) {
	const word = pullRequestStateWord(pull.state, progress);
	if (onOpen === undefined) return <Marker marker={{ ...marker, text: word === null ? `#${pull.number}` : `#${pull.number} ${word}` }} />;
	const open = describeOpenPullRequest(pull, host);
	return (
		<span className={`${markerClass[marker.kind]} row-pull`}>
			<button
				type="button"
				className={inApp ? "row-pull-link in-app" : "row-pull-link"}
				aria-label={inApp ? pullRequestLabel(pull.number) : open}
				title={inApp ? undefined : `${open}.`}
				onClick={event => {
					// Opening it does not also select the worktree, as a click elsewhere on the line does.
					event.stopPropagation();
					onOpen(pull.url);
				}}
			>
				#{pull.number}
				{!inApp && <OutArrow />}
			</button>
			{word !== null && <span className="row-pull-state" title={marker.tooltip} aria-hidden="true">{word}</span>}
		</span>
	);
}

/**
 * What leads the second line after the progress mark (issue 477): the pull
 * request, else the issue, as a button that opens it in the browser, or the
 * kind of checkout. It keeps the class of the kind it replaces, so the line
 * lays out as before. Without a way to open links, the words show plain.
 */
function RowLeadPart({ lead, onOpen }: { lead: RowLead; onOpen: ((url: string) => void) | undefined }) {
	if (lead.kind === "plain" || onOpen === undefined) return <span className="row-sub">{lead.text}</span>;
	return (
		<button
			type="button"
			className={`row-sub ${lead.kind === "pull-request" ? "row-pull-link" : "row-issue-link"} row-lead-link`}
			aria-label={lead.open}
			title={`${lead.open}.`}
			onClick={event => {
				// Opening it does not also select the worktree, as a click elsewhere on the line does.
				event.stopPropagation();
				onOpen(lead.url);
			}}
		>
			{lead.text}
			<OutArrow />
		</button>
	);
}

/**
 * The lead of the row's second line and the markers after it. Only the
 * primary checkout's pull request is still a marker with a button of its
 * own (`pullMarker`); another's leads the line.
 */
function layOutLead(worktree: Worktree, markers: readonly RowMarker[], pull: PullRequest | null, progress: RowProgress | null, entry: PullRequestEntry | null, host: PullRequestHost | undefined) {
	const lead = describeRowLead(worktree, entry, host);
	const shown = markersBesideLead(markers, lead, pull && pullRequestStateWord(pull.state, progress));
	return { lead, shown, pullMarker: lead.kind === "pull-request" ? null : pull };
}

/**
 * One agent, or a session whose program reported a status: its state as a
 * shape and a color, with its initial. Its name and state in words are its
 * tooltip and part of the row's description. A sleeping chip's agent (issue
 * 554) shows dimmed, with a moon in place of the state and no state color.
 */
export function SessionMark({ mark }: { mark: RowSessionMark }) {
	if (mark.asleep) {
		return (
			<span className={`row-agent asleep${mark.brand ? " branded" : ""}`} title={mark.words} aria-hidden="true">
				<NotStartedGlyph />
				{mark.brand ? <AgentIcon brand={mark.brand} /> : <span className="row-agent-letters">{mark.initial}</span>}
			</span>
		);
	}
	return (
		// One thin rounded outline in the state's color holds the state's shape and the agent's mark or letters.
		<span className={`row-agent status-${mark.status.kind}${mark.brand ? " branded" : ""}${mark.seen ? " seen" : ""}`} title={mark.words} aria-hidden="true">
			<StatusGlyph status={mark.status} seen={mark.seen} />
			{mark.brand ? <AgentIcon brand={mark.brand} /> : <span className="row-agent-letters">{mark.initial}</span>}
		</span>
	);
}

/**
 * An agent's mark with what it is doing beside it (issue 559): its subagents
 * and a subagent that reviews, each a mark of its own after the agent's
 * outline. The phone's rows draw them too.
 */
export function AgentMarks({ mark }: { mark: RowSessionMark }) {
	return (
		<>
			<SessionMark mark={mark} />
			{mark.subagents !== null && <SubagentsMark subagents={mark.subagents} />}
			{mark.review !== null && <ReviewMark review={mark.review} />}
		</>
	);
}

/** The name of the bot that took the worktree, on its second line. Its sentence is in the row's description. */
function BotBadge({ bot }: { bot: string | null }) {
	if (bot === null) return null;
	return <span className="row-flag row-bot" title={describeBotBadge(bot) ?? undefined} aria-hidden="true">bot {bot}</span>;
}

interface WorktreeRowProps {
	worktree: Worktree;
	selected: boolean;
	onSelect: () => void;
	/** The name the row shows instead of the branch, such as an arena attempt's label. */
	label?: string | undefined;
	/** The pull request Timber found for the worktree's branch, or null for none or not known. */
	pullRequest?: PullRequestEntry | null;
	/** Where the repository's pull requests were read from, for the words of their markers. */
	pullRequestHost?: PullRequestHost | undefined;
	/** The repository's remote names, for naming the saved base (`Repository.remotes`). */
	remotes?: readonly string[] | undefined;
	/** Open a link in the browser. With it, the row's pull request number, or its issue's key, is a button that does so. */
	onOpenLink?: ((url: string) => void) | undefined;
	/** The store's last answer for the worktree's linked issue, if any. Its short form goes in the row's tooltip. */
	issue?: IssueEntry | undefined;
	/** Where a removal of the worktree stands, or null when none runs or failed. */
	removal?: RemovalStatus | null;
	/**
	 * The worktree's sessions, running or exited, and its sleeping agents'
	 * chips (issue 554), in the order of its chips (see `rowSessionsOf`).
	 * Each agent gets a mark with its state, a sleeping one "not started";
	 * other running sessions are a count. Nothing shows when there are none.
	 */
	sessions?: readonly RowSession[];
	/**
	 * An agent's mark on the row was clicked: show its session (a sleeping
	 * chip's too). A shortcut for the pointer, as the second line's click is;
	 * the keyboard reaches each session by its chip. Without it the marks only
	 * show.
	 */
	onShowSession?: ((id: string) => void) | undefined;
	/**
	 * The new review round's chip was clicked (issue 745): select the worktree
	 * and show its Review tab. A shortcut for the pointer, as an agent's mark
	 * is; the keyboard reaches the review through the row and the Review tab.
	 * Without it the chip only shows, and a click on it selects the row.
	 */
	onShowReview?: (() => void) | undefined;
	/** The Done, Error, and crash statuses the person has seen, which show quiet (see ../seen-status.ts). */
	seen?: SeenStatuses;
	/** The worktree's tag (issue 409), washed over the row in its color and said in its tooltip and description. Work unless given. */
	tag?: Tag;
	/**
	 * How many files the turn of an agent on the worktree changed (issue 559,
	 * see ../turn-edits.ts), or null when it shows none. The row shows an
	 * editing mark for more than none.
	 */
	edited?: number | null;
	/** The saved tags, for the Tag entry of the row's menu. No Tag entry when left out. */
	tags?: readonly Tag[];
	/** Whether the row can be moved among its repository's rows: it says so in its tooltip and `aria-keyshortcuts`. The keys and the drag are the list's. */
	movable?: boolean;
	/** The sentence of a port this worktree shares with another, or null. Only then does the row show a warning. */
	portClash?: string | null;
	/** The name of the bot that took an issue into this worktree on this machine, or null. The row shows it as a badge. */
	bot?: string | null;
	/**
	 * Controls for the worktree beside the row, such as "Open in editor". The
	 * row is itself a button, so they sit next to it, not inside it.
	 */
	actions?: ReactNode;
	/**
	 * An entry of the row's menu was chosen, for this row's worktree whatever
	 * is selected. The menu opens on a right-click anywhere on the row, or
	 * with Shift+F10 or the context menu key on the focused row. Without it
	 * the row has no menu. A disabled entry is never passed here.
	 */
	onMenuChoice?: (id: WorktreeMenuItemId) => void;
	/**
	 * A sync action's control was chosen, such as Pull, for this row's
	 * worktree. With it, a marker that has an action, such as the behind count,
	 * becomes a control beside the row in its place. Without it, the marker
	 * stays a marker.
	 */
	onSyncAction?: (action: SyncActionKind) => void;
	/** Whether Pull asks first here, and whether a pull without a dialog runs now. Asking, and none, by default. */
	syncOptions?: SyncOptions;
	/**
	 * The Pull that takes Rebase's place in the row's menu, from
	 * `pullInsteadOfRebase`, or null where the menu offers Rebase (issue 758).
	 * Null by default.
	 */
	pullInstead?: SyncMenuEntry | null;
	/** Merge in's entry in the row's menu (issue 1629, `mergeEntry` in ../merge-format.ts). */
	merge?: MergeEntry;
	/**
	 * Snoozing (issue 533): whether the worktree is snoozed, so the row says
	 * only that and a new review round, and why the menu's Snooze is off, or null when it is on.
	 * No Snooze entry when left out.
	 */
	snooze?: SnoozeEntry;
	/** Whether the row is pinned (issue 848), for Pin or Unpin in its menu and its mark; left out where a row cannot be pinned. */
	pinned?: boolean | undefined;
	/** The row's menu opens, so what it offers can be checked again, such as whether Snooze can run. */
	onMenuOpen?: () => void;
	/** Whether the row is picked (issue 849): it is marked, and says so in its description. */
	picked?: boolean;
	/**
	 * Ctrl-click (Cmd-click on macOS), or Ctrl+Enter, toggles the row among
	 * the picked ones; Shift-click, or Shift+Enter, picks a range. Without it
	 * a modified click selects, as a plain one does.
	 */
	onPick?: (mode: PickMode) => void;
	/** The Delete key on the focused row: Done for it, or for every picked row when it is one of them. */
	onDeleteKey?: () => void;
	/**
	 * The menu of the picked rows (issue 849), shown in place of the row's
	 * own while it is one of several picked: its name, its entries, and what
	 * choosing one does.
	 */
	pickedMenu?: { label: string; items: readonly WorktreeMenuItem[]; onChoose: (id: WorktreeMenuItemId) => void } | undefined;
}

/** The marker each sync action's control takes the place of: Pull the behind count, Push the ahead count. Align and Force push stand beside both counts. */
export const syncMarker = { pull: "behind", push: "ahead", align: null, "force-push": null } as const satisfies Record<SyncActionKind, RowMarkerKind | null>;

/** The look of each sync action's control: its marker's, or, for Align and Force push, that of the rewritten state they answer. */
const syncClass: Record<SyncActionKind, string> = { pull: markerClass.behind, push: markerClass.ahead, align: "sync align", "force-push": "sync force-push" };

/** The arrow each sync action's control draws, as its marker does. Align and Force push are words. */
const syncArrow: Record<SyncActionKind, "up" | "down" | null> = { pull: "down", push: "up", align: null, "force-push": null };

/**
 * A sync action's control: the arrow and count of the marker it replaces, as a
 * button of its own. While a pull or push runs without a dialog, the working
 * mark takes the arrow's place (issues 1390 and 1457).
 */
export function SyncActionButton({ control, onChoose, onFocus, onBlur }: { control: SyncControl; onChoose: () => void; onFocus: () => void; onBlur: (event: FocusEvent) => void }) {
	// The phone's Push is busy while it is not connected, which runs nothing, so only `running` turns the mark.
	const { running } = control;
	const arrow = syncArrow[control.action];
	return (
		<button
			type="button"
			className={`${syncClass[control.action]} row-sync-button`}
			aria-haspopup={control.opensDialog ? "dialog" : undefined}
			// Marked, not disabled, while it runs, so the keyboard stays on it.
			aria-disabled={control.busy ? true : undefined}
			aria-busy={running ? true : undefined}
			aria-label={control.label}
			title={control.title}
			onClick={() => {
				if (!control.busy) onChoose();
			}}
			onFocus={onFocus}
			onBlur={onBlur}
		>
			{running ? <StatusGlyph status={{ kind: "working", progress: null }} /> : arrow !== null && <Arrow direction={arrow} />}
			{control.text}
		</button>
	);
}

/** The props a row reads, with the defaults of those left out. */
export type ResolvedRowProps = WorktreeRowProps & Required<Pick<WorktreeRowProps, "pullRequest" | "removal" | "sessions" | "seen" | "tag" | "portClash" | "bot" | "movable" | "syncOptions" | "edited">>;

export function withRowDefaults(props: WorktreeRowProps): ResolvedRowProps {
	return {
		...props,
		pullRequest: props.pullRequest ?? null,
		removal: props.removal ?? null,
		sessions: props.sessions ?? [],
		seen: props.seen ?? {},
		tag: props.tag ?? DEFAULT_TAGS[0]!,
		portClash: props.portClash ?? null,
		bot: props.bot ?? null,
		movable: props.movable ?? false,
		syncOptions: props.syncOptions ?? ASKING_SYNC,
		edited: props.edited ?? null,
	};
}

/** Whether Timber is removing the worktree, or waits to. No sync action starts on one. */
export function rowRemoving(removal: RemovalStatus | null): boolean {
	return removal?.kind === "running" || removal?.kind === "waiting";
}

/** The classes of the row's item, which holds the row, its second line, and the controls beside it. */
export function rowItemClass(selected: boolean, withSync: boolean, removal: RemovalStatus | null, progress: RowProgress | null, withActions: boolean, picked = false): string {
	return ["row-item", selected ? "selected" : "", picked ? "picked" : "", withSync ? "with-sync" : "", removal?.kind === "failed" ? "removal-failed" : "", progress?.kind === "merged" ? "merged" : "", withActions ? "with-actions" : ""].filter(Boolean).join(" ");
}

/** The keys the row's button answers to, or undefined for none. */
export function rowKeyShortcuts(movable: boolean, withMenu: boolean, picks = false, mac = false): string | undefined {
	return [movable ? MOVE_WORKTREE_SHORTCUTS : "", withMenu ? WORKTREE_MENU_SHORTCUTS : "", picks ? PICK_SHORTCUTS(mac) : ""].filter(Boolean).join(" ") || undefined;
}

/** Whether the second line has flags: markers, a port clash, or a bot. */
export function rowShowsFlags(flags: number, portClash: string | null, bot: string | null): boolean {
	return flags > 0 || portClash !== null || bot !== null;
}

/** What a row says and shows, worked out from its props: a snoozed row says only that it is snoozed, and a new review round. */
export function describeWorktreeRow(p: ResolvedRowProps): RowLook {
	const look = p.snooze?.snoozed === true ? describeSnoozedRow(p) : describeAwakeRow(p);
	// Pinned is said before the rest (issue 848), as its mark shows before the name.
	const pinned = p.pinned === true ? { ...look, description: `${PINNED_DESCRIPTION} ${look.description}`.trim() } : look;
	// Picked is said first, so it is never told by the row's look alone (issue 849).
	return p.picked === true ? { ...pinned, description: `${PICKED_DESCRIPTION} ${pinned.description}` } : pinned;
}

export type RowLook = ReturnType<typeof describeAwakeRow>;

function describeAwakeRow(p: ResolvedRowProps) {
	const { worktree, pullRequest, pullRequestHost, remotes, removal, sessions, seen, tag, portClash, bot, onSyncAction, syncOptions } = p;
	const markers = describeRowMarkers(worktree, pullRequest, removal, pullRequestHost, remotes);
	const linked = describeIssue(worktree.issue, p.issue);
	const running = describeRowSessions(sessions, seen);
	const editing = describeEditing(p.edited);
	const removing = rowRemoving(removal);
	const syncControls = onSyncAction && !removing ? describeRowSyncControls(worktree, syncOptions) : [];
	const progress = describeRowProgress(markers, pullRequest);
	const pull = pullRequest?.outcome === "found" ? pullRequest.pullRequest : null;
	return {
		running,
		editing,
		removing,
		syncControls,
		progress,
		// The tag is said in words too, so it is never told by color alone.
		// After the row's state, which matters more.
		description: [describeRow(markers), portClash, describeBotBadge(bot), running.sentence, editing && `${editing.sentence}.`, `${describeTag(tag)}.`].filter(Boolean).join(" "),
		// A marker whose control is beside the row is not drawn twice. Its sentence stays in the row's description.
		replaced: new Set<RowMarkerKind>(syncControls.filter(isCounted).flatMap(control => syncMarker[control.action] ?? [])),
		...layOutLead(worktree, markers, pull, progress, pullRequest, pullRequestHost),
		...rowNaming(p, linked && issueTitlePart(linked)),
		itemClass: withMarkRoom(p, syncControls, wordRoom(syncControls) + rowItemClass(p.selected, syncControls.some(isCounted), removal, progress, p.actions !== undefined, p.picked === true)),
	};
}

/** Whether a control holds a count or a word, and so needs the room of one, and takes its marker's place. A running pull's or push's mark alone does not. */
function isCounted(control: SyncControl): boolean {
	return control.text !== "";
}

/** Align's and Force push's words are wider than a count, so their row keeps more room. A row never draws both. */
function wordRoom(controls: readonly SyncControl[]): string {
	const word = controls.find(control => control.action === "align" || control.action === "force-push");
	return word === undefined ? "" : `with-${word.action} `;
}

/**
 * The item's classes, with `with-mark-room` where the first line keeps room
 * for the mark of a running pull or push: one that can show its mark can be
 * chosen for the row, or runs, and no count of its own holds the place. The
 * room is kept before it starts, so nothing moves when the mark comes or goes.
 */
function withMarkRoom(p: ResolvedRowProps, controls: readonly SyncControl[], itemClass: string): string {
	if (!p.onSyncAction || rowRemoving(p.removal)) return itemClass;
	const counted = new Set(controls.filter(isCounted).map(control => control.action));
	const entries = syncMenuEntries(p.worktree, p.syncOptions);
	// A Push that asks first never shows the mark, so it needs no room.
	const marked = [...controls.filter(control => control.running), ...entries.filter(entry => entry.action === "pull" || (entry.action === "push" && !entry.opensDialog)), ...(p.pullInstead ? [p.pullInstead] : [])];
	return marked.some(({ action }) => !counted.has(action)) ? `${itemClass} with-mark-room` : itemClass;
}

/** The row's tooltip, name, kind, and keys, awake or snoozed. `issue` is the linked issue's part of the tooltip, or null. */
function rowNaming(p: ResolvedRowProps, issue: string | null) {
	const { worktree, movable, tag } = p;
	return {
		titleText: `${describeRowTitle(worktree, issue, p.remotes)}. ${describeTag(tag)}${movable ? `. ${MOVE_WORKTREE_HINT}` : ""}`,
		name: p.label ?? worktreeLabel(worktree),
		kind: describeWorktreeKind(worktree),
		keyShortcuts: rowKeyShortcuts(movable, p.onMenuChoice !== undefined, p.onPick !== undefined, isMac()),
	};
}

/** A snoozed row (issue 533): its name, that it is snoozed, and a review round not seen yet (issue 1488), and nothing else until it wakes. */
function describeSnoozedRow(p: ResolvedRowProps): RowLook {
	const { worktree } = p;
	const review = describeRowMarkers(worktree).filter(marker => marker.place === "review");
	const removing = rowRemoving(p.removal);
	// The row says nothing of its counts, but a pull or push chosen from a menu or the palette still shows that it runs.
	const syncControls = p.onSyncAction && !removing ? runningMarks(worktree, p.syncOptions) : [];
	return {
		running: describeRowSessions([], p.seen),
		editing: null,
		removing,
		syncControls,
		progress: null,
		description: [SNOOZED_DESCRIPTION, describeRow(review)].filter(Boolean).join(" "),
		replaced: new Set<RowMarkerKind>(),
		shown: review,
		pullMarker: null,
		lead: describeRowLead(worktree, null, undefined),
		...rowNaming(p, null),
		itemClass: withMarkRoom(p, syncControls, `${rowItemClass(p.selected, false, p.removal, null, p.actions !== undefined, p.picked === true)} snoozed`),
	};
}

/** A pinned row's mark (issue 848), before its name. Its words are in the row's description. */
function Pin() {
	return (
		<svg className="row-pin" aria-hidden="true" width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
			<path d="M4.5 1.5h3M5 1.5v3.5L3 7h6L7 5V1.5M6 7v3.5" />
		</svg>
	);
}

/** The moon a snoozed row shows before the word. */
function Moon() {
	return (
		<svg aria-hidden="true" width="11" height="11" viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round">
			<path d="M10 7.5A4.5 4.5 0 0 1 4.5 2a4.5 4.5 0 1 0 5.5 5.5z" />
		</svg>
	);
}

/** What the row's pieces read and change. */
interface RowParts {
	p: ResolvedRowProps;
	look: ReturnType<typeof describeWorktreeRow>;
	descriptionId: string;
	button: RefObject<HTMLButtonElement | null>;
	menuAt: { left: number; top: number } | null;
	setMenuAt: (at: { left: number; top: number } | null) => void;
	openedByKey: RefObject<boolean>;
	onSyncControl: RefObject<boolean>;
	/** No tooltip while the row's menu is open: it would cover the menu. */
	title: string | undefined;
}

function closeMenu({ button, setMenuAt, openedByKey }: RowParts, backToRow: boolean) {
	openedByKey.current = false;
	setMenuAt(null);
	if (backToRow) button.current?.focus();
}

/** Open the row's menu at a point, telling the row first, so what the menu offers can be checked again. */
function openMenu({ p, setMenuAt }: RowParts, at: { left: number; top: number }) {
	p.onMenuOpen?.();
	setMenuAt(at);
}

function onContextMenu(parts: RowParts, event: MouseEvent<HTMLElement>) {
	const { p, menuAt, openedByKey } = parts;
	if (!p.onMenuChoice) return;
	event.preventDefault();
	if (openedByKey.current && menuAt !== null) return;
	openMenu(parts, { left: event.clientX, top: event.clientY });
}

/**
 * A click on the row or its second line: a modified one picks (issue 849),
 * and keeps the keyboard on the row, so Escape and Delete reach it; a plain
 * one selects the worktree and shows its Workspace tab. A plain click on the
 * second line puts the keyboard on the row too, as one on the row does, so
 * that it is not left free for a session started later (issue 1145).
 */
function onRowClick({ p, button }: RowParts, event: MouseEvent<HTMLElement>) {
	const mode = p.onPick ? pickModeOf(event, isMac()) : null;
	if (mode === null || !p.onPick) {
		button.current?.focus();
		p.onSelect();
		return;
	}
	event.preventDefault();
	p.onPick(mode);
	button.current?.focus();
}

/** Whether a key is Delete alone, which asks to remove the row, or every picked row when it is one. */
/** Ctrl+Enter (Cmd+Enter on macOS) and Shift+Enter pick, as the clicks do, and Delete asks to remove (`rowPickKey`). True when the key was taken. */
function pickKey({ p }: RowParts, event: KeyboardEvent<HTMLButtonElement>): boolean {
	const { onPick, onDeleteKey = () => {} } = p;
	const act = onPick ? rowKeyHandler(event, isMac(), { pick: onPick, remove: onDeleteKey }) : null;
	if (act === null) return false;
	event.preventDefault();
	act();
	return true;
}

function onRowKeyDown(parts: RowParts, event: KeyboardEvent<HTMLButtonElement>) {
	if (pickKey(parts, event)) return;
	if (!parts.p.onMenuChoice || !opensWorktreeMenu(event)) return;
	event.preventDefault();
	const box = event.currentTarget.getBoundingClientRect();
	parts.openedByKey.current = true;
	openMenu(parts, { left: box.left, top: box.bottom });
}

/**
 * Whether the keyboard was on a sync control. A control goes once its branch caught up, or a running
 * pull's or push's mark once it ends, and the keyboard then goes to the row instead of nowhere, also while
 * another control stays.
 */
function useSyncControlFocus(controls: readonly SyncControl[], button: RefObject<HTMLButtonElement | null>) {
	const onSyncControl = useRef(false);
	const shown = controls.map(control => control.action).join();
	useEffect(() => {
		if (!onSyncControl.current || (document.activeElement !== null && document.activeElement !== document.body)) return;
		onSyncControl.current = false;
		button.current?.focus();
	}, [shown]);
	return onSyncControl;
}

/** The markers of a row's look that show at `place`, less those a sync control took the place of (`replaced`, the look's own unless given). The phone's rows ask it too. */
export function markersAt(look: Pick<RowLook, "shown" | "replaced">, place: RowMarker["place"], replaced: ReadonlySet<RowMarkerKind> = look.replaced): RowMarker[] {
	return look.shown.filter(marker => marker.place === place && !replaced.has(marker.kind));
}

/** The markers of a look at `place`, drawn: the primary checkout's pull request with its button when `onOpen` can open it. The phone's rows draw theirs with it too. */
export function drawMarkers(look: RowLook, place: RowMarker["place"], host: PullRequestHost | undefined, onOpen: ((url: string) => void) | undefined, replaced: ReadonlySet<RowMarkerKind> = look.replaced, inApp = false) {
	const { pullMarker, progress } = look;
	return markersAt(look, place, replaced).map(marker =>
		marker.kind === "pull-request" && pullMarker !== null
			? <PullRequestMarker key={marker.kind} marker={marker} pull={pullMarker} host={host} progress={progress} onOpen={onOpen} inApp={inApp} />
			: <Marker key={marker.kind} marker={marker} />);
}

/** The markers that show at `place`, drawn. */
function at({ p, look }: RowParts, place: RowMarker["place"]) {
	return drawMarkers(look, place, p.pullRequestHost, p.onOpenLink);
}

function rowButton(parts: RowParts) {
	const { p, look, descriptionId, button, title } = parts;
	const { name, kind, description } = look;
	return (
		<button
			type="button"
			className={p.selected ? "row selected" : "row"}
			aria-current={p.selected}
			// The kind of checkout is said with the name, as it was when both lines were inside the button, even when
			// the second line shows the pull request or issue in its place: each is said by its own button's label, and the
			// pull request's sentences are in the description too.
			aria-label={`${name} ${kind}`}
			aria-describedby={description !== "" ? descriptionId : undefined}
			aria-keyshortcuts={look.keyShortcuts}
			title={title}
			ref={button}
			onClick={event => onRowClick(parts, event)}
			onKeyDown={event => onRowKeyDown(parts, event)}
		>
			<span className="row-line">
				{p.pinned === true && <Pin />}
				<span className="row-name">{name}</span>
				{at(parts, "branch")}
			</span>
			{description !== "" && <span id={descriptionId} className="row-description" hidden>{description}</span>}
		</button>
	);
}

function rowFlags({ p }: RowParts, flags: ReactNode[]) {
	if (!rowShowsFlags(flags.length, p.portClash, p.bot)) return false;
	return (
		<span className="row-flags">
			{flags}
			{p.portClash !== null && <span className="row-flag failing" title={p.portClash} aria-hidden="true">port clash</span>}
			<BotBadge bot={p.bot} />
		</span>
	);
}

/**
 * The new review round's chip (issue 745), a click on which shows the
 * worktree's Review tab when `onShow` is given, rather than selecting the
 * row. The chip itself is drawn as without it: no focus, no role.
 */
export function pickableReview(chips: ReactNode[], onShow: (() => void) | undefined): ReactNode[] {
	if (!onShow) return chips;
	return chips.map((chip, index) => (
		<span
			key={index}
			className="row-review-pick"
			onClick={event => {
				event.stopPropagation();
				onShow();
			}}
		>
			{chip}
		</span>
	));
}

/** The other sessions, as a count. */
function otherSessions(running: RowParts["look"]["running"]) {
	return running.others > 0 && (
		<span className="row-shells" title={running.othersWords}>
			<span className="row-sessions-dot" />
			{running.others}
		</span>
	);
}

/** An agent's marks, a click on which shows its session when `onShow` is given, rather than selecting the row. */
function pickableMarks(mark: RowSessionMark, onShow: ((id: string) => void) | undefined) {
	if (!onShow) return <AgentMarks key={mark.id} mark={mark} />;
	return (
		<span
			key={mark.id}
			className="row-agent-pick"
			onClick={event => {
				event.stopPropagation();
				onShow(mark.id);
			}}
		>
			<AgentMarks mark={mark} />
		</span>
	);
}

function rowSessions(running: RowParts["look"]["running"], onShow: ((id: string) => void) | undefined) {
	if (running.marks.length === 0 && running.others === 0) return false;
	return (
		// Each agent's state as a shape and a color with its subagents and review beside it, past a few the rest as "+4", then the other sessions as a count.
		// Every sentence, the counted agents' too, is in the row's description.
		<span className="row-sessions" aria-hidden="true">
			{running.shown.map(mark => pickableMarks(mark, onShow))}
			{running.hidden.count > 0 && <span className="row-agents-more" title={running.hidden.words}>+{running.hidden.count}</span>}
			{otherSessions(running)}
		</span>
	);
}

function rowMeta(parts: RowParts) {
	const { p, look, title } = parts;
	if (p.snooze?.snoozed === true) {
		return (
			<div className="row-line row-meta" title={title} onClick={event => onRowClick(parts, event)}>
				<span className="row-sub row-snoozed"><Moon />{SNOOZED_WORD}</span>
				{pickableReview(at(parts, "review"), p.onShowReview)}
			</div>
		);
	}
	const flags = [...at(parts, "state"), ...at(parts, "pull-request")];
	return (
		// The second line sits beside the row's button, not in it, so the pull request's number can be a button of its own.
		// A click elsewhere on it selects the worktree, as the row does: a shortcut for the pointer. The keyboard selects
		// with the row's button, which describes everything on this line; a role here would wrap the number's button.
		<div className="row-line row-meta" title={title} onClick={event => onRowClick(parts, event)}>
			{look.progress !== null && <ProgressMark progress={look.progress} />}
			<RowLeadPart lead={look.lead} onOpen={p.onOpenLink} />
			{pickableReview(at(parts, "review"), p.onShowReview)}
			{rowFlags(parts, flags)}
			{rowSessions(look.running, p.onShowSession)}
			{look.editing !== null && <EditingMark editing={look.editing} />}
			{at(parts, "changes")}
		</div>
	);
}

function syncButtons({ p, look, onSyncControl }: RowParts) {
	const { onSyncAction } = p;
	if (look.syncControls.length === 0 || !onSyncAction) return false;
	return (
		// Where the marker was, beside the row's button: the row is a button, so a control cannot be inside it.
		<span className="row-sync">
			{look.syncControls.map(control => (
				<SyncActionButton
					key={control.action}
					control={control}
					onChoose={() => onSyncAction(control.action)}
					onFocus={() => {
						onSyncControl.current = true;
					}}
					onBlur={event => {
						// A control taken out of the page may lose focus to nothing: that is not the person moving on.
						if (event.relatedTarget !== null || event.currentTarget.isConnected) onSyncControl.current = false;
					}}
				/>
			))}
		</span>
	);
}

function rowMenu(parts: RowParts) {
	const { p, look, menuAt } = parts;
	const { onMenuChoice, worktree, tags, tag, pickedMenu } = p;
	if (menuAt === null || !onMenuChoice) return false;
	if (pickedMenu) return <WorktreeMenu label={pickedMenu.label} items={pickedMenu.items} at={menuAt} onClose={backToRow => closeMenu(parts, backToRow)} onChoose={pickedMenu.onChoose} />;
	return (
		<WorktreeMenu
			label={describeWorktreeMenu(worktree)}
			items={worktreeMenuItems(worktree, look.removing, p.syncOptions, tags && { tags, current: tag.id }, p.snooze, p.pullInstead ?? null, p.pinned, p.merge)}
			at={menuAt}
			onClose={backToRow => closeMenu(parts, backToRow)}
			onChoose={onMenuChoice}
		/>
	);
}

/** One worktree in the sidebar. What it is marked with comes from `describeRowMarkers`; this only draws it. */
export function WorktreeRow(props: WorktreeRowProps) {
	const p = withRowDefaults(props);
	const descriptionId = useId();
	const button = useRef<HTMLButtonElement>(null);
	// Where the open menu was asked to be, or null while it is closed.
	const [menuAt, setMenuAt] = useState<{ left: number; top: number } | null>(null);
	// A browser may follow Shift+F10 with a contextmenu event; the menu the key opened stays where it is.
	// Chrome sends that event to the focused menu item, which stops it, so this guard is for WebKitGTK,
	// the desktop window's engine. There the menu Shift+F10 opened was seen to stay under the row.
	const openedByKey = useRef(false);
	const look = describeWorktreeRow(p);
	const tagStyle = useTagStyle(p.tag.color);
	const onSyncControl = useSyncControlFocus(look.syncControls, button);
	const title = menuAt !== null ? undefined : look.titleText;
	const parts: RowParts = { p, look, descriptionId, button, menuAt, setMenuAt, openedByKey, onSyncControl, title };
	return (
		// A right-click anywhere on the row, its actions included, opens its menu.
		// A removal that failed keeps its Details in view (see WorktreeRow.css).
		<div
			className={look.itemClass}
			data-worktree-path={p.worktree.path}
			data-tag={p.tag.id}
			style={tagStyle}
			onContextMenu={event => onContextMenu(parts, event)}
			// Shift-click picks a range, and must not also select the text between the rows.
			onMouseDown={event => {
				if (event.shiftKey && p.onPick) event.preventDefault();
			}}
		>
			{rowButton(parts)}
			{rowMeta(parts)}
			{syncButtons(parts)}
			{p.actions !== undefined && <span className="row-actions">{p.actions}</span>}
			{rowMenu(parts)}
		</div>
	);
}
