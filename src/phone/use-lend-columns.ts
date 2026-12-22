import { useEffect, useRef, useState } from "react";
import type { PhoneEngine } from "../shared/phone/methods";
import { type Lender, createLender } from "./lend-columns";
import type { TerminalDrawing } from "./screens/TerminalView";

/** How long a width stays still before it is asked for: a turn fires several resizes. */
export const LEND_DEBOUNCE_MS = 150;

export interface LendColumns {
	engine: PhoneEngine;
	id: string;
	drawing: TerminalDrawing | null;
	/** Followed, taking input, and turned sideways or with `fits`. */
	wanted: boolean;
	/** The session has this phone's own width, however it is held (issue 1161). */
	fits: boolean;
	/** The subscribe's answer: a reconnect or a new subscribe drops the lend on the desktop, so every answer asks again. */
	answered: unknown;
}

/**
 * While `wanted`, asks the desktop for the columns that fit the pane, and asks again when what fits changes and when
 * the page comes back to the front. Gives them back with null when no longer wanted, on unmount, and when the page goes
 * to the background. Never wanted, it never asks, and never gives back what it never lent. Answers whether the desktop
 * has its own width back, and how to take the width again.
 */
export function useLendColumns({ engine, id, drawing, wanted, fits, answered }: LendColumns): { taken: boolean; take: () => void } {
	const [taken, setTaken] = useState(false);
	const isTaken = useRef(false);
	const act = useRef(true);
	const lender = useRef<Lender | null>(null);
	const mark = (now: boolean) => {
		isTaken.current = now;
		setTaken(now);
	};
	// Another session, or this one opened again: a person's act.
	useEffect(() => () => {
		act.current = true;
		mark(false);
	}, [id]);
	// Coming back to the page is one too, also before the phone is connected again and has a lender.
	useEffect(() => {
		const back = () => {
			if (document.visibilityState === "hidden") return;
			act.current = true;
			mark(false);
		};
		document.addEventListener("visibilitychange", back);
		return () => document.removeEventListener("visibilitychange", back);
	}, []);
	useEffect(() => {
		if (!wanted || drawing === null) return;
		let timer: ReturnType<typeof setTimeout> | undefined;
		const hidden = () => document.visibilityState === "hidden";
		const made = createLender({
			fits, hidden,
			columns: asked => fits ? drawing.ownColumns(asked) : drawing.fittingColumns(),
			give: (cols, fit) => engine.widenTerminal(id, cols, fit),
			taken: { get: () => isTaken.current, set: mark },
			act,
		});
		lender.current = made;
		const giveBack = () => {
			clearTimeout(timer);
			made.giveBack();
		};
		const shown = () => {
			if (hidden()) giveBack();
			else made.take();
		};
		const askSoon = () => {
			clearTimeout(timer);
			timer = setTimeout(made.ask, LEND_DEBOUNCE_MS);
		};
		made.ask();
		// Once more when the turn has settled: the notch's inset may come after the width, and it changes what fits but not the pane.
		askSoon();
		const stopWidth = drawing.onPaneWidth(askSoon);
		const stopTaken = engine.onTerminalSize(size => {
			if (size.id === id && size.taken) made.lost();
		});
		document.addEventListener("visibilitychange", shown);
		addEventListener("pagehide", giveBack);
		return () => {
			stopWidth();
			stopTaken();
			document.removeEventListener("visibilitychange", shown);
			removeEventListener("pagehide", giveBack);
			giveBack();
			lender.current = null;
		};
	}, [engine, id, drawing, wanted, fits, answered]);
	return { taken: taken && wanted, take: () => lender.current?.take() };
}
