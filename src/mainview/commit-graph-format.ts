/**
 * What the Changes view's commit graph says and how its lanes are colored
 * (issue 836): the badges of a row, its time, its label for a screen
 * reader, and its tooltip. Pure, so it is tested without a window.
 */

import { type CommitFile, type CommitSummary, HISTORY_LIMIT, type HistoryScope } from "../shared/commit-history";
import { type FileDiff, shortCommit } from "../shared/file-changes";
import type { SyncState, Worktree } from "../shared/model";
import type { PullRequestList, PullRequestState } from "../shared/pull-requests";
import { type Tag, tagColorVariable, tagOf, worktreeTagId } from "../shared/worktree-tags";
import type { SidebarTags } from "../shared/worktree-tags";
import type { LaneColor, RefColor } from "./commit-graph-lanes";
import type { ShownCommit, ShownCommitFile } from "./store/state";
import { worktreeLabel } from "./format";

export const GRAPH_TITLE = "Graph";

export const SCOPE_LABELS: Record<Exclude<HistoryScope, "ref" | "remote">, string> = { branch: "This branch", all: "All" };

/** The tooltip of each choice of the switch: what it shows. */
export const SCOPE_NOTES: Record<Exclude<HistoryScope, "ref" | "remote">, string> = {
	branch: "Every commit the current branch contains.",
	all: "Also the commits of every other local branch, remote branch, tag, and worktree.",
};

/** The setting of the commit card (issue 1214), in Settings, Layout, "Changes". */
export const COMMIT_DETAILS_LABEL = "Show commit details on hover";

/** Said where the graph stops reading, at `HISTORY_LIMIT` commits. */
export const HISTORY_LIMIT_NOTE = `The graph shows the newest ${HISTORY_LIMIT} commits. Older history is in a terminal: git log.`;

/** One badge of a row. */
export type CommitBadge =
	| { kind: "branch"; name: string; current: boolean }
	| { kind: "head" }
	| { kind: "remote"; name: string }
	| { kind: "tag"; name: string }
	| { kind: "pull-request"; number: number; state: PullRequestState; title: string }
	/** Another worktree's HEAD is on this commit. `color` is its tag's color, as the sidebar draws it. */
	| { kind: "worktree"; id: string; name: string; color: string };

/** What a row knows of the repository around it. */
export interface GraphContext {
	/** The worktree the Changes view shows. */
	worktree: Worktree;
	/** Every worktree of its repository. */
	worktrees: readonly Worktree[];
	pullRequests: PullRequestList | undefined;
	tags: readonly Tag[];
	sidebarTags: SidebarTags;
	repository: string;
}

/** The color of another worktree's tag, as the sidebar draws its stripe. */
export function worktreeColor(context: Pick<GraphContext, "tags" | "sidebarTags" | "repository">, worktree: Worktree): string {
	return tagColorVariable(tagOf(context.tags, worktreeTagId(context.sidebarTags, context.repository, worktree.path)).color);
}

/** The branch each other worktree has checked out, to its worktree. */
function otherBranches(context: Pick<GraphContext, "worktree" | "worktrees">): Map<string, Worktree> {
	return new Map(context.worktrees.filter(other => other.id !== context.worktree.id && other.branch !== null).map(other => [other.branch!, other]));
}

/** The upstream of the worktree's branch, such as `origin/feat/x`, or null. */
export function upstreamOf(worktree: Pick<Worktree, "sync">): string | null {
	return worktree.sync?.kind === "tracking" || worktree.sync?.kind === "gone" ? worktree.sync.upstream : null;
}

/**
 * What a commit's refs do to its lane's color (see `RefColor`). HEAD makes
 * it the worktree's own; a branch another worktree has checked out makes it
 * that worktree's; a branch that starts on the upstream alone is incoming;
 * and meeting any other branch or remote branch, the lane turns plain, as a
 * line of the worktree's commits does where it meets its base. A tag, and
 * the upstream met on the way (commits already pushed), change nothing.
 */
export function refColorFor(context: Pick<GraphContext, "worktree" | "worktrees">): RefColor {
	const others = otherBranches(context);
	const upstream = upstreamOf(context.worktree);
	return (commit, started) => {
		if (commit.refs.some(ref => ref.kind === "head" || (ref.kind === "branch" && ref.current))) return "head";
		const other = commit.refs.find(ref => ref.kind === "branch" && others.has(ref.name));
		if (other?.kind === "branch") return `worktree:${others.get(other.name)!.id}`;
		const remotes = commit.refs.filter(ref => ref.kind === "remote");
		const onUpstream = remotes.some(ref => ref.name === upstream);
		if (started && onUpstream && !commit.refs.some(ref => ref.kind === "branch")) return "incoming";
		if (commit.refs.some(ref => ref.kind === "branch") || remotes.some(ref => ref.name !== upstream)) return "other";
		return null;
	};
}

/** The color a lane is drawn in: a theme color, or a worktree's tag color. */
export function laneColorValue(color: LaneColor, context: Pick<GraphContext, "worktrees" | "tags" | "sidebarTags" | "repository">): string {
	if (color === "head") return "var(--ahead)";
	if (color === "incoming") return "var(--behind)";
	if (color === "other") return "var(--text-3)";
	const id = color.slice("worktree:".length);
	const worktree = context.worktrees.find(candidate => candidate.id === id);
	return worktree ? worktreeColor(context, worktree) : "var(--text-3)";
}

/** The pull request of a branch, as a badge, or nothing when it has none. */
function pullRequestBadge(pullRequests: PullRequestList | undefined, branch: string): CommitBadge[] {
	if (!pullRequests?.ok) return [];
	const entry = pullRequests.worktrees.find(candidate => candidate.branch === branch && candidate.outcome === "found");
	return entry?.outcome === "found" ? [{ kind: "pull-request", number: entry.pullRequest.number, state: entry.pullRequest.state, title: entry.pullRequest.title }] : [];
}

/** The branches on a commit, the checked-out one first, each followed by its pull request. */
function branchBadges(commit: CommitSummary, pullRequests: PullRequestList | undefined): CommitBadge[] {
	const branches = commit.refs.flatMap(ref => (ref.kind === "branch" ? [ref] : [])).sort((one, other) => Number(other.current) - Number(one.current));
	return branches.flatMap(branch => [{ kind: "branch" as const, name: branch.name, current: branch.current }, ...pullRequestBadge(pullRequests, branch.name)]);
}

/** A row's badges: HEAD or its branch first, other branches, the pull request of each, remote branches, tags, then the worktrees on it. */
export function commitBadges(commit: CommitSummary, context: GraphContext): CommitBadge[] {
	const head: CommitBadge[] = commit.refs.some(ref => ref.kind === "head") ? [{ kind: "head" }] : [];
	const remotes = commit.refs.flatMap((ref): CommitBadge[] => (ref.kind === "remote" ? [{ kind: "remote", name: ref.name }] : []));
	const tags = commit.refs.flatMap((ref): CommitBadge[] => (ref.kind === "tag" ? [{ kind: "tag", name: ref.name }] : []));
	const worktrees = context.worktrees
		.filter(other => other.id !== context.worktree.id && other.head === commit.hash)
		.map((other): CommitBadge => ({ kind: "worktree", id: other.id, name: worktreeLabel(other), color: worktreeColor(context, other) }));
	return [...head, ...branchBadges(commit, context.pullRequests), ...remotes, ...tags, ...worktrees];
}

/** A badge's words for the eye: short, as the row has little room. */
export function badgeText(badge: CommitBadge): string {
	switch (badge.kind) {
		case "head": return "HEAD";
		case "branch": case "remote": case "tag": return badge.name;
		case "pull-request": return `#${badge.number}`;
		case "worktree": return badge.name;
	}
}

const STATE_WORDS: Record<PullRequestState, string> = { open: "open", draft: "draft", merged: "merged", closed: "closed" };

/** A badge in words, for a screen reader and the tooltip. */
export function describeBadge(badge: CommitBadge): string {
	switch (badge.kind) {
		case "head": return "HEAD, detached";
		case "branch": return badge.current ? `branch ${badge.name}, checked out here` : `branch ${badge.name}`;
		case "remote": return `remote branch ${badge.name}`;
		case "tag": return `tag ${badge.name}`;
		case "pull-request": return `pull request ${badge.number}, ${STATE_WORDS[badge.state]}: ${badge.title}`;
		case "worktree": return `worktree ${badge.name} is here`;
	}
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** How long ago, in a few letters for the end of a row: now, 12m, 3h, 2d, 5w, 3mo, 2y. */
export function shortAgo(at: number, now: number): string {
	const elapsed = Math.max(0, now - at);
	if (elapsed < MINUTE) return "now";
	if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)}m`;
	if (elapsed < DAY) return `${Math.floor(elapsed / HOUR)}h`;
	if (elapsed < 14 * DAY) return `${Math.floor(elapsed / DAY)}d`;
	if (elapsed < 60 * DAY) return `${Math.floor(elapsed / (7 * DAY))}w`;
	if (elapsed < 365 * DAY) return `${Math.floor(elapsed / (30 * DAY))}mo`;
	return `${Math.floor(elapsed / (365 * DAY))}y`;
}

/** A date and time as the tooltip and the opened commit say it, in the person's own format. */
export const commitDate = (at: number): string => new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

/** The author's first name, as the end of a row says it; the tooltip says it whole. */
export function shortAuthor(author: string): string {
	return author.split(/\s+/)[0] || author;
}

/** What a screen reader hears of a row: the subject, who and when, and its badges. */
export function describeCommitRow(commit: CommitSummary, badges: readonly CommitBadge[], now: number): string {
	const parts = [commit.subject || "No subject", `${commit.author}, ${shortAgo(commit.at, now) === "now" ? "just now" : `${shortAgo(commit.at, now)} ago`}`, ...badges.map(describeBadge)];
	if (commit.parents.length > 1) parts.push("merge");
	return parts.join(", ");
}

/** A row's tooltip: the full hash, author, date, subject, and what is on it. */
export function commitTooltip(commit: CommitSummary, badges: readonly CommitBadge[]): string {
	const lines = [`${commit.hash} · ${commit.author} · ${commitDate(commit.at)}`, commit.subject];
	if (badges.length > 0) lines.push(badges.map(describeBadge).join("; "));
	return lines.join("\n");
}

/** The heading of an opened commit: its short hash, author, and date. */
export function describeOpenedCommit(commit: Pick<CommitSummary, "hash" | "author" | "at">): string {
	return `${shortCommit(commit.hash)} · ${commit.author} · ${commitDate(commit.at)}`;
}

/** The body of a commit's message: what follows its subject, or nothing. */
export function messageBody(message: string): string {
	const lines = message.split("\n");
	return lines.slice(1).join("\n").trim();
}

/** A commit's diff tab's tooltip: the file, and the commit it is from. */
export function commitDiffTabTitle(tab: { file: Pick<CommitFile, "path" | "previousPath">; commit: ShownCommit }): string {
	const file = tab.file.previousPath === null ? tab.file.path : `${tab.file.previousPath} → ${tab.file.path}`;
	const where = tab.commit.stash ? "stash" : `commit ${shortCommit(tab.commit.hash)}`;
	return `${file}, in ${where} ${tab.commit.subject}`;
}

/** The command that shows a diff too large for the tab. `git show` of a stash would mix its parents, so it has its own. */
function showCommand(tab: { file: Pick<ShownCommitFile, "from">; commit: ShownCommit }): string {
	if (!tab.commit.stash) return "git show";
	return tab.file.from === undefined ? `git stash show -p ${shortCommit(tab.commit.hash)}` : `git show ${shortCommit(tab.file.from)}`;
}

/** Why a commit's file has no lines to show, or null when it has. */
export function describeCommitDiffNotice(diff: FileDiff, tab: { file: Pick<ShownCommitFile, "kind" | "from">; commit: ShownCommit }): { title: string; text: string } | null {
	const noun = tab.commit.stash ? "stash" : "commit";
	switch (diff.kind) {
		case "text":
			if (diff.sections.some(section => section.hunks.length > 0)) return null;
			if (tab.file.kind === "added") return { title: "Empty file", text: "The new file has no content." };
			return { title: "No lines changed", text: `Only the file's mode or name changed in this ${noun}.` };
		case "binary": return { title: "Binary file", text: "Git found the file binary, so there are no lines to show." };
		case "too-large": return { title: "Too large to show", text: diff.lines === null ? `The diff is too large to show here. Read it in a terminal: ${showCommand(tab)}.` : `The diff has ${diff.lines} lines, too many to show here. Read it in a terminal: ${showCommand(tab)}.` };
		case "unchanged": return { title: `Not in this ${noun}`, text: `The ${noun} does not change this file.` };
	}
}

/** How a worktree's branch stands against its upstream, in a few letters, for `graphReadKey`. */
function syncKey(sync: SyncState | null): string {
	if (sync === null) return "";
	if (sync.kind === "tracking") return `${sync.upstream}:${sync.ahead}:${sync.behind}`;
	return sync.kind === "gone" ? `${sync.upstream}:gone` : `local:${sync.unpushed ?? ""}`;
}

/**
 * What the graph's first page depends on: where it reads from, every
 * worktree's branch, commit, and sync, the repository's last fetch, and how
 * many times Refresh was pressed. The graph reads again from the top when
 * this changes, so a commit, a checkout, a rebase, a push, or a fetch (the
 * app's, or one in a terminal that moves a worktree's sync) shows, and a
 * save of a file, which changes none of it, keeps the pages and the opened
 * commit. Refresh reads anything else again, such as a branch made in a
 * terminal.
 */
export function graphReadKey(choice: { scope: HistoryScope; ref: string | null }, worktrees: readonly Pick<Worktree, "id" | "branch" | "head" | "sync">[], lastFetched: number | null, refreshed = 0): string {
	const heads = worktrees.map(worktree => `${worktree.id}:${worktree.branch ?? ""}:${worktree.head ?? ""}:${syncKey(worktree.sync)}`);
	return [choice.scope, choice.ref ?? "", lastFetched ?? "", refreshed, ...heads].join("\n");
}

/** The lanes a row of the graph is drawn with, at most this many: a wider row is cut at the right. */
export const MAX_DRAWN_LANES = 8;

/** The short sync of a branch row: ↑2 ↓1, "gone", "local", or nothing when in sync. */
export function shortSync(sync: SyncState | null): string {
	if (sync === null) return "";
	if (sync.kind === "unpublished") return "local";
	if (sync.kind === "gone") return "gone";
	return [sync.ahead > 0 ? `↑${sync.ahead}` : "", sync.behind > 0 ? `↓${sync.behind}` : ""].filter(Boolean).join(" ");
}

/** How many a list holds, and whether it was cut short (issue 1622). */
export interface ListCount {
	count: number;
	more: boolean;
}

/** The number a heading or a row shows, such as "12", or "500+" for a list cut short. */
export const listCountText = ({ count, more }: ListCount): string => `${count}${more ? "+" : ""}`;
