import { WebLinksAddon } from "@xterm/addon-web-links";
import type { Terminal } from "@xterm/xterm";

/** What hears of a terminal's web links. */
export interface WebLinkListener {
	/** A link was pressed and released, by a mouse or by what the browser makes of a tap. */
	activate(event: MouseEvent, uri: string): void;
	/** The pointer came over a link. `shown` is its text on that row: for a link a program marked, it can be any text. */
	hover(uri: string, shown: string): void;
	/** The pointer left the link. */
	leave(): void;
}

/**
 * Finds the web links of a terminal: those that programs mark (OSC 8) and
 * plain http and https URLs in the text, also over rows that wrapped. The one
 * description of what a web link is, for the desktop's terminal and the
 * phone's (issue 812).
 */
export function watchWebLinks(terminal: Terminal, listener: WebLinkListener): void {
	// Without a handler xterm asks with the browser's own dialog, and opens the link inside the app's own window.
	terminal.options.linkHandler = {
		activate: (event, uri) => listener.activate(event, uri),
		hover: (_event, uri, { start, end }) => listener.hover(uri, terminal.buffer.active.getLine(start.y - 1)?.translateToString(false, start.x - 1, end.x) ?? ""),
		leave: () => listener.leave(),
	};
	terminal.loadAddon(new WebLinksAddon((event, uri) => {
		event.preventDefault();
		listener.activate(event, uri);
	}, { hover: (_event, uri) => listener.hover(uri, uri), leave: () => listener.leave() }));
}
