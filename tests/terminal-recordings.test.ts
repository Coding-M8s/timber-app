import { afterEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lastScreen } from "../scripts/replay-terminal";
import { createTerminalRecordings } from "../src/bun/terminal-recordings";
import { type Recording, RECORDING_GONE, RECORDING_OFF, createRecorder, readCast, writeCast } from "../src/shared/terminal-recording";

/** Recordings of what a session prints and its sizes, to play a screen drawn wrong again (issue 900). */

describe("a recording", () => {
	test("times never go back when the computer's clock is set back", () => {
		const times = [1000, 1500, 200, 1600];
		const recorder = createRecorder({ cols: 80, rows: 24 }, () => times.shift()!);
		for (const text of ["a", "b", "c"]) recorder.output(text);
		expect(recorder.recording().events.map(event => event.at)).toEqual([0, 0, 100]);
	});

	test("holds output and sizes in order with their times, and reads back as written", () => {
		let time = 1000;
		const recorder = createRecorder({ cols: 80, rows: 24 }, () => time);
		recorder.output("one \u{1F469} \x1b[31m\"red\"\r\n");
		time = 1250;
		recorder.size(80, 20);
		recorder.output("");
		time = 1300;
		recorder.output("two");
		const recording: Recording = { cols: 80, rows: 24, events: [{ at: 0, output: "one \u{1F469} \x1b[31m\"red\"\r\n" }, { at: 250, cols: 80, rows: 20 }, { at: 300, output: "two" }] };
		expect(recorder.recording()).toEqual(recording);
		expect(readCast(writeCast(recording))).toEqual(recording);
	});

	test("past its limit it drops the oldest, and starts with the size and the modes that left", () => {
		let time = 0;
		const recorder = createRecorder({ cols: 80, rows: 24 }, () => time, 20);
		recorder.output("\x1b[?1049h");
		recorder.size(100, 30);
		for (time = 1; time <= 6; time++) recorder.output("12345");
		expect(recorder.recording()).toEqual({
			cols: 100, rows: 30,
			events: [{ at: 0, output: "\x1b[?1047h" }, ...[0, 1, 2, 3].map(at => ({ at, output: "12345" }))],
		});
	});

	test("a file that is no asciicast v2 is refused, and a marker in one is passed over", () => {
		expect(() => readCast('{"version":3}\n')).toThrow("Not an asciicast v2 file.");
		expect(() => readCast('{"version":2,"width":80,"height":24}\n["now","o",1]\n')).toThrow();
		expect(readCast('{"version":2,"width":80,"height":24}\n[1,"m","here"]\n').events).toEqual([]);
	});

	test("played again, it shows the rows below the cursor that a brief resize lost", async () => {
		const drawn = { at: 0, output: "\x1b[?1049h\x1b[2J\x1b[H> prompt\x1b[3;1Hcontext 12 percent\x1b[1;9H" };
		const change = { at: 90, output: "\x1b[3;10H3\x1b[1;9H" };
		expect(await lastScreen({ cols: 30, rows: 3, events: [drawn, change] })).toEqual(["> prompt", "", "context 13 percent"]);
		const resized = [{ at: 10, cols: 30, rows: 1 }, { at: 60, cols: 30, rows: 3 }];
		expect(await lastScreen({ cols: 30, rows: 3, events: [drawn, ...resized, change] })).toEqual(["> prompt", "", "         3"]);
	});
});

describe("the recordings of the sessions", () => {
	const folders: string[] = [];
	afterEach(() => {
		for (const folder of folders.splice(0)) rmSync(folder, { recursive: true, force: true });
	});

	function setUp() {
		const root = mkdtempSync(join(tmpdir(), "timber-recordings-"));
		folders.push(root);
		const folder = join(root, "terminal-recordings");
		const printed = new Map([["a", "before "]]);
		const recordings = createTerminalRecordings({ folder, sessions: () => [...printed.keys()], read: id => printed.has(id) ? { data: printed.get(id)!, seq: 1, cols: 80, rows: 24 } : null, now: () => 0 });
		/** As the sessions do: the part is kept first, then told. */
		const print = (data: string, reset?: true) => {
			printed.set("a", reset ? data : printed.get("a")! + data);
			recordings.output({ id: "a", data, ...(reset && { reset }) });
		};
		const saved = () => {
			const result = recordings.save("a");
			if (result.outcome !== "saved") throw new Error(result.message);
			return { path: result.path, recording: readCast(readFileSync(result.path, "utf8")) };
		};
		return { root, folder, recordings, print, saved, printed };
	}

	test("off, nothing is recorded and nothing is written", () => {
		const { root, recordings, print } = setUp();
		print("secret");
		expect(recordings.save("a")).toEqual({ outcome: "failed", message: RECORDING_OFF });
		expect(readdirSync(root)).toEqual([]);
	});

	test("on, it starts with what was printed before, and goes on with parts, sizes, and a part that replaces the screen", () => {
		const { recordings, print, saved } = setUp();
		recordings.turn(true);
		print("one ");
		print("two");
		recordings.size("a", 80, 20);
		print("afresh", true);
		expect(saved().recording).toEqual({ cols: 80, rows: 24, events: [
			{ at: 0, output: "before " }, { at: 0, output: "one " }, { at: 0, output: "two" }, { at: 0, cols: 80, rows: 20 }, { at: 0, output: "\x1bcafresh" },
		] });
	});

	test("a session that starts later is recorded from its first part, once", () => {
		const { recordings, printed } = setUp();
		recordings.turn(true);
		printed.set("b", "first");
		recordings.output({ id: "b", data: "first" });
		const result = recordings.save("b");
		if (result.outcome !== "saved") throw new Error(result.message);
		expect(readCast(readFileSync(result.path, "utf8")).events).toEqual([{ at: 0, output: "first" }]);
	});

	test("a session that printed nothing since it was turned on is saved with what it printed before", () => {
		const { recordings, saved } = setUp();
		recordings.turn(true);
		expect(saved().recording.events).toEqual([{ at: 0, output: "before " }]);
	});

	test.if(process.platform !== "win32")("the folder and the file are this user's only", () => {
		const { folder, recordings, saved } = setUp();
		recordings.turn(true);
		const { path } = saved();
		chmodSync(folder, 0o755);
		saved();
		expect(statSync(folder).mode & 0o777).toBe(0o700);
		expect(statSync(path).mode & 0o777).toBe(0o600);
	});

	test("turned off, what was held is forgotten, and so is a session that is gone", () => {
		const { recordings, print, saved, printed } = setUp();
		recordings.turn(true);
		print("one ");
		recordings.turn(false);
		printed.set("a", "later ");
		recordings.turn(true);
		expect(saved().recording.events).toEqual([{ at: 0, output: "later " }]);
		printed.delete("a");
		recordings.forget("a");
		expect(recordings.save("a")).toEqual({ outcome: "failed", message: RECORDING_GONE });
	});

	test("a folder that cannot be made is said", () => {
		const { folder, recordings } = setUp();
		writeFileSync(folder, "in the way");
		recordings.turn(true);
		expect(recordings.save("a")).toMatchObject({ outcome: "failed" });
	});
});
