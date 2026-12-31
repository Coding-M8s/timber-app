import type { ChangeArea, Comparison, FileChangeTarget } from "../shared/file-changes";
import type { PullSection } from "./pull-comments";
import type { OpeningTab, WorktreeTab } from "./worktree-views";

/**
 * Where the person left off (issue 911): the screen the app was on, and for each worktree its last tab, session, file,
 * and diff, and where each was scrolled to. Kept on this phone only, as one value. It holds paths, ids, and scroll
 * places, never what a terminal, a file, or a diff says. Pure but for the store it is given, so it is tested without a page.
 */

/** Where a list or a pane was scrolled to: in pixels, and by the row at the top when its rows have keys. `line` is the terminal's own scrollback line. */
export interface Spot {
	top: number;
	row?: string;
	offset?: number;
	line?: number;
}

/** What has a place of its own: each tab's list, the Files tab's two search lists, and the session, the file, and the diff last opened. */
export type SpotName = WorktreeTab | "file-names" | "file-text" | "session" | "file" | "diff";

/** How the Files tab's search was left: open or not, by name or in the text, and Whole word (issue 915). */
export interface FindPlace {
	finding: boolean;
	mode: "names" | "text";
	wholeWord: boolean;
}

export interface WorktreePlace {
	tab: WorktreeTab;
	/** What is over the tabs, or null while they show. */
	showing: "session" | "file" | "diff" | null;
	/** The last one opened of each, also after Back closed it. */
	session: string | null;
	file: string | null;
	diff: FileChangeTarget | null;
	compare: Comparison;
	/** The Files tab's open folders and search, and the Pull request tab's folded sections: a scroll place means nothing without them. */
	folders: readonly string[];
	search: string;
	find: FindPlace;
	folded: readonly PullSection[];
	spots: Partial<Record<SpotName, Spot>>;
}

interface Saved {
	/** The id of the worktree the app is on, or null on Workspace and the screens opened from it. */
	open: string | null;
	workspace: Spot | null;
	/** By worktree id, the one used last at the end. */
	worktrees: Map<string, WorktreePlace>;
}

/** The worktrees kept; the one used longest ago goes first. A removed worktree goes the same way, since a list read while reconnecting says nothing. */
export const MAX_WORKTREES = 50;
/** The open folders kept of one worktree: each is a read when the Files tab opens. */
const MAX_FOLDERS = 50;
const MAX_TEXT = 4096;

const NOT_FINDING: FindPlace = { finding: false, mode: "names", wholeWord: false };

export const blankPlace = (): WorktreePlace => ({ tab: "sessions", showing: null, session: null, file: null, diff: null, compare: "uncommitted", folders: [], search: "", find: NOT_FINDING, folded: [], spots: {} });

/** Every tab and view, by its type, so one added to `WorktreeTab` is never read back as Sessions. */
const EACH_TAB: Record<WorktreeTab, true> = { sessions: true, changes: true, files: true, chops: true, bots: true, workflows: true, containers: true, "pull-request": true, review: true };
const TABS = Object.keys(EACH_TAB) as WorktreeTab[];
const SHOWING = ["session", "file", "diff"] as const;
const SPOTS: readonly SpotName[] = [...TABS, "file-names", "file-text", ...SHOWING];
const AREAS: readonly ChangeArea[] = ["staged", "unstaged", "conflicted", "base", "untracked"];
const SECTIONS: readonly PullSection[] = ["checks", "review", "comments", "description", "issue", "issue-comments"];

const recordOf = (value: unknown): Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {};
const listOf = (value: unknown): unknown[] => Array.isArray(value) ? value : [];
const textOf = (value: unknown): string | null => typeof value === "string" && value !== "" && value.length <= MAX_TEXT ? value : null;
const numberOf = (value: unknown): number | null => typeof value === "number" && Number.isFinite(value) ? value : null;
const oneOf = <T extends string>(all: readonly T[], value: unknown): T | null => all.find(each => each === value) ?? null;

function readSpot(value: unknown): Spot | null {
	const { top, row, offset, line } = recordOf(value);
	const pixels = numberOf(top);
	if (pixels === null || pixels < 0) return null;
	const key = textOf(row);
	const below = numberOf(offset);
	const at = numberOf(line);
	return { top: pixels, ...(key !== null && below !== null ? { row: key, offset: below } : {}), ...(at !== null && at >= 0 ? { line: Math.floor(at) } : {}) };
}

function readDiff(value: unknown): FileChangeTarget | null {
	const { area, path, previousPath } = recordOf(value);
	const found = oneOf(AREAS, area);
	const name = textOf(path);
	return found === null || name === null ? null : { area: found, path: name, previousPath: textOf(previousPath) };
}

function readFind(value: unknown): FindPlace {
	const { finding, mode, wholeWord } = recordOf(value);
	return { finding: finding === true, mode: mode === "text" ? "text" : "names", wholeWord: wholeWord === true };
}

function readPlace(value: unknown): WorktreePlace {
	const from = recordOf(value);
	const spots: WorktreePlace["spots"] = {};
	for (const name of SPOTS) {
		const spot = readSpot(recordOf(from.spots)[name]);
		if (spot !== null) spots[name] = spot;
	}
	return {
		tab: oneOf(TABS, from.tab) ?? "sessions",
		showing: oneOf(SHOWING, from.showing),
		session: textOf(from.session),
		file: textOf(from.file),
		diff: readDiff(from.diff),
		compare: from.compare === "base" ? "base" : "uncommitted",
		folders: listOf(from.folders).map(textOf).filter(each => each !== null).slice(0, MAX_FOLDERS),
		search: textOf(from.search) ?? "",
		find: readFind(from.find),
		folded: SECTIONS.filter(section => listOf(from.folded).includes(section)),
		spots,
	};
}

/** What a saved value holds. A missing or unreadable value is nothing remembered, and a part of a wrong shape is left out. */
export function readPlaces(text: string | null): Saved {
	let value: unknown = null;
	try {
		value = text === null ? null : JSON.parse(text);
	} catch {
		// Nothing is remembered.
	}
	const { open, workspace, worktrees } = recordOf(value);
	const pairs = listOf(worktrees).flatMap((pair): [string, WorktreePlace][] => {
		const id = textOf(listOf(pair)[0]);
		return id === null ? [] : [[id, readPlace(listOf(pair)[1])]];
	});
	return { open: textOf(open), workspace: readSpot(workspace), worktrees: new Map(pairs.slice(-MAX_WORKTREES)) };
}

const serializePlaces = ({ open, workspace, worktrees }: Saved): string =>
	JSON.stringify({ open, workspace, worktrees: [...worktrees].slice(-MAX_WORKTREES).map(([id, place]) => [id, { ...place, folders: place.folders.slice(0, MAX_FOLDERS) }]) });

/** One scroll place, to read when its list shows and to write as it scrolls. Null is no place: the top, or a terminal's last lines. */
export interface SpotKeeper {
	get(): Spot | null;
	set(spot: Spot | null): void;
}

/** A terminal's place: null at its last lines, else how far down the pane is, with the scrollback line on top when scrolled up in it. */
export function spotOf(following: boolean, { viewportY, baseY }: { viewportY: number; baseY: number }, top: number): Spot | null {
	if (viewportY < baseY) return { top, line: viewportY };
	return following ? null : { top };
}

/** A spot that is kept nowhere. */
export const unkeptSpot: SpotKeeper = { get: () => null, set: () => undefined };

/** A spot kept only while the screen that made it is open, for a list that does not show again when the app opens: the commit history (issue 818). */
export function memorySpot(): SpotKeeper {
	let spot: Spot | null = null;
	return {
		get: () => spot,
		set(next) {
			spot = next;
		},
	};
}

/** One worktree's place, held by its screen while it is open. */
export interface PlaceKeeper {
	now(): WorktreePlace;
	change(part: Partial<WorktreePlace>): void;
}

function keeperOf(first: WorktreePlace, changed: (place: WorktreePlace) => void): PlaceKeeper {
	let place = first;
	return {
		now: () => place,
		change(part) {
			place = { ...place, ...part };
			changed(place);
		},
	};
}

/** A place that is kept nowhere: the demo's, and a screen drawn with none. */
export const unkeptPlace = (): PlaceKeeper => keeperOf(blankPlace(), () => undefined);

/** The spot `name` of a worktree's place. `still` says whether it is still about the same session, file, or diff: a late write of the one before is dropped. */
export function spotKeeper(keeper: PlaceKeeper, name: SpotName, still: () => boolean = () => true): SpotKeeper {
	return {
		get: () => still() ? keeper.now().spots[name] ?? null : null,
		set(spot) {
			if (!still() || (spot === null && keeper.now().spots[name] === undefined)) return;
			const { [name]: _before, ...rest } = keeper.now().spots;
			keeper.change({ spots: spot === null ? rest : { ...rest, [name]: spot } });
		},
	};
}

/**
 * A scroll place in the shape of a ref, for a screen that keeps its own in `.current` (the File screen's pane): reading
 * it reads the spot, and setting it writes the spot. Null is no place kept; 0 is the top, kept.
 */
export function topRef(spot: SpotKeeper): { current: number | null } {
	return {
		get current() {
			return spot.get()?.top ?? null;
		},
		set current(top: number | null) {
			spot.set(top === null ? null : { top });
		},
	};
}

/** Scroll places by name in the shape of a record, as the Files tab keeps one per list: each reads and writes its spot of `keeper`. */
export function topsOf<N extends string>(keeper: PlaceKeeper, spots: Record<N, SpotName>): Record<N, number> {
	const tops = {} as Record<N, number>;
	for (const name of Object.keys(spots) as N[]) {
		const spot = spotKeeper(keeper, spots[name]);
		Object.defineProperty(tops, name, { enumerable: true, get: () => spot.get()?.top ?? 0, set: (top: number) => spot.set(top > 0 ? { top } : null) });
	}
	return tops;
}

/** The part of a place that says this session, file, or diff was opened by the person: it starts where a new one does, so its old spot goes. */
export function openedPart(place: WorktreePlace, opened: { session: string } | { file: string } | { diff: FileChangeTarget }): Partial<WorktreePlace> {
	const [name] = Object.keys(opened) as ["session" | "file" | "diff"];
	const { [name]: _before, ...spots } = place.spots;
	return { ...opened, spots };
}

/** How a worktree's screen was opened. */
export interface Entry {
	/** The app opened on it again: exactly what was on screen. Else its row was tapped: the last tab, with the last session, file, or diff of that tab. */
	restored?: boolean | undefined;
	/** What was asked for by name, which wins over the place: a session's mark or notification, or a tab. */
	session?: string | undefined;
	tab?: OpeningTab | undefined;
}

export interface Start {
	tab: WorktreeTab;
	session: string | null;
	file: string | null;
	diff: FileChangeTarget | null;
}

/** The last thing opened on each tab. */
const LAST: Record<WorktreeTab, WorktreePlace["showing"]> = { sessions: "session", changes: "diff", files: "file", chops: null, bots: null, workflows: null, containers: null, "pull-request": null, review: null };

/** What a worktree's screen starts with. A remembered session that is not `listed` any more is left out. */
export function worktreeStart(place: WorktreePlace, entry: Entry, listed: (session: string) => boolean): Start {
	if (entry.session !== undefined) return { tab: "sessions", session: entry.session, file: null, diff: null };
	if (entry.tab !== undefined) return { tab: entry.tab, session: null, file: null, diff: null };
	const showing = place.showing ?? (entry.restored === true ? null : LAST[place.tab]);
	return {
		tab: place.tab,
		session: showing === "session" && place.session !== null && listed(place.session) ? place.session : null,
		file: showing === "file" && place.tab === "files" ? place.file : null,
		diff: showing === "diff" && place.tab === "changes" ? place.diff : null,
	};
}

export interface PlacesOptions {
	store: { get(): string | null; set(value: string): void; clear(): void };
	/** Whether a desktop is saved. Without one nothing is written, so a screen that goes after Disconnect writes nothing back. */
	hasDesktop(): boolean;
	/** Whether the page is out of sight, when the phone may end it at any moment: a change is written at once. */
	hidden(): boolean;
	/** Run `write` a little later. Answers how to call it off. */
	later(write: () => void): () => void;
}

export interface SavedPlaces {
	/** The worktree the app was on, or null. */
	open(): string | null;
	setOpen(id: string | null): void;
	worktree(id: string): PlaceKeeper;
	/** The Workspace list's own place. */
	workspace: SpotKeeper;
	/** Write what has not been written yet. */
	flush(): void;
	/** Forget everything, here and in the store. A screen still open keeps its own place to itself from then on. */
	clear(): void;
}

export function createPlaces({ store, hasDesktop, hidden, later }: PlacesOptions): SavedPlaces {
	let saved = readPlaces(store.get());
	let callOff: (() => void) | null = null;

	const flush = () => {
		if (callOff === null) return;
		callOff();
		callOff = null;
		if (hasDesktop()) store.set(serializePlaces(saved));
	};
	const changed = () => {
		callOff ??= later(flush);
		if (hidden()) flush();
	};

	return {
		open: () => saved.open,
		setOpen(id) {
			if (saved.open === id) return;
			saved.open = id;
			changed();
		},
		worktree(id) {
			const into = saved;
			return keeperOf(into.worktrees.get(id) ?? blankPlace(), place => {
				if (into !== saved) return;
				into.worktrees.delete(id);
				into.worktrees.set(id, place);
				changed();
			});
		},
		workspace: {
			get: () => saved.workspace,
			set(spot) {
				if (spot === null && saved.workspace === null) return;
				saved.workspace = spot;
				changed();
			},
		},
		flush,
		clear() {
			callOff?.();
			callOff = null;
			saved = readPlaces(null);
			store.clear();
		},
	};
}
