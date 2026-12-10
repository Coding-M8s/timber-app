import { describe, expect, test } from "bun:test";
import { type QuitGuardDependencies, createQuitGuard, createTakeoverQuit, quitsAfterTakeover } from "../src/bun/quit-guard";

function setup(overrides: Partial<QuitGuardDependencies> = {}) {
	const events: string[] = [];
	let live = 2;
	let asked = 0;
	const dependencies: QuitGuardDependencies = {
		liveCount: () => live,
		ask: async () => {
			asked += 1;
			events.push("ask");
			return true;
		},
		endAll: async () => {
			events.push("endAll");
			live = 0;
		},
		quit: () => {
			events.push("quit");
			return true;
		},
		save: () => events.push(`save:${live}`),
		resume: () => events.push("resume"),
		...overrides,
	};
	const guard = createQuitGuard(dependencies);
	return { guard, events, asked: () => asked, setLive: (count: number) => { live = count; } };
}

const settle = () => Bun.sleep(0);

describe("asking before quitting", () => {
	test("with nothing running, quitting may go ahead and nobody is asked", () => {
		const { guard, events, setLive } = setup();
		setLive(0);
		expect(guard.mayQuit()).toBe(true);
		expect(events).toEqual([]);
	});

	test("with nothing running but unsaved edits in the window, quitting waits and the window is asked", async () => {
		let unsaved = 1;
		const { guard, asked, setLive } = setup({ unsavedCount: () => unsaved });
		setLive(0);
		expect(guard.mayQuit()).toBe(false);
		await settle();
		expect(asked()).toBe(1);
		unsaved = 0;
		expect(guard.mayQuit()).toBe(true);
	});

	test("while a session runs, quitting waits and the window is asked once", async () => {
		const { guard, asked } = setup();
		expect(guard.mayQuit()).toBe(false);
		expect(guard.mayQuit()).toBe(false);
		await settle();
		expect(asked()).toBe(1);
	});

	test("the person agreed: saved, then ended, then quit", async () => {
		const { guard, events } = setup();
		expect(await guard.confirm()).toBe(true);
		expect(events).toEqual(["save:2", "endAll", "quit"]);
		expect(guard.mayQuit()).toBe(true);
	});

	test("a window that cannot show the question: still saved, then quit", async () => {
		for (const ask of [async () => false, async () => { throw new Error("no window"); }]) {
			const { guard, events } = setup({ ask });
			expect(guard.mayQuit()).toBe(false);
			await settle();
			await settle();
			expect(events).toEqual(["save:2", "endAll", "quit"]);
		}
	});

	test("a save that throws does not keep the app open", async () => {
		const { guard, events } = setup({ save: () => { throw new Error("disk full"); } });
		expect(await guard.confirm()).toBe(true);
		expect(events).toEqual(["endAll", "quit"]);
	});

	test("when quitting did not start, saving is resumed and the next try asks again", async () => {
		const { guard, events, asked, setLive } = setup({ quit: () => false });
		expect(await guard.confirm()).toBe(false);
		expect(events).toEqual(["save:2", "endAll", "resume"]);
		setLive(1);
		expect(guard.mayQuit()).toBe(false);
		await settle();
		expect(asked()).toBe(1);
	});

	test("the save runs before any session ends", async () => {
		const { guard, events } = setup();
		await guard.confirm();
		expect(events[0]).toBe("save:2");
	});

	test("agreeing takes no longer than ending the sessions", async () => {
		const { guard } = setup();
		const started = performance.now();
		await guard.confirm();
		expect(performance.now() - started).toBeLessThan(50);
	});

	test("without a save, quitting works as before", async () => {
		const events: string[] = [];
		const guard = createQuitGuard({ liveCount: () => 1, ask: async () => true, endAll: async () => { events.push("endAll"); }, quit: () => (events.push("quit"), true) });
		expect(await guard.confirm()).toBe(true);
		expect(events).toEqual(["endAll", "quit"]);
	});

	test("an update quits its own way: saved, ended, then its quit, and the quit it asks for goes ahead", async () => {
		const { guard, events } = setup();
		const started = await guard.confirmWith(async () => {
			events.push("apply");
			// The updater asks before quitting, as any quit does.
			events.push(`mayQuit:${guard.mayQuit()}`);
			return true;
		});
		expect(started).toBe(true);
		expect(events).toEqual(["save:2", "endAll", "apply", "mayQuit:true"]);
	});

	test("an update whose quit did not start resumes saving, and the next quit asks again", async () => {
		const { guard, events, setLive } = setup();
		expect(await guard.confirmWith(async () => false)).toBe(false);
		expect(events).toContain("resume");
		setLive(1);
		expect(guard.mayQuit()).toBe(false);
	});
});

describe("kept sessions", () => {
	test("with only kept sessions running, quitting goes ahead at once and nobody is asked", () => {
		// The count the guard is given is the sessions that would end: kept ones run on.
		const { guard, events, asked, setLive } = setup({ keptCount: () => 3 });
		setLive(0);
		expect(guard.mayQuit()).toBe(true);
		expect(asked()).toBe(0);
		expect(events).toEqual([]);
	});

	test("with sessions that would end, the question says how many keep running", async () => {
		const questions: [number, number][] = [];
		const { guard } = setup({ keptCount: () => 2, ask: async (live, kept) => { questions.push([live, kept]); return true; } });
		expect(guard.mayQuit()).toBe(false);
		await settle();
		expect(questions).toEqual([[2, 2]]);
	});

	test("without a kept count, the question says none keep running", async () => {
		const questions: [number, number][] = [];
		const { guard } = setup({ ask: async (live, kept) => { questions.push([live, kept]); return true; } });
		guard.mayQuit();
		await settle();
		expect(questions).toEqual([[2, 0]]);
	});

	test("agreeing hands the options on, and agreeing plainly hands none", async () => {
		const received: unknown[][] = [];
		const { guard } = setup({ endAll: async (...args: unknown[]) => void received.push(args) });
		await guard.confirm({ stopKept: true });
		await guard.confirm();
		await guard.confirmWith(async () => true, { stopKept: true });
		expect(received).toEqual([[{ stopKept: true }], [], [{ stopKept: true }]]);
	});
});

describe("after another window took the kept sessions", () => {
	test("the app quits by itself only when that loses no session of its own and no unsaved edit", () => {
		expect(quitsAfterTakeover({ inApp: 0, unsaved: 0 })).toBe(true);
		expect(quitsAfterTakeover({ inApp: 1, unsaved: 0 })).toBe(false);
		expect(quitsAfterTakeover({ inApp: 0, unsaved: 2 })).toBe(false);
	});

	/** The takeover quit with a timer the test runs by hand, and what the app holds when it fires. */
	function takeover(counts = { inApp: 0, unsaved: 0 }) {
		const timers: { callback: () => void; milliseconds: number }[] = [];
		let confirmed = 0;
		const state = { ...counts };
		const taken = createTakeoverQuit({
			delay: 1500,
			counts: () => ({ ...state }),
			confirm: () => void confirmed++,
			schedule: (callback, milliseconds) => void timers.push({ callback, milliseconds }),
		});
		const fire = () => {
			for (const timer of timers.splice(0)) timer.callback();
		};
		return { taken, timers, fire, state, confirmed: () => confirmed };
	}

	test("with nothing of its own, the app quits once the delay is over, not before", () => {
		const { taken, timers, fire, confirmed } = takeover();
		taken();
		expect(timers.map(timer => timer.milliseconds)).toEqual([1500]);
		expect(confirmed()).toBe(0);
		fire();
		expect(confirmed()).toBe(1);
	});

	test("a session of its own, or unsaved files, keep it open", () => {
		for (const counts of [{ inApp: 1, unsaved: 0 }, { inApp: 0, unsaved: 1 }]) {
			const { taken, fire, confirmed } = takeover(counts);
			taken();
			fire();
			expect(confirmed()).toBe(0);
		}
	});

	test("what would be lost is read when the timer fires, not when the sessions were taken", () => {
		const opened = takeover();
		opened.taken();
		opened.state.inApp = 1;
		opened.fire();
		expect(opened.confirmed()).toBe(0);
		const saved = takeover({ inApp: 0, unsaved: 2 });
		saved.taken();
		saved.state.unsaved = 0;
		saved.fire();
		expect(saved.confirmed()).toBe(1);
	});

	test("by default it waits on a real timer", async () => {
		let confirmed = 0;
		createTakeoverQuit({ delay: 5, counts: () => ({ inApp: 0, unsaved: 0 }), confirm: () => void confirmed++ })();
		expect(confirmed).toBe(0);
		await Bun.sleep(30);
		expect(confirmed).toBe(1);
	});
});
