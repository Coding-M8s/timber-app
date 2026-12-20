import { describe, expect, test } from "bun:test";
import { type CoveredWatch, type CoveredWatchContext, type WatchCoverage, coveredWatch } from "../src/bun/covered-watch";
import type { WatchDirectory } from "../src/bun/repository-watcher";

const settle = async () => {
	for (let i = 0; i < 16; i++) await Promise.resolve();
};

function fakeClock() {
	let time = 0;
	const tasks: { at: number; task: () => void; off: boolean }[] = [];
	const schedule = (task: () => void, after: number) => {
		const entry = { at: time + after, task, off: false };
		tasks.push(entry);
		return () => {
			entry.off = true;
		};
	};
	const advance = async (milliseconds: number) => {
		const end = time + milliseconds;
		for (;;) {
			const next = tasks
				.filter(entry => !entry.off && entry.at <= end)
				.sort((a, b) => a.at - b.at)[0];
			if (!next) break;
			time = Math.max(time, next.at);
			next.off = true;
			next.task();
			await settle();
		}
		time = Math.max(time, end);
		await settle();
	};
	return {
		now: () => time,
		schedule,
		advance,
		setTime: (next: number) => {
			time = next;
		},
		waiting: () => tasks.filter(entry => !entry.off).length,
	};
}

function fakeWatches() {
	const opened: {
		folder: string;
		closed: boolean;
		event: (name: string | null) => void;
		error: (error: unknown) => void;
	}[] = [];
	const watchDirectory: WatchDirectory = (folder, _recursive, onEvent, onError) => {
		const handle = { folder, closed: false, event: onEvent, error: onError };
		opened.push(handle);
		return {
			close: () => {
				handle.closed = true;
			},
		};
	};
	return { watchDirectory, opened };
}

function harness(options: {
	hears?: (path: string) => Promise<boolean>;
	complete?: () => boolean;
	watching?: () => boolean;
	verify?: boolean;
	lookAgainMilliseconds?: number;
	stampLimitMilliseconds?: number;
	backoff?: number;
	uncoveredMilliseconds?: number;
	coveredMilliseconds?: number;
	quietMilliseconds?: number;
	mostMilliseconds?: number;
	failStart?: () => Error | null;
	flush?: () => Promise<{ changed: boolean; watching: boolean; complete: boolean }>;
} = {}) {
	const clock = fakeClock();
	const watches = fakeWatches();
	const changes: number[] = [];
	const coverages: WatchCoverage[] = [];
	const warnings: string[] = [];
	let stamp: string | null = "v1";
	let stampReads = 0;
	let starts = 0;
	let readImpl: () => Promise<string | null> = async () => {
		stampReads++;
		return stamp;
	};
	let ctx: CoveredWatchContext | null = null;
	const buildStartResult = (active: boolean) => ({
		watching: active,
		hearsPaths: active ? ["/watched"] : [],
		complete: options.complete ? options.complete() : active,
		...(options.verify === undefined ? {} : { verify: options.verify }),
		...(options.flush === undefined ? {} : { flush: options.flush }),
	});
	const watch: CoveredWatch = coveredWatch({
		target: {
			async start(context) {
				starts++;
				ctx = context;
				const err = options.failStart?.() ?? null;
				if (err) throw err;
				const active = options.watching ? options.watching() : true;
				if (active) context.watch("/watched", () => context.bump());
				return buildStartResult(active);
			},
		},
		readStamp: () => readImpl(),
		onChanged: () => changes.push(clock.now()),
		onCoverage: coverage => coverages.push(coverage),
		watchDirectory: watches.watchDirectory,
		hearsEveryChange: options.hears ?? (async () => true),
		schedule: clock.schedule,
		now: clock.now,
		warn: message => warnings.push(message),
		waits: {
			quietMilliseconds: options.quietMilliseconds ?? 100,
			mostMilliseconds: options.mostMilliseconds ?? 500,
			uncoveredMilliseconds: options.uncoveredMilliseconds ?? 2000,
			coveredMilliseconds: options.coveredMilliseconds ?? 30_000,
			...(options.lookAgainMilliseconds === undefined ? {} : { lookAgainMilliseconds: options.lookAgainMilliseconds }),
			...(options.stampLimitMilliseconds === undefined ? {} : { stampLimitMilliseconds: options.stampLimitMilliseconds }),
			...(options.backoff === undefined ? {} : { backoff: options.backoff }),
		},
	});
	return {
		watch,
		clock,
		watches,
		changes,
		coverages,
		warnings,
		context: () => ctx!,
		starts: () => starts,
		stampReads: () => stampReads,
		setStamp: (next: string | null) => {
			stamp = next;
		},
		setReadStamp: (impl: () => Promise<string | null>) => {
			readImpl = impl;
		},
	};
}

describe("coveredWatch", () => {
	test("covered: checks immediately after starting, then every coveredMilliseconds, and catches missed edits", async () => {
		const h = harness({ uncoveredMilliseconds: 4000, coveredMilliseconds: 30_000 });
		await h.watch.ready;
		expect(h.watch.coverage()).toBe("covered");
		expect(h.coverages).toEqual(["covered"]);

		// Immediate catch-up check on becoming covered catches an edit made before the watch ran,
		// without needlessly restarting the brand-new watch.
		h.setStamp("v2");
		await h.clock.advance(0);
		expect(h.changes).toEqual([0]);
		expect(h.starts()).toBe(1);

		// Next check waits the full 30 s.
		h.setStamp("v3");
		await h.clock.advance(29_999);
		expect(h.changes).toEqual([0]);
		await h.clock.advance(1);
		expect(h.changes).toEqual([0, 30_000]);
		expect(h.starts()).toBe(2);
		h.watch.close();
	});

	test("watch breaking via onError drops to unwatched, warns, closes handle, and falls back to the timed check", async () => {
		const h = harness({ uncoveredMilliseconds: 2000, coveredMilliseconds: 30_000 });
		await h.watch.ready;
		await h.clock.advance(0);
		expect(h.watch.coverage()).toBe("covered");

		const first = h.watches.opened[0]!;
		first.error(new Error("inotify died"));
		expect(first.closed).toBe(true);
		expect(h.watch.coverage()).toBe("unwatched");
		expect(h.coverages).toEqual(["covered", "unwatched"]);
		expect(h.warnings).toHaveLength(1);
		// Dropping from covered runs one immediate check before settling into the 2 s interval.
		await h.clock.advance(0);

		// Timed check now runs at 2 s (not 30 s), detects the change, and restarts the watch.
		h.setStamp("v2");
		await h.clock.advance(1999);
		expect(h.changes).toEqual([]);
		await h.clock.advance(1);
		await settle();
		expect(h.changes).toEqual([2000]);
		expect(h.starts()).toBe(2);
		expect(h.watch.coverage()).toBe("covered");
		h.watch.close();
	});

	test("context.broken closes handles, drops to unwatched, notifies onChanged, and falls back to timed check", async () => {
		const h = harness({ uncoveredMilliseconds: 2000, coveredMilliseconds: 30_000 });
		await h.watch.ready;
		await h.clock.advance(0);

		h.context().broken(true);
		expect(h.watches.opened[0]!.closed).toBe(true);
		expect(h.watch.coverage()).toBe("unwatched");
		expect(h.changes).toEqual([0]);

		h.setStamp("v2");
		await h.clock.advance(2000);
		await settle();
		expect(h.changes).toEqual([0, 2000]);
		expect(h.starts()).toBe(2);
		h.watch.close();
	});

	test("quiet and most debounce coalesce bursts of watch events and refresh the baseline", async () => {
		const h = harness({ quietMilliseconds: 100, mostMilliseconds: 500, coveredMilliseconds: 30_000 });
		await h.watch.ready;
		await h.clock.advance(0);

		const handle = h.watches.opened[0]!;
		h.setStamp("v2");
		handle.event("a");
		await h.clock.advance(60);
		handle.event("a");
		await h.clock.advance(60);
		// Still quiet-waiting.
		expect(h.changes).toEqual([]);
		await h.clock.advance(40);
		expect(h.changes).toEqual([160]);

		// The watch event refreshed the baseline, so the 30 s check does not report v2 again.
		await h.clock.advance(30_000);
		expect(h.changes).toEqual([160]);

		// Continuous events flush at mostMilliseconds (30_160 + 500 = 30_660).
		h.setStamp("v3");
		for (let i = 0; i < 10; i++) {
			handle.event("a");
			await h.clock.advance(60);
		}
		expect(h.changes).toEqual([160, 30_660]);
		h.watch.close();
	});

	test("hearsEveryChange false yields watched (not covered), polls at uncoveredMilliseconds, and does not restart on change", async () => {
		const h = harness({ hears: async () => false, uncoveredMilliseconds: 2000, coveredMilliseconds: 30_000 });
		await h.watch.ready;
		expect(h.watch.coverage()).toBe("watched");
		expect(h.coverages).toEqual(["watched"]);

		h.setStamp("v2");
		await h.clock.advance(2000);
		await settle();
		expect(h.changes).toEqual([2000]);
		// issue 1016: a file only watched does not restart on a timed change.
		expect(h.starts()).toBe(1);
		h.watch.close();
	});

	test("hearsEveryChange throwing yields watched", async () => {
		const h = harness({
			hears: async () => {
				throw new Error("statfs failed");
			},
			uncoveredMilliseconds: 2000,
			coveredMilliseconds: 30_000,
		});
		await h.watch.ready;
		expect(h.watch.coverage()).toBe("watched");
		h.watch.close();
	});

	test("covered watch whose timed check finds an unheard change restarts (ancestor folder replaced)", async () => {
		const h = harness({ uncoveredMilliseconds: 2000, coveredMilliseconds: 30_000 });
		await h.watch.ready;
		await h.clock.advance(0);
		expect(h.starts()).toBe(1);

		h.setStamp("v2");
		await h.clock.advance(30_000);
		await settle();
		expect(h.changes).toEqual([30_000]);
		expect(h.starts()).toBe(2);
		h.watch.close();
	});

	test("covered watch whose change is missed after an earlier event still restarts at the next timed check", async () => {
		const h = harness({ uncoveredMilliseconds: 2000, coveredMilliseconds: 30_000 });
		await h.watch.ready;
		await h.clock.advance(0);

		h.watches.opened[0]!.event("a");
		await h.clock.advance(100);
		expect(h.changes).toEqual([100]);

		// Even though an earlier event flushed, a later stamp mismatch at 30 s is unheard and restarts the watch.
		h.setStamp("v2");
		await h.clock.advance(30_000);
		await settle();
		expect(h.changes).toEqual([100, 30_000]);
		expect(h.starts()).toBe(2);
		h.watch.close();
	});

	test("onError on one handle of a multi-watch target degrades to watched without restarting on missed change", async () => {
		const clock = fakeClock();
		const watches = fakeWatches();
		const coverages: WatchCoverage[] = [];
		const changes: number[] = [];
		let stamp = "v1";
		let starts = 0;
		const watch = coveredWatch({
			target: {
				async start(context) {
					starts++;
					context.watch("/a", () => context.bump());
					context.watch("/b", () => context.bump());
					return { watching: true, hearsPaths: ["/a", "/b"], complete: true };
				},
			},
			readStamp: async () => stamp,
			onChanged: () => changes.push(clock.now()),
			onCoverage: c => coverages.push(c),
			watchDirectory: watches.watchDirectory,
			hearsEveryChange: async () => true,
			schedule: clock.schedule,
			now: clock.now,
			warn: () => {},
			waits: { uncoveredMilliseconds: 4000, coveredMilliseconds: 30_000 },
		});
		await watch.ready;
		await clock.advance(0);
		expect(watch.coverage()).toBe("covered");

		watches.opened[1]!.error(new Error("git watch lost"));
		expect(watch.coverage()).toBe("watched");
		await clock.advance(0);
		stamp = "v2";
		await clock.advance(4000);
		expect(changes).toEqual([4000]);
		expect(starts).toBe(1);
		watch.close();
	});

	test("restart while a check is in flight still schedules checks for the new generation", async () => {
		const h = harness({ uncoveredMilliseconds: 2000, coveredMilliseconds: 30_000, watching: () => false });
		await h.watch.ready;
		let release!: (value: string | null) => void;
		h.setReadStamp(() => new Promise<string | null>(resolve => { release = resolve; }));
		await h.clock.advance(2000);

		const restarted = h.watch.restart();
		release("old");
		await restarted;
		h.setReadStamp(async () => "v2");
		await h.clock.advance(2000);
		expect(h.changes).toEqual([4000]);
		h.watch.close();
	});

	test("onChanged calling close synchronously does not start a phantom generation", async () => {
		const clock = fakeClock();
		const watches = fakeWatches();
		let starts = 0;
		let stamp = "v1";
		const watch = coveredWatch({
			target: {
				async start(context) {
					starts++;
					context.watch("/watched", () => context.bump());
					return { watching: true, hearsPaths: ["/watched"], complete: true };
				},
			},
			readStamp: async () => stamp,
			onChanged: () => watch.close(),
			watchDirectory: watches.watchDirectory,
			hearsEveryChange: async () => true,
			schedule: clock.schedule,
			now: clock.now,
			warn: () => {},
			waits: { uncoveredMilliseconds: 2000, coveredMilliseconds: 30_000 },
		});
		await watch.ready;
		await clock.advance(0);
		stamp = "v2";
		await clock.advance(30_000);
		expect(starts).toBe(1);
		expect(clock.waiting()).toBe(0);
	});

	test("incomplete target stays watched; flush dropping complete moves covered to watched", async () => {
		let complete = true;
		const h = harness({
			uncoveredMilliseconds: 2000,
			coveredMilliseconds: 30_000,
			complete: () => complete,
			flush: async () => {
				complete = false;
				return { changed: true, watching: true, complete: false };
			},
		});
		await h.watch.ready;
		await h.clock.advance(0);
		expect(h.watch.coverage()).toBe("covered");

		h.watches.opened[0]!.event("a");
		await h.clock.advance(100);
		expect(h.watch.coverage()).toBe("watched");
		expect(h.coverages).toEqual(["covered", "watched"]);

		h.setStamp("v2");
		await h.clock.advance(2000);
		expect(h.changes).toEqual([100, 2100]);
		h.watch.close();
	});

	test("lookAgainMilliseconds catches a dropped event, stops when quiet, and is cancelled by close", async () => {
		const h = harness({ lookAgainMilliseconds: 250, quietMilliseconds: 100, coveredMilliseconds: 30_000 });
		await h.watch.ready;
		await h.clock.advance(0);

		h.setStamp("v2");
		h.watches.opened[0]!.event("a");
		await h.clock.advance(100);
		expect(h.changes).toEqual([100]);

		// Second write's event was dropped.
		h.setStamp("v3");
		await h.clock.advance(250);
		expect(h.changes).toEqual([100, 350]);

		// Nothing more changed: next lookAgain tells nothing.
		await h.clock.advance(250);
		expect(h.changes).toEqual([100, 350]);

		// Close cancels a pending lookAgain.
		h.setStamp("v4");
		h.watches.opened[0]!.event("a");
		await h.clock.advance(100);
		expect(h.changes).toEqual([100, 350, 700]);
		h.setStamp("v5");
		h.watch.close();
		await h.clock.advance(500);
		expect(h.changes).toEqual([100, 350, 700]);
		expect(h.clock.waiting()).toBe(0);
	});

	test("stamp timeout counts as null and keeps previous baseline", async () => {
		const h = harness({ uncoveredMilliseconds: 2000, stampLimitMilliseconds: 1000, watching: () => false });
		await h.watch.ready;
		h.setReadStamp(() => new Promise<string | null>(() => {}));
		await h.clock.advance(2000);
		await h.clock.advance(1000);
		expect(h.changes).toEqual([]);

		h.setReadStamp(async () => "v2");
		await h.clock.advance(10_000);
		expect(h.changes).toEqual([13_000]);
		h.watch.close();
	});

	test("slow stamp check backs off by duration * backoff", async () => {
		const h = harness({ uncoveredMilliseconds: 2000, backoff: 10, watching: () => false });
		await h.watch.ready;
		let reads = 0;
		h.setReadStamp(async () => {
			reads++;
			h.clock.setTime(h.clock.now() + 500);
			return "v1";
		});
		await h.clock.advance(2000);
		expect(reads).toBe(1);
		// 500 ms * 10 = 5000 ms backoff before the next check.
		await h.clock.advance(4999);
		expect(reads).toBe(1);
		await h.clock.advance(1);
		expect(reads).toBe(2);
		h.watch.close();
	});

	test("verify flushes before turning covered, and stays watched while the flush bumps again", async () => {
		let flushes = 0;
		const h = harness({
			verify: true,
			quietMilliseconds: 100,
			flush: async () => {
				flushes++;
				if (flushes === 1) h.context().bump();
				return { changed: flushes === 1, watching: true, complete: true };
			},
		});
		await h.watch.ready;
		expect(flushes).toBe(1);
		expect(h.watch.coverage()).toBe("watched");
		expect(h.changes).toEqual([0]);

		await h.clock.advance(100);
		expect(flushes).toBe(2);
		expect(h.watch.coverage()).toBe("covered");
		h.watch.close();
	});

	test("start throwing logs warning, stays unwatched, and recovers on missed stamp change", async () => {
		let fail = true;
		const h = harness({
			uncoveredMilliseconds: 2000,
			failStart: () => (fail ? new Error("boom") : null),
		});
		await h.watch.ready;
		expect(h.watch.coverage()).toBe("unwatched");
		expect(h.warnings).toHaveLength(1);

		fail = false;
		h.setStamp("v2");
		await h.clock.advance(2000);
		await settle();
		expect(h.changes).toEqual([2000]);
		expect(h.watch.coverage()).toBe("covered");
		h.watch.close();
	});

	test("close stops watches, timers, and reports unwatched once", async () => {
		const h = harness();
		await h.watch.ready;
		h.watches.opened[0]!.event("a");
		h.watch.close();
		h.watch.close();
		expect(h.watches.opened[0]!.closed).toBe(true);
		expect(h.coverages).toEqual(["covered", "unwatched"]);
		await h.clock.advance(60_000);
		expect(h.changes).toEqual([]);
		expect(h.clock.waiting()).toBe(0);
	});
});
