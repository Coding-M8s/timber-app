import { useCallback, useEffect, useRef, useState } from "react";
import type { ArenaInspection } from "../shared/arenas";
import { messageOf } from "../shared/error-message";
import type { PhoneEngine } from "../shared/phone/methods";

/** How long the Arena screen waits after an attempt's files or commits change before it counts the changes again, as the desktop's dashboard does. */
export const RECOUNT_MS = 1500;

/**
 * An arena's comparison (issue 920): read when the screen opens, a moment after an attempt's files or commits change
 * (`key` changes), and when asked with `read`. Only the newest read counts: an older answer never replaces it, and `read` answers the
 * newest one, once it is kept. A read that threw is a failed comparison with its reason, never kept as read.
 */
export function useArenaInspection(engine: PhoneEngine, repository: string, arena: string, key: string) {
	const [inspection, setInspection] = useState<ArenaInspection | null>(null);
	const asking = useRef(0);
	const newest = useRef<Promise<ArenaInspection> | null>(null);
	const counted = useRef(false);
	const read = useCallback((): Promise<ArenaInspection> => {
		const ticket = ++asking.current;
		const asked = (async () => {
			let answer: ArenaInspection;
			try {
				answer = await engine.inspectArena({ repository, arena });
			} catch (error) {
				answer = { state: "failed", message: messageOf(error) };
			}
			if (ticket !== asking.current && newest.current !== null) return newest.current;
			setInspection(answer);
			return answer;
		})();
		newest.current = asked;
		return asked;
	}, [engine, repository, arena]);
	useEffect(() => {
		const wait = counted.current ? RECOUNT_MS : 0;
		counted.current = true;
		const timer = setTimeout(() => void read(), wait);
		return () => clearTimeout(timer);
	}, [read, key]);
	return { inspection, read };
}
