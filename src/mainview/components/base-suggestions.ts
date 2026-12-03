import { useEffect, useState } from "react";
import type { BranchSuggestion, Repository } from "../../shared/model";
import { rebaseBases } from "../../shared/rebase-command";
import type { AppStore } from "../store/store";

/**
 * The bases a dialog offers to pick from: the repository's local and remote
 * branches, in the form Timber takes. Undefined while they are read, null
 * when they could not be read. Read when the dialog opens, and again
 * whenever the repository was read again (`repository` changes then). Shared
 * by Rebase, Set base, and Set up with Timber.
 */
export function useBaseSuggestions(store: Pick<AppStore, "listBranches">, repositoryPath: string, repository: Repository | undefined): BranchSuggestion[] | null | undefined {
	const [bases, setBases] = useState<BranchSuggestion[] | null | undefined>(undefined);
	useEffect(() => {
		let gone = false;
		void store.listBranches(repositoryPath).then(branches => {
			if (!gone) setBases(branches && rebaseBases(branches));
		});
		return () => {
			gone = true;
		};
	}, [store, repositoryPath, repository]);
	return bases;
}
