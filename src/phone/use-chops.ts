import { type MutableRefObject, useCallback, useEffect, useRef, useState } from "react";
import type { ChopKind } from "../shared/chops";
import type { PhoneEngine } from "../shared/phone/methods";
import { type ChopsRead, readChops } from "./chops-view";
import { type Read, useRead, useReadAgain } from "./use-read";

/** The Chops view's state, held by the Worktree screen so it survives opening a session. */
export interface Chops {
	read: Read<ChopsRead>;
	kind: ChopKind;
	setKind: (kind: ChopKind) => void;
	refresh: () => void;
	scrollTop: MutableRefObject<number>;
}

const NOTHING = () => undefined;

/**
 * Reads a repository's chops when the view opens, and again, quietly, when
 * the desktop says the chops file, the settings about chops, or the saved
 * agents changed, and with every reload of the workspace.
 */
export function useChops(engine: PhoneEngine, repository: string, shown: boolean, reloadTick: number): Chops {
	const [kind, setKind] = useState<ChopKind>("command");
	const scrollTop = useRef(0);
	const [read, load, loadQuiet] = useRead(useCallback(() => readChops(engine, repository), [engine, repository]));
	useEffect(() => {
		if (!shown) return;
		const stops = [
			engine.onChopsChanged(changed => {
				if (changed === repository) loadQuiet();
			}),
			engine.onChopOptionsChanged(loadQuiet),
			engine.onAgentsChanged(loadQuiet),
		];
		load();
		return () => {
			for (const stop of stops) stop();
		};
	}, [engine, repository, shown, load, loadQuiet]);
	useReadAgain(reloadTick, shown ? loadQuiet : NOTHING);
	const choose = useCallback((next: ChopKind) => {
		scrollTop.current = 0;
		setKind(next);
	}, []);
	return { read, kind, setKind: choose, refresh: load, scrollTop };
}
