import type { Engine } from "../../shared/engine";
import { messageOf } from "../../shared/error-message";
import { type ReplaceScope, describeReplaced, describeSkipped, replacePlan, searchOf } from "../search-view-format";
import type { AppState, SearchFilesStart, SearchViewState } from "./state";

/**
 * The store's side of the side panel's Search view (issue 1661): what each
 * worktree's view holds, opening it from a key, and replacing listed
 * matches. The search itself runs from the view
 * (../components/use-text-search-run.ts).
 */

/** What the view changes of itself. */
export type SearchPatch = Partial<Pick<SearchViewState, "query" | "replacement" | "replaceShown" | "matchCase" | "wholeWord" | "folded" | "answer">>;

export interface SearchViewActions {
	changeSearch(worktreeId: string, patch: SearchPatch): void;
	/** Search the same words again, keeping the rows until the answer comes. */
	searchAgain(worktreeId: string): void;
	/** The view took the keyboard it was asked to. */
	searchFocused(): void;
	/** Replace listed matches: those of `scope` in files without unsaved edits. */
	replaceMatches(worktreeId: string, scope: ReplaceScope): Promise<void>;
}

export interface SearchViewDependencies {
	getState: () => AppState;
	update: (change: Partial<AppState>) => void;
	engine: Pick<Engine, "replaceWorktreeText">;
	/** Show the side panel at Search. */
	show: () => void;
	/** Read a repository again, as after a save. */
	reloadRepository: (path: string) => void;
}

/** The same words to be searched once more, their rows kept until the answer comes. */
const askedAgain = ({ answer, again }: SearchViewState): Partial<SearchViewState> => ({ again: again + 1, answer: answer && { ...answer, stale: true } });

/** What opening the view with `start` changes of what it held. */
function opened(search: SearchViewState, start: SearchFilesStart): Partial<SearchViewState> {
	const patch: Partial<SearchViewState> = { from: start.from, report: null };
	if (start.query !== undefined) patch.query = start.query;
	// A name from the editor: the whole name, in its own capitals.
	if (start.wholeWord !== undefined) Object.assign(patch, { wholeWord: start.wholeWord, matchCase: start.wholeWord });
	if (start.preset !== undefined) {
		const { matches, about } = start.preset;
		patch.answer = { query: start.query ?? search.query, wholeWord: start.wholeWord === true, matchCase: start.wholeWord === true, result: { outcome: "found", matches, cut: null }, about };
	} else if (start.query !== undefined) {
		// Words asked for by a key are searched afresh, though they were already: files change.
		Object.assign(patch, askedAgain(search));
	}
	return patch;
}

export function createSearchView({ getState, update, engine, show, reloadRepository }: SearchViewDependencies): SearchViewActions & { open(worktreeId: string, start: SearchFilesStart): void } {
	const change = (worktreeId: string, patch: Partial<SearchViewState>) => {
		const state = getState();
		update({ searches: { ...state.searches, [worktreeId]: { ...searchOf(state, worktreeId), ...patch } } });
	};

	const searchAgain = (worktreeId: string) => change(worktreeId, askedAgain(searchOf(getState(), worktreeId)));

	async function replaceMatches(worktreeId: string, scope: ReplaceScope): Promise<void> {
		const state = getState();
		const search = searchOf(state, worktreeId);
		const repository = state.repositories.find(candidate => candidate.worktrees.some(worktree => worktree.id === worktreeId));
		const worktree = repository?.worktrees.find(candidate => candidate.id === worktreeId);
		const { answer } = search;
		if (!repository || !worktree || answer === null || search.replacing) return;
		const plan = replacePlan(state, worktreeId, scope);
		if (plan.files.length === 0) {
			if (plan.skipped.length > 0) change(worktreeId, { report: describeSkipped(plan.skipped) });
			return;
		}
		change(worktreeId, { replacing: true, report: null });
		let report: string;
		try {
			const result = await engine.replaceWorktreeText({
				repository: repository.path, worktree: worktree.path, query: answer.query, replacement: search.replacement,
				matchCase: answer.matchCase === true, wholeWord: answer.wholeWord === true, files: plan.files,
			});
			report = result.outcome === "replaced" ? describeReplaced(result.files, [...plan.skipped, ...result.skipped]) : result.message;
		} catch (error) {
			report = `Timber did not hear back about the replace: ${messageOf(error)} Some files may have been written.`;
		}
		change(worktreeId, { replacing: false, report });
		searchAgain(worktreeId);
		reloadRepository(repository.path);
	}

	return {
		changeSearch(worktreeId, patch) {
			// What the last replace said is about the words it was made with.
			const retyped = "query" in patch || "matchCase" in patch || "wholeWord" in patch;
			change(worktreeId, retyped ? { ...patch, report: null } : patch);
		},
		searchAgain,
		searchFocused: () => update({ searchFocus: false }),
		replaceMatches,
		open(worktreeId, start) {
			change(worktreeId, opened(searchOf(getState(), worktreeId), start));
			show();
			update({ searchFocus: true });
		},
	};
}
