import { describe, expect, test } from "bun:test";
import { type ReadOutcome, createReadQueue } from "../src/phone/use-read";

/** A queue whose reads wait until the test answers each, with every end it reported. */
function queued() {
	const asked: { answer: (value: string) => void; fail: (error: Error) => void }[] = [];
	const ends: { outcome: ReadOutcome<string>; reading: boolean }[] = [];
	const ask = createReadQueue<string>({
		run: () => new Promise<string>((resolve, reject) => {
			asked.push({ answer: resolve, fail: reject });
		}),
		ended: (outcome, reading) => void ends.push({ outcome, reading }),
	});
	return { asked, ends, ask };
}
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

describe("the reads of one screen", () => {
	test("start at once when none runs, and the next ask after the answer starts again", async () => {
		const { asked, ends, ask } = queued();
		ask(false);
		expect(asked).toHaveLength(1);
		asked[0]!.answer("one");
		await settle();
		expect(ends).toEqual([{ outcome: { result: "one", problem: null }, reading: false }]);
		ask(false);
		expect(asked).toHaveLength(2);
	});

	test("a burst of asks while one runs makes one more read, not one each", async () => {
		const { asked, ends, ask } = queued();
		ask(true);
		for (let burst = 0; burst < 20; burst += 1) ask(true);
		expect(asked).toHaveLength(1);
		asked[0]!.answer("first");
		await settle();
		expect(asked).toHaveLength(2);
		asked[1]!.answer("second");
		await settle();
		expect(asked).toHaveLength(2);
		expect(ends.map(end => end.outcome)).toEqual([{ result: "first", problem: null }, { result: "second", problem: null }]);
	});

	test("a quiet read never says it is reading, and a read that is not quiet keeps it on until it ends", async () => {
		const { asked, ends, ask } = queued();
		ask(true);
		ask(true);
		asked[0]!.answer("a");
		await settle();
		expect(ends[0]!.reading).toBe(false);
		// A loud ask waiting among quiet ones: reading stays on after the running read, and goes off after the last.
		ask(false);
		ask(true);
		asked[1]!.answer("b");
		await settle();
		expect(ends[1]!.reading).toBe(true);
		asked[2]!.answer("c");
		await settle();
		expect(ends[2]!.reading).toBe(false);
	});

	test("a failed read reports why and the queue goes on", async () => {
		const { asked, ends, ask } = queued();
		ask(false);
		ask(true);
		asked[0]!.fail(new Error("Timber took too long"));
		await settle();
		expect(ends[0]).toEqual({ outcome: { problem: "Timber took too long" }, reading: false });
		expect(asked).toHaveLength(2);
		asked[1]!.answer("fine");
		await settle();
		expect(ends[1]!.outcome).toEqual({ result: "fine", problem: null });
	});

	test("a run that throws at once is a problem, not a stuck queue", async () => {
		const ends: ReadOutcome<string>[] = [];
		const ask = createReadQueue<string>({ run: () => { throw new Error("no engine"); }, ended: outcome => void ends.push(outcome) });
		ask(false);
		await settle();
		expect(ends).toEqual([{ problem: "no engine" }]);
		ask(false);
		await settle();
		expect(ends).toHaveLength(2);
	});
});
