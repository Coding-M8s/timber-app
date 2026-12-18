import { COMMIT_ARGUMENTS, COMMIT_COMMAND_LINE, type CommitResult } from "../../shared/commit-staged";
import { type DiscardPlan, type DiscardResult, discardCommand, discardPaths, fileDiscardable } from "../../shared/discard-files";
import type { Engine } from "../../shared/engine";
import { type FileChange, type FileChangeTarget, sameFileChange } from "../../shared/file-changes";
import { type GitCommand, type IndexAction, type IndexWriteResult, canWriteIndex, describeGitCommand, indexCommand } from "../../shared/index-writes";
import { filterFiles, listedOrder } from "../changes-format";
import { latestRead } from "./latest-read";
import { type AppState, type ChangesView, writesWait } from "./state";

/*
 * The Changes view's reads and writes, and the order between them: the
 * latest read of the list and of a diff wins; a stage, unstage, or discard
 * settles at the first read of the list that began after it ended, which
 * moves a diff tab to the file's new entry and tells the list where the
 * keyboard goes; and every write runs, then reads the list again, through
 * one path. The command a button's tooltip shows and the command a write
 * sends come from the same functions here. The store composes it (see
 * ./store.ts); ../components/ChangesList.tsx only draws.
 */

/** What the module asks of the engine. */
export type ChangesEngine = Pick<Engine, "stageFiles" | "unstageFiles" | "discardFiles" | "commitStaged">;

/** What the store gives the module. */
export interface ChangesHost {
	engine: ChangesEngine;
	state(): Pick<AppState, "changes" | "commitRuns" | "changeFilters" | "repositories">;
	update(patch: Partial<AppState>): void;
	/** Read the list of a worktree again, as the store's `readChanges` does. */
	readAgain(repository: string, worktreeId: string): Promise<void>;
	/** What to say when the engine did not answer about `what`. */
	unheard(what: string, error: unknown): string;
}

/** A read of the list that started: whether it is still the one to show, and what a good answer settles. */
export interface ListRead {
	/** Whether no newer read of the list started since, and the view still shows the worktree. */
	current(): boolean;
	/**
	 * Settle a good answer: the paths of the last stage, unstage, or discard
	 * when this read is the first to start after it ended (else none), and
	 * the count of writes settled so far. Call it once, only for a current
	 * read that worked: a failed read leaves the write for the next one.
	 */
	settle(files: readonly FileChange[]): { moved: readonly string[]; settledWrites: number };
}

/** A stage or unstage, as it is sent: its files and the command the list shows for them. */
export interface IndexWritePlan {
	targets: FileChangeTarget[];
	command: GitCommand;
}

/** A discard, as it is sent: its files and the command the list shows for them, or why none fits. */
export interface DiscardFilesPlan {
	targets: FileChangeTarget[];
	planned: DiscardPlan;
}

/** The command a stage or unstage of `files` runs, for the tooltip and for the request alike. */
export function shownIndexCommand(view: Pick<ChangesView, "hasCommit">, action: IndexAction, files: readonly FileChangeTarget[]): GitCommand {
	return indexCommand(action, files, view.hasCommit);
}

/** The command a discard of `files` runs, or why none fits, for the tooltip, the dialog, and the request alike. */
export function shownDiscardPlan(view: Pick<ChangesView, "hasCommit"> | null, files: readonly FileChangeTarget[]): DiscardPlan {
	return discardCommand(files, view?.hasCommit ?? true);
}

const targetsOf = (files: readonly FileChangeTarget[]): FileChangeTarget[] => files.map(file => ({ area: file.area, path: file.path, previousPath: file.previousPath }));
const listed = (view: ChangesView, files: readonly FileChangeTarget[]) => files.every(file => view.files!.some(candidate => sameFileChange(candidate, file)));
const writable = (view: ChangesView | null, files: readonly FileChangeTarget[]): view is ChangesView & { files: readonly FileChange[] } => view?.files != null && view.compared === "uncommitted" && files.length > 0;

/** The stage or unstage of `files` as it would be sent, or null outside Uncommitted or for a file not listed in a group that takes `action`. */
export function indexWritePlan(view: ChangesView | null, action: IndexAction, files: readonly FileChangeTarget[]): IndexWritePlan | null {
	if (!writable(view, files)) return null;
	const targets = targetsOf(files);
	if (!targets.every(file => canWriteIndex(action, file.area)) || !listed(view, targets)) return null;
	return { targets, command: shownIndexCommand(view, action, targets) };
}

/** The discard of `files` as it would be sent, or null outside Uncommitted or for a file not listed now in a group that can be discarded. */
export function discardFilesPlan(view: ChangesView | null, files: readonly FileChangeTarget[]): DiscardFilesPlan | null {
	if (!writable(view, files)) return null;
	const targets = targetsOf(files);
	if (!targets.every(file => fileDiscardable(file, view.hasCommit)) || !listed(view, targets)) return null;
	return { targets, planned: shownDiscardPlan(view, targets) };
}

/** The paths a stage or unstage moves: a rename's old path too. */
const indexMovedPaths = (targets: readonly FileChangeTarget[]) => targets.flatMap(file => (file.previousPath === null ? [file.path] : [file.path, file.previousPath]));

/** Where the keyboard was when a write began: the first file it names, and where it stood in the list as shown. */
interface Follow {
	path: string;
	index: number;
}

/** The last stage, unstage, or discard, waiting for the first read of the list that starts after it ended. */
interface Move {
	worktree: string;
	paths: readonly string[];
	follow: Follow | null;
}

/** What one write does around the engine call: what it moves, where the keyboard follows, and how the list is read again. */
interface WriteThenRead {
	worktree: string;
	/** The paths the write moves, or null for a commit, which moves nothing and leaves the keyboard where it is. */
	paths: readonly string[] | null;
	follow: Follow | null;
	reread: () => Promise<unknown>;
}

export function createChangesView(host: ChangesHost) {
	const listReads = latestRead();
	const diffReads = latestRead();
	let move: Move | null = null;
	let settledWrites = 0;
	// The file the keyboard goes to, once the read after a write settled, until the list takes it.
	let keyboard: { worktree: string; file: FileChangeTarget } | null = null;

	/** The files of `view` as the list shows them: in its order, through the worktree's filter. */
	function shownOrder(worktree: string, files: readonly FileChange[]): FileChange[] {
		return filterFiles(listedOrder(files), host.state().changeFilters[worktree] ?? "");
	}

	function followOf(view: ChangesView & { files: readonly FileChange[] }, first: FileChangeTarget): Follow {
		return { path: first.path, index: Math.max(0, shownOrder(view.worktree, view.files).findIndex(file => sameFileChange(file, first))) };
	}

	/** Where the keyboard goes once `files` are listed: the file in its new group, else whatever took its place, as the list shows them. */
	function keyboardAfter(worktree: string, follow: Follow, files: readonly FileChange[]): typeof keyboard {
		const order = shownOrder(worktree, files);
		const next = order.find(file => file.path === follow.path) ?? order[Math.min(follow.index, order.length - 1)];
		return next ? { worktree, file: targetsOf([next])[0]! } : null;
	}

	function worktreePath(repository: string, worktreeId: string): string | null {
		return host.state().repositories.find(candidate => candidate.path === repository)?.worktrees.find(candidate => candidate.id === worktreeId)?.path ?? null;
	}

	function startListRead(worktreeId: string): ListRead {
		const read = listReads.begin();
		// The list of another worktree shows now: the keyboard no longer follows a write in this one. Its files still move on return.
		// Changed in place, not copied: a read in progress takes the move only while it is the same object.
		if (move !== null && move.worktree !== worktreeId) move.follow = null;
		if (keyboard !== null && keyboard.worktree !== worktreeId) keyboard = null;
		// Only a read that started after the write ended takes its move.
		const after = move;
		return {
			current: () => read.latest() && host.state().changes?.worktree === worktreeId,
			settle(files) {
				const taken = move !== null && move === after && move.worktree === worktreeId ? move : null;
				if (taken === null) return { moved: [], settledWrites: host.state().changes?.settledWrites ?? 0 };
				move = null;
				if (taken.follow !== null) keyboard = keyboardAfter(worktreeId, taken.follow, files);
				return { moved: taken.paths, settledWrites: ++settledWrites };
			},
		};
	}

	/** Start a read of a diff: the returned check is true while no newer one started. */
	function startDiffRead(): () => boolean {
		const read = diffReads.begin();
		return () => read.latest();
	}

	/** The file the keyboard goes to in the list showing now, taken once; null when there is none. */
	function takeKeyboard(): FileChangeTarget | null {
		const taken = keyboard;
		keyboard = null;
		return taken !== null && taken.worktree === host.state().changes?.worktree ? taken.file : null;
	}

	/** Run one write, then, whatever came of it, mark what it moved for the next read and read the list again. */
	async function writeThenRead<R>(run: () => Promise<R>, then: WriteThenRead): Promise<R> {
		const result = await run();
		if (then.paths !== null) {
			move = { worktree: then.worktree, paths: then.paths, follow: then.follow };
			keyboard = null;
		}
		await then.reread();
		return result;
	}

	/** The listed view and the worktree's path for a write, or null while another write runs or for an unlisted worktree. */
	function writeTarget(): { view: ChangesView & { files: readonly FileChange[] }; path: string } | null {
		const view = host.state().changes;
		if (view?.files == null || writesWait(host.state(), view)) return null;
		const path = worktreePath(view.repository, view.worktree);
		return path === null ? null : { view: view as ChangesView & { files: readonly FileChange[] }, path };
	}

	/** Mark the view writing, and forget the worktree's last commit, in one update. */
	function startWriting(view: ChangesView): void {
		const { commitRuns } = host.state();
		const run = commitRuns[view.worktree];
		host.update({ changes: { ...view, writing: true }, ...(run?.committed ? { commitRuns: { ...commitRuns, [view.worktree]: { ...run, committed: null } } } : {}) });
	}

	/** End the view's write while it still shows the worktree. */
	function endWriting(worktree: string, change: Partial<ChangesView>): void {
		const now = host.state().changes;
		if (now?.worktree === worktree) host.update({ changes: { ...now, writing: false, ...change } });
	}

	/**
	 * Stage or unstage files of the Uncommitted list with the command the list
	 * shows for them, then read the list again. Null, with nothing sent, when
	 * the plan refuses, while another write runs, or for an unlisted worktree.
	 */
	async function writeIndex(action: IndexAction, files: readonly FileChangeTarget[]): Promise<IndexWriteResult | null> {
		const plan = indexWritePlan(host.state().changes, action, files);
		const write = plan === null ? null : writeTarget();
		if (plan === null || write === null) return null;
		const { view: listedView, path } = write;
		startWriting(listedView);
		return writeThenRead(async () => {
			const request = { repository: listedView.repository, worktree: path, files: plan.targets, shown: plan.command.args };
			let result: IndexWriteResult;
			try {
				result = await (action === "stage" ? host.engine.stageFiles(request) : host.engine.unstageFiles(request));
			} catch (error) {
				result = { outcome: "failed", command: describeGitCommand(plan.command), message: host.unheard(action === "stage" ? "staging" : "unstaging", error) };
			}
			endWriting(listedView.worktree, { writeProblem: result.outcome === "written" ? null : { action, command: result.outcome === "failed" ? result.command : null, message: result.message } });
			return result;
		}, { worktree: listedView.worktree, paths: indexMovedPaths(plan.targets), follow: followOf(listedView, plan.targets[0]!), reread: () => host.readAgain(listedView.repository, listedView.worktree) });
	}

	/**
	 * Discard files of one group of the Uncommitted list with the command the
	 * list shows for them, then read the list again. `written` runs once Git
	 * discarded them, before the read, with the worktree's path and the paths
	 * discarded. Null as for `writeIndex`; a refusal when no command fits.
	 */
	async function discardFiles(files: readonly FileChangeTarget[], written: (worktreePath: string, paths: readonly string[]) => void): Promise<DiscardResult | null> {
		const plan = discardFilesPlan(host.state().changes, files);
		const write = plan === null ? null : writeTarget();
		if (plan === null || write === null) return null;
		const { view: listedView, path } = write;
		const { planned, targets } = plan;
		if (!planned.ok) return { outcome: "refused", message: planned.message };
		startWriting(listedView);
		const paths = discardPaths(targets);
		return writeThenRead(async () => {
			let result: DiscardResult;
			try {
				result = await host.engine.discardFiles({ repository: listedView.repository, worktree: path, files: targets, shown: planned.command.args });
			} catch (error) {
				result = { outcome: "failed", command: describeGitCommand(planned.command), message: host.unheard("the discard", error) };
			}
			// A failure shows in the dialog, which stays open; an earlier stage's alert goes once a write works.
			endWriting(listedView.worktree, result.outcome === "written" ? { writeProblem: null } : {});
			if (result.outcome === "written") written(path, paths);
			return result;
		}, { worktree: listedView.worktree, paths, follow: followOf(listedView, targets[0]!), reread: () => host.readAgain(listedView.repository, listedView.worktree) });
	}

	/**
	 * Commit what is staged in `worktreeId`, at `worktreePath`, with `message`, then read its list
	 * again while it still shows, and the repository (`reload`), together.
	 * `ended` hears the result before the reads. A commit moves no file, so
	 * the keyboard stays where it is.
	 */
	function commitStaged(repository: string, worktreeId: string, path: string, message: string, ended: (result: CommitResult) => void, reload: () => Promise<unknown>): Promise<CommitResult> {
		return writeThenRead(async () => {
			let result: CommitResult;
			try {
				result = await host.engine.commitStaged({ repository, worktree: path, message, shown: [...COMMIT_ARGUMENTS] });
			} catch (error) {
				result = { outcome: "failed", command: COMMIT_COMMAND_LINE, message: host.unheard("the commit", error) };
			}
			ended(result);
			return result;
		}, {
			worktree: worktreeId,
			paths: null,
			follow: null,
			// The list at once while it shows, and the repository for the row's counts. Another worktree's list is read when it shows again.
			reread: () => Promise.all([host.state().changes?.worktree === worktreeId ? host.readAgain(repository, worktreeId) : null, reload()]),
		});
	}

	return { startListRead, startDiffRead, takeKeyboard, writeIndex, discardFiles, commitStaged };
}
