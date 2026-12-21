import { Unicode11Addon } from "@xterm/addon-unicode11";
import type { Terminal } from "@xterm/xterm";
import type { AppStore } from "./store/store";
import { countGraphemes } from "./terminal-graphemes";

/**
 * How many cells a session's terminal gives each character: the Unicode 11
 * table, or, while `terminalGraphemes` is on, the one that counts emoji as
 * today's programs do (./terminal-graphemes.ts, issue 1124). It follows the
 * setting while the terminal is open; `changed` runs after a change. Returns
 * the function that stops following.
 */
export function followTerminalWidths(store: Pick<AppStore, "getState" | "subscribe">, terminal: Terminal, changed: () => void = () => {}): () => void {
	const chosen = () => store.getState().preferences.terminalGraphemes;
	const use = (graphemes: boolean) => {
		if (graphemes) countGraphemes(terminal);
		else terminal.unicode.activeVersion = "11";
	};
	terminal.loadAddon(new Unicode11Addon());
	let used = chosen();
	use(used);
	return store.subscribe(() => {
		const next = chosen();
		if (next === used) return;
		used = next;
		use(next);
		changed();
	});
}
