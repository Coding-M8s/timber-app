import { useCallback, useRef, useState } from "react";
import type { ArenaModelSuggestions } from "./arena-models-format";
import { useStore } from "./store/react";

/**
 * Timber's model lists, read once for each arena tool asked for, as the Arena
 * mode reads them. `read` takes the tools the fields on screen have, space
 * separated, from an effect; typing never waits for them. With no
 * repository, none is read.
 */
export function useModelLists(repository: string | null) {
	const store = useStore();
	const [lists, setLists] = useState<Readonly<Record<string, ArenaModelSuggestions>>>({});
	const asked = useRef(new Set<string>());
	const read = useCallback((tools: string) => {
		if (repository === null) return;
		for (const tool of tools.split(" ")) {
			if (tool === "" || asked.current.has(tool)) continue;
			asked.current.add(tool);
			setLists(current => ({ ...current, [tool]: { state: "reading" } }));
			void store.listArenaModels({ repository, tool }).then(list => setLists(current => ({ ...current, [tool]: list })));
		}
	}, [store, repository]);
	return { lists, read };
}
