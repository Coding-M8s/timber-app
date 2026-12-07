// What the entries of a pane's menu do.
import { equalizePanes, newPane, toggleExpand } from "./layout-state";

/** The parts of the app a pane's menu reaches: the clipboard, and the terminal of the pane. */
interface PaneMenuServices {
	copyText: (text: string) => unknown;
	pasteText: () => Promise<string | null | undefined>;
}
interface PaneTerminal {
	getSelection: () => string;
	paste: (text: string) => void;
}

/** Each entry of a pane's menu, by its name (after `tiling:`). */
const PANE_ACTIONS: Record<string, (store: PaneMenuServices, terminal: () => Promise<PaneTerminal | null | undefined>) => void> = {
	copy: (store, terminal) => void terminal().then(t => t && void store.copyText(t.getSelection())),
	paste: (store, terminal) => void terminal().then(async t => {
		const text = await store.pasteText();
		if (t && text) t.paste(text);
	}),
	"pane-right": () => newPane("row"),
	"pane-down": () => newPane("column"),
	equalize: () => equalizePanes(),
	expand: () => toggleExpand(),
};

export function choosePaneMenuItem(name: string, store: PaneMenuServices, terminal: () => Promise<PaneTerminal | null | undefined>): void {
	PANE_ACTIONS[name]?.(store, terminal);
}
