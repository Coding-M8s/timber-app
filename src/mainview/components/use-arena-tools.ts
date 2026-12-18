import { useEffect, useState } from "react";
import type { ArenaToolList } from "../../shared/arenas";
import { useStore } from "../store/react";

/**
 * Timber's tools, read once as Compare or an arena's dashboard opens, to
 * tell whether an attempt's tool ends after its task (issues 774 and 940),
 * or null until read. A read that fails answers `failed`, as the engine
 * makes of one unanswered.
 */
export function useArenaTools(repository: string): ArenaToolList | null {
	const store = useStore();
	const [list, setList] = useState<ArenaToolList | null>(null);
	useEffect(() => {
		let open = true;
		void store.listArenaTools(repository).then(read => {
			if (open) setList(read);
		});
		return () => {
			open = false;
		};
	}, [store, repository]);
	return list;
}
