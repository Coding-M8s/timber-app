/**
 * The files an agent's turn changed in its worktree (issue 559), for the
 * editing mark on its sidebar row. When an agent session on a worktree starts
 * a turn, the worktree's changed files (`Worktree.changes`, which the
 * repository watcher keeps up to date) are kept as the turn's start. Until the
 * turn ends, every changed file not among them counts as the turn's. The
 * watcher cannot tell an agent's edits from the person's, so while an agent
 * works, any change counts as the agent's. Everything here is pure.
 *
 * Limits: a file already changed when the turn started does not count when
 * the agent edits it again; a commit during the turn takes its files out of
 * the count; a window that reloads mid-turn starts the turn again from what is
 * changed then; and agents on the same worktree share one start.
 */
import type { Worktree, WorktreeChanges } from "../shared/model";
import { shownStatus } from "../shared/session-status";
import type { TerminalSession } from "../shared/terminal";

/**
 * Each worktree whose agents are in a turn, by its id, with the files changed
 * when the turn started, or null while those are not known yet: the first
 * known read fills them in.
 */
export type TurnStarts = Readonly<Record<string, readonly string[] | null>>;

type Session = Pick<TerminalSession, "kind" | "worktree" | "state" | "status"> & Partial<Pick<TerminalSession, "endedAgent" | "endedSetup">>;

/**
 * Whether an agent session is in a turn: its program's own status (the root
 * record, not a task under it) is Working, or Needs you, which a turn passes
 * through, such as at an approval. Only agent sessions count, as for the end
 * of a turn (`agentTurnEnded`), so an agent typed into a shell does not.
 */
function inTurn(session: Session): boolean {
	if (session.kind !== "agent" || session.state.kind !== "running") return false;
	const kind = shownStatus(session).kind;
	return kind === "working" || kind === "needs-you";
}

/** Whether an agent session on the worktree is Working now, which is when the editing mark shows. */
function working(terminals: readonly Session[], worktreeId: string): boolean {
	return terminals.some(session => session.worktree === worktreeId && session.kind === "agent" && session.state.kind === "running" && shownStatus(session).kind === "working");
}

/** A worktree's changed files, modified and untracked, or null when they are not known. */
function changedFiles(changes: WorktreeChanges): string[] | null {
	return changes.kind === "known" ? [...changes.modified, ...changes.untracked] : null;
}

/**
 * The turns' starts after a change of the sessions or the worktree list: a
 * worktree whose agent started a turn gets its changed files as its start, one
 * whose start was not known gets them once they are, and one with no agent in
 * a turn any more (Done, Idle, Error, ended, or closed) is dropped. Answers
 * `starts` itself when nothing changed.
 */
export function withTurnStarts(starts: TurnStarts, worktrees: readonly Pick<Worktree, "id" | "changes">[], terminals: readonly Session[]): TurnStarts {
	const busy = new Set(terminals.filter(inTurn).map(session => session.worktree));
	const next: Record<string, readonly string[] | null> = {};
	let changed = Object.keys(starts).some(id => !busy.has(id));
	for (const id of busy) {
		const kept = starts[id];
		if (kept !== undefined && kept !== null) {
			next[id] = kept;
			continue;
		}
		const listed = worktrees.find(worktree => worktree.id === id);
		next[id] = listed === undefined ? null : changedFiles(listed.changes);
		if (next[id] !== kept) changed = true;
	}
	return changed ? next : starts;
}

/**
 * How many files the turn on a worktree changed, for its editing mark: its
 * changed files not among those at the turn's start. Null while no agent on
 * it is Working, or what changed is not known.
 */
export function editedThisTurn(starts: TurnStarts, worktree: Pick<Worktree, "id" | "changes">, terminals: readonly Session[]): number | null {
	const start = starts[worktree.id];
	const now = changedFiles(worktree.changes);
	if (start === undefined || start === null || now === null || !working(terminals, worktree.id)) return null;
	const before = new Set(start);
	return now.filter(path => !before.has(path)).length;
}
