import { expect, test } from "bun:test";
import { type ContextCandidate, contextPlan, createWebglLender } from "../src/mainview/webgl-lender";

const candidate = (id: string, stamp: number, holds = false, wants = true): ContextCandidate => ({ id, stamp, holds, wants });

test("the most recently focused terminals take the contexts, the rest let theirs go", () => {
	const plan = contextPlan([candidate("a", 1, true), candidate("b", 3), candidate("c", 2, true)], 2);
	expect(plan).toEqual({ release: ["a"], take: ["b"] });
});

test("terminals never focused take what is left, the earlier shown first", () => {
	expect(contextPlan([candidate("a", 0), candidate("b", 0), candidate("c", 5)], 2)).toEqual({ release: [], take: ["a", "c"] });
});

test("a terminal that does not want one is passed over, and the next one takes it", () => {
	const plan = contextPlan([candidate("a", 3, true, false), candidate("b", 2), candidate("c", 1)], 1);
	expect(plan).toEqual({ release: ["a"], take: ["b"] });
});

test("no budget, no context", () => {
	expect(contextPlan([candidate("a", 1, true)], 0)).toEqual({ release: ["a"], take: [] });
});

/** A terminal's drawing as the lender sees it, with a log of what it was told. */
function fakeHolder(log: string[], id: string, wants = true) {
	let holds = false;
	const holder = {
		wanting: wants,
		holds: () => holds,
		wants: () => holder.wanting,
		take: () => {
			holds = true;
			log.push(`take ${id}`);
		},
		release: () => {
			if (holds) log.push(`release ${id}`);
			holds = false;
		},
		lose: () => {
			holds = false;
		},
	};
	return holder;
}

/** A lender whose handing out runs when the test says, as at the end of a task. */
function lenderAt(budget: number) {
	const queued: (() => void)[] = [];
	const lender = createWebglLender(budget, run => queued.push(run));
	const settle = () => {
		while (queued.length > 0) queued.shift()!();
	};
	return { lender, settle };
}

test("the focused pane takes a context first, and the least recently focused fall back to elements", () => {
	const log: string[] = [];
	const { lender, settle } = lenderAt(2);
	const [a, b, c] = ["a", "b", "c"].map(id => fakeHolder(log, id));
	lender.show("a", a!, false);
	lender.show("b", b!, false);
	lender.show("c", c!, true);
	settle();
	expect(log).toEqual(["take a", "take c"]);
	expect(b!.holds()).toBe(false);
	log.length = 0;
	lender.focus("b");
	settle();
	// Let go before taking, so the web view never counts more than the budget.
	expect(log).toEqual(["release a", "take b"]);
});

test("a worktree switch hands out once, after every terminal hid and showed", () => {
	const log: string[] = [];
	const { lender, settle } = lenderAt(1);
	const [a, b, c] = ["a", "b", "c"].map(id => fakeHolder(log, id));
	lender.show("a", a!, true);
	settle();
	log.length = 0;
	lender.hide("a");
	lender.show("b", b!, false);
	lender.show("c", c!, true);
	settle();
	expect(log).toEqual(["release a", "take c"]);
});

test("a terminal off screen holds no context and is never handed one", () => {
	const log: string[] = [];
	const { lender, settle } = lenderAt(4);
	const a = fakeHolder(log, "a");
	lender.show("a", a, true);
	settle();
	lender.hide("a");
	expect(a.holds()).toBe(false);
	lender.focus("a");
	settle();
	expect(a.holds()).toBe(false);
	expect(log).toEqual(["take a", "release a"]);
});

test("a terminal that lost its context takes one back when it is focused", () => {
	const log: string[] = [];
	const { lender, settle } = lenderAt(1);
	const [a, b] = ["a", "b"].map(id => fakeHolder(log, id));
	lender.show("a", a!, true);
	lender.show("b", b!, false);
	settle();
	// The web view took it, and the terminal waits for the keyboard before asking again.
	a!.lose();
	a!.wanting = false;
	lender.focus("b");
	settle();
	expect(b!.holds()).toBe(true);
	a!.wanting = true;
	lender.focus("a");
	settle();
	expect(a!.holds()).toBe(true);
	expect(b!.holds()).toBe(false);
});

test("an ended terminal lets its context go and is forgotten", () => {
	const log: string[] = [];
	const { lender, settle } = lenderAt(1);
	const [a, b] = ["a", "b"].map(id => fakeHolder(log, id));
	lender.show("a", a!, true);
	lender.show("b", b!, false);
	settle();
	lender.remove("a");
	settle();
	expect(log).toEqual(["take a", "release a", "take b"]);
	lender.focus("a");
	settle();
	expect(log).toHaveLength(3);
});

test("when a terminal cannot start WebGL, the next in line takes its place at once", () => {
	const log: string[] = [];
	const { lender, settle } = lenderAt(1);
	const [a, b] = ["a", "b"].map(id => fakeHolder(log, id));
	// WebGL fails to start for a: it holds none, and wants none from then on.
	a!.take = () => {
		log.push("take a failed");
		a!.wanting = false;
	};
	lender.show("a", a!, true);
	lender.show("b", b!, false);
	settle();
	expect(log).toEqual(["take a failed", "take b"]);
});

test("a terminal shown again keeps its place in line, and one focused while off screen comes first", () => {
	const log: string[] = [];
	const { lender, settle } = lenderAt(1);
	const [a, b] = ["a", "b"].map(id => fakeHolder(log, id));
	lender.show("a", a!, true);
	lender.show("b", b!, false);
	settle();
	lender.hide("a");
	lender.show("a", a!, false);
	settle();
	expect(a!.holds()).toBe(true);
	lender.hide("b");
	lender.focus("b");
	lender.show("b", b!, false);
	settle();
	expect(b!.holds()).toBe(true);
	expect(a!.holds()).toBe(false);
});
