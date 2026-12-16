import { useEffect, useState } from "react";
import type { PhoneEngine } from "../shared/phone/methods";

/** The agents saved on the desktop, and whether the newest read of them worked. */
export interface Agents {
	/** Names, in the order the desktop lists them. Empty while they are read, and after a read that failed. */
	agents: string[];
	/** True only when the newest read succeeded, so an empty list then means none were found. */
	read: boolean;
}

/**
 * The agents saved in Settings, Agents and found on the desktop, by name. Read again when the desktop says the saved
 * agents changed (issue 867), and the newest read wins.
 */
export function useAgents(engine: Pick<PhoneEngine, "listStartableAgents" | "onAgentsChanged">): Agents {
	const [found, setFound] = useState<Agents>({ agents: [], read: false });
	useEffect(() => {
		let alive = true;
		let latest = 0;
		const read = () => {
			latest += 1;
			const mine = latest;
			engine.listStartableAgents().then(agents => alive && latest === mine && setFound({ agents, read: true }), () => alive && latest === mine && setFound({ agents: [], read: false }));
		};
		read();
		const stop = engine.onAgentsChanged(read);
		return () => {
			alive = false;
			stop();
		};
	}, [engine]);
	return found;
}
