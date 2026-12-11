import { useEffect } from "react";
import { isMac } from "../platform";
import { runPaletteEntry } from "../palette-run";
import { useStore } from "../store/react";
import { workspaceShortcutEntry, workspaceShortcutOf } from "../workspace-keys";
import { estimateTerminalSize } from "../terminal-look";

/**
 * The keys for New worktree, a new terminal or agent session, and Settings,
 * anywhere in the window, a focused terminal included. The window hears
 * them first, in the capture phase. A key taken is prevented even when it
 * can do nothing now, and a held key acts once. See workspace-keys.ts.
 */
export function WorkspaceShortcuts() {
	const store = useStore();
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			const mac = isMac();
			const id = workspaceShortcutOf(event, store.getState(), mac);
			if (id === null) return;
			event.preventDefault();
			if (event.repeat) return;
			const entry = workspaceShortcutEntry(id, store.getState(), mac);
			if (entry !== null) runPaletteEntry(store, entry, () => estimateTerminalSize(document.getElementById("workspace-panel")));
		};
		window.addEventListener("keydown", onKeyDown, true);
		return () => window.removeEventListener("keydown", onKeyDown, true);
	}, [store]);
	return null;
}
