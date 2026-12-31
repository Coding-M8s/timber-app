import { COMMIT_ARGUMENTS, COMMIT_COMMAND_LINE, type CommitResult } from "../../shared/commit-staged";
import type { FinishOperationRequest, FinishOperationResult, ResolveConflictRequest, ResolveConflictResult } from "../../shared/conflicts";
import { type DiscardPlan, type DiscardResult, discardCommand, discardPaths, fileDiscardable } from "../../shared/discard-files";
import type { Engine } from "../../shared/engine";
import type { StashResult } from "../../shared/stash-files";
import { type StashAction, type StashActionResult, type StashRef, describeStashCommands, planStashAction, shownStashCommands } from "../../shared/stash-actions";
import { type Comparison, type FileChange, type FileChangeTarget, type FileChangesResult, type FileDiff, sameFileChange } from "../../shared/file-changes";
import { type GitCommand, type IndexAction, type IndexWriteResult, describeGitCommand, fileIndexWritable, indexCommand } from "../../shared/index-writes";
import { chosenComparison } from "../../shared/layout";
import { markOutdated } from "../../shared/review";
import type { WorktreeFileResult } from "../../shared/worktree-files";
import { filterFiles, listedOrder } from "../changes-format";
import { holdsDraft } from "../diff-draft";
import { changesAfterRead, diffTabsAfterRead, emptyChanges, keptList, readChangedNothing, sameJson } from "./changes-read";
import { type JudgedDiff, judgeDiff, mayHaveUnstaged, mayReadUnchanged } from "./judged-diff";
import { latestRead } from "./latest-read";
import { type AppState, type ChangesView, type DiffTab, type Operation, type ReadChangesOptions, readsQuietly, viewedKey, writesWait } from "./state";

/*
 * The Changes view's reads and writes, and the order between them: the
 * latest read of the list and of a diff wins; a stage, unstage, discard, or kept side of a conflict
 * settles at the first read of the list that began after it ended, which
 * moves a diff tab to the file's new entry and tells the list where the
 * keyboard goes; and every write runs, then reads the list again, through
 * one path. The command a button's tooltip shows and the command a write
 * sends come from the same functions here. It is the only writer of
 * `changes`; a read also writes what follows from the list it got: the
 * worktree's diff tabs, its viewed marks, and its notes marked outdated.
 * The store composes it (see ./store.ts) and keeps the choice of diff tab
 * and pane; ../components/ChangesList.tsx only draws.
 */

/** What the module asks of the engine. */
export type ChangesEngine = Pick<Engine, "readFileChanges" | "readFileDiff" | "readWorktreeFile" | "stageFiles" | "unstageFiles" | "discardFiles" | "stashFiles" | "stashAction" | "commitStaged" | "resolveConflict" | "finishOperation">;

/** What the store gives the module. */
export interface ChangesHost {
	engine: ChangesEngine;
	state(): Pick<AppState, "changes" | "commitRuns" | "changeFilters" | "repositories" | "layout" | "diffs" | "files" | "shownDocs" | "viewed" | "reviews">;
	update(patch: Partial<AppState>): void;
	/** Run `task` as `operation`, so the window shows it is busy. */
	track(operation: Operation, task: () => Promise<void>): Promise<void>;
	/** The tabs of a worktree in sight in a pane. */
	visibleTabs(worktreeId: string): readonly string[];
	/** What closing these tabs changes. */
	closedDocs(ids: readonly string[]): Partial<AppState>;
	/** What to say when the engine did not answer about `what`. */
	unheard(what: string, error: unknown): string;
}

/** A read of the list that started: whether it is still the one to show, and what a good answer settles. */
interface ListRead {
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
	if (!targets.every(file => fileIndexWritable(action, file)) || !listed(view, targets)) return null;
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
	/**
	 * Repositories reloaded because the person asked (their own reload, or Refresh), whose next read of the
	 * changes is part of that refresh and shows it. A reload the file watch started leaves no mark.
	 */
	const loudFollow = new Set<string>();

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

	/**
	 * A file's diff read again, with its lines on disk where they are its new
	 * side (see ../diff-unchanged.ts), and the diff its notes are judged
	 * against: filled with the unchanged lines, so a note on one is not
	 * outdated, or null when the file should have been read and could not
	 * be checked, so nothing is judged until the next read. `listed` is the
	 * file's comparison as listed, when the window has it: without it, only
	 * a file whose diff compares with the disk is read. A staged file that
	 * also has unstaged edits is read with them, unless `stagedOnly`, whose
	 * diff judges no notes: its text is older than the file.
	 */
	async function readJudgedDiff(repository: string, worktree: string, comparison: Comparison, file: FileChangeTarget, listed: readonly FileChange[] | null, stagedOnly = false): Promise<JudgedDiff> {
		const withUnstaged = !stagedOnly && comparison === "uncommitted" && mayHaveUnstaged(file, listed);
		const mayRead = withUnstaged || mayReadUnchanged(file, listed);
		const readText = async (): Promise<WorktreeFileResult | null> => {
			try {
				return await host.engine.readWorktreeFile({ repository, worktree, path: file.path });
			} catch {
				return null;
			}
		};
		const [answer, read] = await Promise.all([host.engine.readFileDiff({ repository, worktree, compare: comparison, file, ...(withUnstaged ? { withUnstaged } : {}) }), mayRead ? readText() : Promise.resolve(null)]);
		const judgedDiff = judgeDiff(answer, read, mayRead, listed);
		return stagedOnly && listed !== null && mayHaveUnstaged(file, listed) ? { ...judgedDiff, judged: null } : judgedDiff;
	}

	/** Mark the notes on a file outdated when its diff, read again, no longer has their lines as they were. */
	function markNotes(worktreeId: string, comparison: Comparison, file: FileChangeTarget, diff: FileDiff): void {
		const { reviews } = host.state();
		const notes = reviews[worktreeId];
		if (!notes) return;
		const marked = markOutdated(notes, comparison, file, diff);
		if (marked !== notes) host.update({ reviews: { ...reviews, [worktreeId]: marked } });
	}

	/** The view while it shows `worktreeId` with `file` selected, else null. */
	function selecting(worktreeId: string, file: FileChangeTarget): ChangesView | null {
		const now = host.state().changes;
		return now?.worktree === worktreeId && now.selected !== null && sameFileChange(now.selected, file) ? now : null;
	}

	/** Read the diff of `file`, selected in `view`: its notes are judged whatever came since, and it shows only while it is still the latest and selected. */
	async function readDiff(view: ChangesView, file: FileChangeTarget, path: string): Promise<void> {
		const ticket = diffReads.begin();
		const comparison = view.compared ?? "uncommitted";
		const stagedOnly = Object.values(host.state().diffs).some(tab => tab.worktree === view.worktree && tab.stagedOnly === true && sameFileChange(tab.file, file));
		let read!: JudgedDiff;
		await host.track({ kind: "read-diff", worktree: view.worktree }, async () => {
			read = await readJudgedDiff(view.repository, path, comparison, file, view.files, stagedOnly);
		});
		const { answer, unchanged, judged } = read;
		if (judged !== null && view.compared !== null) markNotes(view.worktree, view.compared, file, judged);
		const now = selecting(view.worktree, file);
		if (!ticket.latest() || now === null) return;
		// The same diff again leaves the view as it is, so the diff pane is not drawn again.
		if (sameJson(now.diff, answer) && sameJson(now.unchanged, unchanged)) return;
		host.update({ changes: { ...now, diff: answer, unchanged } });
	}

	/**
	 * The diff tab whose diff a list read reads: the one of the file read
	 * already while it is in sight, else the one that shows, else one shown
	 * in a pane, else the one of the file read already.
	 */
	function readDiffTab(worktreeId: string, view: ChangesView): DiffTab | undefined {
		const { diffs, shownDocs } = host.state();
		const tabs = Object.values(diffs).filter(tab => tab.worktree === worktreeId);
		const selected = view.selected;
		const visible = [shownDocs[worktreeId], ...host.visibleTabs(worktreeId)];
		const reading = selected === null ? undefined : tabs.find(tab => sameFileChange(tab.file, selected));
		if (reading && visible.includes(reading.id)) return reading;
		return visible.flatMap(id => tabs.filter(tab => tab.id === id))[0] ?? reading;
	}

	/** The viewed files of a worktree after its list in `comparison` was read again: those whose version changed, or that left the list, go. */
	function keptViewed(worktreeId: string, comparison: Comparison, files: readonly FileChange[]): AppState["viewed"] {
		const { viewed } = host.state();
		const marked = viewed[worktreeId];
		if (!marked) return viewed;
		const prefix = `${comparison}\0`;
		const listed = new Map(files.map(file => [viewedKey(comparison, file), file.version]));
		const kept = Object.fromEntries(Object.entries(marked).filter(([key, version]) => !key.startsWith(prefix) || listed.get(key) === version));
		return Object.keys(kept).length === Object.keys(marked).length ? viewed : { ...viewed, [worktreeId]: kept };
	}

	/** Ask the engine for the changed files of a worktree, in the comparison chosen for it. A quiet read is not an operation, so it draws nothing. */
	async function askList(repository: string, worktreeId: string, path: string, quiet: boolean): Promise<FileChangesResult> {
		const compare = chosenComparison(host.state().layout, worktreeId);
		let answer!: FileChangesResult;
		const ask = async () => {
			answer = await host.engine.readFileChanges({ repository, worktree: path, compare });
		};
		if (quiet) await ask();
		else await host.track({ kind: "read-changes", worktree: worktreeId }, ask);
		return answer;
	}

	/** Show a good answer of a current read: it settles, the diff tabs follow their files, and viewed marks of changed files go. The view shown and the file whose diff to read come back. */
	function showList(view: ChangesView, answer: Extract<FileChangesResult, { outcome: "read" }>, read: ListRead): { next: ChangesView; selected: FileChangeTarget | null } {
		const worktreeId = view.worktree;
		// Only one diff tab's diff is read: nothing is read for a file no tab shows.
		const open = readDiffTab(worktreeId, view);
		const { moved, settledWrites: settled } = read.settle(answer.files);
		const held = (tab: Pick<DiffTab, "worktree" | "file">) => holdsDraft(host.state().files, tab);
		const after = changesAfterRead(view, answer, open, moved, settled, open !== undefined && held(open));
		const next = keptList(view, after.next);
		// A viewed file whose diff changed since, or that left the list, is no longer viewed.
		const viewed = keptViewed(worktreeId, answer.compared, answer.files);
		if (viewed !== host.state().viewed) host.update({ viewed });
		// Each diff tab follows its file to its new entry; one whose file is no longer changed has nothing to show, and closes.
		const tabs = diffTabsAfterRead(host.state().diffs, worktreeId, answer.files, moved, held);
		const closing = host.closedDocs(tabs.closed);
		// The same answer leaves the view as it was, so an open dialog and the rows are not drawn again.
		if (tabs.diffs !== undefined || !readChangedNothing(view, next)) host.update({ ...closing, ...(tabs.diffs !== undefined ? { diffs: tabs.diffs } : {}), changes: next });
		return { next, selected: after.selected };
	}

	/** Begin a read of the list: its ticket, whether it draws nothing, and the view started afresh for another worktree. */
	function beginRead(repository: string, worktreeId: string, options: ReadChangesOptions): { ticket: ListRead; quiet: boolean } {
		// A write settles at the first read of the list that starts after it ended, whichever asked for it.
		const ticket = startListRead(worktreeId);
		// Whether the person asked for what this read follows (see `askedFor`); read before the view is touched.
		const asked = loudFollow.delete(repository);
		const before = host.state().changes;
		const quiet = options.follows === true && readsQuietly(before, worktreeId, asked);
		if (before?.worktree !== worktreeId || before.repository !== repository) host.update({ changes: emptyChanges(repository, worktreeId) });
		return { ticket, quiet };
	}

	/**
	 * Read the changed files of a worktree into `changes`, then the diff of
	 * its diff tab's file. Another worktree starts the view afresh. A read
	 * that follows a reload the file watch started draws nothing (see
	 * `readsQuietly`). The latest read wins; a failed one keeps the last
	 * good list beside its reason, and settles nothing.
	 */
	async function read(repository: string, worktreeId: string, options: ReadChangesOptions = {}): Promise<void> {
		const path = worktreePath(repository, worktreeId);
		if (path === null) return;
		const { ticket, quiet } = beginRead(repository, worktreeId, options);
		const answer = await askList(repository, worktreeId, path, quiet);
		const view = host.state().changes;
		if (!ticket.current() || view?.worktree !== worktreeId) return;
		if (answer.outcome !== "read") {
			host.update({ changes: { ...view, problem: answer.message } });
			return;
		}
		const { next, selected } = showList(view, answer, ticket);
		if (selected) await readDiff(next, selected, path);
	}

	/**
	 * Read the list of the worktree the view shows afresh, as for another
	 * comparison or a new base: nothing of the old list shows meanwhile.
	 * `also` goes in the same update. Nothing for a worktree not shown.
	 */
	async function readAfresh(repository: string, worktreeId: string, also: Partial<AppState> = {}): Promise<void> {
		const view = host.state().changes;
		if (view?.worktree !== worktreeId || view.repository !== repository) return;
		host.update({ ...also, changes: { ...view, files: null, more: false, compared: null, problem: null, selected: null, diff: null, unchanged: null } });
		await read(repository, worktreeId);
	}

	/**
	 * Select a file of the list shown and read its diff, with `also` in the
	 * same update; the file selected already with its diff is not read
	 * again. Null drops the selection and its diff. The store has checked
	 * the file is listed and chosen the diff tab that shows it.
	 */
	async function selectFile(file: FileChangeTarget | null, also: Partial<AppState> = {}): Promise<void> {
		const view = host.state().changes;
		if (view === null) return;
		// Synchronous up to here for null: the store reads the tabs right after.
		if (file === null) return host.update({ ...also, changes: { ...view, selected: null, diff: null, unchanged: null } });
		const path = worktreePath(view.repository, view.worktree);
		if (path === null) return;
		const selected = targetsOf([file])[0]!;
		if (view.selected && sameFileChange(view.selected, selected) && view.diff !== null) return host.update(also);
		const next: ChangesView = { ...view, selected, diff: null, unchanged: null };
		host.update({ ...also, changes: next });
		await readDiff(next, selected, path);
	}

	/** Read the selected file's diff afresh, with `also` in the same update, as when its tab shows only what is staged, or no longer. */
	async function readDiffAfresh(also: Partial<AppState>): Promise<void> {
		const view = host.state().changes;
		const path = view === null ? null : worktreePath(view.repository, view.worktree);
		if (view === null || view.selected === null || path === null) return host.update(also);
		const next: ChangesView = { ...view, diff: null, unchanged: null };
		host.update({ ...also, changes: next });
		await readDiff(next, view.selected, path);
	}

	/** Read a noted file's diff again and mark its notes outdated when their lines changed; a diff not heard leaves them as they were. */
	async function checkNotes(repository: string, worktreeId: string, comparison: Comparison, file: FileChangeTarget): Promise<void> {
		const path = worktreePath(repository, worktreeId);
		if (path === null) return;
		const view = host.state().changes;
		const listed = view?.worktree === worktreeId && view.compared === comparison ? view.files : null;
		const { judged } = await readJudgedDiff(repository, path, comparison, file, listed);
		if (judged !== null) markNotes(worktreeId, comparison, file, judged);
	}

	/** The person asked for a reload of `repository`: the next read of its changes is part of it, and shows. */
	function askedFor(repository: string): void {
		loudFollow.add(repository);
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
		}, { worktree: listedView.worktree, paths: indexMovedPaths(plan.targets), follow: followOf(listedView, plan.targets[0]!), reread: () => read(listedView.repository, listedView.worktree) });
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
		}, { worktree: listedView.worktree, paths, follow: followOf(listedView, targets[0]!), reread: () => read(listedView.repository, listedView.worktree) });
	}

	/**
	 * Stash `files` of the Uncommitted list, as `filesToStash` gave them when
	 * `shown` was made, then read the list again. `saved` runs once a stash
	 * was, or may have been, saved, before the read. Null as for `writeIndex`.
	 */
	async function stashFiles(files: readonly FileChange[], message: string, shown: string[][], saved: (worktreePath: string, paths: readonly string[]) => void): Promise<StashResult | null> {
		const write = files.length === 0 ? null : writeTarget();
		if (write === null) return null;
		const { view: listedView, path } = write;
		startWriting(listedView);
		const paths = indexMovedPaths(files);
		return writeThenRead(async () => {
			let result: StashResult;
			try {
				result = await host.engine.stashFiles({ repository: listedView.repository, worktree: path, files: targetsOf(files), message, shown });
			} catch (error) {
				result = { outcome: "saved-not-cleared", command: "git stash store", message: `${host.unheard("the stash", error)} It may have been saved: look at Stashes before you try again.` };
			}
			endWriting(listedView.worktree, result.outcome === "written" ? { writeProblem: null } : {});
			if (result.outcome === "written" || result.outcome === "saved-not-cleared") saved(path, paths);
			return result;
		}, { worktree: listedView.worktree, paths, follow: followOf(listedView, files[0]!), reread: () => read(listedView.repository, listedView.worktree) });
	}

	/**
	 * Pop, Apply, or Drop a stash in `worktreeId`, which the view must show,
	 * with Uncommitted or Base, then read the list and the repository again.
	 * `ended` hears the result before the reads. Null as for
	 * `writeIndex`.
	 */
	async function stashAction(worktreeId: string, action: StashAction, stash: StashRef, ended: (result: StashActionResult) => void, reload: () => Promise<unknown>): Promise<StashActionResult | null> {
		const write = writeTarget();
		if (write === null || write.view.worktree !== worktreeId) return null;
		const { view, path } = write;
		startWriting(view);
		return writeThenRead(async () => {
			let result: StashActionResult;
			try {
				result = await host.engine.stashAction({ repository: view.repository, worktree: path, action, stash, shown: shownStashCommands(action, stash) });
			} catch (error) {
				const command = describeStashCommands(planStashAction(action, stash).commands);
				result = { outcome: "failed", command, message: `${host.unheard("the stash", error)} It may have run: look at Changes and Stashes before you try again.`, unsure: true };
			}
			endWriting(view.worktree, result.outcome === "done" ? { writeProblem: null } : {});
			ended(result);
			return result;
		}, { worktree: view.worktree, paths: null, follow: null, reread: () => rereadAll(view.repository, view.worktree, reload) });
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
			reread: () => rereadAll(repository, worktreeId, reload),
		});
	}

	/** The list at once while it shows, and the repository for what its row says. Another worktree's list is read when it shows again. */
	function rereadAll(repository: string, worktreeId: string, reload: () => Promise<unknown>): Promise<unknown> {
		return Promise.all([host.state().changes?.worktree === worktreeId ? read(repository, worktreeId) : null, reload()]);
	}

	/** `writeTarget` for a conflict action: the view must list the request's worktree with Uncommitted. */
	function conflictTarget(request: Pick<ResolveConflictRequest, "repository" | "worktree">): ReturnType<typeof writeTarget> {
		const write = writeTarget();
		if (write === null || write.view.compared !== "uncommitted") return null;
		return write.view.repository === request.repository && write.path === request.worktree ? write : null;
	}

	/**
	 * Keep one side of a conflicted file, then read the list and the repository
	 * again. Null, with nothing sent, unless the view lists that worktree with
	 * Uncommitted and nothing else writes it.
	 */
	async function resolveConflict(request: ResolveConflictRequest, reload: () => Promise<unknown>): Promise<ResolveConflictResult | null> {
		const write = conflictTarget(request);
		if (write === null) return null;
		const { view } = write;
		startWriting(view);
		return writeThenRead(async () => {
			let result: ResolveConflictResult;
			try {
				result = await host.engine.resolveConflict(request);
			} catch (error) {
				const command = request.shown.map(args => describeGitCommand({ args, input: null })).join(", then ");
				result = { outcome: "failed", command, message: host.unheard("the choice", error) };
			}
			endWriting(view.worktree, result.outcome === "written" ? { writeProblem: null } : {});
			return result;
		}, {
			worktree: view.worktree,
			paths: [request.path],
			follow: followOf(view, { area: "conflicted", path: request.path, previousPath: null }),
			reread: () => rereadAll(view.repository, view.worktree, reload),
		});
	}

	/** Continue or abort the operation in progress, then read the list and the repository again. Null as for `resolveConflict`. */
	async function finishOperation(request: FinishOperationRequest, reload: () => Promise<unknown>): Promise<FinishOperationResult | null> {
		const write = conflictTarget(request);
		if (write === null) return null;
		const { view } = write;
		startWriting(view);
		return writeThenRead(async () => {
			let result: FinishOperationResult;
			try {
				result = await host.engine.finishOperation(request);
			} catch (error) {
				result = { outcome: "failed", command: describeGitCommand({ args: request.shown, input: null }), message: host.unheard(`the ${request.action}`, error) };
			}
			endWriting(view.worktree, result.outcome === "finished" || result.outcome === "stopped" ? { writeProblem: null } : {});
			return result;
		}, { worktree: view.worktree, paths: null, follow: null, reread: () => rereadAll(view.repository, view.worktree, reload) });
	}

	return { read, readAfresh, readDiffAfresh, selectFile, checkNotes, askedFor, takeKeyboard, writeIndex, discardFiles, stashFiles, stashAction, commitStaged, resolveConflict, finishOperation };
}
