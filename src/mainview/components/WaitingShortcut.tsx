import { useEffect } from "react";
import { useStore } from "../store/react";
import { isWaitingShortcut } from "../waiting";
import { type Chord, type ChordKeys, DEFAULT_SHORTCUTS, shortcutChord } from "../../shared/shortcuts";
import { isMac } from "../platform";

type WaitingKey = ChordKeys & Pick<KeyboardEvent, "repeat" | "preventDefault">;

/**
 * What the window does with a key: the chord is always the app's, so it
 * never reaches the page's host, even with none waiting. A held chord shows
 * one session, not one per repeat. Answers whether it was the chord, the
 * one set in Settings, Shortcuts.
 */
export function handleWaitingKey(event: WaitingKey, jump: () => boolean, mac: boolean, chord: Chord = DEFAULT_SHORTCUTS["next-waiting"]): boolean {
	if (!isWaitingShortcut(event, mac, chord)) return false;
	event.preventDefault();
	if (!event.repeat) jump();
	return true;
}

/**
 * Shows the next session that needs the person or is done from the keyboard,
 * as the title bar item does, and the next working agent from its own key
 * (issue 561). It draws nothing. It listens on the window in the capture
 * phase, so it hears the keys of a focused terminal too. The store does
 * nothing while a dialog is open or there is none.
 */
export function WaitingShortcut() {
	const store = useStore();
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			const keys = store.getState().preferences.shortcuts;
			const mac = isMac();
			if (handleWaitingKey(event, () => store.jumpToWaiting(), mac, shortcutChord(keys, "next-waiting"))) return;
			handleWaitingKey(event, () => store.jumpToWorking(), mac, shortcutChord(keys, "next-working"));
		};
		window.addEventListener("keydown", onKeyDown, true);
		return () => window.removeEventListener("keydown", onKeyDown, true);
	}, [store]);
	return null;
}
