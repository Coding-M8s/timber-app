import { PICK_CHANGED } from "../../shared/orchestrator";
import type { PickOrchestratorAnswer } from "../../shared/orchestrator-pick";
import type { Engine } from "../../shared/engine";
import { messageOf } from "../../shared/error-message";
import type { ReportedWorktree, Worktree } from "../../shared/model";
import type { SavedSessions } from "../../shared/saved-sessions";
import { type SetupWait, agentStartsByItself, readEffectiveWith, setupWaitOf, waitsForSetup, setupExitOf, setupThenAgent, afterSetup } from "../../shared/setup-wait";
import { type SessionsSlept, type SleepOutcome, lostMessage } from "../../shared/sleep";
import { type OpenTerminalRequest, type OpenTerminalResult, type TerminalChange, type TerminalOutput, type TerminalSession, REBASE_RESOLVE_SESSION_NAME, WORKTREE_SETUP_SESSION_NAME } from "../../shared/terminal";
import { requestedWorkflowAgentLabel } from "../agent-format";
import { worktreeLabel } from "../format";
import { type OnScreen, sessionShown } from "../on-screen";
import { describeAgentHeldBack, describeAgentWaiting, describeNotStartedInBackground, sessionAgentLabel } from "../setup-format";
import { type Draw, createTerminalFeed } from "../terminal-feed";
import { describeOrphanTerminal } from "../terminal-format";
import { wantTerminalFocus } from "../terminal-focus";
import { forgetLayout, moveLayout } from "../tiling/layout-state";
import type { DocsRestored } from "./doc-restore";
import type { PaneSaves } from "./pane-saves";
import { type PromptedStartsEngine, type PromptedStartsHost, type PromptedStartsState, type Started, createPromptedStarts } from "./prompted-starts";
import { type RestoreJob, SAVED_SESSIONS_ELSEWHERE, SAVED_SESSIONS_HANDED_OVER, goneSavedWorktrees, missingChips, readableWorktrees, restoreJobs, restoreRequest, savedChipsOf, shownChipOf } from "./restore";
import { type AppState, type Operation, type SavedChip, type SessionAgent, chipId, chipsOf, isBeingRemoved, selectionFor, sessionsOf, shownChip, shownUnlessAwaited, staysAsleep, withSleptSessions, withTerminal, withWorktreeMoved, withoutSession } from "./state";

/*
 * Terminal sessions (see docs/architecture.md, "The terminal sessions
 * module"): starting a session in its worktree's turn, setup and the agent
 * that waits for it, sleeping chips put to sleep, snoozed, woken, and shown
 * again after a restart, and ending sessions whose worktree is gone. The
 * store composes it (see ./store.ts) and keeps one-line members over it.
 */

/** What the module asks of the engine. */
export type TerminalSessionsEngine = PromptedStartsEngine & Pick<Engine,
	"closeTerminal" | "renameTerminal" | "readTerminal" | "drawnTerminal" | "onTerminalOutput" | "sleepable" | "sleepSessions" | "setSnoozed"
	| "takeSavedSessions" | "readSleepingSaved" | "savedSessionsElsewhere" | "forgetSavedSessions" | "dropSavedSession" | "moveSavedSessions" | "readTimberSettings">;

/** The parts of the app's state the module reads. */
export type TerminalSessionsState = PromptedStartsState & Pick<AppState,
	"repositories" | "terminals" | "operations" | "removals" | "phoneRemovals" | "savedChips" | "settledChips" | "waitingWakes" | "shownSessions" | "shownDocs" | "unseenSessions" | "snoozed" | "computer"
	| "sleepRefusals" | "terminalProblem" | "selection" | "tab" | "loaded" | "preferences" | "setupWaits" | "agentStarts">;

/** What the store gives the module. */
export interface TerminalSessionsHost extends PromptedStartsHost {
	engine: TerminalSessionsEngine;
	state(): TerminalSessionsState;
	update(patch: Partial<AppState>): void;
	/** What the main pane shows (`onScreen` in ../on-screen.ts). */
	onScreen(): OnScreen;
	/** Run a task while its operation is listed in `operations`. */
	track(operation: Operation, task: () => Promise<void>): Promise<void>;
	showToast(text: string, problem?: boolean): void;
	/** Select a worktree by its identity, putting any board or dashboard away. */
	select(worktreeId: string): void;
	/** Show the Workspace tab. */
	showWorkspace(): void;
	/** The listed worktree Timber reported, by identity first and then by path. */
	listedReported(repository: string, reported: ReportedWorktree): Worktree | undefined;
	/** Keep whether a repository's agent starts by itself, as last read, or forget it (undefined) when the read failed. */
	keepAgentStarts(repository: string, starts: boolean | undefined): void;
	/** The pane layouts kept with the saved sessions (issue 840). */
	panes: Pick<PaneSaves, "restore" | "slept">;
	/** The kept file and diff tabs of these saved worktrees, opened with ids of their own (issue 909), for the update that shows their chips. */
	restoreDocs(jobs: readonly RestoreJob[]): DocsRestored;
	/** Read the files of file tabs opened from a save: one that is gone closes with no word of it. */
	readRestoredFiles(ids: readonly string[]): void;
}

/**
 * A worktree's sleeping chips, held while Timber moves its folder, as when an
 * arena's winner takes the arena's name (issue 530): a reload meanwhile keeps
 * them. Call one of the two, once, when the move ended.
 */
export interface HeldChips {
	/**
	 * The worktree is now `after`: its saved sessions, pane layout, chips, chosen chip, snooze, and the selection
	 * if it was selected when held go along, and its chips start again there. `after` may be the same worktree.
	 * Answers what did not start, or null when all did.
	 */
	moveTo(after: Pick<Worktree, "id" | "path">): Promise<string | null>;
	/** The worktree has nowhere to go: its sleeping chips and its pane layout go. */
	drop(): void;
}

/** The part of a request that names a new worktree's agent: a saved one, or a workflow's, with the pick it falls back to. */
function agentRequest(agent: SessionAgent, preferences: Pick<AppState["preferences"], "agents" | "multiplexers">): Pick<OpenTerminalRequest, "agent" | "multiplexer" | "workflowAgent"> {
	// A saved name that is a multiplexer, and no agent, starts a multiplexer (names differ across both lists).
	if (agent.kind === "saved" && !preferences.agents.some(saved => saved.name === agent.name) && preferences.multiplexers.some(saved => saved.name === agent.name)) return { multiplexer: agent.name };
	if (agent.kind === "saved") return { agent: agent.name };
	return { workflowAgent: { workflow: agent.workflow, ...(agent.agent === undefined ? {} : { agent: agent.agent }), ...(agent.override === true ? { override: true as const } : {}), ...(agent.prompt === undefined ? {} : { prompt: agent.prompt }), ...(agent.shown === undefined ? {} : { shown: agent.shown }) } };
}

/**
 * Whether this change stops a Timber session, such as setup or resolving a rebase, given the
 * sessions known before it: the session ended, went on as a shell (issue 885), or was closed while it
 * ran. What it did shows only in the repositories, never in how it ended. Judged by the session
 * before the change, so later changes of the shell setup left do not count again.
 */
export function timberSessionStopped(known: readonly TerminalSession[], change: TerminalChange): boolean {
	const before = known.find(session => session.id === change.id);
	// Setup heard first as the shell it went on as, before the answer of its start arrived.
	if (before === undefined && change.session?.endedSetup !== undefined) return true;
	const session = before ?? change.session;
	if (session?.kind !== "timber" || before?.state.kind === "exited") return false;
	return change.session === null || change.session.state.kind !== "running" || change.session.kind !== "timber";
}

export function createTerminalSessions(host: TerminalSessionsHost) {
	const { engine } = host;
	const state = host.state;

	/** Worktrees whose sleeping chips are held while Timber moves their folder (`holdChips`). */
	const held = new Set<string>();

	/** Hold a worktree's sleeping chips while Timber moves its folder: a reload keeps them until the handle moves or drops them. */
	function holdChips(worktreeId: string): HeldChips {
		held.add(worktreeId);
		// Read now: the reload after the move selects another worktree in place of one the list lost.
		const selected = state().selection?.worktree === worktreeId;
		return {
			async moveTo(after) {
				if (after.id !== worktreeId) {
					await engine.moveSavedSessions(worktreeId, after.id).catch(() => false);
					// Its pane layout goes along too (issue 840).
					moveLayout(worktreeId, after.id);
					host.update(withWorktreeMoved(state(), worktreeId, after.id, after.path));
					if (selected) host.select(after.id);
				}
				// Only now: a reload while the saved sessions moved must not drop the chips still under the old worktree.
				held.delete(worktreeId);
				showAsleep();
				return wakeWorktree(after.id);
			},
			drop() {
				held.delete(worktreeId);
				dropSleepingChips(chip => chip.worktree === worktreeId);
				forgetLayout(worktreeId);
				showAsleep();
			},
		};
	}

	/** End every session of a worktree that was removed: its folder is gone, so there is nothing left to work in. */
	function closeTerminalsOf(repositoryPath: string, worktreePath: string): void {
		const repository = state().repositories.find(candidate => candidate.path === repositoryPath);
		const worktree = repository?.worktrees.find(candidate => candidate.path === worktreePath);
		const sessions = worktree ? sessionsOf(state(), worktree.id) : state().terminals.filter(candidate => candidate.path === worktreePath && candidate.repository === repositoryPath);
		for (const session of sessions) void closeTerminal(session.id);
		dropSleepingChips(chip => chip.repository === repositoryPath && (chip.path === worktreePath || chip.worktree === worktree?.id));
		// Its pane layout goes with it, so a worktree made again at its folder starts in one pane (issue 840).
		for (const id of new Set([...(worktree ? [worktree.id] : []), ...sessions.map(session => session.worktree)])) forgetLayout(id);
	}

	/**
	 * End the terminals of worktrees that a list read in full no longer has,
	 * such as one removed from inside its own terminal, or of a repository
	 * that left the app's list. Nothing could show them anymore. A repository
	 * whose worktrees Timber could not list, or whose folder Git cannot read,
	 * keeps its terminals: that read says nothing about them. A worktree is
	 * matched by its identity or its registered path, because its identity
	 * changes while its folder cannot be verified.
	 */
	function endOrphanTerminals(): void {
		// One toast per worktree, however many of its sessions ran.
		const ended = new Map<string, number>();
		/** The worktrees whose sessions or chips end here: their pane layouts go too (issue 840). */
		const gone = new Set<string>();
		for (const session of state().terminals) {
			const repository = state().repositories.find(candidate => candidate.path === session.repository);
			const listed = repository !== undefined && (!repository.available || repository.failure !== null || repository.worktrees.some(worktree => worktree.id === session.worktree || worktree.path === session.path));
			if (listed || state().operations.some(operation => operation.kind === "close-terminal" && operation.session === session.id)) continue;
			void closeTerminal(session.id);
			gone.add(session.worktree);
			if (session.state.kind === "running") ended.set(session.path, (ended.get(session.path) ?? 0) + 1);
		}
		for (const [path, count] of ended) host.showToast(describeOrphanTerminal(path, count));
		// A worktree the list lost has no folder to start a sleeping chip in.
		const lost = state().savedChips.filter(chipLost);
		dropSleepingChips(chip => lost.includes(chip));
		// A worktree whose chips are held, such as an arena winner on its way to its new folder, takes its layout along once the move ends.
		new Set([...gone, ...lost.map(chip => chip.worktree)]).forEach(worktree => held.has(worktree) || forgetLayout(worktree));
	}

	/** Whether a sleeping chip's worktree is gone from a list read in full. Not one whose chips are held (`holdChips`): they go along once the move ends. */
	function chipLost(chip: SavedChip): boolean {
		if (held.has(chip.worktree)) return false;
		const repository = state().repositories.find(candidate => candidate.path === chip.repository);
		return repository !== undefined && repository.available && repository.failure === null && repository.worktrees.length > 0
			&& !repository.worktrees.some(worktree => worktree.id === chip.worktree || worktree.path === chip.path);
	}

	/** The worktree a terminal request is tracked under: its identity when the list has it, or else its path. */
	function terminalKey(request: Pick<OpenTerminalRequest, "repository" | "worktree">): string {
		const repository = state().repositories.find(candidate => candidate.path === request.repository);
		return repository?.worktrees.find(candidate => candidate.path === request.worktree)?.id ?? request.worktree;
	}

	/*
	 * Showing the sessions of the last run again (see ./restore.ts and docs/architecture.md, "After a restart"). Once
	 * per store, when the first full list read ended well and the first list of sessions is in. The engine answers
	 * the saved sessions once per run; a reloaded window, and a worktree that could not be read then, gets its chips
	 * from what still sleeps (`showAsleep`). Every saved session is a sleeping chip in its worktree; nothing starts until its
	 * chip is shown: the selected worktree's shown chip at once, another worktree's when it is selected, any chip when
	 * it is clicked or Start is. A chip starts through the ordinary `openTerminal`, which makes every check.
	 */
	let restoreAsked = false;
	let terminalsListed = false;

	function restoreOnce(): void {
		if (restoreAsked || !terminalsListed || !state().loaded) return;
		restoreAsked = true;
		Promise.resolve().then(() => engine.takeSavedSessions()).then(saved => {
			if (saved) restoreSaved(saved);
			else void noteSavedElsewhere();
			taken = true;
			showAsleep();
		}, () => {
			// The answer was lost, and is given once a run: what still sleeps gets its chips (issue 1221).
			taken = true;
			showAsleep();
		});
	}

	/** Whether the launch's saved sessions were shown, or there were none. */
	let taken = false;
	/** The worktrees that could be read when what sleeps was last looked at. */
	let readable = new Set<string>();

	/**
	 * Show a chip for each session that still sleeps and has none (issue 1221). Looked at when the launch's sessions
	 * were shown, and then when a worktree becomes readable: a repository back from a failed read, or a folder back.
	 */
	function showAsleep(): void {
		// Held chips are on their way to another folder, and go there themselves.
		if (!taken || held.size > 0) return;
		const now = new Set(readableWorktrees(state().repositories).map(({ worktree }) => worktree.id));
		const another = [...now].some(id => !readable.has(id));
		readable = now;
		if (!another) return;
		Promise.resolve().then(() => engine.readSleepingSaved()).then(asleep => {
			const missing = missingChips(asleep, state().repositories, state().savedChips, () => `asleep-${sleptChips++}`);
			if (missing.chips.length === 0) return;
			// The new chips come before the sessions that came from none: what each worktree showed stays shown.
			const shown = missing.chips.flatMap(({ worktree }) => {
				const chip = shownChip(state(), worktree);
				return chip === null ? [] : [[worktree, chipId(chip)] as const];
			});
			host.update({
				savedChips: [...state().savedChips, ...missing.chips],
				snoozed: [...new Set([...state().snoozed, ...missing.snoozed])],
				shownSessions: { ...state().shownSessions, ...Object.fromEntries(shown) },
			});
		}, () => {
			// Looked at again when another worktree can be read.
			readable = new Set();
		});
	}

	/** Another running copy of the app owns the saved sessions (issue 903): say why none came back, and when they will. */
	async function noteSavedElsewhere(): Promise<void> {
		try {
			if (await engine.savedSessionsElsewhere()) host.showToast(SAVED_SESSIONS_ELSEWHERE);
		} catch {
			// Then nothing is said, as before.
		}
	}

	/** The copy that owned the saved sessions quit and this one took them over: they show as sleeping chips, and the selection stays. */
	function savedSessionsHandedOver(): void {
		// Not asked yet: the first ask takes them, as at any launch.
		if (!restoreAsked) return;
		engine.takeSavedSessions().then(saved => {
			if (saved) restoreSaved(saved, false);
			// What was handed over leaves out each worktree with a session this copy took over: their others sleep still.
			readable = new Set();
			showAsleep();
			if (saved) host.showToast(SAVED_SESSIONS_HANDED_OVER);
		}, () => {
			// Then they wait in the file for the next launch.
		});
	}

	function restoreSaved(saved: SavedSessions, selecting = true): void {
		// The rest of what was saved and not shown now is kept for the next launch by the engine.
		const gone = goneSavedWorktrees(saved, state().repositories);
		if (gone.length > 0) engine.forgetSavedSessions(gone).catch(() => {
			// Then they are kept, and the next launch skips them again.
		});
		const jobs = restoreJobs(saved, state().repositories);
		const chips = savedChipsOf(jobs);
		// A worktree whose chip the person already chose keeps their choice.
		const shownSessions = { ...state().shownSessions };
		for (const job of jobs) {
			const shown = shownChipOf(job, chips);
			if (shown !== null && !Object.hasOwn(shownSessions, job.worktreeId)) shownSessions[job.worktreeId] = shown;
		}
		// A snoozed worktree's chips stay asleep, whichever shows (issue 533).
		const snoozed = jobs.filter(job => saved.worktrees[job.worktreeId]?.snoozed === true && !state().snoozed.includes(job.worktreeId)).map(job => job.worktreeId);
		// Read before the update: a worktree whose tab the person already chose keeps it.
		const docs = host.restoreDocs(jobs);
		host.update({ savedChips: [...state().savedChips, ...chips], shownSessions, snoozed: [...state().snoozed, ...snoozed], ...docs.patch });
		host.panes.restore(jobs, docs.idOf);
		host.readRestoredFiles(docs.opened);
		if (selecting && saved.selected !== undefined && selectionFor(state().repositories, saved.selected)) {
			host.select(saved.selected);
			wantTerminalFocus(saved.selected);
		} else wakeShown(selectedId());
	}

	/** The selected worktree's id, or null. */
	function selectedId(): string | null {
		return state().selection?.worktree ?? null;
	}

	/** Only a selection the list moved shows a new chip: a chip left asleep, by a close or a failed start, stays so. */
	function wakeIfMoved(selectedBefore: string | null): void {
		if (selectedId() !== selectedBefore) wakeShown(selectedId());
	}

	/** Start the chip chosen in a worktree if it sleeps and the Workspace tab shows it. Nothing otherwise. */
	function wakeShown(worktreeId: string | null): void {
		// Asks only which tab is chosen, not what is on screen: a board that covers it does not keep the chip asleep.
		if (worktreeId === null || state().tab !== "workspace") return;
		const chip = shownChip(state(), worktreeId);
		// One put to sleep, or of a snoozed worktree, stays asleep until Start or a press that asks for it (issues 533 and 1221).
		if (chip?.kind === "sleeping" && !staysAsleep(state(), chip.chip)) void wakeChip(chip.chip.id);
	}

	/** The chips Wake starts though they are not chosen, by id, while they start. */
	const waking = new Set<string>();

	/** Whether this chip still sleeps and is the one chosen in its worktree, or one Wake starts: the only ones that start when their turn comes. */
	function wantsWaking(chip: SavedChip): boolean {
		if (state().settledChips.includes(chip.id)) return false;
		if (waking.has(chip.id)) return chipsOf(state(), chip.worktree).some(candidate => candidate.kind === "sleeping" && candidate.chip.id === chip.id);
		const shown = shownChip(state(), chip.worktree);
		return shown?.kind === "sleeping" && shown.chip.id === chip.id;
	}

	/** A session running in a snoozed worktree, however it started, wakes the worktree (issue 533). */
	function wakeRunningSnoozes(): void {
		for (const worktreeId of state().snoozed) if (state().terminals.some(session => session.worktree === worktreeId && session.state.kind === "running")) unsnooze(worktreeId);
	}

	/** A snoozed worktree wakes: a session starts in it, or the person asked. The engine forgets it for the save at quit. */
	function unsnooze(worktreeId: string): void {
		if (!state().snoozed.includes(worktreeId)) return;
		host.update({ snoozed: state().snoozed.filter(id => id !== worktreeId) });
		engine.setSnoozed(worktreeId, false).catch(() => {
			// Then the save at quit keeps it snoozed, and it wakes as its chips start.
		});
	}

	/** When each session was last asked about, so showing chips one after another does not ask again and again. */
	const sleepChecked = new Map<string, number>();
	async function checkSleepable(ids: readonly string[], fresh = true): Promise<void> {
		const at = Date.now();
		// Asking reads every session's processes and conversations in the main process: at most every 10 seconds unless a menu opens.
		ids = fresh ? ids : ids.filter(id => at - (sleepChecked.get(id) ?? -Infinity) > 10_000);
		if (ids.length === 0) return;
		for (const id of ids) sleepChecked.set(id, at);
		let answer: Record<string, string | null>;
		try {
			answer = await engine.sleepable([...ids]);
		} catch {
			return;
		}
		const sleepRefusals = { ...state().sleepRefusals };
		for (const id of ids) {
			const reason = answer[id];
			if (typeof reason === "string") sleepRefusals[id] = reason;
			else delete sleepRefusals[id];
		}
		host.update({ sleepRefusals });
	}

	/** Sessions put to sleep were told by the engine, before they close: their chips sleep at once (see `withSleptSessions`). */
	let sleptChips = 0;
	function sessionsSlept(slept: SessionsSlept): void {
		for (const { id } of slept.slept) noteGone(id, "slept");
		const next = withSleptSessions(state(), slept, () => `slept-${sleptChips++}`);
		// Each tab becomes its sleeping chip in its place, before the chips change, so no pane loses it.
		host.panes.slept(slept, next);
		host.update(next);
		// Put to sleep because their programs died (issue 953): say what happened and what can be resumed.
		if (slept.lost !== undefined) host.showToast(lostMessage(slept.lost), true);
	}

	/** Why sessions were not put to sleep, in the pane of their worktree, as a start that failed shows. */
	function keptAwake(outcomes: readonly SleepOutcome[]): void {
		const kept = outcomes.find((outcome): outcome is Extract<SleepOutcome, { outcome: "kept" }> => outcome.outcome === "kept");
		const session = kept && state().terminals.find(candidate => candidate.id === kept.id);
		if (!kept || !session) return;
		host.update({
			terminalProblem: { worktree: terminalKey({ repository: session.repository, worktree: session.path }), agent: null, message: `${session.name} was not put to sleep: ${kept.reason}`, command: null },
			sleepRefusals: { ...state().sleepRefusals, [kept.id]: kept.reason },
		});
	}

	async function sleepSession(id: string): Promise<void> {
		const session = state().terminals.find(candidate => candidate.id === id);
		if (!session || session.state.kind !== "running") return;
		let outcomes: SleepOutcome[];
		try {
			outcomes = await engine.sleepSessions({ sessions: [id] });
		} catch (error) {
			outcomes = [{ id, outcome: "kept", reason: `The app did not hear whether it slept: ${messageOf(error)}` }];
		}
		keptAwake(outcomes);
	}

	/**
	 * Snooze a worktree, and say why it was not: the first session that was
	 * kept awake, or null once it is snoozed. `quiet` keeps that reason out
	 * of the pane, for a run over picked worktrees whose toast names it.
	 */
	async function snoozeWorktree(worktreeId: string, quiet = false): Promise<string | null> {
		if (state().snoozed.includes(worktreeId)) return null;
		const sessions = sessionsOf(state(), worktreeId);
		const running = sessions.filter(session => session.state.kind === "running");
		let outcomes: SleepOutcome[];
		try {
			outcomes = await engine.sleepSessions({ sessions: running.map(session => session.id), snooze: worktreeId });
		} catch (error) {
			outcomes = running.map(session => ({ id: session.id, outcome: "kept", reason: `The app did not hear whether it slept: ${messageOf(error)}` }));
		}
		const kept = outcomes.find((outcome): outcome is Extract<SleepOutcome, { outcome: "kept" }> => outcome.outcome === "kept");
		if (kept) {
			if (quiet) host.update({ sleepRefusals: { ...state().sleepRefusals, [kept.id]: kept.reason } });
			else keptAwake(outcomes);
			return kept.reason;
		}
		// What ended has nothing to bring back: its chip goes, so every chip left sleeps.
		for (const session of sessions) if (session.state.kind !== "running") await closeTerminal(session.id);
		// The engine told the snooze with the sessions; with none running, it is marked here.
		if (!state().snoozed.includes(worktreeId)) host.update({ snoozed: [...state().snoozed, worktreeId] });
		return null;
	}

	/**
	 * Wake a worktree: its sleeping chips start one after another. Answers
	 * why one did not, or null when every one started; a chip that did not
	 * stays asleep, with why in its pane.
	 */
	async function wakeWorktree(worktreeId: string): Promise<string | null> {
		unsnooze(worktreeId);
		const sleeping = chipsOf(state(), worktreeId).flatMap(chip => chip.kind === "sleeping" ? [chip.chip] : []);
		for (const chip of sleeping) waking.add(chip.id);
		let failed = 0;
		try {
			for (const chip of sleeping) {
				if (!wantsWaking(chip)) continue;
				if (await openTerminalInTurn(restoreRequest(chip), undefined, chip) === null) failed++;
			}
		} finally {
			for (const chip of sleeping) waking.delete(chip.id);
		}
		if (failed === 0) return null;
		return failed === 1 ? "A sleeping session did not start; its pane says why." : `${failed} sleeping sessions did not start; their panes say why.`;
	}

	/** What starting a sleeping chip changes: it sleeps no more, and its session takes its place as the chosen chip, if it still was. */
	function wokenChip(chip: SavedChip, session: TerminalSession): Pick<AppState, "settledChips" | "shownSessions" | "unseenSessions"> {
		return {
			settledChips: state().settledChips.includes(chip.id) ? state().settledChips : [...state().settledChips, chip.id],
			shownSessions: state().shownSessions[chip.worktree] === chip.id ? { ...state().shownSessions, [chip.worktree]: session.id } : state().shownSessions,
			unseenSessions: state().unseenSessions.filter(id => id !== session.id),
		};
	}

	/**
	 * Start a sleeping chip's saved session: the agent back in its conversation, or the shell. It starts after any
	 * session already starting in that worktree, and only if it still sleeps and is still the one chosen then. A start
	 * that failed leaves it asleep, with why in the pane, and Start tries again.
	 */
	async function wakeChip(id: string): Promise<void> {
		const chip = state().savedChips.find(candidate => candidate.id === id);
		// One being removed starts nothing, so it is not woken either.
		if (!chip || state().settledChips.includes(id) || state().waitingWakes.includes(id) || !wantsWaking(chip) || isBeingRemoved(state(), chip.repository, chip.path)) return;
		// Starting a chip of a snoozed worktree wakes the worktree (issue 533).
		unsnooze(chip.worktree);
		// Asks only which tab is chosen, as `wakeShown` does: a chip woken on select, which put any board away, takes the keyboard.
		if (state().tab === "workspace" && state().selection?.worktree === chip.worktree) wantTerminalFocus(chip.worktree);
		await openTerminalInTurn(restoreRequest(chip), undefined, chip);
	}

	/**
	 * Start a sleeping chip though it is not the one chosen, as the
	 * Orchestration board does (issue 1229), with `more` on top of its saved
	 * request. Answers the session's id, or null when it did not start.
	 */
	async function wakeFromBoard(id: string, more: Pick<OpenTerminalRequest, "orchestrator">): Promise<string | null> {
		const chip = state().savedChips.find(candidate => candidate.id === id);
		if (!chip || state().settledChips.includes(id)) return null;
		waking.add(id);
		try {
			unsnooze(chip.worktree);
			return await openTerminalInTurn({ ...restoreRequest(chip), ...more }, undefined, chip);
		} finally {
			waking.delete(id);
		}
	}

	/**
	 * Start a chat picked as the orchestrator (issue 1557): `pick` asks for it
	 * in the place of a plain start, for the sleeping chip `chipId`, or a new
	 * chat. Answers why nothing was picked, or null.
	 */
	async function startPicked(request: OpenTerminalRequest, chipId: string | null, pick: () => Promise<PickOrchestratorAnswer>): Promise<string | null> {
		const chip = chipId === null ? undefined : state().savedChips.find(candidate => candidate.id === chipId);
		if (chipId !== null && (chip === undefined || state().settledChips.includes(chipId))) return PICK_CHANGED;
		// Also when nothing was asked, as while another start runs there.
		let refused: string | null = PICK_CHANGED;
		const start = async (): Promise<OpenTerminalResult> => {
			const answer = await pick();
			if (answer.outcome === "picked") {
				refused = null;
				return { outcome: "opened", session: answer.session };
			}
			refused = answer.message;
			return { outcome: "failed", message: answer.message };
		};
		if (chip !== undefined) {
			waking.add(chip.id);
			unsnooze(chip.worktree);
		}
		try {
			await openTerminalInTurn(request, start, chip);
		} finally {
			if (chip !== undefined) waking.delete(chip.id);
		}
		// What asked says why it was refused: the pane does not say it again.
		if (refused !== null && state().terminalProblem?.message === refused) host.update({ terminalProblem: null });
		return refused;
	}

	/** A worktree's sleeping chips go with it: its folder is gone, and nothing of it is saved. */
	function dropSleepingChips(matches: (chip: SavedChip) => boolean): void {
		const sleeping = state().savedChips.filter(chip => !state().settledChips.includes(chip.id) && matches(chip));
		if (sleeping.length === 0) return;
		const gone = new Set(sleeping.map(chip => chip.worktree));
		host.update({ settledChips: [...state().settledChips, ...sleeping.map(chip => chip.id)], snoozed: state().snoozed.filter(id => !gone.has(id)) });
		engine.forgetSavedSessions([...new Set(sleeping.map(chip => chip.worktree))]).catch(() => {
			// Then they are kept, and the next launch skips them again.
		});
	}

	/** The request for a session being answered in each worktree, by `terminalKey`. */
	const askingTerminal = new Map<string, Promise<void>>();
	/** Agents waiting for a setup session to end (`wait_for_setup`), by the setup session's id. */
	const setupEndings = new Map<string, ((exit: number | null) => void)[]>();

	/** How many answers that may bring a session are on their way or being handled. */
	let answers = 0;
	/** The sessions that went while any was, and how, so a late answer does not bring one back. */
	const gone = new Map<string, "closed" | "slept">();

	/** A session ended or was put to sleep. The first way heard stays: a sleep is followed by the session's end. */
	function noteGone(id: string, how: "closed" | "slept"): void {
		if (answers > 0 && !gone.has(id)) gone.set(id, how);
	}

	async function answering(task: () => Promise<void>): Promise<void> {
		answers++;
		try {
			await task();
		} finally {
			if (--answers === 0) gone.clear();
		}
	}

	/** Ask what may start a session, and handle its answer while what went meanwhile is still known. */
	async function whileStarting<T>(ask: () => Promise<T>, handle: (answer: T) => void): Promise<T> {
		let answer!: T;
		await answering(async () => {
			answer = await ask();
			handle(answer);
		});
		return answer;
	}

	/**
	 * The session a start's answer brought, or null when it was closed or put
	 * to sleep before the answer came. One heard of meanwhile is newer than the
	 * answer, so it stands: ended, or setup gone on as a shell (issue 885).
	 */
	function startedSession(session: TerminalSession): TerminalSession | null {
		if (gone.has(session.id)) return null;
		return state().terminals.find(candidate => candidate.id === session.id) ?? session;
	}

	/** Whether a start is being answered in a worktree, named by `terminalKey`. */
	function starting(key: string): boolean {
		return state().operations.some(operation => operation.kind === "open-terminal" && operation.worktree === key);
	}

	/** Ask for a session in a worktree, named by `terminalKey`: it shows as starting, and what starts there in turn waits for the answer. */
	async function askInTurn(key: string, agent: string | null, ask: () => Promise<void>): Promise<void> {
		const asking = answering(() => host.track({ kind: "open-terminal", worktree: key, agent }, ask));
		askingTerminal.set(key, asking);
		try {
			await asking;
		} finally {
			if (askingTerminal.get(key) === asking) askingTerminal.delete(key);
		}
	}

	/**
	 * Start a session as asked, through the engine's `openTerminal` unless `start` asks another way, such as a bot's agent with its prompt.
	 * Answers the id of the session that started, or null. `keep` is a problem its own success leaves in the pane.
	 */
	async function openTerminal(request: OpenTerminalRequest, start: () => Promise<OpenTerminalResult> = () => engine.openTerminal(request), chip?: SavedChip, keep: AppState["terminalProblem"] = null): Promise<string | null> {
		// Nothing new starts in a folder that is being deleted.
		if (isBeingRemoved(state(), request.repository, request.worktree)) return null;
		// A sleeping chip starts only while it is the one chosen, as late as its turn.
		if (!mayStart(chip)) return null;
		if (starting(terminalKey(request))) return null;
		// What did not start, for the problem shown in the pane: the agent, the workflow whose agent it is, setup, or Timber resolving a rebase.
		const agent = request.agent ?? request.multiplexer ?? (request.signIn ? `Sign in to ${request.signIn.agent}` : null) ?? (request.workflowAgent ? requestedWorkflowAgentLabel(request.workflowAgent) : null) ?? timberCommandName(request);
		return startInTurn(request, agent, async () => {
			const result = await start();
			return result.outcome === "opened" ? { session: result.session } : notOpened(result);
		}, chip, keep);
	}

	/**
	 * Ask for a session in the request's worktree, in its turn, and show the
	 * one that started, or why it did not in the pane. `agent` names what was
	 * asked for there. Answers as `openTerminal` does.
	 */
	async function startInTurn(request: Pick<OpenTerminalRequest, "repository" | "worktree" | "timberWorktreeSetup">, agent: string | null, ask: () => Promise<Started>, chip?: SavedChip, keep: AppState["terminalProblem"] = null): Promise<string | null> {
		const key = terminalKey(request);
		let opened: string | null = null;
		await askInTurn(key, agent, async () => {
			let started: Started;
			try {
				started = await ask();
			} catch (error) {
				started = { message: `The app did not hear whether ${agent ?? "the terminal"} started: ${messageOf(error)}`, command: null };
			}
			if (started === null) return;
			if ("session" in started) opened = keepOpened(request, key, started.session, chip, keep);
			else host.update({ terminalProblem: { worktree: key, agent, ...started } });
		});
		return opened;
	}

	/** Whether a request may start now: any request, or a sleeping chip's while it is still the one chosen. */
	function mayStart(chip: SavedChip | undefined): boolean {
		return chip === undefined || wantsWaking(chip);
	}

	/**
	 * A session that started shows, or takes the place of the chip that started
	 * it. Answers its id, also when it was closed or put to sleep before the
	 * answer, as it did start; null when the chip was closed meanwhile, and
	 * then the session is not kept.
	 */
	function keepOpened(request: Pick<OpenTerminalRequest, "timberWorktreeSetup">, key: string, answered: TerminalSession, chip: SavedChip | undefined, keep: AppState["terminalProblem"]): string | null {
		const session = startedSession(answered);
		if (session === null) {
			// Closed, the chip that started it goes too; put to sleep, it is the chip that sleeps.
			if (chip !== undefined && gone.get(answered.id) === "closed") settleChip(chip);
			return answered.id;
		}
		if (chip !== undefined && state().settledChips.includes(chip.id)) {
			// The person closed the chip while it started: the session is not wanted, whatever was heard of it meanwhile.
			host.update({ terminals: withTerminal(state().terminals, session.id, null) });
			void engine.closeTerminal(session.id).catch(() => {
				// The engine reports it as gone when it is.
			});
			return null;
		}
		const problem = state().terminalProblem;
		host.update({
			terminals: withTerminal(state().terminals, session.id, session),
			// What it printed while this answer was on its way counts as seen.
			...(chip === undefined ? shownUnlessAwaited(state(), session) : wokenChip(chip, session)),
			// Setup that did not start stays reported while the agent beside it starts: only another setup answers it.
			terminalProblem: problem !== keep && problem?.worktree === key && (problem.agent !== WORKTREE_SETUP_SESSION_NAME || request.timberWorktreeSetup !== undefined) ? null : problem,
		});
		return session.id;
	}

	/** A chip whose saved session started sleeps no more. */
	function settleChip(chip: SavedChip): void {
		if (!state().settledChips.includes(chip.id)) host.update({ settledChips: [...state().settledChips, chip.id] });
	}

	/** Why a session did not start, and the command that did not run when there was one. A sleeping chip stays asleep, also one whose agent left Settings (issue 1221). */
	function notOpened(result: Exclude<OpenTerminalResult, { outcome: "opened" }>): { message: string; command: string | null } {
		const command = (result.outcome === "not-found" || result.outcome === "failed") && result.command !== undefined ? result.command : null;
		return { message: result.message, command };
	}

	/** The name of the session a request runs a Timber command in: setup, or resolving a paused rebase. Null for anything else. */
	function timberCommandName(request: OpenTerminalRequest): string | null {
		if (request.timberWorktreeSetup) return WORKTREE_SETUP_SESSION_NAME;
		return request.timberRebaseResolve ? REBASE_RESOLVE_SESSION_NAME : null;
	}

	/**
	 * `openTerminal`, after any request already being answered in that
	 * worktree, instead of being dropped as a second click is: what the New
	 * worktree dialog asks for must start even while another session starts.
	 */
	async function openTerminalInTurn(request: OpenTerminalRequest, start?: () => Promise<OpenTerminalResult>, chip?: SavedChip): Promise<string | null> {
		const waiting = chip !== undefined && askingTerminal.has(terminalKey(request)) ? chip.id : null;
		if (waiting !== null) host.update({ waitingWakes: [...state().waitingWakes, waiting] });
		const before = state().terminalProblem;
		// Awaited only when something is being asked for there, so a free worktree starts at once, in this same turn.
		// Not through `terminalTurn`: every waiter would leave it before the first asked, and the others would be dropped.
		for (let busy = askingTerminal.get(terminalKey(request)); busy !== undefined; busy = askingTerminal.get(terminalKey(request))) await busy;
		// Why the start it waited for failed stays in the pane. A wake stops waiting only once its own start is asked, so the pane sees no gap.
		const problem = state().terminalProblem;
		const opening = openTerminal(request, start, chip, waiting !== null && problem !== before ? problem : null);
		if (waiting !== null) host.update({ waitingWakes: state().waitingWakes.filter(id => id !== waiting) });
		return opening;
	}

	/** Once no session is being asked for in the request's worktree. */
	async function terminalTurn(request: OpenTerminalRequest): Promise<void> {
		for (let busy = askingTerminal.get(terminalKey(request)); busy !== undefined; busy = askingTerminal.get(terminalKey(request))) await busy;
	}

	function startSessionsIn(repositoryPath: string, reported: ReportedWorktree, sessions: { setup: boolean; workflow?: string; agent: SessionAgent | null; shell?: boolean }, options: { stay?: boolean } = {}): boolean {
		const worktree = host.listedReported(repositoryPath, reported);
		// Not in the list, for example because reading it again failed: there is no pane to start in.
		if (!worktree) return false;
		const stay = options.stay === true;
		if (!stay) {
			// The person asked for this session, so it takes the keyboard once it shows, also from a dialog that just closed.
			wantTerminalFocus(worktree.id);
			host.showWorkspace();
			host.select(worktree.id);
		}
		// In the background, the pane that would say why a session did not start is not on screen: a toast says it.
		const started = (id: string | null, name: string) => {
			if (stay && id === null) host.showToast(describeNotStartedInBackground(name, worktreeLabel(worktree)), true);
		};
		// The pane gives each session its real size once it shows.
		const request = { repository: repositoryPath, worktree: worktree.path, cols: 80, rows: 24 };
		const agent = sessions.agent;
		const workflow = sessions.workflow ?? null;
		const openSetup = sessions.setup ? async () => {
			const id = await openTerminalInTurn({ ...request, timberWorktreeSetup: workflow === null ? {} : { workflow } });
			started(id, WORKTREE_SETUP_SESSION_NAME);
			return id;
		} : null;
		// One request at a time per worktree, so what follows is asked for once the setup session is there. Setup keeps running.
		if (agent !== null) void startAgentWithSetup(request, worktreeLabel(worktree), agent, { open: openSetup, workflow }, started);
		else void setupThenAgent({ openSetup, hold: null, start: async () => { if (sessions.shell === true) started(await openTerminalInTurn(request), "the terminal"); } });
		return true;
	}

	/**
	 * Start the sessions of `startSessionsIn` that have an agent: setup, then
	 * the agent at once, or, when Timber's agent settings say
	 * `wait_for_setup`, once the setup session ended with exit code 0, and
	 * otherwise a toast says why it did not start. Setup that did not start
	 * holds nothing back (issue 1406): the pane says why it did not. `started`
	 * hears what the agent's start answered, and not when the wait held it back.
	 */
	async function startAgentWithSetup(request: OpenTerminalRequest, label: string, agent: SessionAgent, setup: { open: (() => Promise<string | null>) | null; workflow: string | null }, started: (id: string | null, name: string) => void): Promise<void> {
		const { open } = setup;
		const start = async () => started(await openTerminalInTurn({ ...request, ...agentRequest(agent, state().preferences) }), sessionAgentLabel(agent));
		await setupThenAgent({
			// Setup's end is listened for as soon as it has an id, so one that ends, or is closed, before the settings answer is still heard. Held in an object, so that answering does not wait for it.
			openSetup: open === null ? null : async () => {
				const id = await open();
				return id === null ? null : { ended: setupEnded(id) };
			},
			hold: {
				waits: async () => {
					const rule = await readSetupWait(request.repository);
					return rule !== null && waitsForSetup(rule, setup.workflow);
				},
				until: async ({ ended }) => {
					const name = sessionAgentLabel(agent);
					host.showToast(describeAgentWaiting(name, label));
					await afterSetup(await ended, {
						start,
						heldBack: async reason => {
							// A worktree that is being removed, or is gone, took its setup with it: nothing to say.
							if (!isBeingRemoved(state(), request.repository, request.worktree) && state().repositories.some(repository => repository.path === request.repository && repository.worktrees.some(candidate => candidate.path === request.worktree))) {
								host.showToast(describeAgentHeldBack(name, label, reason), true);
							}
						},
					});
				},
			},
			start,
		});
	}

	async function readSetupWait(repositoryPath: string): Promise<SetupWait | null> {
		const effective = await readEffectiveWith(request => engine.readTimberSettings(request), repositoryPath);
		if (effective === null) {
			host.keepAgentStarts(repositoryPath, undefined);
			return null;
		}
		const rule = setupWaitOf(effective);
		host.update({ setupWaits: { ...state().setupWaits, [repositoryPath]: rule }, agentStarts: { ...state().agentStarts, [repositoryPath]: agentStartsByItself(effective) } });
		return rule;
	}

	/** How a setup session that started ended: its exit code, or null when a signal stopped it or it was closed, also before its start was answered. */
	function setupEnded(id: string): Promise<number | null> {
		const session = state().terminals.find(candidate => candidate.id === id);
		if (session === undefined) return Promise.resolve(null);
		const exit = setupExitOf(session);
		if (exit !== undefined) return Promise.resolve(exit);
		return new Promise(resolve => {
			const waiting = setupEndings.get(id) ?? [];
			setupEndings.set(id, [...waiting, resolve]);
		});
	}

	async function closeTerminal(id: string): Promise<void> {
		const sleeping = state().savedChips.find(chip => chip.id === id);
		if (sleeping !== undefined) {
			// Nothing runs: it is forgotten at once, here and in the save at quit.
			if (state().settledChips.includes(id)) return;
			host.update(withoutSession(state(), id));
			engine.dropSavedSession({ worktree: sleeping.worktree, index: sleeping.index }).catch(() => {
				// Then it comes back at the next launch.
			});
			return;
		}
		if (state().operations.some(operation => operation.kind === "close-terminal" && operation.session === id)) return;
		await host.track({ kind: "close-terminal", session: id }, async () => {
			try {
				await engine.closeTerminal(id);
			} catch {
				// The engine reports the session as gone when it is. Until then it stays, so it can be closed again.
				return;
			}
			noteGone(id, "closed");
			host.update(withoutSession(state(), id));
		});
	}

	async function renameTerminal(id: string, name: string): Promise<boolean> {
		try {
			const session = await engine.renameTerminal(id, name);
			if (!session || !state().terminals.some(candidate => candidate.id === id)) return false;
			host.update({ terminals: withTerminal(state().terminals, id, session) });
			return true;
		} catch {
			return false;
		}
	}

	// Sessions whose parts a pane draws. The engine hears at once about every other part, so it never waits on one.
	const watched = new Map<string, number>();

	function watchTerminal(id: string, draw: (draw: Draw, done: () => void) => void, sized?: (size: { cols: number; rows: number }) => void): () => void {
		const feed = createTerminalFeed();
		let watching = true;
		watched.set(id, (watched.get(id) ?? 0) + 1);
		const show = (next: Draw | null) => {
			if (!watching || next === null) return;
			if (next.data === "" && !next.reset) return engine.drawnTerminal(id, next.seq);
			draw(next, () => engine.drawnTerminal(id, next.seq));
		};
		const stop = engine.onTerminalOutput(part => {
			if (part.id === id) show(feed.receive(part));
		});
		engine.readTerminal(id).then(reading => {
			// The size comes first, so the screen is drawn at the size it was printed for.
			if (reading !== null && watching) sized?.({ cols: reading.cols, rows: reading.rows });
			show(feed.begin(reading));
		}, () => show(feed.begin(null)));
		return () => {
			if (!watching) return;
			watching = false;
			stop();
			const count = (watched.get(id) ?? 1) - 1;
			if (count > 0) watched.set(id, count);
			else watched.delete(id);
		};
	}

	const prompted = createPromptedStarts(host, { starting, askInTurn, startInTurn, whileStarting, startedSession });

	/** A session the engine reported changed or ended, given how it was before. The state already has the change. */
	function sessionChanged(change: TerminalChange, before: TerminalSession | undefined): void {
		settleSetupEnding(change);
		if (change.session === null) {
			noteGone(change.id, "closed");
			prompted.forget(change.id);
			return;
		}
		// A new agent's prompt went, or could not: say so, since the person may be looking elsewhere.
		const prompt = change.session.prompt;
		if (prompt && before?.prompt?.state === "pending" && prompt.state !== "pending") prompted.promptWent(change.session, prompt);
	}

	/** An agent waiting for this setup session hears how it ended: its exit code, or null when it was closed or a signal stopped it. */
	function settleSetupEnding(change: TerminalChange): void {
		const waiting = setupEndings.get(change.id);
		// Setup that went on as a shell ended too (`endedSetup`, issue 885).
		const exit = change.session === null ? null : setupExitOf(change.session);
		if (waiting === undefined || exit === undefined) return;
		setupEndings.delete(change.id);
		for (const resolve of waiting) resolve(exit);
	}

	function terminalOutput(part: TerminalOutput): void {
		if (!watched.has(part.id)) engine.drawnTerminal(part.id, part.seq);
		// A chip marks a session that printed while it was not on screen.
		if (part.data === "" || state().unseenSessions.includes(part.id) || (state().computer === null && sessionShown(host.onScreen())?.id === part.id)) return;
		if (state().terminals.some(session => session.id === part.id)) host.update({ unseenSessions: [...state().unseenSessions, part.id] });
	}

	/** The first list of sessions is in: the saved sessions show once the list of worktrees is read too. */
	function listed(): void {
		terminalsListed = true;
		restoreOnce();
	}

	return {
		openTerminal, openTerminalInTurn, terminalTurn, startSessionsIn, readSetupWait, sessionChanged, whileStarting, startedSession,
		startChop: prompted.startChop, sendChop: prompted.sendChop, whyNoPasteAgentNow: prompted.whyNoPasteAgentNow, startPasteAgent: prompted.startPasteAgent, pasteInto: prompted.pasteInto,
		closeTerminal, closeTerminalsOf, endOrphanTerminals, renameTerminal, watchTerminal, terminalOutput,
		listed, restoreOnce, showAsleep, sessionsSlept, savedSessionsHandedOver,
		wakeShown, wakeIfMoved, wakeRunningSnoozes, wakeChip, wakeFromBoard, startPicked, wakeWorktree, checkSleepable, sleepSession, snoozeWorktree, dropSleepingChips, holdChips,
	};
}
