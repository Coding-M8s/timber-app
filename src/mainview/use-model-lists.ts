import { useStore } from "./store/react";
import { useModelReads } from "./use-model-reads";

/** `useModelReads` over the window's store. */
export function useModelLists(repository: string | null) {
	return useModelReads(repository, useStore().listArenaModels);
}
