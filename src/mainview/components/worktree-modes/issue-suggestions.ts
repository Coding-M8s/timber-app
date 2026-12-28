import type { IssueListResult } from "../../../shared/issue-lists";
import type { IssueTrackers } from "../../../shared/issue-trackers";
import { type IssueSearchRequest, type IssueSearchResult, SEARCH_TEXT_LIMIT, type SuggestedIssue } from "../../../shared/issue-search";
import type { IssueTracker } from "../../../shared/model";
import { TRACKER_NAMES } from "../../issue-format";
import { githubLink, sameRepository } from "../../check-out-format";
import { defaultSuggestionTracker, issueLinkSelector } from "../../../shared/issue-trackers";
import { chosenTracker } from "./tracker-choice";
import { type Schedule, scheduleWithTimer } from "../../../shared/schedule";
import { OPENING_READ_HINT, PRELOADED_LISTS, type Preload, type PreloadedList, READING_PRELOAD, UNSUPPORTED_HINT, keptHighlight, localMatches, mergeUnder, preloadNote, preloadedIssues, reasonHint, settlesText } from "./issue-preload";

/**
 * Issue suggestions under the New worktree dialog's Name field, without
 * markup. Plain code and one small holder of state, so all of it is tested
 * without a window, with a clock the test moves.
 *
 * With a `preload` read, the first time a tracker is wanted its `open`,
 * `assigned`, and `my-sprint` lists are read at the same time, at most once
 * per tracker for the dialog's life, a failure included (./issue-preload.ts).
 * An empty Name lists the open issues among them that are mine or
 * unassigned, my sprint's first, as soon as one list answers, filling in as
 * the others do without moving the highlighted issue.
 *
 * Typed text filters those issues at once, on key and title words. Timber's
 * search is asked only when none matches, or when `open` was capped or not
 * read, so a match could be missing. Typing never waits for that search: a
 * search starts only once typing has paused (`SUGGEST_DEBOUNCE_MS`), at most
 * one runs at a time, and only the latest text waits behind it. Its issues
 * go under the local matches, never moving them, and someone else's are
 * left out. Answers are kept for the dialog's life, so typing back to an
 * earlier text shows its list at once. An answer for text that is no longer
 * in the field is kept but never shown, so an older answer never replaces a
 * newer one.
 */

/** How long typing must pause before a search starts. */
export const SUGGEST_DEBOUNCE_MS = 250;

export interface SuggestionsState {
	/** The issues on screen, for `text`. Empty when there is no list. */
	issues: SuggestedIssue[];
	/** Whether the list shows. Escape closes it until the Name changes. */
	open: boolean;
	/** The position of the highlighted issue, or -1 for none. Nothing is highlighted until an arrow key moves there, so Enter on typed text still creates. */
	highlighted: number;
	/** A search for the text in the field is waiting or running, or, for an empty Name, its lists are read. */
	searching: boolean;
	/** A quiet line about why there are no suggestions, or null. */
	hint: string | null;
	/** What the list is, shown above it, when it is the list of an empty Name: such as "Open issues in GitHub, yours or unassigned, 23 issues". Null for typed text. */
	caption: string | null;
}

export interface IssueSuggestions {
	getState(): SuggestionsState;
	subscribe(listener: () => void): () => void;
	/** The Name or the tracker changed. Never waits. */
	type(name: string, tracker: IssueTracker | null): void;
	/**
	 * A key pressed in the Name field. Returns the issue Enter picked, true
	 * for a key the list used, or false for a key it left alone (so Enter
	 * with nothing highlighted still submits, and Escape with no list still
	 * closes the dialog). On an empty Name's list, Escape closes only a list
	 * with an issue highlighted; with none, it closes the dialog.
	 */
	key(key: string): SuggestedIssue | boolean;
	/** Name lost the keyboard: the list closes, so it never covers the fields below. An arrow key opens it again. */
	blur(): void;
	/** Name has the keyboard again: an empty Name's list shows again. Name starts with it, as the dialog opens with the keyboard there. */
	focus(): void;
	/** The Name a pick fills in (`pickedName` by default: `github:42` or `jira:ENG-42`). Closes the list. */
	pick(issue: SuggestedIssue): string;
	/** The Name is settled as it is, as when its link is removed: it lists and searches nothing until it is edited, as after a pick. */
	settle(name: string): void;
	/**
	 * Stop while the dialog is gone: the waiting search never starts, and the
	 * running one's answer is kept but not shown. Typing again starts over.
	 */
	pause(): void;
}

/** What searches and when. Only the search is needed; tests pass their own clock. */
export interface SuggestionsOptions {
	search: (request: IssueSearchRequest) => Promise<IssueSearchResult>;
	/** Reads one list of a tracker's issues, for the list under an empty Name and the matches of typed text. Without it, an empty Name lists nothing and typed text is only searched. */
	preload?: (tracker: IssueTracker, list: PreloadedList) => Promise<IssueListResult>;
	/** A list as read before, such as ahead of the dialog, shown at once while `preload` reads it again. */
	kept?: (tracker: IssueTracker, list: PreloadedList) => IssueListResult | undefined;
	repository: string;
	/** The Name a pick fills in, `pickedName` by default. Until that Name is edited, it lists and searches nothing. */
	pickedName?: (issue: SuggestedIssue) => string;
	schedule?: Schedule;
	debounceMs?: number;
}

/**
 * The tracker suggestions come from: the one picked in the Tracker field,
 * else Timber's default tracker, else the only tracker set up. Null while
 * the trackers are read, or when none applies.
 */
export function suggestionTracker(options: IssueTrackers | undefined, pick: IssueTracker | null): IssueTracker | null {
	if (!options?.ok) return null;
	return chosenTracker(options, pick) ?? defaultSuggestionTracker(options);
}

/** The text to search for a Name, or null when the Name is not something to search: empty, too long, or already naming a tracker. */
export function searchText(name: string): string | null {
	const text = name.trim();
	if (text === "" || Array.from(text).length > SEARCH_TEXT_LIMIT) return null;
	if (/^(github|jira|linear):/i.test(text)) return null;
	return text;
}

/** The Name a picked issue fills in. Timber still decides the branch. */
export function pickedName(issue: Pick<SuggestedIssue, "tracker" | "key">): string {
	return `${issue.tracker}:${issue.key}`;
}

/** The quiet line for a search that found nothing to show. Null for an answer that is a list. */
export function suggestionHint(tracker: IssueTracker, result: IssueSearchResult): string | null {
	if (!result.ok) return result.unsupported ? UNSUPPORTED_HINT : `No suggestions: could not search ${TRACKER_NAMES[tracker]}.`;
	if (result.outcome === "found") return null;
	return reasonHint(tracker, result.reason);
}

/**
 * Whether a pick of a listed issue names that issue here: Timber can be
 * given its key, and a GitHub issue is of this repository. A GitHub
 * project's sprint can hold issues of other repositories, and `github:42`
 * names issue 42 of this one. `githubRepository` is this repository's
 * github.com "owner/name", or null.
 */
export function pickableHere(issue: SuggestedIssue, githubRepository: string | null): boolean {
	if (issueLinkSelector(issue.tracker, issue.key) === null) return false;
	if (issue.tracker !== "github") return true;
	const link = githubLink(issue.url);
	return link !== null && link.kind === "issues" && githubRepository !== null && sameRepository(link.repository, githubRepository);
}

/** A list with only the issues a pick can name here (see `pickableHere`), so its count says what is listed. */
export function listedHere(result: IssueListResult, githubRepository: string | null): IssueListResult {
	if (!result.ok || result.outcome !== "found") return result;
	return { ...result, issues: result.issues.filter(issue => pickableHere(issue, githubRepository)) };
}

/** Whether a failure will not change while the dialog is open, so the tracker is not asked again. */
function lasting(result: IssueSearchResult): boolean {
	if (!result.ok) return result.unsupported;
	return result.outcome === "failed" && (result.reason === "sign-in-needed" || result.reason === "not-configured" || result.reason === "not-found" || result.reason === "forbidden");
}

const EMPTY: SuggestionsState = { issues: [], open: false, highlighted: -1, searching: false, hint: null, caption: null };

/** A search: which tracker, and the text. */
interface Query { tracker: IssueTracker; text: string }

/** What one set of suggestions holds while the dialog is open. */
interface Suggesting {
	search: SuggestionsOptions["search"];
	preload: SuggestionsOptions["preload"];
	kept: SuggestionsOptions["kept"];
	repository: string;
	pickedName: (issue: SuggestedIssue) => string;
	/** The Name the last pick filled in, or that was settled, until it is edited, or null. */
	picked: string | null;
	schedule: Schedule;
	debounceMs: number;
	listeners: Set<() => void>;
	/** Answers by tracker and text, for the dialog's life. Only lists are kept, so a passing failure is asked again. */
	answers: Map<string, Extract<IssueSearchResult, { ok: true; outcome: "found" }>>;
	/** A passing failure's quiet line, by tracker and text, until that text is typed again. */
	failed: Map<string, string>;
	/** A failure that will not change, by tracker, or under "*" for a Timber without the command. */
	stopped: Map<string, string>;
	state: SuggestionsState;
	/** What the field asks for now, or null for nothing. */
	wanted: Query | null;
	/** The issues shown are an earlier text's, kept while the search for this one runs so the field does not jump. Arrows and Enter leave them alone. */
	stale: boolean;
	cancelWait: (() => void) | null;
	running: boolean;
	/** The latest text waiting for the running search to end. */
	queued: Query | null;
	/** The text the running search is for, or null. */
	asking: Query | null;
	/** The lists read when a tracker is first wanted, by tracker, for the dialog's life. */
	preloads: Map<IssueTracker, Preload>;
	/** The tracker whose list an empty Name asks for now, or null. */
	wantedOpening: IssueTracker | null;
	/** Whether Name has the keyboard, so the empty Name's list may show by itself. */
	focused: boolean;
}

const keyOf = (query: Query) => `${query.tracker}\n${query.text}`;
const isWanted = (s: Suggesting, query: Query) => s.wanted !== null && keyOf(s.wanted) === keyOf(query);
const stopReason = (s: Suggesting, tracker: IssueTracker) => s.stopped.get("*") ?? s.stopped.get(tracker);

/**
 * Where an arrow key moves the highlight in a list of `count` issues, from
 * `from` (-1 for none): Down from none goes to the first, Up to the last, and
 * either wraps around at the ends.
 */
export function arrowTarget(count: number, from: number, step: 1 | -1): number {
	if (from === -1) return step === 1 ? 0 : count - 1;
	return (from + step + count) % count;
}

function update(s: Suggesting, change: Partial<SuggestionsState>): void {
	s.state = { ...s.state, ...change };
	for (const listener of [...s.listeners]) listener();
}

/** The preloaded issues that match a text, in their order. */
function localFor(s: Suggesting, query: Query): SuggestedIssue[] {
	const preload = s.preloads.get(query.tracker);
	return preload ? localMatches(preloadedIssues(preload), query.text) : [];
}

/** Whether a text still needs Timber's search: nothing kept or failed for it, and the preloaded issues do not settle it. */
function needsSearch(s: Suggesting, query: Query): boolean {
	const key = keyOf(query);
	if (s.answers.has(key) || s.failed.has(key) || stopReason(s, query.tracker) !== undefined) return false;
	return !settlesText(s.preloads.get(query.tracker), localFor(s, query));
}

/**
 * Show `issues` for what the field asks now. A list rebuilt for the same
 * ask, as more is read, keeps whether it is open and its highlighted issue;
 * a new one opens when `opens`, with nothing highlighted.
 */
function showList(s: Suggesting, issues: SuggestedIssue[], fresh: boolean, opens: boolean, change: Partial<SuggestionsState>): void {
	const { state } = s;
	const continuing = !fresh && !s.stale && state.issues.length > 0;
	s.stale = false;
	const open = issues.length > 0 && (continuing ? state.open : opens);
	update(s, { ...EMPTY, ...change, issues, open, highlighted: continuing && open ? keptHighlight(state.issues, state.highlighted, issues) : -1 });
}

/**
 * Show what is known for the wanted text: the preloaded matches, with the
 * search's issues under them once it answered, or the line for why there
 * are none. False when there is nothing to show yet, as no preloaded issue
 * matches and the search has not answered.
 */
function showTyped(s: Suggesting, fresh: boolean): boolean {
	const query = s.wanted!;
	const local = localFor(s, query);
	const searching = needsSearch(s, query);
	if (searching && local.length === 0) return false;
	if (!searching) {
		stopWaiting(s);
		s.queued = null;
	}
	const kept = s.answers.get(keyOf(query));
	const hint = stopReason(s, query.tracker) ?? s.failed.get(keyOf(query)) ?? null;
	// Opens by itself only while Name has the keyboard, so a late answer never covers the fields below.
	showList(s, kept ? mergeUnder(local, kept.issues) : local, fresh, s.focused, { searching, hint });
	return true;
}

/** Keep a search's answer: a list for its text, a lasting failure for its tracker (or "*"), or a passing failure for its text. */
function keepAnswer(s: Suggesting, query: Query, result: IssueSearchResult): void {
	const hint = suggestionHint(query.tracker, result);
	if (result.ok && result.outcome === "found") s.answers.set(keyOf(query), result);
	else if (lasting(result)) s.stopped.set(!result.ok ? "*" : query.tracker, hint!);
	else s.failed.set(keyOf(query), hint!);
}

/** Show what a search's answer changed. A lasting failure also answers a newer text of the same tracker, or under "*" every text and the empty Name. */
function showAnswered(s: Suggesting, query: Query): void {
	if (s.wanted !== null && (isWanted(s, query) || !needsSearch(s, s.wanted))) showTyped(s, false);
	else if (s.wantedOpening !== null && s.stopped.has("*")) showOpening(s, s.wantedOpening, false);
}

async function run(s: Suggesting, query: Query): Promise<void> {
	s.running = true;
	s.asking = query;
	let result: IssueSearchResult;
	try {
		result = await s.search({ repository: s.repository, ...query });
	} catch {
		result = { ok: false, unsupported: false, message: "The search did not answer." };
	}
	s.running = false;
	s.asking = null;
	keepAnswer(s, query, result);
	showAnswered(s, query);
	const next = s.queued;
	s.queued = null;
	if (next !== null && isWanted(s, next) && needsSearch(s, next)) void run(s, next);
}

function start(s: Suggesting, query: Query): void {
	s.cancelWait = null;
	if (!isWanted(s, query)) return;
	// Answered meanwhile, by a lasting failure of an earlier text or by the preloaded issues: show that instead.
	if (!needsSearch(s, query)) return void showTyped(s, false);
	if (s.running) s.queued = query;
	else void run(s, query);
}

function stopWaiting(s: Suggesting): void {
	s.cancelWait?.();
	s.cancelWait = null;
}

/** Show an empty Name's list of a tracker, or its note: what was read, or that it is read now. */
function showOpening(s: Suggesting, tracker: IssueTracker, fresh: boolean): void {
	const stopped = s.stopped.get("*");
	if (stopped !== undefined) return update(s, { ...EMPTY, hint: stopped });
	const note = preloadNote(tracker, s.preloads.get(tracker) ?? READING_PRELOAD);
	if (note.kind === "reading") return update(s, { ...EMPTY, searching: true, hint: OPENING_READ_HINT });
	if (note.kind === "hint") return update(s, { ...EMPTY, hint: note.hint });
	showList(s, note.issues, fresh, s.focused, { caption: note.caption });
}

async function readList(s: Suggesting, tracker: IssueTracker, list: PreloadedList, preload: NonNullable<SuggestionsOptions["preload"]>): Promise<void> {
	let result: IssueListResult;
	try {
		result = await preload(tracker, list);
	} catch {
		result = { ok: false, unsupported: false, message: "The issue list did not answer." };
	}
	s.preloads.set(tracker, { ...s.preloads.get(tracker)!, [list]: result });
	// A Timber without the command cannot search either.
	if (!result.ok && result.unsupported) s.stopped.set("*", UNSUPPORTED_HINT);
	if (s.wantedOpening === tracker) showOpening(s, tracker, false);
	else if (s.wanted?.tracker === tracker) refreshTyped(s, s.wanted);
}

/**
 * A list answered while text is typed. A list read before can lose a match
 * when read again (the issue closed, or someone took it) or come back cut
 * off, so the text can need a search it did not need: its matches leave the
 * screen at once, and the search starts unless one waits or runs for it.
 */
function refreshTyped(s: Suggesting, query: Query): void {
	// An earlier text's list kept while this one's search waits stays, as when typing.
	if (!showTyped(s, false) && !s.stale) {
		update(s, { issues: [], open: false, highlighted: -1, searching: true, hint: null, caption: null });
		s.stale = true;
	}
	if (s.state.searching && !searchOnItsWay(s, query)) s.cancelWait = s.schedule(() => start(s, query), s.debounceMs);
}

const searchOnItsWay = (s: Suggesting, query: Query) =>
	s.cancelWait !== null || [s.asking, s.queued].some(other => other !== null && keyOf(other) === keyOf(query));

/** Start reading a tracker's lists, all at once, the first time it is wanted. A failure is not read again. */
function preloadFor(s: Suggesting, tracker: IssueTracker): void {
	if (!s.preload || s.preloads.has(tracker) || s.stopped.has("*")) return;
	// What was read before shows at once; each read then brings it up to date.
	s.preloads.set(tracker, Object.fromEntries(PRELOADED_LISTS.map(list => [list, s.kept?.(tracker, list) ?? "reading"])) as Preload);
	for (const list of PRELOADED_LISTS) void readList(s, tracker, list, s.preload);
}

/** An empty Name: the tracker's open issues that are mine or unassigned. */
function wantOpening(s: Suggesting, tracker: IssueTracker): void {
	s.wanted = null;
	s.queued = null;
	if (s.wantedOpening === tracker) return;
	s.wantedOpening = tracker;
	showOpening(s, tracker, true);
}

/** Typed text to match and search, of a tracker. */
function wantText(s: Suggesting, query: Query): void {
	// The same text again, such as with a trailing space, keeps its waiting search.
	if (s.wanted !== null && keyOf(s.wanted) === keyOf(query)) return;
	stopWaiting(s);
	const sameTracker = s.wanted?.tracker === query.tracker;
	s.wanted = query;
	// A passing failure is asked again when its text is typed again.
	s.failed.delete(keyOf(query));
	if (!showTyped(s, true)) {
		// The old list stays while the next is found, so the field does not jump, but nothing in it is highlighted.
		// Another tracker's list is dropped: those issues are not what a pick would now mean. So is the empty Name's list, as its issues are not matches.
		update(s, { ...(sameTracker ? {} : { issues: [], open: false }), highlighted: -1, searching: true, hint: null, caption: null });
		s.stale = true;
	}
	if (s.state.searching) s.cancelWait = s.schedule(() => start(s, query), s.debounceMs);
}

/**
 * The text to match and search for a Name, as `searchText`, or null for a
 * Name a pick filled in, until it is edited: it is the issue already, even
 * when it reads as text, such as `ENG-42`.
 */
function typedText(s: Suggesting, name: string): string | null {
	if (s.picked !== name) s.picked = null;
	return s.picked === null ? searchText(name) : null;
}

/** The Name or the tracker changed. */
function typeName(s: Suggesting, name: string, tracker: IssueTracker | null): void {
	if (tracker !== null) preloadFor(s, tracker);
	const text = typedText(s, name);
	if (tracker !== null && text !== null) {
		s.wantedOpening = null;
		return wantText(s, { tracker, text });
	}
	stopWaiting(s);
	if (tracker !== null && s.preload && name.trim() === "") return wantOpening(s, tracker);
	s.wantedOpening = null;
	s.wanted = null;
	s.queued = null;
	if (s.state !== EMPTY) update(s, EMPTY);
}

/** Closes the list, if it is open; true when it was. */
function closeList(s: Suggesting): boolean {
	if (!s.state.open) return false;
	update(s, { open: false, highlighted: -1 });
	return true;
}

/** An arrow key opens the list and moves the highlight; false while there is nothing to move through. */
function moveHighlight(s: Suggesting, step: 1 | -1): boolean {
	const { issues, open, highlighted } = s.state;
	if (issues.length === 0 || s.stale) return false;
	update(s, { open: true, highlighted: arrowTarget(issues.length, open ? highlighted : -1, step) });
	return true;
}

function pressKey(s: Suggesting, key: string): SuggestedIssue | boolean {
	const { issues, open, highlighted } = s.state;
	// The empty Name's list shows by itself, so Escape with nothing highlighted closes the dialog, as it would without the list.
	if (key === "Escape") return s.wantedOpening !== null && highlighted < 0 ? false : closeList(s);
	if (key === "ArrowDown" || key === "ArrowUp") return moveHighlight(s, key === "ArrowDown" ? 1 : -1);
	if (key === "Enter" && open && highlighted >= 0) return issues[highlighted] ?? false;
	return false;
}

/** Stop waiting for any text or list: the waiting search never starts, and a running one's answer is kept but not shown. */
function wantNothing(s: Suggesting): void {
	stopWaiting(s);
	s.queued = null;
	s.wanted = null;
	s.wantedOpening = null;
	s.stale = false;
}

export function createIssueSuggestions(options: SuggestionsOptions): IssueSuggestions {
	const { search, preload, kept, repository, schedule = scheduleWithTimer, debounceMs = SUGGEST_DEBOUNCE_MS } = options;
	const s: Suggesting = {
		search, preload, kept, repository, pickedName: options.pickedName ?? pickedName, picked: null, schedule, debounceMs,
		listeners: new Set(), answers: new Map(), failed: new Map(), stopped: new Map(),
		state: EMPTY, wanted: null, stale: false, cancelWait: null, running: false, queued: null, asking: null,
		preloads: new Map(), wantedOpening: null, focused: true,
	};
	return {
		getState: () => s.state,
		subscribe(listener) {
			s.listeners.add(listener);
			return () => void s.listeners.delete(listener);
		},
		type(name, tracker) {
			typeName(s, name, tracker);
		},
		key(key) {
			return pressKey(s, key);
		},
		blur() {
			s.focused = false;
			closeList(s);
		},
		focus() {
			s.focused = true;
			if (s.wantedOpening !== null && !s.state.open && s.state.issues.length > 0) update(s, { open: true, highlighted: -1 });
		},
		pick(issue) {
			// The name a pick fills can be the text typed, so the field may not tell of it: nothing waits for that text any more.
			wantNothing(s);
			s.picked = s.pickedName(issue);
			update(s, { ...EMPTY });
			return s.picked;
		},
		settle(name) {
			s.picked = name;
		},
		pause() {
			wantNothing(s);
			s.state = EMPTY;
		},
	};
}
