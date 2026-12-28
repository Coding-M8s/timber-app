import { describe, expect, test } from "bun:test";
import { RECHECK_MILLISECONDS, createRunnerCycle } from "../src/shared/runner-cycle";
import { settle } from "./support/dispatch-scene";

/* The cycle the runners of Orchestration share (issue 1407, ../src/shared/runner-cycle.ts). */

const REPOSITORY = "/code/app";

interface View {
	repository: string;
	workers: string[];
}

/** A cycle over one listed repository, what is in it, and a clock a test moves. */
function scene() {
	const state = { listed: true, workers: [] as string[], time: 1_000, reading: Promise.resolve() };
	const told: View[] = [];
	const discarded: string[][] = [];
	const timers = new Set<{ at: number; run: () => void }>();
	const cycle = createRunnerCycle({
		parts: {
			includes: async () => state.listed,
			repositories: async () => [REPOSITORY, "/code/other"],
			tell: (view: View) => void told.push(view),
			clock: {
				now: () => state.time,
				later(milliseconds, run) {
					const timer = { at: state.time + milliseconds, run };
					timers.add(timer);
					return () => void timers.delete(timer);
				},
			},
		},
		async view(repository) {
			await state.reading;
			return { repository, workers: [...state.workers] };
		},
		empty: (repository): View => ({ repository, workers: [] }),
		keep: () => [] as string[],
		discard: kept => void discarded.push(kept),
	});
	return {
		cycle, state, told, discarded,
		waits: () => [...timers].map(timer => timer.at - state.time),
		pass(milliseconds: number) {
			state.time += milliseconds;
			for (const timer of [...timers]) if (timer.at <= state.time && timers.delete(timer)) timer.run();
		},
		/** Hold the next view until the returned release is called. */
		hold() {
			const read = Promise.withResolvers<void>();
			state.reading = read.promise;
			return read.resolve;
		},
	};
}

describe("telling", () => {
	test("tells a change once, and not the empty view first", async () => {
		const one = scene();
		expect(await one.cycle.tell(REPOSITORY)).toEqual({ repository: REPOSITORY, workers: [] });
		expect([one.told, one.cycle.told(REPOSITORY)]).toEqual([[], false]);
		one.state.workers = ["a"];
		await one.cycle.tell(REPOSITORY);
		await one.cycle.tell(REPOSITORY);
		expect(one.told).toEqual([{ repository: REPOSITORY, workers: ["a"] }]);
		expect(one.cycle.told(REPOSITORY)).toBe(true);
		one.state.workers = [];
		await one.cycle.tell(REPOSITORY);
		expect(one.told.at(-1)).toEqual({ repository: REPOSITORY, workers: [] });
		expect(one.told).toHaveLength(2);
	});

	test("says nothing of a repository that is not listed", async () => {
		const one = scene();
		one.state.listed = false;
		one.state.workers = ["a"];
		expect(await one.cycle.tell(REPOSITORY)).toBeNull();
		expect(one.told).toEqual([]);
	});
});

describe("waking", () => {
	const at = (times: number[]) => {
		const one = scene();
		one.cycle.wake(REPOSITORY, times.map(time => time + one.state.time), () => {});
		return one.waits();
	};

	test("at the earliest time still to come, no later than in 5 minutes", () => {
		expect(at([90_000, 30_000, -5])).toEqual([30_000]);
		expect(at([60 * 60_000])).toEqual([RECHECK_MILLISECONDS]);
		expect(at([-1])).toEqual([RECHECK_MILLISECONDS]);
		expect(at([Number.NaN])).toEqual([RECHECK_MILLISECONDS]);
		expect(at([])).toEqual([]);
	});

	test("runs once, and a new wake replaces the one that waited", () => {
		const one = scene();
		const ran: string[] = [];
		one.cycle.wake(REPOSITORY, [2_000], () => void ran.push("first"));
		one.cycle.wake(REPOSITORY, [3_000], () => void ran.push("second"));
		one.pass(10_000);
		one.pass(10 * 60_000);
		expect(ran).toEqual(["second"]);
		one.cycle.wake(REPOSITORY, [one.state.time + 1], () => {});
		one.cycle.wake(REPOSITORY, [], () => {});
		expect(one.waits()).toEqual([]);
	});
});

describe("a removed repository", () => {
	test("its timer, what is held of it, and what was told are dropped", async () => {
		const one = scene();
		one.state.workers = ["a"];
		one.cycle.kept(REPOSITORY).push("held");
		await one.cycle.tell(REPOSITORY);
		one.cycle.wake(REPOSITORY, [Number.NaN], () => {});
		one.cycle.forget(REPOSITORY);
		expect([one.waits(), one.discarded, one.cycle.told(REPOSITORY)]).toEqual([[], [["held"]], false]);
		expect(one.cycle.kept(REPOSITORY)).toEqual([]);
		// Added again, it is told from the start.
		await settle();
		await one.cycle.tell(REPOSITORY);
		expect(one.told).toHaveLength(2);
	});

	test("work that runs in its turn leaves nothing behind", async () => {
		const one = scene();
		const work = Promise.withResolvers<void>();
		const running = one.cycle.turn(REPOSITORY, async () => {
			await work.promise;
			one.cycle.kept(REPOSITORY).push("late");
			one.cycle.wake(REPOSITORY, [Number.NaN], () => {});
		});
		one.cycle.forget(REPOSITORY);
		work.resolve();
		await running;
		await settle();
		expect([one.waits(), one.cycle.kept(REPOSITORY)]).toEqual([[], []]);
	});

	test.each(["removed", "removed and added again"])("a view read while it was %s is not told", async how => {
		const one = scene();
		one.state.workers = ["a"];
		const release = one.hold();
		const telling = one.cycle.tell(REPOSITORY);
		await settle();
		one.state.listed = how !== "removed";
		one.cycle.forget(REPOSITORY);
		release();
		expect(await telling).toBeNull();
		expect(one.told).toEqual([]);
	});
});

test("looks at every repository", async () => {
	const one = scene();
	const looked: string[] = [];
	one.cycle.lookAll(async repository => void looked.push(repository));
	await settle();
	expect(looked).toEqual([REPOSITORY, "/code/other"]);
});
