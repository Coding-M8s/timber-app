import { type MutableRefObject, useCallback, useEffect, useRef, useState } from "react";
import { messageOf } from "../shared/error-message";
import type { PhoneEngine } from "../shared/phone/methods";
import type { WorktreeFilesResult } from "../shared/worktree-file-list";
import type { WorktreeFolderResult } from "../shared/worktree-folders";
import { type WorktreeTree, shownFolders, withAllClosed, withFolder } from "../mainview/file-tree";
import { type OpenTarget, type Opened } from "../mainview/file-order";
import { type FileListRead, unreadList } from "./files-format";
import { emptyTree, foldersRead, startReading, withAnswer } from "./files-tree";
import { type PlaceKeeper, type WorktreePlace, openedPart, spotKeeper, topRef, topsOf } from "./places";
import { recentIn } from "../shared/recent-files";
import type { RecentFilesView } from "./use-recent-files";
import type { TextState } from "./text-search-state";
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
	/** Given while the open file is one the app came back to (issue 911), not one tapped: the file is gone, so the list shows and it is forgotten. */
	onGone: (() => void) | undefined;
	/** What the list shown has been read, so its scroll place can be put back (issue 911). */
	ready: boolean;
	/** Where each list is scrolled to, kept as it scrolls and put back when it shows again, also after the app was closed (issue 911). */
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
function useFolders({ engine, repository, worktree, ignored }: Place, keeper: PlaceKeeper) {
	const [tree, setTree] = useState((): WorktreeTree => ({ ...emptyTree(repository, worktree), expanded: [...keeper.now().folders] }));
	const latest = useRef(tree);
	const reads = useRef(new Map<string, number>());
	const alive = useAlive();
	const [lastOpened, setLastOpened] = useState<string | null>(null);

	const change = useCallback((next: (tree: WorktreeTree) => WorktreeTree) => {
		const before = latest.current.expanded;
		latest.current = next(latest.current);
		setTree(latest.current);
		// The open folders are remembered (issue 911); a read changes none.
		if (latest.current.expanded !== before) keeper.change({ folders: latest.current.expanded });
	}, [keeper]);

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
function useFileList({ engine, repository, worktree, ignored }: Place, finding: boolean) {
	const [list, setList] = useState<FileListRead>(unreadList);
	// A search left open (issue 911) needs the list at the first refresh.
	const wanted = useRef(finding);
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

/**
 * The search's own state: its text, whether it is open, its choice, and Whole word, from where the person left off and
 * remembered as it changes (issue 911). A changed query or Whole word starts the results at the top.
 */
function useFindState(places: MutableRefObject<Record<ListName, number>>, enter: () => void, keeper: PlaceKeeper, reopened: boolean) {
	const [search, setSearchText] = useState(() => keeper.now().search);
	const [finding, setFindingState] = useState(reopened);
	const [mode, setModeState] = useState<FindMode>(() => keeper.now().find.mode);
	const [wholeWord, setWholeWordState] = useState(() => keeper.now().find.wholeWord);
	const keep = useCallback((part: Partial<WorktreePlace["find"]>) => keeper.change({ find: { ...keeper.now().find, ...part } }), [keeper]);
	const setSearch = useCallback((value: string) => {
		places.current.names = 0;
		places.current.text = 0;
		setSearchText(value);
		keeper.change({ search: value });
	}, [places, keeper]);
	const setFinding = useCallback((now: boolean) => {
		setFindingState(now);
		keep({ finding: now });
		if (now) enter();
	}, [enter, keep]);
	const setMode = useCallback((now: FindMode) => {
		setModeState(now);
		keep({ mode: now });
	}, [keep]);
	const setWholeWord = useCallback((now: boolean) => {
		places.current.text = 0;
		setWholeWordState(now);
		keep({ wholeWord: now });
	}, [places, keep]);
	return { search, finding, mode, wholeWord, setSearch, setFinding, setMode, setWholeWord };
}

/**
 * The file open on the File screen, which every file opened is recorded for, and where its pane was scrolled to. Both
 * are remembered in the worktree's place (issue 911). `start` is the file the app came back to: it has no list to step
 * through, and `restored` holds until another file is opened.
 */
function useOpenedFile(recents: RecentFilesView | undefined, worktree: string, keeper: PlaceKeeper, start: string | null) {
	const [shown, setShown] = useState<{ file: Opened; restored: boolean } | null>(() => start === null ? null : { file: { path: start, line: null, order: [] }, restored: true });
	const [fileTop] = useState(() => topRef(spotKeeper(keeper, "file")));
	const recorded = useCallback((path: string) => {
		recents?.record(worktree, path);
		// A file opened by the person starts at its top, so its old place goes.
		keeper.change(openedPart(keeper.now(), { file: path }));
	}, [recents, worktree, keeper]);
	const open = useCallback((next: Opened) => {
		recorded(next.path);
		setShown({ file: next, restored: false });
	}, [recorded]);
	const step = useCallback((target: OpenTarget) => {
		recorded(target.path);
		setShown(before => before === null ? before : { file: { ...before.file, ...target }, restored: false });
	}, [recorded]);
	const close = useCallback(() => setShown(null), []);
	const forget = useCallback(() => {
		keeper.change({ file: null });
		setShown(null);
	}, [keeper]);
	return { shown, fileTop, open, step, close, forget };
}

/** The file open over the tab, while it shows, and how to forget it while it is one the app came back to. */
export function openedOf(shown: { file: Opened; restored: boolean } | null, forget: () => void): Pick<Files, "opened" | "onGone"> {
	if (shown === null) return { opened: null, onGone: undefined };
	return { opened: shown.file, onGone: shown.restored ? forget : undefined };
}

/** The Files tab's lists, by the spot each keeps in the worktree's place. */
const LIST_SPOTS = { tree: "files", names: "file-names", text: "file-text" } as const;

/** Whether what the list shown has been read: every open folder, the list of files, or an answer of the text search. */
export function listReady(list: ListName, tree: WorktreeTree, files: FileListRead, text: TextState): boolean {
	if (list === "tree") return foldersRead(tree);
	if (list === "names") return files.files !== null || files.problem !== null;
	return text.found !== null || text.problem !== null;
}

/** Which list the panel shows. */
export function listOf(files: Pick<Files, "finding" | "mode">): ListName {
	if (!files.finding) return "tree";
	return files.mode === "text" ? "text" : "names";
}

/**
 * The search and the list of files it reads, and each list's scroll place, from the worktree's place (issue 911). A
 * search left open comes back open only on the Files tab, so nothing is searched on the desktop until it shows.
 */
function useFind(place: Place, keeper: PlaceKeeper, active: boolean) {
	const [reopened] = useState(() => active && keeper.now().find.finding);
	const { list, refreshList, enter } = useFileList(place, reopened);
	const [places] = useState(() => ({ current: topsOf(keeper, LIST_SPOTS) }));
	const find = useFindState(places, enter, keeper, reopened);
	return { list, refreshList, places, find };
}

interface FilesInput {
	engine: PhoneEngine;
	repository: string;
	worktree: string;
	/** The tab is the one shown. */
	active: boolean;
	reloadTick: number;
	recents?: RecentFilesView | undefined;
	/** The worktree's remembered place (issue 911), which the tab starts from and keeps. */
	place: PlaceKeeper;
	/** The file the app came back to, open on the File screen, or null. */
	start: string | null;
}

/**
 * The worktree's Files tab: the tree's open folders, the search and the list
 * of files it reads, the text search, and the file that is open.
 *
 * The tab reads the Show ignored files setting, then the worktree's own
 * folder and every open one, one after another (so many open folders do not
 * fill the page's turns for reads), each time it shows and each time the
 * workspace is read again.
 */
export function useFiles({ engine, repository, worktree, active, reloadTick, recents, place: keeper, start }: FilesInput): Files {
	const ignored = useRef(false);
	const place = { engine, repository, worktree, ignored };
	const { tree, readFolder, toggle, foldAll, shown, lastOpened } = useFolders(place, keeper);
	const [refreshing, setRefreshing] = useState(false);
	const { list, refreshList, places, find } = useFind(place, keeper, active);
	const { shown: file, forget, ...opened } = useOpenedFile(recents, worktree, keeper, start);
	const alive = useAlive();
	const text = useTextSearch({ engine, repository, worktree, query: find.search, wholeWord: find.wholeWord, enabled: find.finding && find.mode === "text" });
	const textAgain = useRef(text.again);
	textAgain.current = text.again;

	const refresh = useRefresh({ engine, ignored, shown, readFolder, refreshList, textAgain, setRefreshing, alive });

	useEffect(() => {
		if (active) void refresh();
	}, [active, reloadTick, refresh]);

	const recent = recents === undefined ? NO_RECENT : recentIn(recents.files, worktree);
	const ready = listReady(listOf(find), tree, list, text.state);
	return { tree, refreshing, list, text, recent, lastOpened, ...find, ...opened, ...openedOf(active ? file : null, forget), ready, places, toggle, foldAll, refresh: () => void refresh() };
}

const NO_RECENT: readonly string[] = [];
