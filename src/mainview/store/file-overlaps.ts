import type { Engine } from "../../shared/engine";
import { type FileOverlap, keptOverlaps } from "../../shared/file-overlaps";
import type { Repository } from "../../shared/model";
import type { Schedule } from "../../shared/schedule";
import { alertStatus } from "../../shared/session-status";
import { onScreen, orchestrationShown } from "../on-screen";
import { comparedWorktrees } from "../orchestration-format";
import { orchestratorHolds } from "../orchestrator-format";
import { mergeOverlapping } from "./merge";
import { type AppState, sessionsOf } from "./state";

/*
 * Which files the workers of the Orchestration board on screen share (issue
 * 1234). Read once for the whole board, not once a card, and only while it
 * shows: again whenever the repository was read again, the workers compared
 * changed, or an agent's status did, as at the end of a turn. One read of a
 * repository runs at a time, and the next waits as long as the last one took,
 * and more, so a board of many busy workers does not keep Git running. The
 * store composes it
 * (see ./store.ts) and calls `follow` at the end of every update.
 */

/** The rest after a read, at least and at most, and how many times the read's own length it is in between. */
const REST_AT_LEAST_MILLISECONDS = 2000;
const REST_AT_MOST_MILLISECONDS = 30_000;
const REST_TIMES_READ = 3;

export interface FileOverlapsHost {
	engine: Pick<Engine, "readFileOverlaps">;
	state(): AppState;
	/** Take these as what the repository's workers share now. */
	keep(repository: string, overlaps: readonly FileOverlap[]): void;
	schedule: Schedule;
	/** Whether the store runs: nothing is read before it starts or after it stops. */
	attending(): boolean;
}

/** What to read for the board on screen, or null while there is nothing to compare. */
function boardNow(state: AppState): { listed: Repository; worktrees: string[]; key: string } | null {
	const repository = orchestrationShown(onScreen(state));
	const listed = state.repositories.find(candidate => candidate.path === repository);
	if (listed === undefined) return null;
	const compared = comparedWorktrees(listed, state.arenas[listed.path], state.pullRequests[listed.path], orchestratorHolds(state, listed.path), state.dispatches[listed.path]);
	if (compared.length < 2) return null;
	const statuses = compared.map(worktree => [worktree.path, sessionsOf(state, worktree.id).map(session => alertStatus(session).status.kind)]);
	return { listed, worktrees: compared.map(worktree => worktree.path), key: JSON.stringify(statuses) };
}

export function createFileOverlapReads(host: FileOverlapsHost) {
	let wanted: { repository: string; worktrees: string[] } | null = null;
	let last: { listed: Repository; key: string } | null = null;

	// By repository, so one board's rest does not hold back another's first read.
	const read = mergeOverlapping<string>(async repository => {
		if (wanted?.repository !== repository) return;
		const { worktrees } = wanted;
		const started = Date.now();
		const answer = await host.engine.readFileOverlaps({ repository, worktrees });
		// A read that failed keeps what was known.
		if (answer.ok) {
			const held = host.state().fileOverlaps[repository] ?? [];
			const next = keptOverlaps(held, answer);
			if (JSON.stringify(next) !== JSON.stringify(held)) host.keep(repository, next);
		}
		const rest = Math.min(Math.max((Date.now() - started) * REST_TIMES_READ, REST_AT_LEAST_MILLISECONDS), REST_AT_MOST_MILLISECONDS);
		await new Promise<void>(resolve => void host.schedule(resolve, rest));
	});

	return {
		follow(): void {
			const now = host.attending() ? boardNow(host.state()) : null;
			if (now === null) {
				wanted = null;
				last = null;
				return;
			}
			if (last?.listed === now.listed && last.key === now.key) return;
			last = { listed: now.listed, key: now.key };
			wanted = { repository: now.listed.path, worktrees: now.worktrees };
			void read(now.listed.path);
		},
	};
}
