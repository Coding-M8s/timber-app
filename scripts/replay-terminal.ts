// Plays a terminal recording again (issue 900): one saved with "Save terminal recording" in the command palette, or any
// asciicast v2 file. See docs/terminal-keys.md and "Terminal recordings" in docs/architecture.md.
//   bun scripts/replay-terminal.ts <file>            plays it in the terminal this runs in, a Timber one or another
//   bun scripts/replay-terminal.ts <file> --screen   draws it in the app's terminal library, with no window, and prints
//                                                    the last screen as text, every resize included
// The sizes are the ones the program had, not always the window's: a redraw takes one row away for a moment, and a pane
// off screen or not focused draws later than it was printed. So a fault of the window's drawing alone does not show here.
// Played in a terminal, sizes are not followed: make the terminal the size it prints first. Waits are cut to one second.
import { Unicode11Addon } from "@xterm/addon-unicode11";
import { Terminal } from "@xterm/xterm";
import { type Recording, readCast } from "../src/shared/terminal-recording";

const LONGEST_WAIT_MILLISECONDS = 1000;

/** The screen a recording ends with, one string per row. */
export async function lastScreen(recording: Recording): Promise<string[]> {
	const terminal = new Terminal({ cols: recording.cols, rows: recording.rows, scrollback: 10000, allowProposedApi: true });
	terminal.loadAddon(new Unicode11Addon());
	terminal.unicode.activeVersion = "11";
	for (const event of recording.events) {
		if ("output" in event) await new Promise<void>(resolve => terminal.write(event.output, resolve));
		else terminal.resize(event.cols, event.rows);
	}
	const { active } = terminal.buffer;
	const rows = Array.from({ length: terminal.rows }, (_, row) => active.getLine(active.baseY + row)?.translateToString(true) ?? "");
	terminal.dispose();
	return rows;
}

async function play(recording: Recording): Promise<void> {
	let at = 0;
	for (const event of recording.events) {
		await Bun.sleep(Math.min(event.at - at, LONGEST_WAIT_MILLISECONDS));
		at = event.at;
		if ("output" in event) process.stdout.write(event.output);
	}
}

async function main(args: string[]): Promise<number> {
	const file = args.find(arg => !arg.startsWith("--"));
	if (file === undefined) {
		console.error("Usage: bun scripts/replay-terminal.ts <file> [--screen]");
		return 2;
	}
	const recording = readCast(await Bun.file(file).text());
	if (args.includes("--screen")) {
		console.log((await lastScreen(recording)).join("\n"));
		return 0;
	}
	console.error(`Recorded at ${recording.cols}x${recording.rows}; this terminal is ${process.stdout.columns}x${process.stdout.rows}.`);
	await play(recording);
	return 0;
}

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
