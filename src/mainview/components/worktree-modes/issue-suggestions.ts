import type { IssueTrackers } from "../../../shared/issue-trackers";
import { type IssueSearchRequest, type IssueSearchResult, SEARCH_TEXT_LIMIT, type SuggestedIssue } from "../../../shared/issue-search";
import type { IssueTracker } from "../../../shared/model";
import { TRACKING_SETTINGS_PLACE } from "../../issue-board-format";
import { TRACKER_NAMES } from "../../issue-format";
import { chosenTracker } from "./tracker-choice";
import { type Schedule, scheduleWithTimer } from "../../../shared/schedule";

/**
 * Issue suggestions under the New worktree dialog's Name field, without
 * markup. Plain code and one small holder of state, so all of it is tested
 * without a window, with a clock the test moves.
 *
 * Typing never waits for a search: the Name changes at once, and the list
 * follows when Timber answers. A search starts only once typing has paused
 * (`SUGGEST_DEBOUNCE_MS`), at most one runs at a time, and only the latest
 * text waits behind it. Answers are kept for the dialog's life, so typing
 * back to an earlier text shows its list at once. An answer for text that is
 * no longer in the field is kept but never shown, so an older answer never
 * replaces a newer one.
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
	/** A search for the text in the field is waiting or running. */
	searching: boolean;
	/** A quiet line about why there are no suggestions, or null. */
	hint: string | null;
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
	 * closes the dialog).
	 */
	key(key: string): SuggestedIssue | boolean;
	/** Name lost the keyboard: the list closes, so it never covers the fields below. An arrow key opens it again. */
	blur(): void;
	/** The Name a pick fills in: `github:42` or `jira:ENG-42`. Closes the list. */
	pick(issue: SuggestedIssue): string;
	/**
	 * Stop while the dialog is gone: the waiting search never starts, and the
	 * running one's answer is kept but not shown. Typing again starts over.
	 */
	pause(): void;
}

/** What searches and when. Only the search is needed; tests pass their own clock. */
export interface SuggestionsOptions {
	search: (request: IssueSearchRequest) => Promise<IssueSearchResult>;
	repository: string;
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
	const chosen = chosenTracker(options, pick);
	if (chosen !== null) return chosen;
	if (options.defaultTracker !== null) return options.defaultTracker;
	return options.available.length === 1 ? options.available[0]! : null;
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
	const name = TRACKER_NAMES[tracker];
	if (!result.ok) return result.unsupported ? "Issue suggestions need a Timber built from its main branch." : `No suggestions: could not search ${name}.`;
	if (result.outcome === "found") return null;
	switch (result.reason) {
		case "offline": return `No suggestions: ${name} could not be reached.`;
		case "sign-in-needed": return tracker === "github"
			? "No suggestions: GitHub needs a sign-in. Run gh auth login."
			: `No suggestions: ${name} needs a sign-in. Set it up in ${TRACKING_SETTINGS_PLACE}.`;
		case "not-configured": return `No suggestions: ${name} is not set up for searching.`;
		case "not-found":
		case "forbidden": return `No suggestions: this ${name} login cannot search these issues.`;
		case "failed": return `No suggestions: ${name} did not answer the search.`;
	}
}

/** Whether a failure will not change while the dialog is open, so the tracker is not asked again. */
function lasting(result: IssueSearchResult): boolean {
	if (!result.ok) return result.unsupported;
	return result.outcome === "failed" && (result.reason === "sign-in-needed" || result.reason === "not-configured" || result.reason === "not-found" || result.reason === "forbidden");
}

const EMPTY: SuggestionsState = { issues: [], open: false, highlighted: -1, searching: false, hint: null };

/** A search: which tracker, and the text. */
interface Query { tracker: IssueTracker; text: string }

/** What one set of suggestions holds while the dialog is open. */
interface Suggesting {
	search: SuggestionsOptions["search"];
	repository: string;
	schedule: Schedule;
	debounceMs: number;
	listeners: Set<() => void>;
	/** Answers by tracker and text, for the dialog's life. Only lists are kept, so a passing failure is asked again. */
	answers: Map<string, Extract<IssueSearchResult, { ok: true; outcome: "found" }>>;
	/** A failure that will not change, by tracker, or under "*" for a Timber without the command. */
	stopped: Map<string, string>;
	state: SuggestionsState;
	/** What the field asks for now, or null for nothing. */
	wanted: Query | null;
	cancelWait: (() => void) | null;
	running: boolean;
	/** The latest text waiting for the running search to end. */
	queued: Query | null;
}

const keyOf = (query: Query) => `${query.tracker}\n${query.text}`;
const isWanted = (s: Suggesting, query: Query) => s.wanted !== null && keyOf(s.wanted) === keyOf(query);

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

/** Show what is known for the wanted text: a kept list, a lasting failure, or wait for a search. */
function show(s: Suggesting): boolean {
	if (s.wanted === null) return true;
	const reason = s.stopped.get("*") ?? s.stopped.get(s.wanted.tracker);
	if (reason !== undefined) {
		update(s, { ...EMPTY, hint: reason });
		return true;
	}
	const kept = s.answers.get(keyOf(s.wanted));
	if (kept) {
		update(s, { issues: kept.issues, open: kept.issues.length > 0, highlighted: -1, searching: false, hint: null });
		return true;
	}
	return false;
}

async function run(s: Suggesting, query: Query): Promise<void> {
	s.running = true;
	let result: IssueSearchResult;
	try {
		result = await s.search({ repository: s.repository, ...query });
	} catch {
		result = { ok: false, unsupported: false, message: "The search did not answer." };
	}
	s.running = false;
	if (result.ok && result.outcome === "found") s.answers.set(keyOf(query), result);
	else if (lasting(result)) s.stopped.set(!result.ok ? "*" : query.tracker, suggestionHint(query.tracker, result)!);
	if (isWanted(s, query)) {
		if (!show(s)) update(s, { ...EMPTY, hint: suggestionHint(query.tracker, result) });
	}
	const next = s.queued;
	s.queued = null;
	if (next !== null && isWanted(s, next) && !show(s)) void run(s, next);
}

function start(s: Suggesting, query: Query): void {
	s.cancelWait = null;
	if (!isWanted(s, query) || show(s)) return;
	if (s.running) s.queued = query;
	else void run(s, query);
}

function stopWaiting(s: Suggesting): void {
	s.cancelWait?.();
	s.cancelWait = null;
}

/** The Name or the tracker changed. */
function typeName(s: Suggesting, name: string, tracker: IssueTracker | null): void {
	stopWaiting(s);
	const text = searchText(name);
	if (tracker === null || text === null) {
		s.wanted = null;
		s.queued = null;
		if (s.state !== EMPTY) update(s, EMPTY);
		return;
	}
	const query = { tracker, text };
	if (s.wanted !== null && keyOf(s.wanted) === keyOf(query)) return;
	const sameTracker = s.wanted?.tracker === tracker;
	s.wanted = query;
	if (show(s)) return;
	// The old list stays while the next is found, so the field does not jump, but nothing in it is highlighted.
	// Another tracker's list is dropped: those issues are not what a pick would now mean.
	update(s, { ...(sameTracker ? {} : { issues: [], open: false }), highlighted: -1, searching: true, hint: null });
	s.cancelWait = s.schedule(() => start(s, query), s.debounceMs);
}

/** Closes the list, if it is open; true when it was. */
function closeList(s: Suggesting): boolean {
	if (!s.state.open) return false;
	update(s, { open: false, highlighted: -1 });
	return true;
}

/** An arrow key opens the list and moves the highlight; false while there is nothing to move through. */
function moveHighlight(s: Suggesting, step: 1 | -1): boolean {
	const { issues, open, highlighted, searching } = s.state;
	if (issues.length === 0 || searching) return false;
	update(s, { open: true, highlighted: arrowTarget(issues.length, open ? highlighted : -1, step) });
	return true;
}

function pressKey(s: Suggesting, key: string): SuggestedIssue | boolean {
	const { issues, open, highlighted } = s.state;
	if (key === "Escape") return closeList(s);
	if (key === "ArrowDown" || key === "ArrowUp") return moveHighlight(s, key === "ArrowDown" ? 1 : -1);
	if (key === "Enter" && open && highlighted >= 0) return issues[highlighted] ?? false;
	return false;
}

export function createIssueSuggestions(options: SuggestionsOptions): IssueSuggestions {
	const { search, repository, schedule = scheduleWithTimer, debounceMs = SUGGEST_DEBOUNCE_MS } = options;
	const s: Suggesting = {
		search, repository, schedule, debounceMs,
		listeners: new Set(), answers: new Map(), stopped: new Map(),
		state: EMPTY, wanted: null, cancelWait: null, running: false, queued: null,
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
			closeList(s);
		},
		pick(issue) {
			update(s, { ...EMPTY });
			return pickedName(issue);
		},
		pause() {
			stopWaiting(s);
			s.queued = null;
			s.wanted = null;
			s.state = EMPTY;
		},
	};
}
