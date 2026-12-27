import { describe, expect, test } from "bun:test";
import { type StatusTrackerOptions, PROBE_INTERVAL_MILLISECONDS, createStatusTracker } from "../src/shared/status-tracker";
import { parseTaskLine } from "../src/shared/task-lines";

const report = (pairs: string) => `\x1b]7501;${pairs}\x07`;

/** A tracker, with what it told its caller, in order. */
function trackerFor(options: { answering?: boolean; now?: () => number } = {}, seed?: Parameters<typeof createStatusTracker>[1]) {
	const told: string[] = [];
	const callbacks: StatusTrackerOptions = {
		answers: () => options.answering ?? true,
		answer: () => void told.push("answer"),
		probed: () => void told.push("probed"),
		bell: () => void told.push("bell"),
		changed: () => void told.push(`changed:${tracker.root()?.state ?? "none"}`),
		read: () => void told.push("read"),
		...(options.now ? { now: options.now } : {}),
	};
	const tracker = createStatusTracker(callbacks, seed);
	return { tracker, told, answers: () => told.filter(each => each === "answer").length };
}

describe("reading a session's status", () => {
	test("takes status reports and children, and says when a record changed", () => {
		const { tracker } = trackerFor();
		expect(tracker.take("plain output\r\n")).toBe(false);
		expect(tracker.take(report("state=working:progress=10"))).toBe(true);
		expect(tracker.take(report("state=working:progress=10"))).toBe(false);
		expect(tracker.take(report("state=blocked:id=a/b:kind=question"))).toBe(true);
		const status = tracker.status();
		expect(status.root).toMatchObject({ state: "working", progress: 10 });
		expect(status.children.map(child => child.id)).toEqual(["a/b"]);
		expect(status.native).toBe(true);
		// A report split between two parts is read once whole.
		expect(tracker.take("\x1b]7501;state=do")).toBe(false);
		expect(tracker.take("ne\x07")).toBe(true);
		expect(tracker.root()?.state).toBe("done");
	});

	test("tells a change at each one, so a state passed through within one part is seen, and then that it was read", () => {
		const { tracker, told } = trackerFor();
		tracker.take(`${report("state=working")}${report("state=done")}`);
		expect(told).toEqual(["changed:working", "read", "changed:done", "read"]);
		told.length = 0;
		// The same report again, and one that breaks a rule, are read and change nothing. A probe and a bell are not told as read.
		tracker.take(`${report("state=done")}${report("state=nonsense")}`);
		expect(told).toEqual(["read", "read"]);
		told.length = 0;
		tracker.take(`\x07${report("?")}`);
		expect(told).toEqual(["bell", "probed", "answer"]);
	});

	test("a bell is no status: it changes no record and is no native report (issue 825)", () => {
		const { tracker } = trackerFor();
		expect(tracker.take("beep\x07\r\n")).toBe(false);
		expect(tracker.status()).toEqual({ root: null, children: [], native: false });
		expect(tracker.take(report("state=working"))).toBe(true);
		expect(tracker.take("\x07")).toBe(false);
		expect(tracker.status()).toMatchObject({ root: { state: "working" }, native: true });
	});

	test("answers a probe at most once in the interval, and only when the caller answers, which still hears of it", () => {
		let now = 1000;
		const { tracker, answers } = trackerFor({ now: () => now });
		tracker.take(report("?"));
		tracker.take(report("?"));
		expect(answers()).toBe(1);
		now += PROBE_INTERVAL_MILLISECONDS;
		tracker.take(report("?"));
		expect(answers()).toBe(2);
		// A new program is answered at once, inside the interval.
		tracker.reset();
		tracker.take(report("?"));
		expect(answers()).toBe(3);
		const silent = trackerFor({ answering: false });
		silent.tracker.take(report("?"));
		expect(silent.told).toEqual(["probed"]);
	});

	test("a hook line is a report of the root record, unless the program reports natively or the line is another agent's", () => {
		const { tracker, told } = trackerFor();
		expect(tracker.hook({ agent: "cursor", event: "beforeSubmitPrompt" }, null)).toBe(true);
		expect(tracker.root()).toMatchObject({ state: "working", app: "cursor" });
		// The caller acts on what a hook line returns, and is told nothing.
		expect(told).toEqual([]);
		// An agent and an event the registry does not map say nothing.
		expect(tracker.hook({ agent: "cursor", event: "unknown" }, null)).toBe(false);
		expect(tracker.hook({ agent: "nobody", event: "stop" }, null)).toBe(false);
		// The program of the session is another agent: its hook is not this one's.
		expect(tracker.hook({ agent: "cursor", event: "stop" }, "gemini")).toBe(false);
		expect(tracker.hook({ agent: "cursor", event: "stop" }, "cursor")).toBe(true);
		// A report from the stream makes it native, until a prompt or a full reset.
		for (const end of ["\x1b]133;A\x07", "\x1bc"]) {
			tracker.take(report("state=working"));
			expect(tracker.hook({ agent: "cursor", event: "stop" }, null)).toBe(false);
			tracker.take(end);
			expect(tracker.status().native).toBe(false);
			expect(tracker.hook({ agent: "cursor", event: "stop" }, null)).toBe(true);
		}
	});

	test("a task line reports its task whatever the program, and never the root, nor makes the program native", () => {
		const { tracker } = trackerFor();
		const task = (line: string) => parseTaskLine(line)!;
		tracker.take(report("state=working:app=claude"));
		expect(tracker.status().native).toBe(true);
		// Native, and another agent: a task line is taken all the same.
		expect(tracker.hook(task("id=advisor-review:state=working"), "claude")).toBe(true);
		expect(tracker.root()).toMatchObject({ state: "working", app: "claude" });
		expect(tracker.children()).toMatchObject([{ id: "advisor-review", state: "working" }]);
		expect(tracker.hook(task("id=advisor-review:state=done"), "antigravity")).toBe(true);
		expect(tracker.hook(task("id=advisor-review:state=clear"), null)).toBe(true);
		expect(tracker.children()).toEqual([]);
		expect(tracker.root()).toMatchObject({ state: "working", app: "claude" });
		// In a session that does not report natively, a task line leaves it so: a hook's line still lands after one.
		tracker.take("\x1b]133;A\x07");
		expect(tracker.hook(task("id=final-review:state=working"), null)).toBe(true);
		expect(tracker.status().native).toBe(false);
		expect(tracker.hook({ agent: "cursor", event: "beforeSubmitPrompt" }, null)).toBe(true);
		expect(tracker.root()).toMatchObject({ state: "working", app: "cursor" });
	});

	test("the end of the program, or another program in front, ends working and blocked, and a new program starts afresh", () => {
		for (const end of ["exited", "frontChanged"] as const) {
			const { tracker, told } = trackerFor();
			tracker.take(`${report("state=working")}${report("state=done:id=a")}`);
			told.length = 0;
			tracker[end]();
			expect(tracker.status()).toMatchObject({ root: null, children: [{ id: "a", state: "done" }], native: false });
			// Told to nobody: the caller did it.
			expect(told).toEqual([]);
			tracker.reset();
			expect(tracker.status()).toEqual({ root: null, children: [], native: false });
		}
	});

	const root = { state: "working", kind: null, progress: null, app: "cursor", title: null, message: null } as const;

	test("starts from what a kept session had reported", () => {
		const { tracker } = trackerFor({}, { root, children: [{ ...root, id: "a" }], native: true });
		expect(tracker.status()).toEqual({ root, children: [{ ...root, id: "a" }], native: true });
		expect(tracker.hook({ agent: "cursor", event: "stop" }, null)).toBe(false);
	});

	test("reading again takes the host's word, and only answers the probes of what was kept", () => {
		const { tracker, told } = trackerFor();
		tracker.take(report("state=blocked"));
		told.length = 0;
		tracker.reread(`${report("state=done")}\x07${report("?")}\x1b]7501;state=do`, { root, children: [], native: false });
		expect(tracker.status()).toEqual({ root, children: [], native: false });
		expect(told).toEqual(["probed", "answer"]);
		// A sequence cut at the end of what was kept is read once whole.
		expect(tracker.take("ne\x07")).toBe(true);
		expect(tracker.root()?.state).toBe("done");
	});

	test("reading again with no word from the host reads everything kept, and rings no bell", () => {
		const { tracker, told } = trackerFor();
		tracker.take(report("state=working:id=old"));
		told.length = 0;
		tracker.reread(`\x07${report("state=blocked")}`, undefined);
		expect(tracker.status()).toMatchObject({ root: { state: "blocked" }, children: [], native: true });
		expect(told).toEqual(["changed:blocked", "read"]);
	});
});
