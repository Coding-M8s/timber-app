import { describe, expect, test } from "bun:test";
import { latestRead, latestReads } from "../src/mainview/store/latest-read";

/** An answer the test gives, or a failure it throws, when it says so. */
function pending<Answer>() {
	let give!: (answer: Answer) => void;
	let fail!: (error: Error) => void;
	const promise = new Promise<Answer>((resolve, reject) => {
		give = resolve;
		fail = reject;
	});
	return { ask: () => promise, give, fail };
}

describe("latestRead, newer read started", () => {
	test("an old answer that arrives after a newer one is out of date", async () => {
		const reads = latestRead();
		const old = pending<string>();
		const fresh = pending<string>();
		const first = reads.read(old.ask);
		const second = reads.read(fresh.ask);
		fresh.give("new");
		old.give("old");
		expect(await second).toEqual({ stale: false, outcome: { ok: true, answer: "new" } });
		expect(await first).toEqual({ stale: true, outcome: { ok: true, answer: "old" } });
	});

	test("an old answer is out of date as soon as a newer read starts, even before that one answers", async () => {
		const reads = latestRead();
		const old = pending<string>();
		const first = reads.read(old.ask);
		void reads.read(pending<string>().ask);
		old.give("old");
		expect((await first).stale).toBe(true);
	});

	test("an error from an out-of-date read is dropped, and the latest read's error is current", async () => {
		const reads = latestRead();
		const old = pending<string>();
		const fresh = pending<string>();
		const first = reads.read(old.ask);
		const second = reads.read(fresh.ask);
		old.fail(new Error("old failure"));
		fresh.fail(new Error("new failure"));
		const dropped = await first;
		expect(dropped.stale).toBe(true);
		expect(dropped.outcome.ok).toBe(false);
		const current = await second;
		expect(current.stale).toBe(false);
		expect(current.outcome.ok ? null : (current.outcome.error as Error).message).toBe("new failure");
	});

	test("a ticket taken for a write puts a read begun before it out of date", () => {
		const reads = latestRead();
		const read = reads.begin();
		reads.begin();
		expect(read.stale()).toBe(true);
		expect(read.latest()).toBe(false);
		expect(read.show()).toBe(false);
	});

	test("keyed reads of other keys never make each other out of date", async () => {
		const reads = latestReads<string>();
		const a = pending<string>();
		const first = reads.read("a", a.ask);
		void reads.read("b", pending<string>().ask);
		a.give("a");
		expect((await first).stale).toBe(false);
	});
});

describe("latestRead, newer answer shown", () => {
	test("an old answer that arrives after a newer one was shown is out of date", async () => {
		const reads = latestRead({ until: "shown" });
		const old = pending<string>();
		const fresh = pending<string>();
		const first = reads.read(old.ask);
		const second = reads.read(fresh.ask);
		fresh.give("new");
		expect((await second).stale).toBe(false);
		old.give("old");
		expect(await first).toEqual({ stale: true, outcome: { ok: true, answer: "old" } });
	});

	test("an old answer that arrives before the newer one is current, and so is the newer one", async () => {
		const reads = latestRead({ until: "shown" });
		const old = pending<string>();
		const fresh = pending<string>();
		const first = reads.read(old.ask);
		const second = reads.read(fresh.ask);
		old.give("old");
		expect((await first).stale).toBe(false);
		fresh.give("new");
		expect((await second).stale).toBe(false);
	});

	test("a newer read that failed shows nothing, so the older answer still shows", async () => {
		const reads = latestRead({ until: "shown" });
		const old = pending<string>();
		const fresh = pending<string>();
		const first = reads.read(old.ask);
		const second = reads.read(fresh.ask);
		fresh.fail(new Error("no answer"));
		expect((await second).stale).toBe(false);
		old.give("old");
		expect((await first).stale).toBe(false);
	});

	test("an error from a read older than an answer shown is dropped", async () => {
		const reads = latestRead({ until: "shown" });
		const old = pending<string>();
		const fresh = pending<string>();
		const first = reads.read(old.ask);
		const second = reads.read(fresh.ask);
		fresh.give("new");
		await second;
		old.fail(new Error("old failure"));
		const dropped = await first;
		expect(dropped.stale).toBe(true);
		expect(dropped.outcome.ok).toBe(false);
	});

	test("latest says whether a newer read began, whether or not it showed", () => {
		const reads = latestRead({ until: "shown" });
		const first = reads.begin();
		expect(first.latest()).toBe(true);
		reads.begin();
		expect(first.latest()).toBe(false);
		expect(first.stale()).toBe(false);
	});

	test("a read of every key shown makes older reads of each key out of date, and a newer read of one key keeps it", () => {
		const reads = latestReads<string>({ until: "shown" });
		const before = reads.begin("a");
		const every = reads.beginEvery();
		const after = reads.begin("b");
		expect(after.show()).toBe(true);
		expect(every.stale("b")).toBe(true);
		expect(every.stale("a")).toBe(false);
		expect(every.show()).toBe(true);
		expect(before.stale()).toBe(true);
		expect(before.show()).toBe(false);
	});
});

describe("a read of every key", () => {
	test("under newer read started, it puts every older keyed read out of date", () => {
		const reads = latestReads<string>();
		const before = reads.begin("a");
		reads.beginEvery();
		expect(before.stale()).toBe(true);
		expect(before.latest()).toBe(false);
	});

	test("an older read of every key shown last does not put back what a newer one put out of date", () => {
		const reads = latestReads<string>({ until: "shown" });
		const older = reads.beginEvery();
		const between = reads.begin("a");
		const newer = reads.beginEvery();
		expect(newer.show()).toBe(true);
		expect(older.show()).toBe(true);
		expect(between.stale()).toBe(true);
	});
});

describe("latestRead, Timber replaced", () => {
	test("a read in progress when Timber is replaced is out of date as replaced, under either rule", async () => {
		for (const until of ["started", "shown"] as const) {
			const reads = latestRead({ until });
			const old = pending<string>();
			const first = reads.read(old.ask);
			reads.replaced();
			old.give("from the Timber before");
			expect(await first).toEqual({ stale: "replaced", outcome: { ok: true, answer: "from the Timber before" } });
		}
	});

	test("a read begun after the replacement is current", async () => {
		const reads = latestReads<string>();
		reads.replaced();
		const fresh = pending<string>();
		const read = reads.read("a", fresh.ask);
		fresh.give("from the new Timber");
		expect((await read).stale).toBe(false);
	});

	test("a read of every key in progress when Timber is replaced shows nothing", () => {
		const reads = latestReads<string>({ until: "shown" });
		const every = reads.beginEvery();
		reads.replaced();
		expect(every.stale("a")).toBe("replaced");
		expect(every.show()).toBe(false);
	});
});
