import { type MouseEvent, type PointerEvent, type RefObject, type SyntheticEvent, useEffect, useRef } from "react";
import type { DialogKind } from "../../shared/dialog-frames";
import { useStoreIfAny } from "../store/react";
import { endDrag, moveOnDialog, pressDialog, rememberDialog, resetDialog } from "./dialog-window";

/** Where a press or a click landed, as a mouse event says it. */
interface Landing {
	target: unknown;
	currentTarget: unknown;
	clientX: number;
	clientY: number;
}

/** The dialog's box on screen, as `getBoundingClientRect()` gives it. */
interface Box {
	left: number;
	top: number;
	right: number;
	bottom: number;
}

/**
 * Whether a press landed on the backdrop: on the dialog element itself, and
 * outside its box. Inside the box the dialog element is hit only through
 * its own scrollbar or padding, which is still the dialog. A press on
 * anything in the dialog, or on a dialog shown over it, is not on its
 * backdrop.
 */
export function onBackdrop(landing: Landing, box: Box): boolean {
	if (landing.target !== landing.currentTarget) return false;
	const { clientX: x, clientY: y } = landing;
	return x < box.left || x > box.right || y < box.top || y > box.bottom;
}

/**
 * Whether a click on the backdrop closes the dialog. It does whenever
 * Escape would, which the dialog's own close decides, also with text typed
 * in it, except: the press must have started on the backdrop too, so a
 * drag that began inside, such as selecting text, never closes it; and
 * never while an operation runs.
 */
export function backdropDismisses(state: { pressed: boolean; released: boolean; busy: boolean }): boolean {
	return state.pressed && state.released && !state.busy;
}

/** A dialog that is a window: its kind, by which its size and place are remembered, and its element. */
interface DialogWindow {
	kind: DialogKind;
	dialog: RefObject<HTMLDialogElement | null>;
}

/** A picker, such as the command palette: it carries the `palette` class, stays where it is, and nothing of it is remembered. */
interface DialogPicker {
	picker: true;
}

/** What `useRememberedFrame` gets for a picker. */
const PICKER = { kind: null, dialog: { current: null } };

/** Opens the dialog where its kind was left, and remembers where it is left, while Settings says so (issue 838). Nothing for a picker, or without a store. */
function useRememberedFrame({ kind, dialog }: DialogWindow | { kind: null; dialog: RefObject<null> }): void {
	const store = useStoreIfAny();
	useEffect(() => {
		const element = dialog.current;
		if (!element || !store || kind === null) return;
		return rememberDialog(element, { on: store.remembersDialogs, remembered: () => store.dialogFrame(kind), keep: frame => void store.keepDialogFrame(kind, frame) });
	}, [store, kind, dialog]);
}

/**
 * How every dialog closes when asked: Escape, and a click on the backdrop
 * by `backdropDismisses`. Both call `dismiss`, the dialog's own answer to
 * Escape, so they always agree, and it keeps its own guards, such as never
 * while a command runs. `busy` says an operation runs, so a click outside
 * does nothing even where Escape may still close. Spread the result on the
 * `<dialog>`.
 *
 * The same handlers also let a person move the dialog by its title and
 * resize it by an edge or corner (issue 837, dialog-window.ts), except the
 * pickers, which carry the `palette` class. A press that begins either is
 * never a press on the backdrop, so a drag cannot close the dialog. A
 * dialog opens where its `kind` was left, and a double-click on its title
 * puts it back at its default, while "Remember each dialog's size and place"
 * in Settings is on (issue 838).
 */
export function useDialogDismiss(dismiss: () => void, options: (DialogWindow | DialogPicker) & { busy?: boolean }) {
	const pressed = useRef(false);
	useRememberedFrame("kind" in options ? options : PICKER);
	return {
		onCancel: (event: SyntheticEvent<HTMLDialogElement>) => {
			// Never the browser's own close, and never a dialog under this one.
			event.preventDefault();
			event.stopPropagation();
			dismiss();
		},
		onPointerDown: (event: PointerEvent<HTMLDialogElement>) => {
			pressed.current = !pressDialog(event) && onBackdrop(event, event.currentTarget.getBoundingClientRect());
		},
		onPointerMove: moveOnDialog,
		onPointerUp: (event: PointerEvent<HTMLDialogElement>) => endDrag(event.currentTarget),
		onPointerCancel: (event: PointerEvent<HTMLDialogElement>) => endDrag(event.currentTarget),
		onLostPointerCapture: (event: PointerEvent<HTMLDialogElement>) => endDrag(event.currentTarget),
		onClick: (event: MouseEvent<HTMLDialogElement>) => {
			const started = pressed.current;
			pressed.current = false;
			const released = onBackdrop(event, event.currentTarget.getBoundingClientRect());
			if (backdropDismisses({ pressed: started, released, busy: options.busy ?? false })) dismiss();
		},
		onDoubleClick: (event: MouseEvent<HTMLDialogElement>) => resetDialog(event.currentTarget),
	};
}

/** Opens the dialog as a modal, and on closing gives the keyboard back to what opened it, when that is still there. */
export function useShownModal(dialog: RefObject<HTMLDialogElement | null>): void {
	useEffect(() => {
		const element = dialog.current;
		const opener = document.activeElement;
		if (element && !element.open) element.showModal();
		return () => {
			element?.close();
			giveFocusBack(opener);
		};
	}, []);
}

/** Whether the keyboard is on nothing: no element, or the page itself. */
function focusLost(): boolean {
	return document.activeElement === null || document.activeElement === document.body;
}

/** Focuses what opened the dialog when the keyboard is on nothing and that is still on the page. */
function giveFocusBack(opener: Element | null): void {
	if (focusLost() && opener instanceof HTMLElement && opener.isConnected) opener.focus();
}

/**
 * Show a dialog as a modal once it is drawn, and again when `key` changes,
 * with the button that changes nothing (`cancel`) holding the keyboard
 * first, as in every dialog that removes something. Closed when it goes.
 */
export function useModalOnShow(key?: unknown): { dialog: RefObject<HTMLDialogElement | null>; cancel: RefObject<HTMLButtonElement | null> } {
	const dialog = useRef<HTMLDialogElement>(null);
	const cancel = useRef<HTMLButtonElement>(null);
	useEffect(() => {
		const element = dialog.current;
		if (element && !element.open) element.showModal();
		cancel.current?.focus();
		return () => element?.close();
	}, [key]);
	return { dialog, cancel };
}
