import { describe, expect, test } from "bun:test";
import { createTerminalOutput } from "../src/phone/terminal-output";

const PAUSE = 20;
const setup = () => {
	const written: string[] = [];
	return { written, output: createTerminalOutput(bytes => void written.push(bytes), PAUSE) };
};
const later = () => Bun.sleep(PAUSE * 3);

describe("the Terminal screen's writes (issue 865)", () => {
	test("a late Return waits the pause, and cancelling answers whether one waited (issue 949)", async () => {
		const { written, output } = setup();
		output.soon("\r");
		expect(output.cancel()).toBe(true);
		expect(output.cancel()).toBe(false);
		output.soon("\r");
		expect(written).toEqual([]);
		await later();
		expect(written).toEqual(["\r"]);
	});

	test("anything else sent within the pause goes after the pending carriage return", async () => {
		const { written, output } = setup();
		output.send("1");
		output.soon("\r");
		output.send("\x1b[A");
		expect(written).toEqual(["1", "\r", "\x1b[A"]);
		await later();
		expect(written).toEqual(["1", "\r", "\x1b[A"]);
	});

	test("a second late Return sends the first one first", async () => {
		const { written, output } = setup();
		output.send("1");
		output.soon("\r");
		output.send("2");
		output.soon("\r");
		await later();
		expect(written).toEqual(["1", "\r", "2", "\r"]);
	});

	test("what is sent while a field is on its way goes once it opened, in order, or not at all (issue 1209)", async () => {
		const { written, output } = setup();
		const open = output.hold();
		output.send("4");
		output.soon("\r");
		expect(written).toEqual([]);
		open(true);
		await later();
		expect(written).toEqual(["4", "\r"]);
		const drop = output.hold();
		output.send("2");
		drop(false);
		output.send("x");
		expect(written).toEqual(["4", "\r", "x"]);
		// Releasing it again does nothing.
		drop(true);
		expect(written).toEqual(["4", "\r", "x"]);
	});

	test("Ctrl-C goes at once while the rest is held, and drops it (issue 1209)", () => {
		const { written, output } = setup();
		const release = output.hold();
		output.send("4");
		output.send("\x03");
		release(true);
		expect(written).toEqual(["\x03"]);
	});

	test("Ctrl-C drops the pending carriage return and is sent", async () => {
		const { written, output } = setup();
		output.send("1");
		output.soon("\r");
		output.send("\x03");
		await later();
		expect(written).toEqual(["1", "\x03"]);
	});

	test("cancel, as when the screen goes, the session changes, or the input turns off, drops it", async () => {
		const { written, output } = setup();
		output.send("1");
		output.soon("\r");
		output.cancel();
		await later();
		expect(written).toEqual(["1"]);
	});
});
