import { chmodSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import type { TerminalOutput, TerminalReading } from "../shared/terminal";
import { type Recorder, RECORDING_GONE, RECORDING_OFF, type SaveRecordingResult, createRecorder, writeCast } from "../shared/terminal-recording";
import { writePrivateFile } from "./private-file";

/**
 * Recordings of what the sessions print and the sizes they have, while the
 * setting is on (issue 900). They are held in memory only, until one is saved
 * to a file for a report. What a terminal prints is private: the file is this
 * user's only, and nothing here is logged or sent anywhere.
 */
export interface TerminalRecordings {
	/** The setting. Turned off, everything held is forgotten; saved files stay. */
	turn(on: boolean): void;
	/** A session printed a part (`onPart` of the sessions). */
	output(part: Pick<TerminalOutput, "id" | "data" | "reset">): void;
	/** A session's pseudo terminal got a size (`onSize`). */
	size(id: string, cols: number, rows: number): void;
	/** A session is gone. */
	forget(id: string): void;
	save(id: string): SaveRecordingResult;
}

export interface TerminalRecordingsOptions {
	/** Where the files go. Made when the first one is saved. */
	folder: string;
	/** The sessions there are, to start recording each as the setting is turned on. */
	sessions(): string[];
	/** What a session printed so far and its size, as `TerminalSessions.read`. */
	read(id: string): TerminalReading | null;
	now?: () => number;
}

/** A full reset, as the window's terminal is reset before text that replaces its screen. */
const RESET = "\x1bc";

export function createTerminalRecordings({ folder, sessions, read, now = Date.now }: TerminalRecordingsOptions): TerminalRecordings {
	let on = false;
	const recorders = new Map<string, Recorder>();
	/** Starts with what the session printed before the setting was turned on. */
	const begin = (id: string): Recorder | null => {
		const reading = read(id);
		if (reading === null) return null;
		const recorder = createRecorder(reading, now);
		recorder.output(reading.data);
		recorders.set(id, recorder);
		return recorder;
	};
	return {
		turn(next) {
			if (next === on) return;
			on = next;
			if (on) for (const id of sessions()) begin(id);
			else recorders.clear();
		},
		output({ id, data, reset }) {
			if (!on) return;
			const recorder = recorders.get(id);
			// A new recording starts with this part in it: the sessions keep a part before they tell it.
			if (recorder === undefined) begin(id);
			else recorder.output(reset ? RESET + data : data);
		},
		size(id, cols, rows) {
			if (!on || !recorders.has(id)) return;
			// What the session printed at the old size, and did not tell yet, comes first: reading tells it.
			read(id);
			recorders.get(id)?.size(cols, rows);
		},
		forget: id => void recorders.delete(id),
		save(id) {
			if (!on) return { outcome: "failed", message: RECORDING_OFF };
			// Reading tells what the session printed last.
			if (read(id) === null) return { outcome: "failed", message: RECORDING_GONE };
			const recorder = recorders.get(id) ?? begin(id);
			if (recorder === null) return { outcome: "failed", message: RECORDING_GONE };
			const path = join(folder, `${new Date(now()).toISOString().replace(/[:.]/g, "-")}.cast`);
			try {
				mkdirSync(folder, { recursive: true, mode: 0o700 });
				if (process.platform !== "win32") chmodSync(folder, 0o700);
			} catch {
				return { outcome: "failed", message: `Could not make the folder ${folder}.` };
			}
			return writePrivateFile(path, writeCast(recorder.recording())) ? { outcome: "saved", path } : { outcome: "failed", message: `Could not write ${path}.` };
		},
	};
}
