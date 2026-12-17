import { type RefObject, useEffect, useRef, useState } from "react";
import { shownAs } from "./move-held";
import { type Movable, type MoveCall, type MovingEngine, type ShownList, describeHere, nameOf, runMove, stepCall, structureKey } from "./moves";

export interface MovesOptions {
	/** The engine, or null while there is none. */
	engine: MovingEngine | null;
	list: ShownList | null;
	/** The list's scroller: a thing moved from a sheet is scrolled into view. */
	scroller: RefObject<HTMLElement | null>;
	/** Read the whole list again: a move was saved and the list shows no change. */
	onReadAgain: () => void;
}

/** What the list says of moves: whether one runs, the sentence of one that did not happen, and the words for a screen reader after one that did. */
export interface Moves {
	running: boolean;
	problem: string | null;
	said: string;
	/** Make this call for this thing. Settles when the engine answered. Does nothing while a move runs. */
	run: (movable: Movable, call: MoveCall, from?: "drag" | "sheet") => Promise<void>;
	/** One place up or down, as the sheet's rows do. */
	step: (movable: Movable, step: -1 | 1) => Promise<void>;
	/** Show a sentence under the list or in the sheet, such as why a drag ended. */
	note: (text: string) => void;
	dismiss: () => void;
}

/** How long, in milliseconds, a saved move waits for the list to show it before the list is read again. */
const UNTOLD_MS = 1500;

/** A move that was saved, until the list shows it. `before` is the list's structure when it was asked for. */
interface Saved {
	movable: Movable;
	name: string;
	before: string;
	from: "drag" | "sheet";
}

/** What is said once a dragged thing is in its new place. */
const movedWords = (list: ShownList | null, { name, movable }: Saved) => (list === null ? "" : `${name} moved, ${describeHere(list, movable)}`);

/** A thing moved from its sheet is scrolled into view. */
const showThing = (scroller: HTMLElement | null, movable: Movable) => shownAs(scroller ?? document, movable)?.scrollIntoView({ block: "nearest" });

/**
 * Running a move, for the drag and for the sheet alike (issue 913). Not optimistic: the call is made, and what shows
 * is what the desktop then told. One move at a time. What follows a saved move waits until the list shows it, and a
 * list that does not show it after a while, since nothing was told, is read again. The words for a screen reader are
 * for a drag: the sheet says where the thing is in a live line of its own.
 */
export function useMoves(options: MovesOptions): Moves {
	const [running, setRunning] = useState(false);
	const [problem, setProblem] = useState<string | null>(null);
	const [said, setSaid] = useState("");
	const live = useRef(options);
	live.current = options;
	const busy = useRef(false);
	const [saved, setSaved] = useState<Saved | null>(null);
	const key = options.list === null ? null : structureKey(options.list);

	useEffect(() => {
		if (saved === null || key !== saved.before) return;
		const timer = window.setTimeout(() => live.current.onReadAgain(), UNTOLD_MS);
		return () => window.clearTimeout(timer);
	}, [saved, key]);
	useEffect(() => {
		if (saved === null || key === saved.before) return;
		setSaved(null);
		if (saved.from === "sheet") showThing(live.current.scroller.current, saved.movable);
		else setSaid(movedWords(live.current.list, saved));
	}, [saved, key]);

	/** The engine and list a move may be made with now, with the last one's words gone, or null when none may. */
	const begin = () => {
		const { engine, list } = live.current;
		if (busy.current || engine === null || list === null) return null;
		busy.current = true;
		setRunning(true);
		setProblem(null);
		setSaid("");
		setSaved(null);
		return { engine, list };
	};

	const run = async (movable: Movable, call: MoveCall, from: Saved["from"] = "drag") => {
		const ready = begin();
		if (ready === null) return;
		const { engine, list } = ready;
		try {
			const sentence = await runMove(engine, call);
			if (sentence !== null) setProblem(sentence);
			else setSaved({ movable, name: nameOf(list, movable), before: structureKey(list), from });
		} finally {
			busy.current = false;
			setRunning(false);
		}
	};

	const step = async (movable: Movable, direction: -1 | 1) => {
		const { list } = live.current;
		const call = list === null ? null : stepCall(list, movable, direction);
		if (call !== null) await run(movable, call, "sheet");
	};

	return { running, problem, said, run, step, note: setProblem, dismiss: () => setProblem(null) };
}
