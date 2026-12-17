import type { Engine } from "../../shared/engine";
import { relativePathProblem } from "../../shared/file-changes";
import type { Schedule } from "../../shared/schedule";
import { type OutsideFileRequest, type WorktreeFileRequest, type WorktreeFileResult, type WorktreeFileWriteResult, textToSave } from "../../shared/worktree-files";
import { afterSave, canEditFile, canTickTasks, editableFileText, fileText, hasUnsavedEdits, initialFileMode } from "../file-view-format";
import { toggleTask as toggledTask } from "../markdown-format";
import { type FileEditMemory, createFileEditMemory } from "../text-editor-format";
import { fileReadStep, readOutdated, unheardRead } from "./open-file";
import type { AppState, FileView } from "./state";

/*
 * The file tabs' reads, disk checks, and saves, and the order between them
 * (see docs/architecture.md, "The file viewer module"), each by its tab id:
 * the latest read of each file tab wins, and a save takes a ticket as it
 * starts and as it answers, so a read from either side of the write never
 * lands over its answer; the files of the file tabs that show in the selected
 * worktree's panes are checked on disk; and the editor's memory of each file
 * tab lives here until the file goes. The store composes it (see ./store.ts)
 * and calls `follow` at the end of every update, and when the panes change.
 */

/** How many file tabs opened from a save are read at once (issue 909). */
const KEPT_READS_AT_ONCE = 4;

/** How long after the last check of the shown file answered it is checked on disk again, at least. A timer, since no watch hears an ignored file or one outside the worktree yet (issue 923). */
export const FILE_CHECK_MILLISECONDS = 2000;

/** What the module asks of the engine. */
export type FileViewerEngine = Pick<Engine, "readWorktreeFile" | "readFileOutside" | "readImageFile" | "readFileStamp" | "writeWorktreeFile">;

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
	/** Whether the store runs and the window shows, so the shown file is checked on disk. */
	watching(): boolean;
	/** Reload a repository after a save, while it is listed, so its row's counts follow. Not waited for. */
	reloadRepository(path: string): void;
	/** What to say when the engine did not answer about `what`. */
	unheard(what: string, error: unknown): string;
}

type FileRequest = WorktreeFileRequest | OutsideFileRequest;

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
	/* The latest read of each file tab wins, and an answer for a file no longer open there is dropped. */
	const tickets = new Map<string, number>();
	// The editor's undo history, caret, and scroll per file tab (see `editMemory`).
	const editMemories = new Map<string, FileEditMemory>();

	/*
	 * The files of the file tabs that show in a pane of the selected worktree
	 * are checked on disk: at once when one comes into view, then every
	 * `FILE_CHECK_MILLISECONDS` after the last check answered, through
	 * `readFileStamp`, which only looks at the file's metadata. A new stamp
	 * reads the file, and `read` decides what changes. `checkedFiles` are the
	 * files that show, by tab id, with their last stamps; each starts from the
	 * stamp `read` took before its latest read (`stampsRead`, by tab id), so a
	 * file read just now is not read again.
	 */
	const stampsRead = new Map<string, { key: string; stamp: string }>();
	let checkedFiles = new Map<string, { key: string; request: FileRequest; stamp: string | null }>();
	let cancelFileCheck: (() => void) | null = null;
	let checkingFile = false;
	let checkFileSoon = false;

	function change(id: string, patch: Partial<FileView>): void {
		const view = host.state().files[id];
		if (view) host.update({ files: { ...host.state().files, [id]: { ...view, ...patch } } });
	}

	function takeTicket(id: string): number {
		const ticket = (tickets.get(id) ?? 0) + 1;
		tickets.set(id, ticket);
		return ticket;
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
		const ticket = takeTicket(id);
		await stampBeforeRead(id, view);
		const { result, leadsTo } = await readFileOf(view);
		const now = host.state().files[id];
		// A save started or answered since this read began (it takes a ticket too): its answer says what the file is.
		if (tickets.get(id) !== ticket || !now || readOutdated(now, view)) return;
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

	/** Check a shown file at once when it comes into view; stop checking while none shows. */
	function follow(): void {
		const shown = shownFiles();
		const same = shown.size === checkedFiles.size && [...shown].every(([id, check]) => checkedFiles.get(id)?.key === check.key);
		if (same) return;
		const fresh = [...shown].some(([id, check]) => checkedFiles.get(id)?.key !== check.key);
		checkedFiles = new Map([...shown].map(([id, check]) => {
			const known = checkedFiles.get(id);
			const stamped = stampsRead.get(id);
			const stamp = known?.key === check.key ? known.stamp : stamped?.key === check.key ? stamped.stamp : null;
			return [id, { ...check, stamp }];
		}));
		if (shown.size === 0 || fresh) {
			cancelFileCheck?.();
			cancelFileCheck = null;
		}
		if (!fresh) return;
		if (checkingFile) checkFileSoon = true;
		else void checkOpenFiles();
	}

	/** Stop checking the disk, as the store stops. */
	function stop(): void {
		cancelFileCheck?.();
		cancelFileCheck = null;
		checkedFiles = new Map();
	}

	/**
	 * One check of the shown files: their stamps, and a read of each whose
	 * stamp is new. An engine that did not answer keeps the stamp, so it reads
	 * nothing. The next check is at least `FILE_CHECK_MILLISECONDS` after this
	 * one ended, and ten times as long as it took, so a slow disk is not kept
	 * busy.
	 */
	async function checkOpenFiles(): Promise<void> {
		cancelFileCheck = null;
		if (checkedFiles.size === 0 || checkingFile) return;
		checkingFile = true;
		const began = Date.now();
		await Promise.all([...checkedFiles].map(([id, checked]) => checkOne(id, checked.key, checked.request)));
		checkingFile = false;
		if (checkFileSoon) {
			checkFileSoon = false;
			void checkOpenFiles();
			return;
		}
		if (shownFiles().size > 0 && cancelFileCheck === null) {
			cancelFileCheck = host.schedule(() => void checkOpenFiles(), Math.max(FILE_CHECK_MILLISECONDS, (Date.now() - began) * 10));
		}
	}

	/** One shown file's stamp, and a read when it is new. */
	async function checkOne(id: string, key: string, request: FileRequest): Promise<void> {
		let stamp: string | null = null;
		try {
			stamp = await engine.readFileStamp(request);
		} catch {
			// Not heard: the next check asks again.
		}
		const checked = checkedFiles.get(id);
		const view = host.state().files[id];
		// A save under way changes the file itself: the stamp is not kept, so the next check after it reads.
		if (stamp !== null && checked?.key === key && stamp !== checked.stamp && view && !view.saving) {
			checkedFiles.set(id, { ...checked, stamp });
			void read(id);
		}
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
		takeTicket(id);
		change(id, { saving: true, saveProblem: null });
		const answer = await write(view, text, options.overwrite ? null : original);
		takeTicket(id);
		saveAnswered(id, view, answer, now => after(answer.outcome === "saved", now));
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

	return { read, readKept, change, editMemory, forgetGoneMemories, follow, stop, load, discardEdits, changeDraft, discarded, save, toggleTask };
}
