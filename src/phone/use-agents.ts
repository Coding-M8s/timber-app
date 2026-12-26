import { useCallback, useEffect, useState } from "react";
import type { DispatchAgent } from "../shared/dispatch";
import type { PhoneEngine } from "../shared/phone/methods";
import type { SessionStarts } from "../shared/session-starts";

/** The agents saved on the desktop, and whether the newest read of them worked. */
export interface Agents {
	/** Names, in the order the desktop lists them. Empty while they are read, and after a read that failed. */
	agents: string[];
	/** True only when the newest read succeeded, so an empty list then means none were found. */
	read: boolean;
}

/** What the start sheet offers besides a shell (issue 950), and whether the newest read of it worked. */
export interface Starts {
	/** Empty while they are read, and after a read that failed. */
	starts: SessionStarts;
	/** True only when the newest read succeeded, so an empty list of agents then means none were found. */
	read: boolean;
}

const NO_AGENTS: string[] = [];
const NO_STARTS: SessionStarts = { agents: [], multiplexers: [] };
const NO_SAVED: DispatchAgent[] = [];

/**
 * Reads something of the desktop's Settings, Agents and Multiplexers, and again when the desktop says they changed
 * (issue 867). The newest read wins; a read that failed answers `empty`, not read.
 */
function useSavedRead<Value>(onChanged: PhoneEngine["onAgentsChanged"], read: () => Promise<Value>, empty: Value): { value: Value; read: boolean } {
	const [found, setFound] = useState<{ value: Value; read: boolean }>({ value: empty, read: false });
	useEffect(() => {
		let alive = true;
		let latest = 0;
		const again = () => {
			latest += 1;
			const mine = latest;
			read().then(value => alive && latest === mine && setFound({ value, read: true }), () => alive && latest === mine && setFound({ value: empty, read: false }));
		};
		again();
		const stop = onChanged(again);
		return () => {
			alive = false;
			stop();
		};
		// The engine's own functions: a new engine, as after a reconnect, reads again.
	}, [onChanged, read, empty]);
	return found;
}

/** The agents saved in Settings, Agents and found on the desktop, by name. */
export function useAgents(engine: Pick<PhoneEngine, "listStartableAgents" | "onAgentsChanged">): Agents {
	const { value, read } = useSavedRead(engine.onAgentsChanged, engine.listStartableAgents, NO_AGENTS);
	return { agents: value, read };
}

/** The saved agents as the Dispatch screen reads them (issue 1237). Another `again` reads them again. */
export function useDispatchAgents(engine: Pick<PhoneEngine, "readDispatchAgents" | "onAgentsChanged">, again: number): { saved: DispatchAgent[]; read: boolean } {
	const read = useCallback(() => engine.readDispatchAgents(), [engine.readDispatchAgents, again]);
	const { value, read: known } = useSavedRead(engine.onAgentsChanged, read, NO_SAVED);
	return { saved: value, read: known };
}

/** The found agents with their registry agent, and the saved multiplexers, that the start sheet offers (issue 950). */
export function useSessionStarts(engine: Pick<PhoneEngine, "listSessionStarts" | "onAgentsChanged">): Starts {
	const { value, read } = useSavedRead(engine.onAgentsChanged, engine.listSessionStarts, NO_STARTS);
	return { starts: value, read };
}
