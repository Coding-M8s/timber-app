import type { IDisposable, IFunctionIdentifier, IParser, Terminal } from "@xterm/xterm";
import type { Draw } from "./terminal-feed";

/** The questions a program asks its terminal that xterm answers on the session's input. */
const ASKING_SEQUENCES: IFunctionIdentifier[] = [
	// Device attributes, primary and secondary.
	{ final: "c" },
	{ prefix: ">", final: "c" },
	// Device status, such as where the cursor is.
	{ final: "n" },
	{ prefix: "?", final: "n" },
	// Whether a mode is set.
	{ intermediates: "$", final: "p" },
	{ prefix: "?", intermediates: "$", final: "p" },
];
/** The color numbers a program sets, or asks for with `?`. */
const COLOR_CODES = [4, 10, 11, 12];

/**
 * Keep xterm from answering the questions in text it draws while `muted`
 * says so: text a program printed a while ago, drawn when its session shows
 * again (see `createShownDraws` in ./terminal-feed.ts). The answer would
 * reach whatever runs now, such as a shell, which would print it at its
 * prompt. Everything else in the text is drawn as usual. Returns the
 * function that stops.
 */
export function muteReplies(parser: Pick<IParser, "registerCsiHandler" | "registerDcsHandler" | "registerOscHandler">, muted: () => boolean): () => void {
	const handlers: IDisposable[] = [
		...ASKING_SEQUENCES.map(id => parser.registerCsiHandler(id, () => muted())),
		parser.registerDcsHandler({ intermediates: "$", final: "q" }, () => muted()),
		...COLOR_CODES.map(code => parser.registerOscHandler(code, data => muted() && data.includes("?"))),
	];
	return () => {
		for (const handler of handlers) handler.dispose();
	};
}

/** Draws parts on a terminal, those printed a while ago with their questions unanswered. */
export interface DrawWriter {
	/** Draw a part, from a fresh screen when it says so, and call `done` once it is drawn. With `replay`, xterm answers none of its questions. */
	write(draw: Draw, replay: boolean, done: () => void): void;
	/**
	 * Whether the text being drawn now may have been printed a while ago: a
	 * replay, or a part that starts the screen afresh. Such a part holds what
	 * the engine kept, old output too, also on the first read of a session,
	 * which is no replay because a new program waits for its answers.
	 */
	drawingOld(): boolean;
	dispose(): void;
}

export function createDrawWriter(terminal: Pick<Terminal, "reset" | "write" | "parser">): DrawWriter {
	let replaying = false;
	let old = false;
	const stop = muteReplies(terminal.parser, () => replaying);
	return {
		write(draw, replay, done) {
			if (draw.reset) terminal.reset();
			// An empty write's callback runs once everything written before it is drawn, so only this text is muted, or old.
			if (replay || draw.reset) terminal.write("", () => {
				replaying = replay;
				old = true;
			});
			terminal.write(draw.data, () => {
				replaying = false;
				old = false;
				done();
			});
		},
		drawingOld: () => old,
		dispose: stop,
	};
}
