import { type MutableRefObject, useCallback, useEffect, useRef, useState } from "react";
import { messageOf } from "../shared/error-message";
import type { BotOverview } from "../shared/bot-overview";
import type { PhoneEngine } from "../shared/phone/methods";
import { type Turning, isTurned, switchWaits } from "./bots-view";
import type { Status } from "./screens/parts";
import { type Read, useRead, useReadAgain } from "./use-read";

/** The Bots view's state, held by the Worktree screen so it survives opening a session: the bots as last read, the switch that was pressed, and why the last one did not change. */
export interface BotsState {
	read: Read<BotOverview>;
	load: () => void;
	connected: boolean;
	/** The switch that was pressed, until its new state shows. */
	turning: Turning | null;
	problem: string | null;
	turn: (name: string, on: boolean) => void;
	scrollTop: MutableRefObject<number>;
}

interface BotsInput {
	engine: PhoneEngine;
	/** The path of the repository's primary checkout. */
	repository: string;
	/** The view is the one shown. Nothing is read while it is not. */
	shown: boolean;
	status: Status;
}

/**
 * A repository's bots (issue 917): read when the view opens, again quietly
 * when the desktop says they changed, and once the phone is connected again.
 * Never on a timer, nor with every reload of the workspace: the desktop tells
 * of each change, and a read has it run Timber to look at the files again.
 */
export function useBots({ engine, repository, shown, status }: BotsInput): BotsState {
	const [read, load, loadQuiet] = useRead(useCallback(() => engine.readBotOverview(repository), [engine, repository]));
	const scrollTop = useRef(0);
	const shownBots = useRef(read.result);
	shownBots.current = read.result;
	const [turning, setTurning] = useState<Turning | null>(null);
	const [problem, setProblem] = useState<string | null>(null);
	const connected = status === "connected" || status === "demo";
	useEffect(() => {
		if (shown) load();
	}, [shown, load]);
	const again = useCallback(() => {
		if (shown && connected) loadQuiet();
	}, [shown, connected, loadQuiet]);
	useReadAgain(connected, again);
	useEffect(() => shown ? engine.onBotsChanged(path => {
		if (path === repository) loadQuiet();
	}) : undefined, [engine, repository, shown, loadQuiet]);
	// The desktop tells of the new state with `onBotsChanged`. A lost connection may lose that too, and the bots are read again after it.
	useEffect(() => {
		if (turning !== null && (!connected || isTurned(turning, read.result))) setTurning(null);
	}, [turning, connected, read.result]);
	const turn = (name: string, on: boolean) => {
		if (!connected || switchWaits(turning, name)) return;
		const pressed: Turning = { name, on };
		const refused = (why: string) => {
			setProblem(why);
			setTurning(now => now === pressed ? null : now);
			loadQuiet();
		};
		setTurning(pressed);
		setProblem(null);
		engine.setBotEnabled(repository, name, on).then(result => {
			if (result.ok) setTurning(now => now === pressed ? { ...pressed, seen: shownBots.current } : now);
			else refused(result.message);
		}).catch((error: unknown) => refused(messageOf(error)));
	};
	// Read again by hand: why an older press did nothing goes too.
	const refresh = () => {
		setProblem(null);
		load();
	};
	return { read, load: refresh, connected, turning, problem, turn, scrollTop };
}
