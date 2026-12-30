import type { Repository } from "../shared/model";
import { type OpenedScreen, findWorktree, isPairingScreen } from "./app-parts";
import type { Offered } from "./home-screen";
import type { OpeningTab } from "./worktree-views";

/**
 * Which screen the phone page is on, what it was opened from, where Back goes, and which row Workspace scrolls into
 * view (issue 1290). Plain, so it is tested without a browser (tests/phone-navigation.test.ts). App.tsx draws the
 * snapshot and reads the data.
 *
 * A new `screen` object is a change of screen: the connection log closes on it. So `open` always makes one, and a
 * call with nothing to do tells no one.
 */

/** An arena, by its repository's path and its name. */
export interface ArenaPlace {
	repository: string;
	arena: string;
}

/** A repository's Orchestration board (issue 1093), which has no `arena`. */
type BoardPlace = { repository: string; arena?: undefined };

/** A repository's Landing (issue 1549), which a set-aside branch's worktree goes back to. */
type LandingOrigin = BoardPlace & { landing: true };

/** An arena's screen, and the board it was opened from (issue 1324), left out when it was opened from Workspace. */
type ArenaScreenPlace = ArenaPlace & { from?: BoardPlace | undefined };

/** What a worktree was opened from, where Back goes: an arena, or a board. */
type Origin = ArenaScreenPlace | BoardPlace | LandingOrigin;

export type Screen =
	/** `note` says that nothing is saved here, when that is all that is known. */
	| { name: "welcome"; reason: string | null; note?: string | null }
	| ({ name: "confirm"; reason: string | null } & Offered)
	/** Asking the computer to allow this phone (issue 1224). `check` is null until the digits to compare are known. */
	| { name: "check"; check: string | null; reason: string | null }
	| { name: "workspace" }
	/** `session` opens that session's Terminal screen at once (a mark on the Workspace list, or a tapped notification). */
	/** `restored` is the one the app came back to by itself (issue 911). `from` is the arena (issue 920) or the Orchestration board (issue 1093) it was opened from: Back goes there. */
	| { name: "worktree"; id: string; session?: string | undefined; tab?: OpeningTab | undefined; restored?: boolean; from?: Origin | undefined }
	/** An arena's attempts, opened from its header on Workspace (issue 920). */
	| ({ name: "arena" } & ArenaScreenPlace)
	/** Two of an arena's attempts compared file by file, opened from the Arena screen. */
	| ({ name: "arena-compare" } & ArenaScreenPlace)
	/**
	 * New worktree in a repository, by path, opened from the + on its header on Workspace. With `workflow`, opened from
	 * the Workflows view of the worktree `from`, by id: that workflow is picked, and Back goes there (issue 918).
	 * `issue` is the selector of the issue Start work chose: Name starts with it, and Back goes to the issues (issue 919).
	 * With `base`, opened from the Branch sheet of the worktree `from` to start a new branch from it: Start from holds
	 * `base`, and Back goes to that worktree and the session `session` whose terminal was open (issue 820).
	 * `origin` is what the worktree `from` was itself opened from, so Back from that worktree still goes there.
	 */
	| { name: "new-worktree"; repository: string; workflow?: string; from?: string; issue?: string | undefined; base?: string | undefined; session?: string | undefined; origin?: Origin | undefined }
	/** A repository's issues (issue 919), by path, opened from its header on Workspace. */
	| { name: "issues"; repository: string }
	/** A repository's Orchestration board (issue 1093), by path, opened from its row on Workspace. */
	| { name: "orchestration"; repository: string }
	/** A repository's Landing (issue 1549), by path, opened from its row on Workspace. */
	| { name: "landing"; repository: string }
	/** One file the merge of a landing decided (issue 1549), opened from its Review, where it goes back to. */
	| { name: "landing-conflict"; repository: string; id: string; branch: string; path: string }
	/** Dispatch issues in a repository (issue 1094), by path, opened from its Orchestration board, where it goes back to. */
	| { name: "dispatch"; repository: string }
	/** Plan work with the orchestrator, and review its plan (issue 1243), opened from the repository's board, where each goes back to. */
	| { name: "plan-start"; repository: string }
	| { name: "plan-review"; repository: string }
	/** The phone's own settings (issue 808), opened from Workspace's header. */
	| { name: "settings" }
	/** Add repository (issue 914): the desktop's folders, opened from the button at the end of the Workspace list. */
	| { name: "add-repository" };

/** Each screen without what it was opened from. Confirm's `origin` is the desktop's address, not that. */
type Unopened<S> = S extends { name: "confirm" } ? S : S extends unknown ? Omit<S, "from" | "origin"> : never;

/** A screen to open. What it was opened from is not said: `open` works it out. */
export type Target = Unopened<Screen>;

export interface Snapshot {
	screen: Screen;
	/** The path of the row Workspace scrolls into view once the list has it, or null. */
	reveal: string | null;
}

export interface NavigationHost {
	/** The screen or the row to reveal changed. */
	changed(snapshot: Snapshot): void;
	/** Workspace was left in a way that means its setup notice was seen: not for Settings or Add repository. */
	noticeSeen(): void;
	/** Workspace was left for `screen`. Back to a screen does not call this, so what it shows stays as it was left. */
	opening(screen: Screen): void;
}

export interface OpenHow {
	/**
	 * Tapped on the Workspace list. The caller says so, since the list also shows while the current screen cannot be
	 * drawn, as an arena whose repository is not listed: nothing was opened from that screen.
	 */
	fromWorkspace?: boolean;
	/** The row Workspace scrolls into view, or null for none. Left out, it stays, but leaving Workspace clears it. */
	reveal?: string | null;
}

export interface Navigation {
	snapshot(): Snapshot;
	open(target: Target, how?: OpenHow): void;
	/** To what the screen was opened from. Nothing on Welcome, Confirm, and Workspace. */
	back(): void;
	/**
	 * A connection worked: Workspace in place of Welcome, and in place of Confirm or the check screen only when the
	 * connection came from there. Any other connection leaves Confirm, which may hold an offer not yet scanned in.
	 */
	connected(fromPairing: boolean): void;
	/**
	 * Done removed the worktree `id` (issue 458): Workspace in place of its screen, also when an arena opened it. Any
	 * other screen stays, since the answer can come after the person went elsewhere.
	 */
	worktreeRemoved(id: string): void;
	/** A tapped notification waits and where it goes is not known yet: a screen the app came back to by itself gives way. */
	tapWaiting(): void;
	/** A tapped notification goes to `to`. Back from there goes to Workspace, wherever the tap came. */
	tapped(to: OpenedScreen): void;
	/**
	 * The screen the app came back to by itself (issue 911). Workspace once the list was read and has no such worktree,
	 * and also while a tapped notification waits and the list was not read yet, so the remembered session is never
	 * opened, and marked seen, before the tapped one. Once it shows (`looked` for a tap, and listed) it is a screen like
	 * any other, so a list that lacks its worktree for a moment does not end it.
	 */
	settleRestored(repositories: readonly Repository[] | null, waiting: boolean, looked: boolean): void;
	/** The row to reveal is in view, or is not to be scrolled to any more. */
	revealed(): void;
}

/** The screen a paired phone opens on: the worktree it was on, else Workspace, which also shows until the list is read. */
export const openingScreen = (left: string | null): { name: "workspace" } | { name: "worktree"; id: string; restored: true } =>
	left === null ? { name: "workspace" } : { name: "worktree", id: left, restored: true };

/** The screen of what a worktree was opened from: its arena, its board, or Workspace. */
function originScreen(origin: Origin | undefined): Screen {
	if (origin === undefined) return { name: "workspace" };
	if ("landing" in origin) return { name: "landing", repository: origin.repository };
	return origin.arena === undefined ? { name: "orchestration", repository: origin.repository } : { name: "arena", repository: origin.repository, arena: origin.arena, from: origin.from };
}

/** What a worktree opened on `screen` was opened from. */
function originOf(screen: Screen): Origin | undefined {
	if (screen.name === "arena") return { repository: screen.repository, arena: screen.arena, from: screen.from };
	if (screen.name === "landing") return { repository: screen.repository, landing: true };
	// The orchestrator opened from Plan work goes back to the board too.
	return screen.name === "orchestration" || screen.name === "plan-start" ? { repository: screen.repository } : undefined;
}

/** `target` with what it was opened from, when it was opened on `current`. */
function openedOn(current: Screen, target: Target): Screen {
	if (target.name === "worktree") return { ...target, from: originOf(current) };
	if (target.name === "arena" && current.name === "orchestration") return { ...target, from: { repository: current.repository } };
	if (target.name === "arena-compare" && current.name === "arena") return { ...target, from: current.from };
	if (target.name === "new-worktree" && current.name === "worktree") return { ...target, from: current.id, origin: current.from };
	return target;
}

/**
 * Where Back from New worktree goes: the worktree whose Branch sheet it came from, on the session that was open (issue
 * 820), the Workflows view it came from (issue 918), the issues Start work came from (issue 919), or Workspace.
 */
function newWorktreeBack(screen: Extract<Screen, { name: "new-worktree" }>): Screen {
	if (screen.from !== undefined) return { name: "worktree", id: screen.from, from: screen.origin, ...(screen.base === undefined ? { tab: "workflows" } : { session: screen.session }) };
	if (screen.issue !== undefined) return { name: "issues", repository: screen.repository };
	return { name: "workspace" };
}

/** Where Back from `screen` goes, or null where there is no Back. */
function backOf(screen: Screen): Screen | null {
	switch (screen.name) {
		case "welcome":
		case "confirm":
		case "check":
		case "workspace":
			return null;
		case "worktree":
			return originScreen(screen.from);
		case "new-worktree":
			return newWorktreeBack(screen);
		case "arena":
			return originScreen(screen.from);
		case "arena-compare":
			return { name: "arena", repository: screen.repository, arena: screen.arena, from: screen.from };
		case "landing-conflict":
			return { name: "landing", repository: screen.repository };
		case "dispatch":
		case "plan-start":
		case "plan-review":
			return { name: "orchestration", repository: screen.repository };
		default:
			return { name: "workspace" };
	}
}

/** The row to reveal after `open`. */
function revealAfter(before: string | null, { fromWorkspace, reveal }: OpenHow): string | null {
	if (reveal !== undefined) return reveal;
	return fromWorkspace === true ? null : before;
}

/** The host hears that Workspace is left for `screen`. */
function leaveWorkspace(host: NavigationHost, screen: Screen): void {
	if (screen.name !== "settings" && screen.name !== "add-repository") host.noticeSeen();
	host.opening(screen);
}

export function createNavigation(host: NavigationHost): Navigation {
	let state: Snapshot = { screen: { name: "welcome", reason: null }, reveal: null };

	const show = (screen: Screen, reveal = state.reveal) => {
		state = { screen, reveal };
		host.changed(state);
	};

	return {
		snapshot: () => state,
		open(target, how = {}) {
			// A copy, so a caller that opens the same object again still changes the screen.
			const screen: Screen = how.fromWorkspace === true ? { ...target } : openedOn(state.screen, { ...target });
			if (how.fromWorkspace === true) leaveWorkspace(host, screen);
			show(screen, revealAfter(state.reveal, how));
		},
		back() {
			const screen = backOf(state.screen);
			if (screen !== null) show(screen);
		},
		connected(fromPairing) {
			const { name } = state.screen;
			if (name === "welcome" || (isPairingScreen(name) && fromPairing)) show({ name: "workspace" });
		},
		worktreeRemoved(id) {
			if (state.screen.name === "worktree" && state.screen.id === id) show({ name: "workspace" });
		},
		tapWaiting() {
			if (state.screen.name === "worktree" && state.screen.restored === true) show({ name: "workspace" });
		},
		tapped: to => show(to),
		settleRestored(repositories, waiting, looked) {
			const { screen } = state;
			if (screen.name !== "worktree" || screen.restored !== true) return;
			const keep = repositories === null ? !waiting : findWorktree(repositories, screen.id) !== null;
			if (!keep) show({ name: "workspace" });
			else if (looked && repositories !== null) show({ name: "worktree", id: screen.id });
		},
		revealed() {
			if (state.reveal !== null) show(state.screen, null);
		},
	};
}
