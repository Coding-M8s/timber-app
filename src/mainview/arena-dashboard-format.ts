import type { ArenaAttempt, ArenaInspection, ArenaToolList } from "../shared/arenas";
import type { Worktree } from "../shared/model";
import { type ShownStatus, describeShownStatus, shownStatus } from "../shared/session-status";
import type { TerminalSession } from "../shared/terminal";
import { describeAttemptComparison, describeAttemptSession, describeAttemptTool, isAgentSession, offersAttemptAgent, oneTurnAgentOf } from "./arena-format";
import { type SeenStatuses, isSeen } from "./seen-status";
import { describeWaiting } from "./waiting";

/**
 * What an arena's dashboard (issue 782) shows of each attempt, in words.
 * Pure, so it is tested without a window. The status is the sidebar's: the
 * same shapes, colors, and words for the attempt's newest agent session.
 */

/** Where an attempt stands, for the dashboard's summary line. */
export type TileBucket = "needs-you" | "working" | "running" | "done" | "ended" | "asleep" | "not-started" | "manual" | "missing";

export interface ArenaTile {
	label: string;
	/** What it runs, such as "codex, gpt-5, high effort" or "manual". */
	tool: string;
	/** The listed worktree at the attempt's path, or null when Git no longer has it as Timber made it. */
	worktree: Worktree | null;
	/** Its newest agent session, running or ended, whose screen the tile shows, or null. */
	session: TerminalSession | null;
	/** The status's shape and color, or null for an attempt with no agent session. */
	status: ShownStatus | null;
	/** Whether the person has seen this Done, Error, or crash, so it shows quiet as in the sidebar. */
	seen: boolean;
	/** Such as "Working", "Needs you: approval", "Not started", or "Worktree missing". */
	words: string;
	bucket: TileBucket;
	/** Whether the tile offers Start agent: as Compare does, for a tool Timber names, with nothing running in it. A one-turn tool's asks first (`oneTurnAgent`). */
	offersAgent: boolean;
	/**
	 * The agent's name when the tile offers Start agent and Timber lists its
	 * tool as ending after its task (`interactive: false`, such as Amp), so
	 * Start agent asks first (issue 940); else null, as while the tools are
	 * not read or could not be.
	 */
	oneTurnAgent: string | null;
	/** For a tile with no screen to show: why, in a sentence. */
	note: string | null;
	/** How it differs from the arena's base, in one or two lines. */
	changes: string[];
}

/**
 * Where a tile's screen goes in its box: shrunk to the box's width (never
 * grown), and moved up just enough that the rows down to the cursor are in
 * sight, since an agent asks and works there.
 */
export function previewPlacement(box: { width: number; height: number }, screen: { width: number; height: number }, rows: number, cursor: number): { scale: number; top: number } {
	const scale = Math.min(1, box.width / screen.width);
	const shown = (screen.height / Math.max(1, rows)) * (cursor + 1) * scale;
	return { scale, top: Math.min(0, box.height - shown) };
}

/** The read comparison of the arena, or null while the first read runs. */
type Inspection = ArenaInspection | null;

/** Why an attempt has no listed worktree, from what Timber says of it. */
function missingWords(attempt: ArenaAttempt): string {
	if (attempt.archive !== null) return attempt.archive.present ? `Removed; its work is saved under ${attempt.archive.ref}` : "Removed";
	switch (attempt.git) {
		case "missing":
			return "Worktree missing";
		case "stale":
			return "Something else is at its folder";
		case "unknown":
			return "Git could not check its folder";
		case "ok":
			return "Not in the worktree list";
	}
}

/** The agent session a tile shows: the newest one that is or was an agent, as Compare reads it (`isAgentSession`). */
export function newestAgent(sessions: readonly TerminalSession[]): TerminalSession | null {
	return sessions.filter(isAgentSession).at(-1) ?? null;
}

const BUCKETS: Record<ShownStatus["kind"], TileBucket> = {
	"working": "working",
	"needs-you": "needs-you",
	"done": "done",
	"idle": "done",
	"error": "ended",
	"stopped": "ended",
	"crashed": "ended",
	"unknown": "running",
};

/** How the attempt differs from the arena's base: Timber's comparison once read, else the changed files the list holds. */
export function describeTileChanges(attempt: Pick<ArenaAttempt, "label">, worktree: Worktree | null, inspection: Inspection): string[] {
	const inspected = inspection?.state === "inspected" ? inspection.attempts.find(candidate => candidate.label === attempt.label) : undefined;
	if (inspected?.comparison) {
		const counts = describeAttemptComparison(inspected.comparison);
		return [`${counts.commits}: ${counts.committed}`, `Uncommitted: ${counts.uncommitted}. Untracked: ${counts.untracked}.`];
	}
	if (inspected) return [inspected.removed ? "Removed" : inspected.reason ?? "Not compared"];
	if (worktree?.changes.kind !== "known") return [inspection === null ? "Counting the changes" : "Changes not counted"];
	const { modified, untracked } = worktree.changes;
	const plural = (count: number, word: string) => `${count} ${word}`;
	return [modified.length === 0 && untracked.length === 0 ? "No uncommitted changes" : `${plural(modified.length, "modified")}, ${plural(untracked.length, "untracked")}`];
}

/** What a tile with no listed worktree shows. */
function missingTile(attempt: ArenaAttempt, inspection: Inspection): ArenaTile {
	const words = missingWords(attempt);
	return {
		label: attempt.label, tool: describeAttemptTool(attempt), worktree: null, session: null, status: null, seen: false,
		words, bucket: "missing", offersAgent: false, oneTurnAgent: null, note: `${words}. Timber made it at ${attempt.path}.`, changes: describeTileChanges(attempt, null, inspection),
	};
}

/**
 * One attempt's tile: its worktree as the list has it, matched by path as
 * the sidebar does, its sessions, whether an agent's chip sleeps there
 * (`asleep`), how it compares with the base, and Timber's tools, read
 * once as the dashboard opens, or null until read.
 */
export function arenaTile(arena: string, attempt: ArenaAttempt, worktree: Worktree | null, sessions: readonly TerminalSession[], seen: SeenStatuses, inspection: Inspection, asleep = false, tools: ArenaToolList | null = null): ArenaTile {
	if (worktree === null) return missingTile(attempt, inspection);
	const session = newestAgent(sessions);
	const offersAgent = offersAttemptAgent(attempt, arena, describeAttemptSession(sessions, asleep).running);
	const oneTurnAgent = offersAgent ? oneTurnAgentOf(attempt.tool, tools) : null;
	const base = { label: attempt.label, tool: describeAttemptTool(attempt), worktree, offersAgent, oneTurnAgent, changes: describeTileChanges(attempt, worktree, inspection) };
	if (session !== null) {
		const status = shownStatus(session);
		const running = status.kind === "unknown";
		return { ...base, session, status, seen: isSeen(seen, session), words: running ? "Running" : describeShownStatus(status), bucket: BUCKETS[status.kind], note: null };
	}
	if (asleep) {
		return { ...base, session: null, status: null, seen: false, words: "Asleep", bucket: "asleep", note: "Its agent is asleep. Open the attempt and Start brings it back in its conversation." };
	}
	if (attempt.tool === "manual") {
		return { ...base, session: null, status: null, seen: false, words: "Manual", bucket: "manual", note: "A manual attempt has no agent. Open it to work in it yourself." };
	}
	const note = offersAgent ? "No agent runs in this attempt. Start agent runs what Timber names for it." : "No agent runs in this attempt.";
	return { ...base, session: null, status: null, seen: false, words: "Not started", bucket: "not-started", note };
}

/** The tiles of an arena, one per attempt Timber lists, in Timber's order. */
export function arenaTiles(arena: string, attempts: readonly ArenaAttempt[], worktrees: readonly Worktree[], sessionsOf: (worktree: Worktree) => readonly TerminalSession[], seen: SeenStatuses, inspection: Inspection, asleep: (worktree: Worktree) => boolean = () => false, tools: ArenaToolList | null = null): ArenaTile[] {
	return attempts.map(attempt => {
		// By path only, never the primary checkout, and only while Git has it as Timber made it, as `groupArenaRows` matches the sidebar's rows.
		const worktree = attempt.git === "ok" ? worktrees.find(candidate => candidate.path === attempt.path && !candidate.primary) ?? null : null;
		return arenaTile(arena, attempt, worktree, worktree ? sessionsOf(worktree) : [], seen, inspection, worktree !== null && asleep(worktree), tools);
	});
}

const SUMMARY_ORDER: readonly TileBucket[] = ["needs-you", "working", "running", "done", "ended", "asleep", "not-started", "manual", "missing"];
const SUMMARY_WORDS: Record<Exclude<TileBucket, "needs-you">, string> = {
	"working": "working", "running": "running", "done": "done", "ended": "ended", "asleep": "asleep", "not-started": "not started", "manual": "manual", "missing": "missing",
};

/** The dashboard's summary line, the most urgent first: "1 needs you, 1 working, 2 not started". */
export function describeArenaSummary(tiles: readonly Pick<ArenaTile, "bucket">[]): string {
	const parts = SUMMARY_ORDER.flatMap(bucket => {
		const count = tiles.filter(tile => tile.bucket === bucket).length;
		if (count === 0) return [];
		return [bucket === "needs-you" ? describeWaiting(count) : `${count} ${SUMMARY_WORDS[bucket]}`];
	});
	return parts.length === 0 ? "No attempts" : parts.join(", ");
}
