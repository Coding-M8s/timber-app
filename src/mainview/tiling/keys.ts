// The tiling keys as Settings lists them. Pure: the platform comes in as `mac`.
// Keep in step with `keyRun` in ./layout-state.ts, and with RESERVED_CHORDS in ../../shared/shortcuts.ts.

export interface TilingKey {
	keys: string;
	words: string;
}

/**
 * The keys of the tiling view. Option types characters on macOS, so there a new pane is Cmd+D and Cmd+Shift+D
 * and a tab is Ctrl and a digit; the other keys are the same on every platform.
 */
export function tilingKeys(mac: boolean): TilingKey[] {
	const alt = mac ? "Option" : "Alt";
	return [
		{ keys: mac ? "Cmd+D" : "Ctrl+Shift+D", words: "New terminal in a new pane to the right" },
		{ keys: mac ? "Cmd+Shift+D" : "Alt+Shift+D", words: "New terminal in a new pane below" },
		{ keys: "Ctrl+Shift+W", words: "Merge this pane's tabs into the pane beside it (ends nothing)" },
		{ keys: `${alt}+Shift+Arrow`, words: mac ? "Focus the pane that way, when there is one. With no pane that way, Option+Shift+Left and Right select a word in the terminal" : "Focus the pane that way, when there is one" },
		{ keys: `Ctrl+${alt}+Shift+Arrow`, words: "Swap this pane with the one that way" },
		{ keys: `${alt}+Shift+= and ${alt}+Shift+-`, words: "Grow or shrink the pane" },
		{ keys: `${alt}+Shift+0`, words: "Make every split equal" },
		{ keys: "Ctrl+Shift+Enter", words: "Expand this pane to fill the area, again to restore (any layout change restores first)" },
		{ keys: "Ctrl+Shift+PageUp and Ctrl+Shift+PageDown", words: "Move the active tab one place left or right in its pane" },
		{ keys: mac ? "Ctrl+1 to Ctrl+9" : "Alt+1 to Alt+9", words: "Show that tab of this pane, 9 the last one" },
		{ keys: "Ctrl+Shift+[ and Ctrl+Shift+]", words: "Previous or next tab of this pane" },
		{ keys: "Ctrl+Tab", words: "The tab of this pane used before" },
	];
}
