import { createModeTracker } from "./terminal-modes";

/**
 * A recording of what a terminal session printed and the sizes it had, in
 * order and with their times, to play again when its screen was drawn wrong
 * (issue 900). What was typed is not in it, except where the program printed
 * it back. Pure, so it is tested without a session.
 *
 * It is written as asciicast v2, which `asciinema play` reads too: a line
 * with the first size, then one line per event, `o` for output and `r` for a
 * new size.
 */

/** Something that happened in the session, `at` milliseconds after the recording started. */
export type RecordingEvent = { at: number; output: string } | { at: number; cols: number; rows: number };

export interface Recording {
	cols: number;
	rows: number;
	events: RecordingEvent[];
}

/** The most text one session's recording holds, in UTF-16 code units. The oldest is dropped first. */
export const RECORDING_LIMIT = 2 * 1024 * 1024;

export interface Recorder {
	output(text: string): void;
	size(cols: number, rows: number): void;
	/** What it holds now. It starts with the terminal modes and the size that what was dropped left. */
	recording(): Recording;
}

/** Records a session that has this size now. `now` gives milliseconds. */
export function createRecorder(size: { cols: number; rows: number }, now: () => number, limit = RECORDING_LIMIT): Recorder {
	const started = now();
	let last = 0;
	/** The time since the start, which never goes back, even when the computer's clock is set back. */
	const elapsed = () => (last = Math.max(last, now() - started));
	const dropped = createModeTracker();
	let { cols, rows } = size;
	let length = 0;
	let events: RecordingEvent[] = [];
	// Dropped events stay in the array until they are half of it, so a busy session does not move the rest on every part.
	let first = 0;
	const drop = () => {
		const event = events[first]!;
		first += 1;
		if ("output" in event) {
			dropped.read(event.output);
			length -= event.output.length;
		} else ({ cols, rows } = event);
		if (first * 2 > events.length) {
			events = events.slice(first);
			first = 0;
		}
	};
	return {
		output(text) {
			if (text === "") return;
			events.push({ at: elapsed(), output: text });
			length += text.length;
			while (length > limit && events.length - first > 1) drop();
		},
		size(nextCols, nextRows) {
			events.push({ at: elapsed(), cols: nextCols, rows: nextRows });
		},
		recording() {
			const kept = events.slice(first);
			const from = kept[0]?.at ?? 0;
			const modes = dropped.restore();
			return { cols, rows, events: [...(modes === "" ? [] : [{ at: 0, output: modes }]), ...kept.map(event => ({ ...event, at: event.at - from }))] };
		},
	};
}

/** The recording as an asciicast v2 file. */
export function writeCast(recording: Recording): string {
	const lines = recording.events.map(event => {
		const seconds = Math.round(event.at) / 1000;
		return JSON.stringify("output" in event ? [seconds, "o", event.output] : [seconds, "r", `${event.cols}x${event.rows}`]);
	});
	return `${[JSON.stringify({ version: 2, width: recording.cols, height: recording.rows }), ...lines].join("\n")}\n`;
}

function readEvent(line: string): RecordingEvent | null {
	const [seconds, kind, data] = JSON.parse(line) as unknown[];
	if (typeof seconds !== "number" || typeof data !== "string") throw new Error("An event is not a time, a kind, and text.");
	if (kind === "o") return { at: seconds * 1000, output: data };
	const size = kind === "r" ? /^(\d+)x(\d+)$/.exec(data) : null;
	// Other kinds, such as a marker, are part of the format and draw nothing.
	return size === null ? null : { at: seconds * 1000, cols: Number(size[1]), rows: Number(size[2]) };
}

/** Reads an asciicast v2 file, from the app or from asciinema. Throws when it is none. */
export function readCast(text: string): Recording {
	const [head = "", ...lines] = text.split("\n").filter(line => line.trim() !== "");
	const header = JSON.parse(head) as { version?: unknown; width?: unknown; height?: unknown };
	if (header.version !== 2 || typeof header.width !== "number" || typeof header.height !== "number") throw new Error("Not an asciicast v2 file.");
	return { cols: header.width, rows: header.height, events: lines.map(readEvent).filter(event => event !== null) };
}

/** What came of saving a session's recording: where the file is, or why there is none. */
export type SaveRecordingResult = { outcome: "saved"; path: string } | { outcome: "failed"; message: string };

/** The answer while the setting is off. */
export const RECORDING_OFF = "Recording is off. Turn on Record what terminals print in Settings, Terminal.";
/** The answer for a session that is gone. */
export const RECORDING_GONE = "The session is gone, so there is nothing to save.";
