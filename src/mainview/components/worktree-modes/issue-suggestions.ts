import type { IssueListResult } from "../../../shared/issue-lists";
import type { IssueTrackers } from "../../../shared/issue-trackers";
import { type IssueSearchRequest, type IssueSearchResult, SEARCH_TEXT_LIMIT, type SuggestedIssue } from "../../../shared/issue-search";
import type { IssueTracker } from "../../../shared/model";
import { TRACKING_SETTINGS_PLACE, describeListSummary } from "../../issue-board-format";
import { TRACKER_NAMES } from "../../issue-format";
import { githubLink, sameRepository } from "../../check-out-format";
import { issueLinkSelector } from "../../../shared/issue-trackers";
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
 *
 * With an `opening` read, an empty Name lists my issues in the current
 * sprint that are not done, read at once with no pause, and at most once
 * per tracker for the dialog's life, a failure included. Clearing the Name
 * shows that list again without a second read.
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
	/** What the list is, shown above it, when it is the opening list of an empty Name: such as "TIM Sprint 14, Jira board, assigned to you, 3 issues". Null for search results. */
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
	 * closes the dialog). On the opening list, Escape closes only a list
	 * with an issue highlighted; with none, it closes the dialog.
	 */
	key(key: string): SuggestedIssue | boolean;
	/** Name lost the keyboard: the list closes, so it never covers the fields below. An arrow key opens it again. */
	blur(): void;
	/** Name has the keyboard again: the opening list shows again. Name starts with it, as the dialog opens with the keyboard there. */
	focus(): void;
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
	/** Reads my issues in the current sprint of a tracker, listed under an empty Name. Without it, an empty Name lists nothing. */
	opening?: (tracker: IssueTracker) => Promise<IssueListResult>;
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

const UNSUPPORTED_HINT = "Issue suggestions need a Timber built from its main branch.";

/** The quiet line for a search that found nothing to show. Null for an answer that is a list. */
export function suggestionHint(tracker: IssueTracker, result: IssueSearchResult): string | null {
	if (!result.ok) return result.unsupported ? UNSUPPORTED_HINT : `No suggestions: could not search ${TRACKER_NAMES[tracker]}.`;
	if (result.outcome === "found") return null;
	return reasonHint(tracker, result.reason);
}

/** Why the tracker gave no issues, for a search and for the opening list alike. */
function reasonHint(tracker: IssueTracker, reason: Extract<IssueSearchResult, { outcome: "failed" }>["reason"]): string {
	const name = TRACKER_NAMES[tracker];
	switch (reason) {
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

/** The opening list's issues: my issues in the sprint that are still to do. */
export const openingIssues = (issues: readonly SuggestedIssue[]): SuggestedIssue[] => issues.filter(issue => issue.status.category !== "closed");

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

/** The line above the opening list, or the quiet line for why there is none. */
export function openingNote(tracker: IssueTracker, result: IssueListResult): { caption: string } | { hint: string } {
	const name = TRACKER_NAMES[tracker];
	if (!result.ok) return { hint: result.unsupported ? UNSUPPORTED_HINT : `No suggestions: could not list your ${name} issues.` };
	if (result.outcome === "none") return { hint: `No current sprint in ${name}.` };
	if (result.outcome === "failed") return { hint: result.reason === "not-configured" ? `No sprint is set up for ${name}.` : reasonHint(tracker, result.reason) };
	const issues = openingIssues(result.issues);
	if (issues.length === 0) return { hint: "No issue of yours in the current sprint is left to do in this repository." };
	return { caption: describeListSummary("my-sprint", tracker, result.sprint, issues.length, result.truncated, result.partial === true) };
}

/** The quiet line while the opening list is read. */
export const OPENING_READ_HINT = "Reading your issues in the current sprint";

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
	opening: SuggestionsOptions["opening"];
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
	/** Opening lists by tracker, read or being read, for the dialog's life. */
	openings: Map<IssueTracker, IssueListResult | "reading">;
	/** The tracker whose opening list an empty Name asks for now, or null. */
	wantedOpening: IssueTracker | null;
	/** Whether Name has the keyboard, so the opening list may show by itself. */
	focused: boolean;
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
		update(s, { issues: kept.issues, open: kept.issues.length > 0, highlighted: -1, searching: false, hint: null, caption: null });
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

/** Show the opening list of the wanted tracker, or its note: what was read, or that it is read now. */
function showOpening(s: Suggesting, tracker: IssueTracker): void {
	const stopped = s.stopped.get("*");
	if (stopped !== undefined) return update(s, { ...EMPTY, hint: stopped });
	const read = s.openings.get(tracker);
	if (read === undefined || read === "reading") return update(s, { ...EMPTY, searching: true, hint: OPENING_READ_HINT });
	const note = openingNote(tracker, read);
	if ("hint" in note) return update(s, { ...EMPTY, hint: note.hint });
	const issues = openingIssues(read.ok && read.outcome === "found" ? read.issues : []);
	update(s, { ...EMPTY, issues, open: s.focused, caption: note.caption });
}

async function readOpening(s: Suggesting, tracker: IssueTracker, opening: NonNullable<SuggestionsOptions["opening"]>): Promise<void> {
	s.openings.set(tracker, "reading");
	let result: IssueListResult;
	try {
		result = await opening(tracker);
	} catch {
		result = { ok: false, unsupported: false, message: "The issue list did not answer." };
	}
	s.openings.set(tracker, result);
	// A Timber without the command cannot search either.
	if (!result.ok && result.unsupported) s.stopped.set("*", UNSUPPORTED_HINT);
	if (s.wantedOpening === tracker) showOpening(s, tracker);
}

/** An empty Name: my issues in the current sprint, read once per tracker. */
function wantOpening(s: Suggesting, tracker: IssueTracker, opening: NonNullable<SuggestionsOptions["opening"]>): void {
	s.wanted = null;
	s.queued = null;
	if (s.wantedOpening === tracker) return;
	s.wantedOpening = tracker;
	if (!s.openings.has(tracker) && !s.stopped.has("*")) void readOpening(s, tracker, opening);
	showOpening(s, tracker);
}

/** The Name or the tracker changed. */
function typeName(s: Suggesting, name: string, tracker: IssueTracker | null): void {
	stopWaiting(s);
	const text = searchText(name);
	if (tracker !== null && s.opening && name.trim() === "") return wantOpening(s, tracker, s.opening);
	s.wantedOpening = null;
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
	// Another tracker's list is dropped: those issues are not what a pick would now mean. So is the opening list, as its issues are not matches.
	update(s, { ...(sameTracker ? {} : { issues: [], open: false }), highlighted: -1, searching: true, hint: null, caption: null });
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
	// The opening list shows by itself, so Escape with nothing highlighted closes the dialog, as it would without the list.
	if (key === "Escape") return s.wantedOpening !== null && highlighted < 0 ? false : closeList(s);
	if (key === "ArrowDown" || key === "ArrowUp") return moveHighlight(s, key === "ArrowDown" ? 1 : -1);
	if (key === "Enter" && open && highlighted >= 0) return issues[highlighted] ?? false;
	return false;
}

export function createIssueSuggestions(options: SuggestionsOptions): IssueSuggestions {
	const { search, opening, repository, schedule = scheduleWithTimer, debounceMs = SUGGEST_DEBOUNCE_MS } = options;
	const s: Suggesting = {
		search, opening, repository, schedule, debounceMs,
		listeners: new Set(), answers: new Map(), stopped: new Map(),
		state: EMPTY, wanted: null, cancelWait: null, running: false, queued: null,
		openings: new Map(), wantedOpening: null, focused: true,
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
			update(s, { ...EMPTY });
			return pickedName(issue);
		},
		pause() {
			stopWaiting(s);
			s.queued = null;
			s.wanted = null;
			s.wantedOpening = null;
			s.state = EMPTY;
		},
	};
}
