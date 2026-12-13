import { describe, expect, test } from "bun:test";
import { createHold } from "../src/phone/terminal-hold";

/** A screen that records what it is asked to draw, in order. */
function screen() {
	const calls: string[] = [];
	return {
		calls,
		sink: {
			clear: () => void calls.push("clear"),
			write: (data: string) => void calls.push(`write:${data}`),
			resize: (cols: number, rows: number) => void calls.push(`resize:${cols}x${rows}`),
		},
	};
}

describe("createHold", () => {
	test("draws at once until held", () => {
		const { calls, sink } = screen();
		const hold = createHold(sink);
		hold.write("a");
		hold.resize(80, 24);
		hold.clear();
		expect(calls).toEqual(["write:a", "resize:80x24", "clear"]);
	});

	test("keeps everything in order while held, and draws it on release", () => {
		const { calls, sink } = screen();
		const hold = createHold(sink);
		hold.hold();
		hold.write("a");
		hold.resize(100, 30);
		hold.write("b");
		expect(calls).toEqual([]);
		expect(hold.holding()).toBe(true);
		expect(hold.release()).toBe(false);
		expect(calls).toEqual(["write:a", "resize:100x30", "write:b"]);
		expect(hold.holding()).toBe(false);
		hold.write("c");
		expect(calls.at(-1)).toBe("write:c");
	});

	test("a clear while held drops what came before it but keeps the last size", () => {
		const { calls, sink } = screen();
		const hold = createHold(sink);
		hold.hold();
		hold.resize(80, 24);
		hold.write("old");
		hold.resize(100, 30);
		hold.write("older");
		hold.clear();
		hold.write("new");
		hold.release();
		expect(calls).toEqual(["resize:100x30", "clear", "write:new"]);
	});

	test("a second clear keeps the size too, and a hold never leaks into the next", () => {
		const { calls, sink } = screen();
		const hold = createHold(sink);
		hold.hold();
		hold.resize(90, 20);
		hold.clear();
		hold.clear();
		hold.release();
		expect(calls).toEqual(["resize:90x20", "clear"]);
		calls.length = 0;
		hold.hold();
		hold.clear();
		hold.release();
		expect(calls).toEqual(["clear"]);
	});

	test("past the limit the queue is dropped and release says so, and a later clear starts clean", () => {
		const { calls, sink } = screen();
		const hold = createHold(sink, 10);
		hold.hold();
		hold.write("123456");
		hold.write("789012");
		hold.write("more");
		expect(hold.release()).toBe(true);
		expect(calls).toEqual([]);

		hold.hold();
		hold.write("12345678901");
		hold.clear();
		hold.write("ok");
		expect(hold.release()).toBe(false);
		expect(calls).toEqual(["clear", "write:ok"]);
	});

	test("text exactly at the limit is kept", () => {
		const { calls, sink } = screen();
		const hold = createHold(sink, 5);
		hold.hold();
		hold.write("12345");
		expect(hold.release()).toBe(false);
		expect(calls).toEqual(["write:12345"]);
	});
});
