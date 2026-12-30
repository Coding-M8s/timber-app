import type { Arena, ArenaAttempt, ArenaList } from "./arenas";
import { arenaOf } from "./arenas";
import { withWorkerAgain, withWorkerEnded } from "./crew-news";
import type { CrewPlanSaved } from "./crew-plan";
import { type DispatchedWorker, isFix } from "./dispatch";
import { isRacing, stoppedAttempt } from "./race-attempt";

/**
 * What a pick made of a race (issue 1244), read from Timber's list of arenas
 * alone, so a pick made anywhere (the app, a phone, a terminal) and a rename
 * that was run again all come out the same. Pure, and nothing for a second
 * reading of the same list. Nothing is removed here but the app's own record
 * of a worker: the worktrees are Timber's pick's.
 */

export interface SettledRaces {
	workers: DispatchedWorker[];
	/** The workers just found kept, as they are now. */
	kept: DispatchedWorker[];
	/** One worker of each race that is gone with nothing kept. */
	gone: DispatchedWorker[];
}

/** The worker of the kept attempt, where it is now: `--take-name` moves its folder and renames its branch. */
function keptWorker(worker: DispatchedWorker, winner: ArenaAttempt): DispatchedWorker {
	const at = { ...worker, worktree: winner.path, attempt: { ...stoppedAttempt(worker.attempt!), kept: true as const } };
	return isFix(at) ? { ...at, branch: winner.branch } : at;
}

/**
 * A kept worker for an attempt the app saved none for, as one `arena resume`
 * made after the race was saved: the race's task, under the tool's name.
 */
function unsavedWinner({ model: _model, effort: _effort, report: _report, lastAnswer: _answer, place: _place, ...shared }: DispatchedWorker, winner: ArenaAttempt): DispatchedWorker {
	return { ...shared, agent: winner.tool, attempt: { arena: shared.attempt!.arena, label: winner.label } };
}

/** The attempt Timber says was picked, while Git still has it. */
const winnerOf = (arena: Arena | null): ArenaAttempt | null => arena?.outcome !== "read" || arena.winner === null ? null
	: arena.attempts.find(attempt => attempt.label === arena.winner && attempt.git === "ok") ?? null;

/** Whether nothing can be said of an arena: Timber could not read it, or could not ask Git. */
const unreadable = (arena: Arena | null) => arena !== null && (arena.outcome === "failed" || arena.attempts.some(attempt => attempt.git === "unknown"));

/** Whether an arena has nothing left to pick from, or to keep. */
const emptied = (arena: Arena | null) => arena === null || (arena.outcome === "read" && arena.attempts.every(attempt => attempt.git !== "ok"));

/** One race's workers as the list has its arena. `listed` holds the paths of the repository's worktrees. */
function settledRace(mine: readonly DispatchedWorker[], arena: Arena | null, listed: ReadonlySet<string>): SettledRaces {
	const same: SettledRaces = { workers: [...mine], kept: [], gone: [] };
	if (unreadable(arena)) return same;
	const winner = winnerOf(arena);
	if (winner !== null) {
		const worker = mine.find(each => each.attempt!.label === winner.label) ?? unsavedWinner(mine[0]!, winner);
		const now = keptWorker(worker, winner);
		return { workers: [now], kept: isRacing(worker) ? [now] : [], gone: [] };
	}
	if (arena?.outcome === "read" && arena.winner !== null) {
		// Picked, and the winner not there while a command holds the arena: as between the two steps of a rename.
		if (arena.active) return { ...same, workers: mine.filter(each => each.attempt!.label === arena.winner || listed.has(each.worktree)) };
		// Removed since, as with Done: its record names the winner for good.
		const left = mine.filter(each => listed.has(each.worktree));
		return { workers: left, kept: [], gone: left.length === 0 ? mine.filter(isRacing).slice(0, 1) : [] };
	}
	// A worktree still there is kept, whatever became of its arena's record.
	if (!emptied(arena) || mine.some(worker => listed.has(worker.worktree))) return same;
	return { workers: [], kept: [], gone: mine.filter(isRacing).slice(0, 1) };
}

/** A repository's workers as its arenas stand now. Workers that are no attempt stay as they are, in their places. */
export function settledRaces(workers: readonly DispatchedWorker[], list: ArenaList, listed: ReadonlySet<string>): SettledRaces {
	if (list.state !== "listed") return { workers: [...workers], kept: [], gone: [] };
	const names = [...new Set(workers.flatMap(worker => worker.attempt?.arena ?? []))];
	const races = new Map(names.map(name => [name, settledRace(workers.filter(worker => worker.attempt?.arena === name), arenaOf(list, name), listed)]));
	const settled = workers.flatMap(worker => {
		if (worker.attempt === undefined) return [worker];
		// A race's workers go in the place of its first one, and may hold one none of them did.
		const race = races.get(worker.attempt.arena)!;
		const first = workers.find(each => each.attempt?.arena === worker.attempt!.arena);
		return worker === first ? race.workers : [];
	});
	return { workers: settled, kept: [...races.values()].flatMap(race => race.kept), gone: [...races.values()].flatMap(race => race.gone) };
}

/**
 * The orchestrator's plan told what became of the races it handed out: a kept
 * worker has `finished`, with its branch, and a race gone with nothing kept
 * has `failed`.
 */
export function withSettledRaces(plan: CrewPlanSaved, { kept, gone }: SettledRaces, branchOf: (worktree: string) => string | null): CrewPlanSaved {
	const told = kept.reduce((next, { delegated: worker, attempt, report, worktree }) => worker === undefined ? next : withWorkerEnded(withWorkerAgain(next, worker), {
		type: "finished", worker, text: `The person kept ${attempt!.label}.`, report: report ?? null, branch: branchOf(worktree),
	}), plan);
	return gone.reduce((next, { delegated: worker }) => worker === undefined ? next : withWorkerEnded(withWorkerAgain(next, worker), {
		type: "failed", worker, text: "Its race was removed with nothing kept.",
	}), told);
}
