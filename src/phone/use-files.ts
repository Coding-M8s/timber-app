import { type MutableRefObject, useCallback, useEffect, useRef, useState } from "react";
import { messageOf } from "../shared/error-message";
import type { PhoneEngine } from "../shared/phone/methods";
import type { WorktreeFilesResult } from "../shared/worktree-file-list";
import type { WorktreeFolderResult } from "../shared/worktree-folders";
import { type WorktreeTree, shownFolders, withAllClosed, withFolder } from "../mainview/file-tree";
import { type OpenTarget, type Opened } from "./file-order";
import { type FileListRead, unreadList } from "./files-format";
import { emptyTree, startReading, withAnswer } from "./files-tree";
import { type RecentFilesView, recentIn } from "./recent-files";
import { type TextSearch, useTextSearch } from "./use-text-search";

/** What the search by name and the search of the text list: the choice at the top of the search. */
export type FindMode = "names" | "text";

/** The lists whose scroll place is kept: the tree, the matches by name, and the text results. */
export type ListName = "tree" | "names" | "text";

/** The Files tab's state, held by the worktree screen so it survives opening a file and switching tabs. */
export interface Files {
	tree: WorktreeTree;
	/** A refresh is reading the folders again. */
	refreshing: boolean;
	search: string;
	list: FileListRead;
	/** The search is open: the field was focused and the x has not closed it. A state, not focus, so a blur when a row is tapped keeps the list. */
	finding: boolean;
	mode: FindMode;
	wholeWord: boolean;
	text: TextSearch;
	/** The files opened lately in this worktree, newest first. */
	recent: readonly string[];
	/** The folder opened last, which the bar over the tree names while it is in sight. */
	lastOpened: string | null;
	/** The file open on the File screen, or null. Null while the tab is not the one shown. */
	opened: Opened | null;
	/** Where each list is scrolled to, kept as it scrolls and put back when it shows again. */
	places: MutableRefObject<Record<ListName, number>>;
	/** Where the File screen was scrolled to, so Back from its Diff returns there. */
	fileTop: MutableRefObject<number | null>;
	toggle: (folder: string) => void;
	foldAll: () => void;
	setSearch: (text: string) => void;
	setFinding: (finding: boolean) => void;
	setMode: (mode: FindMode) => void;
	setWholeWord: (wholeWord: boolean) => void;
	/** Opens a file from the list `order` was drawn from. */
	open: (opened: Opened) => void;
	/** Steps to another file of the list the open file came from. */
	step: (target: OpenTarget) => void;
	close: () => void;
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
	const [lastOpened, setLastOpened] = useState<string | null>(null);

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
		setLastOpened(open ? folder : null);
		if (open) void readFolder(folder);
	}, [change, readFolder]);

	/** Closes every folder, nested ones too. Nothing is read: the worktree's own folder is as it was. */
	const foldAll = useCallback(() => {
		change(withAllClosed);
		setLastOpened(null);
	}, [change]);

	const shown = useCallback(() => shownFolders(latest.current), []);
	return { tree, readFolder, toggle, foldAll, shown, lastOpened };
}

/** The list of every file, for the search: read when the search is first entered, then with each refresh. A replaced read is dropped. */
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

	/** The search was entered: the first time starts the first read. */
	const enter = useCallback(() => {
		if (wanted.current) return;
		wanted.current = true;
		void readList();
	}, [readList]);

	return { list, refreshList, enter };
}

/** The refresh: the setting, every open folder one after another, the list of files, and the text search again. A newer refresh ends an older one. */
function useRefresh(parts: {
	engine: PhoneEngine;
	ignored: MutableRefObject<boolean>;
	shown: () => string[];
	readFolder: (folder: string) => Promise<void>;
	refreshList: () => Promise<void>;
	textAgain: MutableRefObject<() => void>;
	setRefreshing: (refreshing: boolean) => void;
	alive: MutableRefObject<boolean>;
}) {
	const { engine, ignored, shown, readFolder, refreshList, textAgain, setRefreshing, alive } = parts;
	const refreshes = useRef(0);
	return useCallback(async () => {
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
		if (current()) {
			// The text is searched again quietly; the pull strip does not wait for a search that may take seconds.
			textAgain.current();
			setRefreshing(false);
		}
	}, [engine, ignored, readFolder, refreshList, shown, alive, textAgain, setRefreshing]);
}

/** The search's own state: its text, whether it is open, its choice, and Whole word. A changed query or Whole word starts the results at the top. */
function useFindState(places: MutableRefObject<Record<ListName, number>>, enter: () => void) {
	const [search, setSearchText] = useState("");
	const [finding, setFindingState] = useState(false);
	const [mode, setMode] = useState<FindMode>("names");
	const [wholeWord, setWholeWordState] = useState(false);
	const setSearch = useCallback((value: string) => {
		places.current.names = 0;
		places.current.text = 0;
		setSearchText(value);
	}, [places]);
	const setFinding = useCallback((now: boolean) => {
		setFindingState(now);
		if (now) enter();
	}, [enter]);
	const setWholeWord = useCallback((now: boolean) => {
		places.current.text = 0;
		setWholeWordState(now);
	}, [places]);
	return { search, finding, mode, wholeWord, setSearch, setFinding, setMode, setWholeWord };
}

/** The file open on the File screen, which every file opened is recorded for, and where its pane was scrolled to. */
function useOpenedFile(recents: RecentFilesView | undefined, worktree: string) {
	const [opened, setOpened] = useState<Opened | null>(null);
	const fileTop = useRef<number | null>(null);
	const recorded = useCallback((path: string) => recents?.record(worktree, path), [recents, worktree]);
	const open = useCallback((next: Opened) => {
		recorded(next.path);
		fileTop.current = null;
		setOpened(next);
	}, [recorded]);
	const step = useCallback((target: OpenTarget) => {
		recorded(target.path);
		fileTop.current = null;
		setOpened(before => before === null ? before : { ...before, ...target });
	}, [recorded]);
	const close = useCallback(() => setOpened(null), []);
	return { opened, fileTop, open, step, close };
}

/**
 * The worktree's Files tab: the tree's open folders, the search and the list
 * of files it reads, the text search, and the file that is open.
 *
 * The tab reads the Show ignored files setting, then the worktree's own
 * folder and every open one, one after another (the bridge answers few reads
 * at once), each time it shows and each time the workspace is read again.
 */
export function useFiles(engine: PhoneEngine, repository: string, worktree: string, active: boolean, reloadTick: number, recents?: RecentFilesView): Files {
	const ignored = useRef(false);
	const place = { engine, repository, worktree, ignored };
	const { tree, readFolder, toggle, foldAll, shown, lastOpened } = useFolders(place);
	const { list, refreshList, enter } = useFileList(place);
	const [refreshing, setRefreshing] = useState(false);
	const places = useRef<Record<ListName, number>>({ tree: 0, names: 0, text: 0 });
	const find = useFindState(places, enter);
	const file = useOpenedFile(recents, worktree);
	const alive = useAlive();
	const text = useTextSearch({ engine, repository, worktree, query: find.search, wholeWord: find.wholeWord, enabled: find.finding && find.mode === "text" });
	const textAgain = useRef(text.again);
	textAgain.current = text.again;

	const refresh = useRefresh({ engine, ignored, shown, readFolder, refreshList, textAgain, setRefreshing, alive });

	useEffect(() => {
		if (active) void refresh();
	}, [active, reloadTick, refresh]);

	const recent = recents === undefined ? NO_RECENT : recentIn(recents.files, worktree);
	return { tree, refreshing, list, text, recent, lastOpened, ...find, ...file, opened: active ? file.opened : null, places, toggle, foldAll, refresh: () => void refresh() };
}

const NO_RECENT: readonly string[] = [];
