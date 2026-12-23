import { useEffect, useState } from "react";
import type { Repository } from "../../shared/model";
import { type BaseSuggestion, rebaseBases } from "../../shared/rebase-command";
import type { AppStore } from "../store/store";

/**
 * The bases a dialog offers to pick from: the repository's local and remote
 * branches, each in the form Timber takes and named as people read it
 * (`BaseSuggestion`). Undefined while they are read, null
 * when they could not be read. Read when the dialog opens, and again
 * whenever the repository was read again (`repository` changes then). Shared
 * by Rebase, Set base, Set up with Timber, and Start from.
 */
export function useBaseSuggestions(store: Pick<AppStore, "listBranches">, repositoryPath: string, repository: Repository | undefined): BaseSuggestion[] | null | undefined {
	const [bases, setBases] = useState<BaseSuggestion[] | null | undefined>(undefined);
	useEffect(() => {
		let gone = false;
		void store.listBranches(repositoryPath).then(branches => {
			if (!gone) setBases(branches && rebaseBases(branches, repository?.remotes));
		});
		return () => {
			gone = true;
		};
	}, [store, repositoryPath, repository]);
	return bases;
}
