import type { Engine } from "../../shared/engine";
import { relativePathProblem } from "../../shared/file-changes";
import type { Schedule } from "../../shared/schedule";
import { COVERED_FILE_CHECK_MILLISECONDS, type ShownFileCover, type ShownFileNews, shownFileKey } from "../../shared/shown-files";
import { type OutsideFileRequest, type WorktreeFileRequest, type WorktreeFileResult, type WorktreeFileWriteResult, textToSave } from "../../shared/worktree-files";
import { afterSave, canEditFile, canTickTasks, editableFileText, fileText, hasUnsavedEdits, initialFileMode } from "../file-view-format";
import { toggleTask as toggledTask } from "../markdown-format";
import { type FileEditMemory, createFileEditMemory } from "../text-editor-format";
import { latestReads } from "./latest-read";
import { fileReadStep, readOutdated, unheardRead } from "./open-file";
import type { AppState, FileView } from "./state";
import { told } from "./told";

/*
 * The file tabs' reads, disk checks, and saves, and the order between them
 * (see docs/architecture.md, "The file viewer module"), each by its tab id:
 * the latest read of each file tab wins, and a save takes a ticket as it
 * starts and as it answers, so a read from either side of the write never
 * lands over its answer; the files of the file tabs that show in the selected
 * worktree's panes are watched and checked on disk; and the editor's memory of each file
 * tab lives here until the file goes. The store composes it (see ./store.ts)
 * and calls `follow` at the end of every update, and when the panes change.
 */

/** How many file tabs opened from a save are read at once (issue 909). */
const KEPT_READS_AT_ONCE = 4;

/**
 * How long after the last check of the shown files answered they are checked on disk again, at least, while one of
 * them is not covered by a watch (issue 923): its folder could not be watched, or its file system may not report a change.
 */
export const FILE_CHECK_MILLISECONDS = 2000;

/** What the module asks of the engine. */
export type FileViewerEngine = Pick<Engine, "readWorktreeFile" | "readFileOutside" | "readImageFile" | "readFileStamp" | "writeWorktreeFile" | "watchShownFiles">;

/** What the store gives the module. */
export interface FileViewerHost {
	engine: FileViewerEngine;
	state(): Pick<AppState, "files" | "shownDocs">;
	/** The selected worktree, while its Workspace tab is on screen (`workspaceShown` in ../on-screen.ts), or null. */
	workspaceShown(): string | null;
	/** The tab each pane of a worktree shows (see ./panes.ts). */
	visibleTabs(id: string): readonly string[];
	update(patch: Partial<AppState>): void;
	/** How the module waits between disk checks. */
	schedule: Schedule;
	/** The time, in milliseconds, that says how long a check took. `Date.now` when left out; tests pass their own clock. */
	now?: () => number;
	/** Whether the store runs and the window shows, so the shown file is checked on disk. */
	watching(): boolean;
	/** Reload a repository after a save, while it is listed, so its row's counts follow. Not waited for. */
	reloadRepository(path: string): void;
	/** What to say when the engine did not answer about `what`. */
	unheard(what: string, error: unknown): string;
}

type FileRequest = WorktreeFileRequest | OutsideFileRequest;

/**
 * A shown file as the disk check knows it: what checks it, its last stamp, and how well a watch covers it, as the main
 * process last said (unwatched until it says, or once a new ask was sent while it was covered). A check that
 * reads it starts `lately`, a wait of `FILE_CHECK_MILLISECONDS` (what calls it off, or null once it is over), and a new
 * stamp found meanwhile `waits` for its end. The wait goes through the host's `schedule`, as the checks do, so one clock
 * says when both are due.
 */
interface CheckedFile {
	key: string;
	request: FileRequest;
	stamp: string | null;
	cover: ShownFileCover;
	lately: (() => void) | null;
	waits: boolean;
}

/** What checks an open file on disk, and a key that names it; null for a path that steps out of the worktree, which is never read. */
function fileCheckOf(id: string, view: FileView): { key: string; request: FileRequest } | null {
	if (!view.outside && relativePathProblem(view.path) !== null) return null;
	const request = view.outside ? { path: view.path } : { repository: view.repository, worktree: view.worktreePath, path: view.path };
	return { key: JSON.stringify([id, view.repository, view.worktreePath, view.path, view.outside]), request };
}

/** The view with no draft and no save problem, out of Edit: what Discard and Load from disk start from. */
function withoutDraft(view: FileView): Partial<FileView> {
	return { draft: null, saveProblem: null, mode: view.mode === "edit" ? initialFileMode(view.path) : view.mode };
}

export function createFileViewer(host: FileViewerHost) {
	const { engine } = host;
	const now = host.now ?? Date.now;
	/* The latest read of each file tab wins (a latest read, see ./latest-read.ts), and an answer for a file no longer open there is dropped. */
	const reads = latestReads<string>();
	// The editor's undo history, caret, and scroll per file tab (see `editMemory`).
	const editMemories = new Map<string, FileEditMemory>();

	/*
	 * The files of the file tabs that show in a pane of the selected worktree
	 * are watched and checked on disk (issue 923). The main process watches
	 * their folders (`watchShownFiles`), and its news (`heard`) checks them at
	 * once: a change, and a watch that starts or ends. A check is
	 * `readFileStamp`, which only looks at the file's metadata, at once when
	 * one comes into view, then `FILE_CHECK_MILLISECONDS` after the last
	 * check answered while one of them is not covered by a watch, and
	 * `COVERED_FILE_CHECK_MILLISECONDS` while all are, in case a watch missed
	 * something. A new stamp reads the file, and `read` decides what changes,
	 * but no sooner than `FILE_CHECK_MILLISECONDS` after a check last read it
	 * (issue 1015): a new stamp before then waits, and the shown files are
	 * checked again once the time is up. `checkedFiles` are the files that
	 * show, by tab id, with their last stamps, how well a watch covers them,
	 * whether a check read them lately, and whether a change waits; each
	 * starts from the stamp `read` took before its latest read (`stampsRead`,
	 * by tab id), so a file read just now is not read again.
	 */
	const stampsRead = new Map<string, { key: string; stamp: string }>();
	let checkedFiles = new Map<string, CheckedFile>();
	let cancelFileCheck: (() => void) | null = null;
	let checkingFile = false;
	let checkFileSoon = false;
	/** News asked for a check while one ran: it waits as `checkSoon` does once that one ends. */
	let newsSoon = false;
	/** The shown files a watch said changed, by `shownFileKey`, until a check finds the change: a change found that no watch told of asks for the watch again. */
	const heardChanges = new Set<string>();
	/**
	 * When the last check ended and how long it took, its reads included: a check the news asks for waits ten times as
	 * long after it, so a slow disk is not kept busy.
	 */
	let lastCheck = { ended: 0, took: 0 };
	/** The number of the last ask to watch the shown files; news of an older ask is dropped. */
	let watchAsk = 0;
	/**
	 * The shown files the main process was last asked to watch (see ./told.ts). Each ask has a new number, and nothing is
	 * covered until the news of that ask says so. A file only watched stays so until then: a change found meanwhile sends
	 * no other ask.
	 */
	const watched = told((files: FileRequest[]) => {
		watchAsk += 1;
		heardChanges.clear();
		for (const [id, checked] of checkedFiles) if (checked.cover === "covered") checkedFiles.set(id, { ...checked, cover: "unwatched" });
		engine.watchShownFiles({ ask: watchAsk, files });
	}, files => JSON.stringify(files.map(shownFileKey).sort()));

	function change(id: string, patch: Partial<FileView>): void {
		const view = host.state().files[id];
		if (view) host.update({ files: { ...host.state().files, [id]: { ...view, ...patch } } });
	}

	function forgetEditMemory(id: string): void {
		const memory = editMemories.get(id);
		if (memory) memory.forgotten = true;
		editMemories.delete(id);
	}

	/** The editor's memory of a file tab, made anew for another path. */
	function editMemory(id: string, path: string): FileEditMemory {
		let memory = editMemories.get(id);
		if (!memory || memory.path !== path) {
			memory = createFileEditMemory(path);
			editMemories.set(id, memory);
		}
		return memory;
	}

	/** The editor's memory goes with its file: closed, replaced, or gone with its worktree. */
	function forgetGoneMemories(): void {
		const { files } = host.state();
		for (const [id, memory] of editMemories) if (files[id]?.path !== memory.path) forgetEditMemory(id);
	}

	async function read(id: string): Promise<void> {
		const view = host.state().files[id];
		if (!view) return;
		const reading = reads.begin(id);
		await stampBeforeRead(id, view);
		const { result, leadsTo } = await readFileOf(view);
		const now = host.state().files[id];
		// A save started or answered since this read began (it takes a ticket too): its answer says what the file is.
		if (!reading.latest() || !now || readOutdated(now, view)) return;
		// A read that failed, or a worktree not listed for a moment, says nothing new about the file: the next check reads again.
		if (unheardRead(result)) forgetStamp(id);
		const step = fileReadStep(now, result, leadsTo);
		if (step.kind === "change") change(id, step.change);
		// A draft of a file that now leads out goes with the editor.
		if (step.kind === "leads-out") forgetEditMemory(id);
		if (step.kind === "leads-out" || step.kind === "show") host.update({ files: { ...host.state().files, [id]: step.view } });
	}

	/**
	 * Read the files of file tabs opened from a save (issue 909), a few at a
	 * time, in order. `gone` is told each one whose file is missing now, to
	 * close it with no word of it. A read that failed, or a worktree not
	 * listed for a moment, says nothing about the file: its tab stays.
	 */
	async function readKept(ids: readonly string[], gone: (id: string) => void): Promise<void> {
		const queue = [...ids];
		const next = async (): Promise<void> => {
			for (let id = queue.shift(); id !== undefined; id = queue.shift()) {
				await read(id);
				if (host.state().files[id]?.result?.outcome === "missing") gone(id);
			}
		};
		await Promise.all(Array.from({ length: KEPT_READS_AT_ONCE }, next));
	}

	/** The stamp before the read, so the first check of the file finds it unchanged since, or reads it once more. */
	async function stampBeforeRead(id: string, view: FileView): Promise<void> {
		const check = fileCheckOf(id, view);
		if (check === null) return;
		try {
			stampsRead.set(id, { key: check.key, stamp: await engine.readFileStamp(check.request) });
		} catch {
			stampsRead.delete(id);
		}
	}

	/**
	 * Read an open file. A link in the worktree that leads out opens its target, read-only, as a file outside it: `leadsTo`.
	 * A file whose opening bytes are an image is read again whole, as a picture (`readImageFile`).
	 */
	async function readFileOf(view: FileView): Promise<{ result: WorktreeFileResult; leadsTo: string | null }> {
		let leadsTo: string | null = null;
		const asPicture = async (request: FileRequest, result: WorktreeFileResult) =>
			result.outcome === "read" && result.image !== undefined ? engine.readImageFile(request) : result;
		try {
			if (view.outside) return { result: await asPicture({ path: view.path }, await engine.readFileOutside({ path: view.path })), leadsTo };
			const inside = { repository: view.repository, worktree: view.worktreePath, path: view.path };
			const result = await engine.readWorktreeFile(inside);
			if (result.outcome !== "outside" || result.target === undefined) return { result: await asPicture(inside, result), leadsTo };
			leadsTo = result.target;
			return { result: await asPicture({ path: leadsTo }, await engine.readFileOutside({ path: leadsTo })), leadsTo };
		} catch (error) {
			return { result: { outcome: "failed", message: host.unheard(`the file ${leadsTo ?? view.path}`, error) }, leadsTo };
		}
	}

	/** Forget the stamp a file tab's file was last checked or read at, so its next check reads it again. */
	function forgetStamp(id: string): void {
		stampsRead.delete(id);
		const checked = checkedFiles.get(id);
		if (checked) checkedFiles.set(id, { ...checked, stamp: null });
	}

	/** The files of the file tabs that show in the selected worktree's panes, while the window shows, by tab id, with what checks each. */
	function shownFiles(): Map<string, { key: string; request: FileRequest }> {
		const shown = new Map<string, { key: string; request: FileRequest }>();
		const state = host.state();
		const worktreeId = host.workspaceShown();
		if (!host.watching() || worktreeId === null) return shown;
		for (const id of [state.shownDocs[worktreeId], ...host.visibleTabs(worktreeId)]) {
			const view = id === undefined ? undefined : state.files[id];
			// Not while the first read runs.
			if (!view || view.worktree !== worktreeId || view.result === null) continue;
			const check = fileCheckOf(id!, view);
			if (check !== null) shown.set(id!, check);
		}
		return shown;
	}

	/**
	 * Tell the main process which files to watch when they are not the ones it
	 * was told, or `again`, as after a change to a file no watch runs for, or
	 * one its watch did not hear: its folder may be back (issue 1016).
	 */
	function tellWatch(again = false): void {
		const files = [...new Map([...checkedFiles.values()].map(checked => [shownFileKey(checked.request), checked.request])).values()];
		if (again) watched.forget();
		watched.update(files);
	}

	/** News of a shown file from the main process: what it says changes how well a watch covers it, and the shown files are checked soon. */
	function heard(news: ShownFileNews): void {
		if (news.ask !== watchAsk) return;
		const key = shownFileKey(news.file);
		const ids = [...checkedFiles].filter(([, checked]) => shownFileKey(checked.request) === key).map(([id]) => id);
		if (ids.length === 0) return;
		if (news.news !== "changed") for (const id of ids) checkedFiles.set(id, { ...checkedFiles.get(id)!, cover: news.news });
		else heardChanges.add(key);
		// A covered file is checked once now, for a change made before its watch ran; one not covered goes back to the short wait.
		checkSoon();
	}

	/** Check the shown files as soon as the last check allows: ten times as long after it ended as it took. */
	function checkSoon(): void {
		if (checkedFiles.size === 0) return;
		if (checkingFile) {
			newsSoon = true;
			return;
		}
		cancelFileCheck?.();
		cancelFileCheck = null;
		const wait = lastCheck.ended + lastCheck.took * 10 - now();
		if (wait > 0) cancelFileCheck = host.schedule(() => void checkOpenFiles(), wait);
		else void checkOpenFiles();
	}

	/** What the check knows of a file that shows: what it knew, while the tab shows the same file, or the stamp its last read took. */
	function checkedFileOf(id: string, check: { key: string; request: FileRequest }, cover: ShownFileCover): CheckedFile {
		const known = checkedFiles.get(id);
		if (known?.key === check.key) return { ...known, ...check, cover };
		const stamped = stampsRead.get(id);
		// A file that comes into view reads at once: no read by a check to wait after.
		return { ...check, stamp: stamped?.key === check.key ? stamped.stamp : null, cover, lately: null, waits: false };
	}

	/** The waits after a read of the files that no longer show, as they were in `before`, are called off. */
	function endWaitsGone(before: ReadonlyMap<string, CheckedFile>): void {
		for (const [id, gone] of before) if (checkedFiles.get(id)?.lately !== gone.lately) gone.lately?.();
	}

	/** Check a shown file at once when it comes into view; stop checking while none shows. */
	function follow(): void {
		const shown = shownFiles();
		const same = shown.size === checkedFiles.size && [...shown].every(([id, check]) => checkedFiles.get(id)?.key === check.key);
		if (same) {
			// The first time, an empty list: a window loaded again ends what the one before had watched. Told already, `told` skips it.
			tellWatch();
			return;
		}
		const fresh = [...shown].some(([id, check]) => checkedFiles.get(id)?.key !== check.key);
		// A second tab of a file takes its cover.
		const before = checkedFiles;
		const covers = new Map([...checkedFiles.values()].map(checked => [shownFileKey(checked.request), checked.cover]));
		checkedFiles = new Map([...shown].map(([id, check]) => [id, checkedFileOf(id, check, covers.get(shownFileKey(check.request)) ?? "unwatched")]));
		endWaitsGone(before);
		tellWatch();
		if (shown.size === 0 || fresh) {
			cancelFileCheck?.();
			cancelFileCheck = null;
		}
		if (!fresh) return;
		if (checkingFile) checkFileSoon = true;
		else void checkOpenFiles();
	}

	/** Stop checking and watching the disk, as the store stops. */
	function stop(): void {
		cancelFileCheck?.();
		cancelFileCheck = null;
		for (const checked of checkedFiles.values()) checked.lately?.();
		checkedFiles = new Map();
		tellWatch();
		// A store started again tells the engine at its first change.
		watched.forget();
	}

	/**
	 * One check of the shown files: their stamps, and a read of each whose
	 * stamp is new, waited for, so its time counts in the back-off. An engine
	 * that did not answer keeps the stamp, so it reads nothing. The next check
	 * is at least `FILE_CHECK_MILLISECONDS` after this one ended, or
	 * `COVERED_FILE_CHECK_MILLISECONDS` while a watch covers every shown file,
	 * and ten times as long as it took, so a slow disk is not kept busy. A
	 * change found to a file no watch runs for, or that its covering watch did
	 * not tell of, asks for the watch again; one to a file only watched does
	 * not, since asking again would not cover it (issue 1016).
	 */
	async function checkOpenFiles(): Promise<void> {
		cancelFileCheck = null;
		if (checkedFiles.size === 0 || checkingFile) return;
		checkingFile = true;
		const began = now();
		// The changes a watch told of before this check began. A file mid-save keeps its news for the check after the save.
		const heardBefore = new Set(heardChanges);
		let found: boolean[] = [];
		try {
			found = await Promise.all([...checkedFiles].map(([id, checked]) => checkOne(id, checked.key, checked.request, heardBefore)));
		} finally {
			// A read that threw ends this check, not every check after it.
			forgetTold(heardBefore);
			checkingFile = false;
			const ended = now();
			lastCheck = { ended, took: ended - began };
			if (found.some(Boolean)) tellWatch(true);
			checkNext();
		}
	}

	/** The news a check looked at is spent, but for a file mid-save, whose check comes after the save. */
	function forgetTold(told: ReadonlySet<string>): void {
		for (const [id, checked] of checkedFiles) {
			const key = shownFileKey(checked.request);
			if (told.has(key) && !host.state().files[id]?.saving) heardChanges.delete(key);
		}
	}

	/** After a check: at once for a file that came into view meanwhile, after the wait for news that came, or at the next timed check. */
	function checkNext(): void {
		if (checkFileSoon) {
			checkFileSoon = false;
			newsSoon = false;
			void checkOpenFiles();
			return;
		}
		if (newsSoon) {
			newsSoon = false;
			checkSoon();
			return;
		}
		if (shownFiles().size > 0 && cancelFileCheck === null) {
			const every = [...checkedFiles.values()].every(checked => checked.cover === "covered") ? COVERED_FILE_CHECK_MILLISECONDS : FILE_CHECK_MILLISECONDS;
			cancelFileCheck = host.schedule(() => void checkOpenFiles(), Math.max(every, lastCheck.took * 10));
		}
	}

	/** The wait after a check read the file of tab `id` is over: a change that waited is checked as soon as the last check allows. */
	function readWaitEnded(id: string, key: string): void {
		const checked = checkedFiles.get(id);
		if (checked?.key !== key) return;
		checkedFiles.set(id, { ...checked, lately: null });
		if (checked.waits) checkSoon();
	}

	/**
	 * One shown file's stamp, and a read when it is new, no sooner than
	 * `FILE_CHECK_MILLISECONDS` after a check last read it: until then the
	 * stamp is not kept, and the change waits. True when it was new and asks
	 * for the watch again: no watch runs for the file, or the one that covers
	 * it heard nothing, as after a folder above it was renamed and made again.
	 * Never for a file only watched: asking again would not cover it.
	 * A change that waited was judged when it was first found.
	 */
	async function checkOne(id: string, key: string, request: FileRequest, told: ReadonlySet<string>): Promise<boolean> {
		const stamp = await stampOrNull(request);
		const checked = checkedFiles.get(id);
		if (stamp === null || checked?.key !== key) return false;
		if (stamp === checked.stamp) {
			if (checked.waits) checkedFiles.set(id, { ...checked, waits: false });
			return false;
		}
		const view = host.state().files[id];
		// A save under way changes the file itself: the stamp is not kept, so the next check after it reads.
		if (!view || view.saving) return false;
		return readChanged(id, checked, stamp, told);
	}

	/** The stamp of a file, or null when the engine did not answer: the next check asks again. */
	async function stampOrNull(request: FileRequest): Promise<string | null> {
		try {
			return await engine.readFileStamp(request);
		} catch {
			return null;
		}
	}

	/** A shown file found with the new stamp `stamp`: read now, or once the wait after the last read is over. True as `checkOne` says. */
	async function readChanged(id: string, checked: CheckedFile, stamp: string, told: ReadonlySet<string>): Promise<boolean> {
		const { key, request } = checked;
		const asksAgain = !checked.waits && (checked.cover === "unwatched" || (checked.cover === "covered" && !told.has(shownFileKey(request))));
		if (checked.lately !== null) {
			checkedFiles.set(id, { ...checked, waits: true });
			return asksAgain;
		}
		const lately = host.schedule(() => readWaitEnded(id, key), FILE_CHECK_MILLISECONDS);
		checkedFiles.set(id, { ...checked, stamp, lately, waits: false });
		await read(id);
		return asksAgain;
	}

	/** Load from disk, once the draft may go: the draft, which holds nothing unsaved now, goes, and a new editor starts from the file. */
	function load(id: string): void {
		const view = host.state().files[id];
		if (!view || view.saving) return;
		forgetEditMemory(id);
		if (view.draft !== null || view.mode === "edit" || view.saveProblem !== null || view.diskChange !== null) {
			change(id, { ...withoutDraft(view), diskChange: null });
		}
		void read(id);
	}

	function discardEdits(id: string): void {
		const view = host.state().files[id];
		if (!view) return;
		forgetEditMemory(id);
		change(id, withoutDraft(view));
		// The file changed on disk meanwhile: with nothing unsaved now, it shows as it is there.
		if (view.diskChange !== null) void read(id);
	}

	/** The draft as typed. Edits undone while the file changed on disk: with nothing unsaved now, it shows as it is there. */
	function changeDraft(id: string, text: string): void {
		const view = host.state().files[id];
		// A file other than Markdown is edited where it shows, so its first change starts the draft.
		if (!view || !(view.draft !== null || (view.mode === "edit" && canEditFile(view)))) return;
		change(id, { draft: text });
		const now = host.state().files[id];
		if (now?.diskChange && !hasUnsavedEdits(now)) void read(id);
	}

	/**
	 * Git discarded `paths` in the worktree at `worktreePath`: the file tabs
	 * of `worktreeId` that show one of them show it as it is on disk. Not
	 * through Load from disk, which keeps unsaved edits while a dialog is
	 * open: the person chose to lose them.
	 */
	function discarded(worktreeId: string, worktreePath: string, paths: readonly string[]): void {
		for (const open of Object.values(host.state().files)) {
			if (open.worktree !== worktreeId || open.worktreePath !== worktreePath || !paths.includes(open.path)) continue;
			forgetEditMemory(open.id);
			change(open.id, withoutDraft(open));
			void read(open.id);
		}
	}

	/** Write `text` over the open file `view` when it still holds `expected` (null: whatever it holds). Never throws. */
	async function write(view: FileView, text: string, expected: string | null): Promise<WorktreeFileWriteResult> {
		try {
			return await engine.writeWorktreeFile({ repository: view.repository, worktree: view.worktreePath, path: view.path, text, expected });
		} catch (error) {
			return { outcome: "failed", message: `${host.unheard(`the save of ${view.path}`, error)} It may or may not have been saved.` };
		}
	}

	/** Save the draft of a file tab's file; true when it was written. A file outside the worktree is never saved here. */
	async function save(id: string, options: { overwrite?: boolean } = {}): Promise<boolean> {
		const view = host.state().files[id];
		if (!view || view.draft === null || view.saving || view.outside) return false;
		return saveText(id, view, view.draft, options);
	}

	/**
	 * Tick or untick task `task` of an open Markdown file shown as `done`,
	 * and save the file at once, through the same checks as Save; true when
	 * it was written. Not while it saves or holds unsaved edits, and not when
	 * the task no longer shows as `done` (the file was read again since).
	 * When nothing was written, the ticked text stays as a draft, so the save
	 * problem's Save over it writes it.
	 */
	async function toggleTask(id: string, task: number, done: boolean): Promise<boolean> {
		const view = host.state().files[id];
		if (!view || !canTickTasks(view)) return false;
		// The text shown, which can be edited, so it is not null.
		const text = view.draft ?? editableFileText(view)!;
		const toggled = toggledTask(text, task, done);
		if (toggled === null) return false;
		// The ticked text becomes the draft when it was not written, and a draft that held nothing unsaved follows the file.
		// Read from the view as the save answers: a draft that changed meanwhile is the person's and stays.
		return saveText(id, view, toggled, {}, (saved, now) => {
			if (now.draft === null) return saved ? {} : { draft: toggled };
			return now.draft === text ? { draft: toggled } : {};
		});
	}

	/**
	 * Save `edited` over the open file `view` of a worktree; true when it was
	 * written. `after` says what else changes in the view, as it is when the
	 * save answers, with the answer.
	 */
	async function saveText(id: string, view: FileView, edited: string, options: { overwrite?: boolean }, after: (saved: boolean, now: FileView) => Partial<FileView> = () => ({})): Promise<boolean> {
		const original = fileText(view);
		// A file that is not text any more is saved over only when asked to.
		if (original === null && !options.overwrite) {
			change(id, { ...after(false, view), saveProblem: { kind: "changed", message: `${view.path} is not the text it was when it was opened. Nothing was saved.` } });
			return false;
		}
		const text = textToSave(original ?? "", edited);
		// A read on its way may be from before the write or after it: the save's answer says what the file is.
		reads.begin(id);
		change(id, { saving: true, saveProblem: null });
		const answer = await write(view, text, options.overwrite ? null : original);
		reads.begin(id);
		saveAnswered(id, view, answer, now => after(answer.outcome === "saved", now));
		// A save here reads the file back at once, however soon after a check read it.
		const checked = checkedFiles.get(id);
		if (checked) {
			checked.lately?.();
			checkedFiles.set(id, { ...checked, lately: null });
		}
		// The watch heard the write while it saved, when news of it was not taken: the shown files are checked now, not at the next timed check.
		checkSoon();
		return answer.outcome === "saved";
	}

	/** What a save's answer changes: the stamp, the repository's row, and the view, with what `also` says, while it still shows the file saved. */
	function saveAnswered(id: string, view: FileView, answer: WorktreeFileWriteResult, also: (now: FileView) => Partial<FileView>): void {
		// Nothing written: a read dropped while the save ran may have had news, so the next check reads again.
		if (answer.outcome !== "saved") forgetStamp(id);
		// The row's counts follow at once, also when the file was closed meanwhile. Not waited for: the save has ended.
		else host.reloadRepository(view.repository);
		const now = host.state().files[id];
		// Closed or replaced meanwhile: nothing here to tell.
		if (!now || now.path !== view.path || now.worktreePath !== view.worktreePath) return;
		host.update({ files: { ...host.state().files, [id]: { ...afterSave(now, answer), ...also(now) } } });
	}

	return { read, readKept, change, editMemory, forgetGoneMemories, follow, heard, stop, load, discardEdits, changeDraft, discarded, save, toggleTask };
}
