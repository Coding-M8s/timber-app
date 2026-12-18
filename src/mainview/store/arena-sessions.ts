import { type ArenaCreation, type ArenaList, type NewArenaRequest, type NewArenaResult, type PickArenaRequest, type PickArenaResult, arenaOf } from "../../shared/arenas";
import type { Engine } from "../../shared/engine";
import { messageOf, notHeard } from "../../shared/error-message";
import type { TimberFailure, Worktree } from "../../shared/model";
import type { Schedule } from "../../shared/schedule";
import { agentStartsByItself, readEffectiveWith } from "../../shared/setup-wait";
import type { SleepOutcome } from "../../shared/sleep";
import type { OpenTerminalRequest } from "../../shared/terminal";
import { describeArenaAgentsNotStarted } from "../arena-format";
import type { OnScreen } from "../on-screen";
import { wantTerminalFocus } from "../terminal-focus";
import { latestReads } from "./latest-read";
import { mergeOverlapping } from "./merge";
import { repositoryReads, spacedAsks } from "./repository-reads";
import { type AppState, type SavedChip, isBeingRemoved, sessionsOf, withWorktreeMoved } from "./state";
import { moveLayout } from "../tiling/layout-state";

/*
 * Arena sessions (see docs/architecture.md, "The arena sessions module"):
 * reading each repository's arenas, creating one and starting its attempts'
 * agents, and keeping one attempt, with the winner's sessions asleep while
 * Timber moves its folder. The store composes it (see ./store.ts) and keeps
 * one-line members over it.
 */

/**
 * Changes to a repository come often while an agent works, and listing its
 * arenas asks Git about every attempt. Reads asked for by such changes are
 * at least this far apart for one repository, and the last one asked for
 * meanwhile still happens.
 */
const ARENA_READ_SPACING_MS = 15_000;

/** How `newArena` ended: Timber's result, and whether the attempts' agents start (false after a failure). */
export type NewArenaOutcome = NewArenaResult & { agentsStart: boolean };

/** What the module asks of the engine. */
export type ArenaSessionsEngine = Pick<Engine, "listArenas" | "newArena" | "pickArena" | "readTimberSettings" | "sleepSessions" | "moveSavedSessions">;

/** The parts of the app's state the module reads. */
export type ArenaSessionsState = Pick<AppState,
	"arenas" | "repositories" | "timber" | "selection" | "main" | "terminals" | "removals" | "savedChips" | "settledChips" | "shownSessions" | "snoozed">;

/** An arena attempt's agent to start in its worktree, as the dashboard and the sidebar ask. */
export interface AttemptAgentRequest {
	repository: string;
	worktree: string;
	arena: string;
	attempt: string;
}

/** What the store gives the module. */
export interface ArenaSessionsHost {
	engine: ArenaSessionsEngine;
	state(): ArenaSessionsState;
	/** What the main pane shows (`onScreen` in ../on-screen.ts). */
	onScreen(): OnScreen;
	update(patch: Partial<AppState>): void;
	/** How the module spaces out the reads a change of a repository asks for. */
	schedule: Schedule;
	/** Select a worktree by its identity, putting any board or dashboard away. */
	select(worktreeId: string): void;
	/** Show the Workspace tab. */
	showWorkspace(): void;
	showToast(text: string, problem?: boolean): void;
	/** Reload a repository's worktrees, tracked as an operation. */
	reloadOne(path: string): Promise<void>;
	/** Give the worktrees Timber made at these paths the tag the person chose, if any. */
	tagCreated(repository: string, paths: readonly string[], tag: string | undefined): Promise<void>;
	/** Start a session; its id, or null when it did not start. */
	openTerminal(request: OpenTerminalRequest): Promise<string | null>;
	closeTerminal(id: string): Promise<void>;
	/** Wait for the turn of terminal starts in the request's worktree, as `openTerminal` takes it. */
	terminalTurn(request: OpenTerminalRequest): Promise<void>;
	/** Start the worktree's sleeping chips again. */
	wakeWorktree(worktreeId: string): Promise<void>;
	dropSleepingChips(matches: (chip: SavedChip) => boolean): void;
	/** Keep whether a repository's agent starts by itself, as last read, or forget it (undefined) when the read failed. */
	keepAgentStarts(repository: string, starts: boolean | undefined): void;
}

/** A failure for an engine that did not answer, so there is no command and no output to show. */
function notHeardFailure(what: string, error: unknown): TimberFailure {
	return { command: null, diagnostic: notHeard(what, messageOf(error), ". What it did is unknown, so check the list before trying again."), output: null };
}

export function createArenaSessions(host: ArenaSessionsHost) {
	const { engine } = host;
	const state = host.state;

	/*
	 * Arenas are read as backups are: when a repository is first listed, on
	 * Refresh, right after a create or pick, and after a change of the
	 * repository, spaced out (see `ARENA_READ_SPACING_MS`). A Timber with no
	 * arenas for apps is asked again only on Refresh or when another Timber is
	 * found. Reads of one repository never overlap.
	 */
	const reads = repositoryReads<ArenaList>(state, () => state().arenas, arenas => host.update({ arenas }));
	// Replaced when another Timber is found, so an answer from the one before is dropped.
	const asks = latestReads<string>();
	const refresh = mergeOverlapping<string>(path => {
		const ask = asks.begin(path);
		return reads.read(path, () => engine.listArenas(path), answer => {
			// Asked of a Timber that has since been replaced: ask the new one.
			if (ask.stale() === "replaced") return void refresh(path);
			host.update({ arenas: { ...state().arenas, [path]: answer } });
		});
	});
	const request = spacedAsks(host.schedule, ARENA_READ_SPACING_MS, path => state().arenas[path]?.state !== "unsupported", path => void refresh(path));

	/** Worktrees whose sleeping chips are on their way to the winner's new folder (issue 530): a reload meanwhile keeps them. */
	const movingChips = new Set<string>();

	function worktreeAt(repositoryPath: string, path: string): Worktree | null {
		return state().repositories.find(candidate => candidate.path === repositoryPath)?.worktrees.find(candidate => candidate.path === path) ?? null;
	}

	async function newArena(arenaRequest: NewArenaRequest, tag?: string): Promise<NewArenaOutcome> {
		// Read beside the create, so the answer waits for at most this one settings read.
		const starts = readAgentStarts(arenaRequest.repository);
		let result: NewArenaResult;
		try {
			result = await engine.newArena(arenaRequest);
		} catch (error) {
			result = { outcome: "failed", ran: true, arena: null, failure: notHeardFailure("how timber arena new ended", error) };
		}
		// Every attempt Timber made takes the tag, even when a later one failed.
		await host.tagCreated(arenaRequest.repository, (result.arena?.attempts ?? []).filter(attempt => attempt.created).map(attempt => attempt.path), tag);
		// Even a failure can leave attempts behind.
		await Promise.all([host.reloadOne(arenaRequest.repository), refresh(arenaRequest.repository)]);
		if (result.outcome !== "created") return { ...result, agentsStart: false };
		const first = worktreeAt(arenaRequest.repository, result.arena.attempts[0]?.path ?? "");
		if (first) {
			host.showWorkspace();
			host.select(first.id);
		}
		const agentsStart = await starts;
		if (agentsStart) void startArenaAgents(arenaRequest.repository, result.arena).catch(() => undefined);
		return { ...result, agentsStart };
	}

	/** Whether the repository's agent starts by itself, as Timber's settings say, and true when they cannot be read. */
	async function readAgentStarts(repositoryPath: string): Promise<boolean> {
		const effective = await readEffectiveWith(settings => engine.readTimberSettings(settings), repositoryPath);
		host.keepAgentStarts(repositoryPath, effective === null ? undefined : agentStartsByItself(effective));
		return effective === null || agentStartsByItself(effective);
	}

	/**
	 * Each attempt's agent in its own session, one after another, as Timber says to start it, in the background. A
	 * manual attempt has none. An attempt whose agent was started meanwhile with Start agent, or that is gone or being
	 * removed, is passed over. Those that do not start are named in one toast, as their panes may not be on screen, and
	 * a pane keeps only the last reason.
	 */
	async function startArenaAgents(repositoryPath: string, arena: ArenaCreation): Promise<void> {
		const failed: string[] = [];
		for (const attempt of arena.attempts) {
			if (attempt.tool === "manual" || attempt.stage !== "ready") continue;
			const start = { repository: repositoryPath, worktree: attempt.path, cols: 80, rows: 24, arenaAttempt: { arena: arena.name, attempt: attempt.label } };
			// Looked at in its turn, with nothing awaited before the start, so a Start agent clicked meanwhile is seen.
			await host.terminalTurn(start);
			const worktree = attemptStillThere(repositoryPath, attempt.path);
			// Only a running agent counts: a shell the person opened there meanwhile does not stand in for it.
			if (worktree === null || sessionsOf(state(), worktree.id).some(session => session.kind === "agent" && session.state.kind === "running")) continue;
			const id = await host.openTerminal(start);
			if (id === null && attemptStillThere(repositoryPath, attempt.path) !== null) failed.push(attempt.label);
		}
		if (failed.length > 0) host.showToast(describeArenaAgentsNotStarted(arena.name, failed), true);
	}

	/** An attempt's worktree while it is still listed and not being removed, else null. */
	function attemptStillThere(repositoryPath: string, path: string): Worktree | null {
		return isBeingRemoved(state(), repositoryPath, path) ? null : worktreeAt(repositoryPath, path);
	}

	/** An arena attempt's worktree in the list, by what the last arena list says of its folder, or null. */
	function attemptWorktree(repository: string, arena: string, label: string): Worktree | null {
		const found = arenaOf(state().arenas[repository], arena);
		const attempt = found?.outcome === "read" ? found.attempts.find(candidate => candidate.label === label) : undefined;
		return attempt === undefined ? null : worktreeAt(repository, attempt.path);
	}

	/**
	 * Before the winner takes the arena's name (issue 530): every session in it sleeps, an attempt's agent as its agent
	 * typed into a shell, so none runs while Timber moves its folder, and each comes back in the new one. None sleeps
	 * unless all can. Why not, or null when they sleep, or there were none.
	 */
	async function sleepWinner(worktree: Worktree, winner: string): Promise<string | null> {
		const sessions = sessionsOf(state(), worktree.id);
		const running = sessions.filter(session => session.state.kind === "running");
		if (running.length > 0) {
			let outcomes: SleepOutcome[];
			try {
				outcomes = await engine.sleepSessions({ sessions: running.map(session => session.id), snooze: worktree.id, attempts: true });
			} catch (error) {
				outcomes = running.map(session => ({ id: session.id, outcome: "kept", reason: `The app did not hear whether it slept: ${messageOf(error)}` }));
			}
			const kept = outcomes.flatMap(outcome => outcome.outcome === "kept" ? [outcome] : []);
			if (kept.length > 0) {
				const named = kept.map(outcome => `${running.find(session => session.id === outcome.id)?.name ?? "A session"} (${outcome.reason})`);
				return `These sessions in ${winner} cannot stop now and start again in the new folder: ${named.join(", ")}. Close them, then keep ${winner} again.`;
			}
		}
		// What ended has nothing to bring back: its chip goes, so every chip left sleeps.
		for (const session of sessions) if (session.state.kind !== "running") await host.closeTerminal(session.id);
		movingChips.add(worktree.id);
		return null;
	}

	/**
	 * After the pick: the winner's sleeping chips start again where Timber's list now says it is, in its new folder
	 * once it took the arena's name, else where it was. A winner the list lost has nowhere to start them.
	 */
	async function wakeWinner(pick: PickArenaRequest, result: PickArenaResult, before: Worktree, selected: boolean): Promise<void> {
		const after = winnerWorktree(pick, result, before.id);
		if (after === null) {
			movingChips.delete(before.id);
			host.dropSleepingChips(chip => chip.worktree === before.id);
			return;
		}
		if (after.id !== before.id) {
			await engine.moveSavedSessions(before.id, after.id).catch(() => false);
			// Its pane layout goes along too (issue 840).
			moveLayout(before.id, after.id);
			host.update(withWorktreeMoved(state(), before.id, after.id, after.path));
			if (selected) host.select(after.id);
		}
		// Only now: a reload while the saved sessions moved must not drop the chips still under the old worktree.
		movingChips.delete(before.id);
		await host.wakeWorktree(after.id);
	}

	/** Where Timber's list says the winner is, else where the pick said it went, as when the arenas could not be read again, else the worktree it was. */
	function winnerWorktree(pick: PickArenaRequest, result: PickArenaResult, before: string | null): Worktree | null {
		const listed = state().repositories.find(candidate => candidate.path === pick.repository)?.worktrees ?? [];
		return attemptWorktree(pick.repository, pick.arena, pick.winner)
			?? listed.find(candidate => candidate.path === result.pick?.rename?.toPath)
			?? listed.find(candidate => candidate.id === before) ?? null;
	}

	/**
	 * After a pick made from the arena's dashboard (issue 782) left the arena no header, as when the winner took its
	 * name: the winner shows. `main` says the dashboard asked for is still this arena's, so one the person left
	 * meanwhile stays left; on screen says whether it still shows.
	 */
	function showWinnerAfterDashboard(pick: PickArenaRequest, result: PickArenaResult): void {
		const { main } = state();
		if (main?.kind !== "arena" || main.repository !== pick.repository || main.arena !== pick.arena || host.onScreen().kind === "arena") return;
		const winner = result.outcome === "picked" ? winnerWorktree(pick, result, null) : null;
		if (winner !== null) host.select(winner.id);
		else host.update({ main: null });
	}

	async function pickArena(pick: PickArenaRequest): Promise<PickArenaResult> {
		const winner = pick.takeName === true ? attemptWorktree(pick.repository, pick.arena, pick.winner) : null;
		const selected = winner !== null && state().selection?.worktree === winner.id;
		if (winner !== null) {
			const refused = await sleepWinner(winner, pick.winner);
			if (refused !== null) return { outcome: "failed", ran: false, pick: null, failure: { command: null, diagnostic: `${refused} Nothing was run.`, output: null } };
		}
		let result: PickArenaResult;
		try {
			result = await engine.pickArena(pick);
		} catch (error) {
			result = { outcome: "failed", ran: true, pick: null, failure: notHeardFailure("how timber arena pick ended", error) };
		}
		await Promise.all([host.reloadOne(pick.repository), refresh(pick.repository)]);
		if (winner !== null) await wakeWinner(pick, result, winner, selected);
		showWinnerAfterDashboard(pick, result);
		return result;
	}

	/**
	 * Start an attempt's agent in its own session, with the command Timber gives. With `stay`, as from an arena's
	 * dashboard, nothing else changes; otherwise its worktree shows in the Workspace tab and the session takes the keyboard.
	 */
	function startAttemptAgent(attempt: AttemptAgentRequest, stay = false): void {
		const worktree = worktreeAt(attempt.repository, attempt.worktree);
		if (!worktree) return;
		if (!stay) {
			wantTerminalFocus(worktree.id);
			host.showWorkspace();
			host.select(worktree.id);
		}
		void host.openTerminal({ repository: attempt.repository, worktree: worktree.path, cols: 80, rows: 24, arenaAttempt: { arena: attempt.arena, attempt: attempt.attempt } });
	}

	/** Show an arena's dashboard in place of the selected worktree, for a listed repository. */
	function showArena(repository: string, arena: string): void {
		const { main, repositories } = state();
		if (!repositories.some(candidate => candidate.path === repository)) return;
		if (main?.kind !== "arena" || main.repository !== repository || main.arena !== arena) host.update({ main: { kind: "arena", repository, arena } });
	}

	return {
		newArena,
		pickArena,
		startAttemptAgent,
		showArena,
		/** Read a repository's arenas at once, as Refresh does. */
		refresh,
		/** Read a repository's arenas after a change of it, spaced out. */
		request,
		/** Forget the arenas of repositories no longer listed, and read every one that has none yet. */
		catchUp(): void {
			reads.catchUp(refresh);
		},
		/** Another Timber was found: every answer of the one before is dropped, also one still on its way. */
		forget(): void {
			asks.replaced();
			if (Object.keys(state().arenas).length > 0) host.update({ arenas: {} });
		},
		/** Whether the worktree's sleeping chips are on their way to the winner's new folder, so a reload keeps them. */
		isMoving(worktreeId: string): boolean {
			return movingChips.has(worktreeId);
		},
	};
}
