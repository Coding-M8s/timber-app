import type { Terminal } from "@xterm/xterm";

/*
 * The xterm Terminal of each session whose view exists. ./terminal-view.ts
 * fills it. It is apart from it, and imports only xterm's types, so reading
 * it does not load xterm, which loads the first time a terminal shows.
 */
export const terminals = new Map<string, Terminal>();

/** The xterm Terminal of the session whose terminal holds `element`, such as the focused one, or undefined. */
export function terminalHolding(element: Element): Terminal | undefined {
	for (const terminal of terminals.values()) if (terminal.element?.contains(element)) return terminal;
	return undefined;
}
