import type { Cover } from "../shared/attention";
import type { TerminalSession } from "../shared/terminal";
import { groupArenaRows } from "./arena-format";
import { type AppState, type DiffTab, type FileView, type MainView, type WorkspaceTab, docById, shownSession } from "./store/state";

/**
 * What the main pane shows right now (see "On screen" in GLOSSARY.md). A
 * repository's issues or Orchestration board, the Issues or Orchestration
 * dashboard of every repository, a Landing screen, or an arena's dashboard covers the selected worktree in every tab. Otherwise the selected worktree shows: in its
 * Workspace tab, the file or diff tab shown there, or else its chosen chip's
 * session; `worktree` when nothing more specific shows (its Pull request or
 * Review tab, or a Workspace tab whose chosen chip sleeps or that has none).
 * `none` when nothing is selected.
 *
 * The tab is the chosen one, `state.tab`. A Review tab chosen in a worktree
 * with no review draws as the Workspace tab (`shownTab` in ../shell.ts),
 * which this does not follow yet. Checks that ask only which tab is chosen,
 * such as the tab strip's highlight or a wish for a terminal's focus right
 * after a select, read `state.tab` themselves.
 */
export type OnScreen =
	| { kind: "board"; repository: string | null }
	| { kind: "orchestration"; repository: string | null }
	| { kind: "arena"; repository: string; arena: string }
	| { kind: "landing"; repository: string }
	| { kind: "session"; worktree: string; session: TerminalSession }
	| { kind: "file"; worktree: string; view: FileView }
	| { kind: "diff"; worktree: string; diff: DiffTab }
	| { kind: "worktree"; worktree: string; tab: WorkspaceTab }
	| { kind: "none" };

/** The parts of the app's state that decide what is on screen. */
export type OnScreenState = Pick<AppState,
	"tab" | "selection" | "main" | "repositories" | "arenas" | "terminals" | "savedChips" | "settledChips" | "shownSessions" | "shownDocs" | "files" | "diffs" | "commitDiffs" | "preferences">;

/** What the main pane shows: see `OnScreen`. */
export function onScreen(state: OnScreenState): OnScreen {
	const main = mainShown(state);
	if (main !== null) return main;
	if (state.selection === null) return { kind: "none" };
	const { worktree } = state.selection;
	if (state.tab !== "workspace") return { kind: "worktree", worktree, tab: state.tab };
	const id = state.shownDocs[worktree];
	// A file or diff tab shows in place of the chosen chip, even one whose tab is gone.
	if (id !== undefined) {
		const doc = docById(state, id);
		if (doc?.kind === "file") return { kind: "file", worktree, view: doc.view };
		if (doc?.kind === "diff") return { kind: "diff", worktree, diff: doc.diff };
		// A commit's diff tab (issue 836) reads nothing that follows the screen, so it counts as the Workspace tab.
		return { kind: "worktree", worktree, tab: "workspace" };
	}
	const session = shownSession(state, worktree);
	return session === null ? { kind: "worktree", worktree, tab: "workspace" } : { kind: "session", worktree, session };
}

/**
 * The board or dashboard that covers the selected worktree, or null when
 * the worktree shows: the Issues dashboard while the list has a repository,
 * the issues board of a repository in the list, its
 * Orchestration board while Settings shows Orchestration, its Landing screen
 * while Settings shows Landing, or the dashboard
 * of an arena the sidebar still has a header for (`groupArenaRows`). An
 * arena whose attempts are gone, as after a pick whose winner took the
 * arena's name, leaves the worktree showing, and so does turning
 * Orchestration off while its board shows.
 */
function mainShown(state: Pick<AppState, "main" | "repositories" | "arenas" | "preferences">): MainView | null {
	const { main } = state;
	if (main === null) return null;
	// A dashboard is of no one repository.
	if (main.repository === null) return dashboardShown(main, state);
	const repository = state.repositories.find(candidate => candidate.path === main.repository);
	if (!repository) return null;
	if (main.kind === "board") return main;
	if (main.kind === "orchestration") return state.preferences.showOrchestration ? main : null;
	if (main.kind === "landing") return state.preferences.showLanding ? main : null;
	return groupArenaRows(repository.worktrees, state.arenas[repository.path]).arenas.some(arena => arena.name === main.arena) ? main : null;
}

/** A dashboard of every repository: Issues' while the list has one, Orchestration's while Settings shows Orchestration. */
function dashboardShown(main: MainView, state: Pick<AppState, "repositories" | "preferences">): MainView | null {
	const shows = main.kind === "board" ? state.repositories.length > 0 : state.preferences.showOrchestration;
	return shows ? main : null;
}

/** The repository whose issues board is on screen, or null; null on the dashboard too. */
export function boardShown(on: OnScreen): string | null {
	return on.kind === "board" ? on.repository : null;
}

/** The repository whose Orchestration board is on screen, or null; null on the dashboard too. */
export function orchestrationShown(on: OnScreen): string | null {
	return on.kind === "orchestration" ? on.repository : null;
}

/** The repository whose Landing screen is on screen, or null. */
export function landingShown(on: OnScreen): string | null {
	return on.kind === "landing" ? on.repository : null;
}

/** The board or dashboard that covers the selected worktree, as `attend` reports it, or null. */
export function coverOf(on: OnScreen): Cover | null {
	if (on.kind === "orchestration" || on.kind === "board") return { kind: on.kind, repository: on.repository };
	return on.kind === "arena" || on.kind === "landing" ? { kind: on.kind, repository: on.repository } : null;
}

/**
 * What a change of the main pane does to the way back to Orchestration or
 * Issues (issues 1654 and 1655). Leaving a dashboard or a board of theirs for
 * a worktree, by any route, remembers it; showing any board or dashboard
 * forgets it. A board that went with its repository is not gone back to.
 */
export function wayBack(before: OnScreen, state: Pick<AppState, "repositories">, change: Partial<Pick<AppState, "main" | "repositories">>): Partial<Pick<AppState, "viewReturn">> {
	if (change.main === undefined) return {};
	if (change.main !== null) return { viewReturn: null };
	if (before.kind !== "orchestration" && before.kind !== "board") return {};
	const { repository } = before;
	const view = before.kind === "board" ? "issues" : "orchestration";
	const listed = repository === null || (change.repositories ?? state.repositories).some(candidate => candidate.path === repository);
	return listed ? { viewReturn: { view, repository } } : {};
}

/** The selected worktree, while it shows in any of its tabs: no board or dashboard covers it. */
export function worktreeShown(on: OnScreen): string | null {
	return on.kind === "session" || on.kind === "file" || on.kind === "diff" || on.kind === "worktree" ? on.worktree : null;
}

/** The selected worktree, while its Workspace tab is on screen. */
export function workspaceShown(on: OnScreen): string | null {
	return on.kind === "worktree" && on.tab !== "workspace" ? null : worktreeShown(on);
}

/** The session on screen: the chosen one of the selected worktree, while its Workspace tab shows it. */
export function sessionShown(on: OnScreen): TerminalSession | null {
	return on.kind === "session" ? on.session : null;
}

/**
 * The selected worktree, while its Review tab draws: chosen, nothing covers
 * it, and the worktree has a review with a round, as `visibleTabs` asks.
 * Null otherwise, also while a Timber without `__app-review` is in use.
 */
export function reviewShown(state: OnScreenState & Pick<AppState, "reviewTabs" | "reviewUnsupported">): string | null {
	const on = onScreen(state);
	if (on.kind !== "worktree" || on.tab !== "review" || state.reviewUnsupported) return null;
	return state.reviewTabs[on.worktree]?.record?.round != null ? on.worktree : null;
}
