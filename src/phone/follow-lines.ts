import type { Terminal } from "@xterm/xterm";
import type { PhoneEngine } from "../shared/phone/methods";
import { lastLines } from "./orchestration";
import type { FollowSession } from "./screen-pool";
import { createTerminalFeed } from "./terminal-feed";
import { countEmoji } from "./terminal-emoji";

/**
 * The last lines of a session's screen as text, for its card on the Orchestration board (issue 1093). It follows the
 * session as the Terminal screen does, and gives what comes to an xterm that is never put on the page: xterm keeps
 * the screen the program drew, at the pseudo terminal's own size, and the card draws its last rows as plain text.
 *
 * As for every phone that starts to follow a session, the desktop has a full-screen program draw its whole screen again
 * (issue 1123), or an idle worker's card could hold only a few digits. Beside that it only looks: it never says the session was seen, lends no columns, and answers that this phone does not show the
 * session, so a notification still comes for a worker that is only a card here.
 */
export type LinesEngine = Pick<PhoneEngine, "subscribeTerminal" | "unsubscribeTerminal" | "onTerminalOutput" | "onTerminalSize" | "onShownAsked" | "answerShown">;

/** The rows of the terminal's screen, without its scrollback. */
function screenLines(terminal: Terminal): string {
	const { active } = terminal.buffer;
	const rows = Array.from({ length: terminal.rows }, (_, row) => active.getLine(active.baseY + row)?.translateToString(true) ?? "");
	return lastLines(active.cursorY, rows);
}

/** Runs `run` in the next frame, however often it is asked for before that. */
function oncePerFrame(run: () => void): () => void {
	let waiting = false;
	return () => {
		if (waiting) return;
		waiting = true;
		requestAnimationFrame(() => {
			waiting = false;
			run();
		});
	};
}

export function followLines(engine: LinesEngine): FollowSession {
	return (id, draw, begun) => {
		let stop: (() => void) | null = null;
		let gone = false;
		void Promise.all([import("@xterm/xterm"), import("@xterm/addon-unicode11")]).then(([{ Terminal: XTerm }, { Unicode11Addon }]) => {
			if (gone) return;
			const terminal = new XTerm({ scrollback: 0, allowProposedApi: true });
			// As the desktop's terminals (its setting for emoji comes with the snapshot): a wide character takes two columns, or the columns after it would shift.
			terminal.loadAddon(new Unicode11Addon());
			terminal.unicode.activeVersion = "11";
			stop = followWith(engine, id, terminal, draw, begun);
		}, (error: unknown) => {
			console.warn("The terminal could not be loaded.", error);
			begun();
		});
		return () => {
			gone = true;
			stop?.();
		};
	};
}

function followWith(engine: LinesEngine, id: string, terminal: Terminal, draw: (text: string) => void, begun: () => void): () => void {
	let gone = false;
	const changed = oncePerFrame(() => {
		if (!gone) draw(screenLines(terminal));
	});
	const feed = createTerminalFeed({ clear: () => terminal.reset(), write: data => terminal.write(data, changed) });
	feed.begin();
	const stops = [
		engine.onTerminalOutput(part => {
			if (part.id === id) feed.part(part);
		}),
		engine.onTerminalSize(size => {
			if (size.id === id) terminal.resize(size.cols, size.rows);
		}),
		engine.onShownAsked(asked => {
			if (asked.id === id) engine.answerShown(asked.ask, false);
		}),
	];
	engine.subscribeTerminal(id).then(async answer => {
		if (gone || answer.outcome !== "subscribed") return;
		terminal.resize(answer.cols, answer.rows);
		if (answer.graphemes) await countEmoji(terminal);
		if (gone) return;
		feed.snapshot(answer);
	}, () => undefined).then(begun);
	return () => {
		gone = true;
		for (const stop of stops) stop();
		engine.unsubscribeTerminal(id);
		terminal.dispose();
	};
}
