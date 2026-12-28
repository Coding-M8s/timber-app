import { type MouseEvent, type ReactNode, type RefObject, useEffect } from "react";
import { worktreeLabel } from "../format";
import { type PointerAt, pointerMoved } from "../palette";
import { useAppState } from "../store/react";
import { selectionFor } from "../store/state";
import type { AppStore } from "../store/store";
import { returnFocusToOpener } from "./OperationDialog";

/**
 * What the search boxes on the palette's frame share: the chop search,
 * quick open, and search in files.
 */

/** The name a box over one worktree gives it, or null once it is no longer listed. */
export function useWorktreeName(worktree: string): string | null {
	const state = useAppState();
	const selection = selectionFor(state.repositories, worktree);
	const found = state.repositories.find(repository => repository.path === selection?.repository)?.worktrees.find(candidate => candidate.id === worktree);
	return found ? worktreeLabel(found) : null;
}

/**
 * What a box over one worktree keeps up as it changes: it closes once the
 * worktree went from the list, as nothing is left there, and the
 * highlighted row stays in view.
 */
export function useWorktreeBoxUpkeep(store: AppStore, name: string | null, current: number, rowId: (index: number) => string): void {
	useEffect(() => {
		if (name === null) store.closeDialog();
	}, [name === null]);
	useEffect(() => {
		if (current >= 0) document.getElementById(rowId(current))?.scrollIntoView?.({ block: "nearest" });
	}, [current]);
}

/** One section of a box's list, under its heading when it has one. */
export function ListGroup({ heading, children }: { heading: string | null; children: ReactNode }) {
	return (
		<li role="presentation" className="palette-group">
			{heading !== null && <div className="palette-heading" aria-hidden="true">{heading}</div>}
			<ul role="group" aria-label={heading ?? "Results"} className="palette-group-list">
				{children}
			</ul>
		</li>
	);
}

/** Text with the letters at `positions` marked, as the palette marks a match. Letters next to each other share one mark. */
export function Marked({ text, positions, className = "palette-mark" }: { text: string; positions: readonly number[]; className?: string }) {
	return <>{markedRuns(text, positions).map((run, index) => run.marked ? <mark key={index} className={className}>{run.text}</mark> : run.text)}</>;
}

/** `text` in runs, marked and not, from the indexes of its marked letters. */
export function markedRuns(text: string, positions: readonly number[]): { text: string; marked: boolean }[] {
	const marked = new Set(positions);
	const runs: { text: string; marked: boolean }[] = [];
	let at = 0;
	for (const char of text) {
		const last = runs.at(-1);
		if (last !== undefined && last.marked === marked.has(at)) last.text += char;
		else runs.push({ text: char, marked: marked.has(at) });
		at += char.length;
	}
	return runs;
}

/** The keys a footer names, as in the mock: each key, then what it does. */
export function FooterKeys({ keys, className }: { keys: readonly { keys: string; words: string }[]; className: string }) {
	return (
		<span className={className}>
			{keys.map(key => <span key={key.keys}><kbd>{key.keys}</kbd> {key.words}</span>)}
		</span>
	);
}

/**
 * Opens the dialog as a modal when it is drawn, so the rest of the window is
 * inert, and gives the box the keyboard. Focus goes back where it was when
 * it closes with nothing new to show.
 */
export function useModalSearch(dialog: RefObject<HTMLDialogElement | null>, input: RefObject<HTMLInputElement | null>): void {
	useEffect(() => {
		const element = dialog.current;
		const opener = document.activeElement;
		if (element && !element.open) element.showModal();
		input.current?.focus();
		return () => {
			element?.close();
			if (opener instanceof HTMLElement) returnFocusToOpener(opener, document);
		};
	}, []);
}

/** A row's pointer move: it highlights the row only when the pointer really moved, not when the list scrolled under it. */
export function onRowPointer(pointer: RefObject<PointerAt | null>, event: MouseEvent, highlight: () => void): void {
	const next = { x: event.screenX, y: event.screenY };
	const moved = pointerMoved(pointer.current, next);
	pointer.current = next;
	if (moved) highlight();
}
