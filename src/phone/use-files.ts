import { type MutableRefObject, useCallback, useEffect, useRef, useState } from "react";
import { messageOf } from "../shared/error-message";
import type { PhoneEngine } from "../shared/phone/methods";
import type { WorktreeFilesResult } from "../shared/worktree-file-list";
import type { WorktreeFolderResult } from "../shared/worktree-folders";
import { type WorktreeTree, shownFolders, withFolder } from "../mainview/file-tree";
import { type FileListRead, unreadList } from "./files-format";
import { emptyTree, startReading, withAnswer } from "./files-tree";

/** The Files tab's state, held by the worktree screen so it survives opening a file and switching tabs. */
export interface Files {
	tree: WorktreeTree;
	/** A refresh is reading the folders again. */
	refreshing: boolean;
	search: string;
	list: FileListRead;
	/** The path of the file open on the File screen, or null. Null while the tab is not the one shown. */
	opened: string | null;
	/** Where the Files tab is scrolled to, kept as it scrolls and put back when it shows again. */
	scrollTop: MutableRefObject<number>;
	toggle: (folder: string) => void;
	setSearch: (text: string) => void;
	setOpened: (path: string | null) => void;
	refresh: () => void;
}

/** What a read of a worktree's files is asked with: where, and whether ignored entries are listed (the setting as last read). */
interface Place {
	engine: PhoneEngine;
	repository: string;
	worktree: string;
	ignored: MutableRefObject<boolean>;
}

/** True while the screen that holds the hook is on the page, so an answer that comes later is dropped. */
function useAlive(): MutableRefObject<boolean> {
	const alive = useRef(true);
	useEffect(() => {
		alive.current = true;
		return () => {
			alive.current = false;
		};
	}, []);
	return alive;
}

const folderFailed = (error: unknown): WorktreeFolderResult => ({ outcome: "failed", message: messageOf(error) });
const listFailed = (error: unknown): WorktreeFilesResult => ({ outcome: "failed", message: messageOf(error) });

/**
 * The tree's folders and what each lists. A folder is read when it opens or
 * with a refresh. A read replaced by a newer one for the same folder is
 * dropped when it answers, and so is an answer for a folder closed meanwhile;
 * a failed read keeps the entries on screen.
 */
function useFolders({ engine, repository, worktree, ignored }: Place) {
	const [tree, setTree] = useState(() => emptyTree(repository, worktree));
	const latest = useRef(tree);
	const reads = useRef(new Map<string, number>());
	const alive = useAlive();

	const change = useCallback((next: (tree: WorktreeTree) => WorktreeTree) => {
		latest.current = next(latest.current);
		setTree(latest.current);
	}, []);

	const readFolder = useCallback(async (folder: string) => {
		const mine = (reads.current.get(folder) ?? 0) + 1;
		reads.current.set(folder, mine);
		change(before => startReading(before, folder));
		const answer = await engine.listWorktreeFolder({ repository, worktree, folder, ignored: ignored.current }).catch(folderFailed);
		if (alive.current && reads.current.get(folder) === mine) change(before => withAnswer(before, folder, answer));
	}, [engine, repository, worktree, ignored, change, alive]);

	const toggle = useCallback((folder: string) => {
		const open = !latest.current.expanded.includes(folder);
		change(before => withFolder(before, folder, open));
		if (open) void readFolder(folder);
	}, [change, readFolder]);

	const shown = useCallback(() => shownFolders(latest.current), []);
	return { tree, readFolder, toggle, shown };
}

/** The list of every file, for the search: read when the search is first used, then with each refresh. A replaced read is dropped. */
function useFileList({ engine, repository, worktree, ignored }: Place) {
	const [list, setList] = useState<FileListRead>(unreadList);
	const wanted = useRef(false);
	const reads = useRef(0);
	const alive = useAlive();

	const readList = useCallback(async () => {
		reads.current += 1;
		const mine = reads.current;
		setList(before => ({ ...before, reading: true, problem: null }));
		const answer = await engine.listWorktreeFiles({ repository, worktree, ignored: ignored.current }).catch(listFailed);
		if (!alive.current || reads.current !== mine) return;
		setList(before => answer.outcome === "listed" ? { files: answer.files, complete: answer.complete, problem: null, reading: false } : { ...before, problem: answer.message, reading: false });
	}, [engine, repository, worktree, ignored, alive]);

	/** Reads the list, only when the search was ever used. */
	const refreshList = useCallback(async () => {
		if (wanted.current) await readList();
	}, [readList]);

	/** The search's text changed: the first text starts the first read. */
	const used = useCallback((text: string) => {
		if (text.trim() === "" || wanted.current) return;
		wanted.current = true;
		void readList();
	}, [readList]);

	return { list, refreshList, used };
}

/**
 * The worktree's Files tab: the tree's open folders, the search and the list
 * of files it reads, and the file that is open.
 *
 * The tab reads the Show ignored files setting, then the worktree's own
 * folder and every open one, one after another (the bridge answers few reads
 * at once), each time it shows and each time the workspace is read again.
 */
export function useFiles(engine: PhoneEngine, repository: string, worktree: string, active: boolean, reloadTick: number): Files {
	const ignored = useRef(false);
	const place = { engine, repository, worktree, ignored };
	const { tree, readFolder, toggle, shown } = useFolders(place);
	const { list, refreshList, used } = useFileList(place);
	const [refreshing, setRefreshing] = useState(false);
	const [search, setSearchText] = useState("");
	const [opened, setOpened] = useState<string | null>(null);
	const scrollTop = useRef(0);
	const refreshes = useRef(0);
	const alive = useAlive();

	const refresh = useCallback(async () => {
		refreshes.current += 1;
		const mine = refreshes.current;
		const current = () => alive.current && refreshes.current === mine;
		setRefreshing(true);
		// A setting that cannot be read leaves the last one in place.
		ignored.current = await engine.readShowIgnoredFiles().catch(() => ignored.current);
		for (const folder of shown()) {
			if (!current()) return;
			await readFolder(folder);
		}
		if (current()) await refreshList();
		if (current()) setRefreshing(false);
	}, [engine, readFolder, refreshList, shown, alive]);

	useEffect(() => {
		if (active) void refresh();
	}, [active, reloadTick, refresh]);

	const setSearch = useCallback((text: string) => {
		setSearchText(text);
		used(text);
	}, [used]);

	return { tree, refreshing, search, list, opened: active ? opened : null, scrollTop, toggle, setSearch, setOpened, refresh: () => void refresh() };
}
