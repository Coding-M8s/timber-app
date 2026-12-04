import { useEffect, useLayoutEffect, useState, useSyncExternalStore } from "react";
import type { IssueListResult } from "../../../shared/issue-lists";
import type { SuggestedIssue } from "../../../shared/issue-search";
import type { IssueTracker } from "../../../shared/model";
import type { AppStore } from "../../store/store";
import type { PreloadedList } from "./issue-preload";
import { createIssueSuggestions, listedHere } from "./issue-suggestions";
import type { Suggestions } from "./name-field";
import type { TrackerOptions } from "./tracker-choice";

/**
 * The issue suggestions of a mode's name field, as New branch and Arena
 * (Beta) wire them: the store's lists and search for the repository, read
 * while the mode wants a tracker. Pure parts first, then the hook.
 */

/** What holds the repository's trackers as read: a mode's model or form. */
interface TrackersSource {
	getState(): { trackers: TrackerOptions };
}

function githubRepositoryOf(source: TrackersSource): string | null {
	const { trackers } = source.getState();
	return trackers?.ok ? trackers.githubRepository : null;
}

/**
 * The read of one list the suggestions preload (`open`, `assigned`, or
 * `my-sprint`), through the store, which keeps it for the next dialog, with
 * only the issues a pick can name here (see `listedHere`). The trackers are read by the time a tracker is known, so
 * this repository's GitHub name is known too.
 */
export function preloadedList(store: Pick<AppStore, "readSuggestionList">, repository: string, source: TrackersSource) {
	return async (tracker: IssueTracker, list: PreloadedList): Promise<IssueListResult> => {
		return listedHere(await store.readSuggestionList({ repository, list, tracker }), githubRepositoryOf(source));
	};
}

/** The same list as the store kept it, read ahead while the repository was selected, so the dialog opens with it. Undefined when none was kept. */
export function keptList(store: Pick<AppStore, "keptSuggestionList">, repository: string, source: TrackersSource) {
	return (tracker: IssueTracker, list: PreloadedList): IssueListResult | undefined => {
		const kept = store.keptSuggestionList({ repository, list, tracker });
		return kept && listedHere(kept, githubRepositoryOf(source));
	};
}

/**
 * The suggestions under a name field. `tracker` is the one to suggest from
 * now, or null for none, such as while the mode is not shown; `pickedName`
 * is the name a pick fills in, `github:42` when left out.
 */
export function useNameSuggestions(
	store: AppStore,
	repository: string,
	source: TrackersSource,
	name: string,
	tracker: IssueTracker | null,
	pickedName?: (issue: SuggestedIssue) => string,
): Suggestions {
	const [suggestions] = useState(() => createIssueSuggestions({
		search: request => store.searchIssues(request),
		// Read once when a tracker is first wanted and filtered as the name is typed, as Existing branch lists the branches.
		preload: preloadedList(store, repository, source),
		kept: keptList(store, repository, source),
		repository,
		...(pickedName ? { pickedName } : {}),
	}));
	const shown = useSyncExternalStore(suggestions.subscribe, suggestions.getState, suggestions.getState);
	// Typing never waits for this: the field has its new text already, the preloaded matches show at once, and a search's follow when Timber answers.
	// Before the first paint, so a dialog opened with the issues read ahead shows them at once.
	useLayoutEffect(() => {
		suggestions.type(name, tracker);
	}, [suggestions, name, tracker]);
	useEffect(() => () => suggestions.pause(), [suggestions]);
	return { controller: suggestions, state: shown };
}
