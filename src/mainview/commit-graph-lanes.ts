/**
 * The lanes of the Changes view's commit graph (issue 836): where each
 * commit's dot sits and which lines pass, join, or leave its row. Pure, and
 * carried from page to page, so a page read later goes on from the last row
 * of the one before.
 */

import type { CommitSummary } from "../shared/commit-history";

/** What a lane's color means. The graph draws each as a theme color (see ./commit-graph-format.ts). */
export type LaneColor =
	/** The worktree's own commits: HEAD and what it holds since the lane met another branch. */
	| "head"
	/** Commits of the current branch's upstream that HEAD does not hold yet. */
	| "incoming"
	/** Anything else: the base, other branches, and the second parents of merges. */
	| "other"
	/** A branch another worktree has checked out, in that worktree's tag color. */
	| `worktree:${string}`;

/** One line in a row, from one lane to another. Equal lanes are a straight line. */
export interface LaneLine {
	from: number;
	to: number;
	color: LaneColor;
}

/** How one row is drawn. Lanes count from 0 at the left. */
export interface GraphRow {
	/** The lane of the commit's dot. */
	lane: number;
	/** The color of the dot. */
	color: LaneColor;
	/** Lines in the top half: from a lane at the top edge to the dot (`to` is `lane`). */
	into: LaneLine[];
	/** Lines in the bottom half: from the dot to a lane at the bottom edge (`from` is `lane`). */
	out: LaneLine[];
	/** Lines that pass the row from top to bottom without meeting the dot. */
	through: LaneLine[];
	/** How many lanes the row is wide. */
	width: number;
}

interface Lane {
	/** The commit the lane goes on to. */
	expects: string;
	color: LaneColor;
}

/** The lanes open after the last row laid out, and the commits laid out so far. Start with `NO_LANES`. */
export interface GraphLanes {
	open: readonly (Lane | null)[];
	/** A parent already laid out opens no lane: Git printed it before its child, as clock skew can make it, and the lane would never end. */
	seen: ReadonlySet<string>;
}

export const NO_LANES: GraphLanes = { open: [], seen: new Set() };

/**
 * The color a commit's own refs give its lane, or null to keep the lane's.
 * `started` is true when no lane led to the commit yet, as for a branch's tip.
 */
export type RefColor = (commit: CommitSummary, started: boolean) => LaneColor | null;

/** The first free lane, or a new one at the end. */
function freeLane(lanes: (Lane | null)[], taken: ReadonlySet<number>): number {
	for (let index = 0; index < lanes.length; index++) if (lanes[index] === null && !taken.has(index)) return index;
	return lanes.length;
}

function trimmed(lanes: (Lane | null)[]): (Lane | null)[] {
	let end = lanes.length;
	while (end > 0 && lanes[end - 1] === null) end--;
	return lanes.slice(0, end);
}

/** Lay out one commit: its row, and the lanes open after it. */
function layOutCommit(lanes: (Lane | null)[], seen: ReadonlySet<string>, commit: CommitSummary, refColor: RefColor): GraphRow {
	const meeting = lanes.flatMap((lane, index) => lane?.expects === commit.hash ? [index] : []);
	const started = meeting.length === 0;
	const lane = started ? freeLane(lanes, new Set()) : meeting[0]!;
	const arriving = started ? "other" : lanes[lane]!.color;
	const color = refColor(commit, started) ?? arriving;
	const into = meeting.map(from => ({ from, to: lane, color: lanes[from]!.color }));
	for (const index of meeting) lanes[index] = null;
	const through = lanes.flatMap((open, index) => open === null ? [] : [{ from: index, to: index, color: open.color }]);
	const out: LaneLine[] = [];
	const [first, ...others] = commit.parents.filter(parent => !seen.has(parent));
	if (first !== undefined) {
		lanes[lane] = { expects: first, color };
		out.push({ from: lane, to: lane, color });
	}
	for (const parent of others) {
		const waiting = lanes.findIndex(open => open?.expects === parent);
		if (waiting >= 0) {
			out.push({ from: lane, to: waiting, color: lanes[waiting]!.color });
			continue;
		}
		const opened = freeLane(lanes, new Set([lane]));
		lanes[opened] = { expects: parent, color: "other" };
		out.push({ from: lane, to: opened, color: "other" });
	}
	const width = Math.max(lane + 1, ...into.map(line => line.from + 1), ...through.map(line => line.from + 1), ...out.map(line => line.to + 1));
	return { lane, color, into, out, through, width };
}

/**
 * Lay out a page of commits, in the order Git printed them, after the lanes
 * the pages before left open. Answers a row for each commit and the lanes
 * open after the last, for the next page. A commit whose child comes later
 * (as clock skew can make Git print it) starts a lane of its own.
 */
export function layOutPage(before: GraphLanes, commits: readonly CommitSummary[], refColor: RefColor): { rows: GraphRow[]; lanes: GraphLanes } {
	let lanes = [...before.open];
	const seen = new Set(before.seen);
	const rows: GraphRow[] = [];
	for (const commit of commits) {
		rows.push(layOutCommit(lanes, seen, commit, refColor));
		seen.add(commit.hash);
		lanes = trimmed(lanes);
	}
	return { rows, lanes: { open: lanes, seen } };
}
