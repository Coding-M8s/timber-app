import { describe, expect, test } from "bun:test";
import { createTerminalOutput } from "../src/phone/terminal-output";

const PAUSE = 20;
const setup = () => {
	const written: string[] = [];
	return { written, output: createTerminalOutput(bytes => void written.push(bytes), PAUSE) };
};
const later = () => Bun.sleep(PAUSE * 3);

describe("the Terminal screen's writes (issue 865)", () => {
	test("a submit sends its first write at once and its second after the pause", async () => {
		const { written, output } = setup();
		output.submit(["1", "\r"]);
		expect(written).toEqual(["1"]);
		await later();
		expect(written).toEqual(["1", "\r"]);
	});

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

	test("a submit of one write sends it and nothing later", async () => {
		const { written, output } = setup();
		output.submit(["text\r"]);
		await later();
		expect(written).toEqual(["text\r"]);
	});

	test("anything else sent within the pause goes after the pending carriage return", async () => {
		const { written, output } = setup();
		output.submit(["1", "\r"]);
		output.send("\x1b[A");
		expect(written).toEqual(["1", "\r", "\x1b[A"]);
		await later();
		expect(written).toEqual(["1", "\r", "\x1b[A"]);
	});

	test("a second submit sends the first one's pending write first", async () => {
		const { written, output } = setup();
		output.submit(["1", "\r"]);
		output.submit(["2", "\r"]);
		await later();
		expect(written).toEqual(["1", "\r", "2", "\r"]);
	});

	test("Ctrl-C drops the pending carriage return and is sent", async () => {
		const { written, output } = setup();
		output.submit(["1", "\r"]);
		output.send("\x03");
		await later();
		expect(written).toEqual(["1", "\x03"]);
	});

	test("cancel, as when the screen goes, the session changes, or the input turns off, drops it", async () => {
		const { written, output } = setup();
		output.submit(["1", "\r"]);
		output.cancel();
		await later();
		expect(written).toEqual(["1"]);
	});
});
