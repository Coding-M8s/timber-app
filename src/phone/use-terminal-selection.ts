import { type RefObject, useCallback, useEffect, useRef, useState } from "react";
import type { BrowserClipboard } from "./clipboard";
import type { TerminalSelection } from "./terminal-selecting";

/** How long "Copied" stays in the bar, in milliseconds. */
export const COPIED_MS = 1000;

export interface TerminalSelectionView {
	/** Text is selected: the bar shows and the keys are off. */
	selecting: boolean;
	/** Copy just worked, and the bar says so. */
	copied: boolean;
	/** The text to copy by hand, when the browser did not let the page copy it. */
	byHand: string | null;
	/** How often output that waited was too much to keep: following the session again draws a fresh snapshot each time. */
	missed: number;
	onMissed(): void;
	/** What the terminal tells: a selection, or null once it is over. */
	select(selection: TerminalSelection | null): void;
	copy(): void;
	cancel(): void;
	/** Close the box of text to copy by hand, which ends the selection. */
	close(): void;
}

/**
 * The Terminal screen's selection (issue 810): what the bar and the box show, and Copy. Nothing can be typed while
 * text is selected, so starting ends dictation and takes the keyboard off the field. Copy is called inside the tap.
 */
export function useTerminalSelection(clipboard: BrowserClipboard | undefined, stopListening: RefObject<() => void>): TerminalSelectionView {
	const [selection, setSelection] = useState<TerminalSelection | null>(null);
	const [copied, setCopied] = useState(false);
	const [byHand, setByHand] = useState<string | null>(null);
	const [missed, setMissed] = useState(0);
	const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
	useEffect(() => () => void (timer.current !== null && clearTimeout(timer.current)), []);

	const select = useCallback((next: TerminalSelection | null) => {
		setSelection(next);
		if (next === null) return setByHand(null);
		// A new selection while "Copied" still shows: the bar is the bar again.
		if (timer.current !== null) clearTimeout(timer.current);
		setCopied(false);
		stopListening.current();
		if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
	}, [stopListening]);

	const copy = () => {
		if (selection === null) return;
		const text = selection.text();
		// Nothing but blanks selected: copying would wipe the clipboard, so the selection just ends.
		if (text.trim() === "") return selection.end();
		void (clipboard?.copy(text) ?? Promise.resolve(false)).then(copiedNow => {
			if (!copiedNow) return setByHand(text);
			selection.end();
			setCopied(true);
			timer.current = setTimeout(() => setCopied(false), COPIED_MS);
		});
	};

	return { selecting: selection !== null, copied, byHand, missed, onMissed: () => setMissed(count => count + 1), select, copy, cancel: () => selection?.end(), close: () => selection?.end() };
}
