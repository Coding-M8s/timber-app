import { describe, expect, test } from "bun:test";
import { MAX_WAITING_REMOVALS, createRemovals } from "../src/bun/removals";
import { BEING_REMOVED_ALREADY } from "../src/shared/removals";
import { sampleMergedRepository } from "../src/mainview/engine/mock";
import { followRemovals, NO_REMOVALS, removalRows } from "../src/phone/removals";
import type { PhoneRemovals, RemovalRow, StartRemovals } from "../src/shared/removals";
import type { DoneApplyRequest, DoneApplyResult } from "../src/shared/timber-done";

/*
 * The one record of what is being removed and the queue of the phones' Clean up merged (issue 1346, src/bun/removals.ts),
 * over a Done each test lets go by hand, and what a phone holds of it (src/phone/removals.ts). The same queue over the
 * real Done on a real repository is in phone-removal.test.ts.
 */

const repository = sampleMergedRepository;
const [first, second, third] = repository.worktrees.slice(1, 4).map(worktree => worktree.path) as [string, string, string];
const removed: DoneApplyResult = { outcome: "removed", review: null };
const failed = (diagnostic: string): DoneApplyResult => ({ outcome: "failed", ran: true, failure: { command: null, diagnostic, output: null } });
const ask = (...paths: string[]): StartRemovals => ({ repository: repository.path, worktrees: paths.map(path => ({ path, preview: `p:${path}` })) });
const flush = () => new Promise(resolve => setImmediate(resolve));

function registry() {
	const applied: DoneApplyRequest[] = [];
	const finish: ((result: DoneApplyResult | Error) => void)[] = [];
	const settled: string[] = [];
	const state = { stopped: null as string | null, revoked: new Set<string>(), window: 0, phones: 0 };
	/** Why the last removal that started would be refused right before Timber runs. */
	let whyNot: () => string | null = () => null;
	const removals = createRemovals({
		apply: (request, asked) => new Promise((done, broke) => {
			applied.push(request);
			whyNot = asked;
			finish.push(result => result instanceof Error ? broke(result) : done(result));
		}),
		mayDeleteReview: preview => preview === `p:${first}`,
		paired: device => !state.revoked.has(device),
		whyStopped: () => state.stopped,
		describe: async () => repository,
		settled: path => void settled.push(path),
		tellWindow: () => void (state.window += 1),
		tellPhones: () => void (state.phones += 1),
	});
	/** Let the oldest removal that runs end. */
	const end = async (result: DoneApplyResult | Error = removed) => {
		finish.shift()!(result);
		await flush();
	};
	return { removals, applied, settled, state, end, whyNot: () => whyNot(), paths: () => applied.map(request => request.path) };
}

describe("whether a worktree is held, as a send of a review's decisions asks", () => {
	test("a waiting and a running one of the queue, each until it ends", async () => {
		const queue = registry();
		const holds = (path: string) => queue.removals.holds(repository.path, path);
		expect(holds(first)).toBe(false);
		queue.removals.start("phone", ask(first, second));
		expect([holds(first), holds(second), holds(third), queue.removals.holds("/work/other", first)]).toEqual([true, true, false, false]);
		await queue.end(failed("It changed since the preview."));
		expect([holds(first), holds(second)]).toEqual([false, true]);
		await queue.end();
		expect(holds(second)).toBe(false);
	});

	test.each(["window", "phone"] as const)("one Done of the %s, while it runs", async by => {
		const { removals } = registry();
		let finish: () => void = () => {};
		const done = removals.run({ repository: repository.path, path: first }, by, () => new Promise(resolve => {
			finish = () => resolve(removed);
		}));
		expect(removals.holds(repository.path, first)).toBe(true);
		finish();
		await done;
		expect(removals.holds(repository.path, first)).toBe(false);
	});

	test("what the window has running or waiting, as it last said", () => {
		const { removals } = registry();
		removals.windowRemoving([{ repository: repository.path, path: first, status: "waiting" }]);
		expect(removals.holds(repository.path, first)).toBe(true);
		removals.windowRemoving([]);
		expect(removals.holds(repository.path, first)).toBe(false);
	});
});

describe("the queue of a phone's removals", () => {
	test("one at a time, in the order asked, each with its own preview, and a failure does not stop the others", async () => {
		const queue = registry();
		expect(queue.removals.start("phone", ask(first, second, third))).toEqual({ outcome: "started" });
		expect(queue.removals.read("phone").active.map(row => row.status)).toEqual(["removing", "waiting", "waiting"]);
		expect(queue.applied).toEqual([{ repository: repository.path, path: first, preview: `p:${first}` }]);
		await queue.end();
		await queue.end(failed("It changed since the preview."));
		await queue.end(new Error("no answer"));
		expect(queue.paths()).toEqual([first, second, third]);
		expect(queue.settled).toHaveLength(3);
		const { active, ended } = queue.removals.read("phone");
		expect(active).toEqual([]);
		expect(ended).toMatchObject([{ repository: repository.path, name: repository.name, removed: 1 }]);
		expect(ended[0]!.failures.map(failure => failure.problem)).toEqual(["It changed since the preview.", "The removal did not answer, so what it did is unknown: no answer"]);
		expect(ended[0]!.failures.map(failure => failure.label)).toEqual(repository.worktrees.slice(2, 4).map(worktree => worktree.branch!));
	});

	test("a worktree that is gone though its review was not deleted counts as removed, and a kept review is told only when its preview named one", async () => {
		const queue = registry();
		queue.removals.start("phone", ask(first, second, third));
		const review = { kind: "failed", ref: "refs/timber/reviews/x", diagnostic: "The remote refused." } as const;
		const kept = { kind: "kept", reason: "different-commit", diagnostic: null } as const;
		await queue.end({ outcome: "removed", review: kept });
		await queue.end({ outcome: "removed", review: kept });
		await queue.end({ ...failed("Review cleanup failed."), review });
		const [end] = queue.removals.read("phone").ended;
		expect([end!.removed, end!.failures]).toEqual([3, []]);
		const [one, , three] = repository.worktrees.slice(1, 4).map(worktree => worktree.branch!);
		expect(end!.reviews).toEqual([{ label: one!, outcome: kept }, { label: three!, outcome: review }]);
	});

	test("each phone reads its own ends, and dismisses them by id; what waits or runs is told to every phone", async () => {
		const queue = registry();
		queue.removals.start("phone", ask(first));
		expect(queue.removals.read("other").active).toEqual([{ repository: repository.path, path: first, status: "removing" }]);
		await queue.end();
		expect(queue.removals.read("other").ended).toEqual([]);
		const [end] = queue.removals.read("phone").ended;
		queue.removals.dismiss("phone", end!.id);
		expect(queue.removals.read("phone").ended).toEqual([]);
	});

	test("a run that ends while nothing is connected is there to read later", async () => {
		const queue = registry();
		queue.removals.start("phone", ask(first, second));
		await queue.end();
		await queue.end();
		expect(queue.removals.read("phone").ended).toMatchObject([{ removed: 2, failures: [] }]);
	});

	test("the permission turned off stops what has not started, also when it is on again before their turn", async () => {
		const queue = registry();
		queue.removals.start("phone", ask(first, second, third));
		queue.state.stopped = "Off on the desktop.";
		// Asked right before Timber starts for the one that runs.
		expect(queue.whyNot()).toBe("Off on the desktop.");
		queue.removals.recheck();
		queue.state.stopped = null;
		await queue.end();
		expect(queue.paths()).toEqual([first]);
		expect(queue.removals.read("phone").ended).toMatchObject([{ removed: 1, failures: [{ problem: "Off on the desktop." }, { problem: "Off on the desktop." }] }]);
	});

	test("a removed phone's removals that have not started do not run, and its ends are forgotten", async () => {
		const queue = registry();
		queue.removals.start("phone", ask(first));
		queue.removals.start("other", ask(second));
		queue.removals.start("phone", ask(third));
		queue.state.revoked.add("phone");
		expect(queue.whyNot()).toContain("no longer paired");
		queue.removals.recheck();
		await queue.end(failed("Refused."));
		await queue.end();
		expect(queue.paths()).toEqual([first, second]);
		expect(queue.removals.read("phone").ended).toEqual([]);
	});

	test("nothing is queued while removals are off, or past what may wait at once", () => {
		const queue = registry();
		queue.state.stopped = "Off on the desktop.";
		expect(queue.removals.start("phone", ask(first))).toEqual({ outcome: "refused", message: "Off on the desktop." });
		queue.state.stopped = null;
		const many = (from: number, count: number) => ask(...Array.from({ length: count }, (_, at) => `/trees/${from + at}`));
		expect(queue.removals.start("phone", many(0, MAX_WAITING_REMOVALS))).toEqual({ outcome: "started" });
		expect(queue.removals.start("phone", many(1000, 1))).toMatchObject({ outcome: "refused" });
		expect(queue.applied).toHaveLength(1);
	});
});

describe("one removal of a worktree at a time", () => {
	const run = (queue: ReturnType<typeof registry>, by: "window" | "phone", path: string) => {
		const work = { ran: false, done: (_: DoneApplyResult) => {} };
		const result = queue.removals.run({ repository: repository.path, path }, by, () => new Promise(done => {
			work.ran = true;
			work.done = done;
		}));
		return { work, result };
	};

	test("what waits or runs in the queue is refused to the window and to a phone's Done, with nothing run", async () => {
		const queue = registry();
		queue.removals.start("phone", ask(first, second));
		for (const [by, path] of [["window", first], ["window", second], ["phone", second]] as const) {
			const { work, result } = run(queue, by, path);
			expect(await result).toEqual({ outcome: "failed", ran: false, failure: { command: null, diagnostic: BEING_REMOVED_ALREADY, output: null } });
			expect(work.ran).toBe(false);
		}
	});

	test("what the window or a phone's Done holds is not queued, and is said to have been refused", async () => {
		const queue = registry();
		const window = run(queue, "window", first);
		const phone = run(queue, "phone", second);
		expect(queue.removals.phoneRows()).toEqual([{ repository: repository.path, path: second, status: "removing" }]);
		queue.removals.start("phone", ask(first, second, third));
		expect(queue.paths()).toEqual([third]);
		await queue.end();
		expect(queue.removals.read("phone").ended).toMatchObject([{ removed: 1, failures: [{ problem: BEING_REMOVED_ALREADY }, { problem: BEING_REMOVED_ALREADY }] }]);
		window.work.done(removed);
		phone.work.done(removed);
		await Promise.all([window.result, phone.result]);
		expect(queue.removals.read("phone").active).toEqual([]);
	});

	test("what the window says it has in hand refuses phones, and never the window's own Done", async () => {
		const queue = registry();
		const row: RemovalRow = { repository: repository.path, path: first, status: "waiting" };
		queue.removals.windowRemoving([row]);
		expect(queue.removals.read("phone").active).toEqual([row]);
		expect(queue.removals.phoneRows()).toEqual([]);
		const phone = run(queue, "phone", first);
		expect(await phone.result).toMatchObject({ outcome: "failed", ran: false });
		const window = run(queue, "window", first);
		expect(window.work.ran).toBe(true);
		window.work.done(removed);
		await window.result;
	});
});

describe("what a phone holds of the removals", () => {
	const row: RemovalRow = { repository: repository.path, path: first, status: "removing" };
	const told = (...active: RemovalRow[]): PhoneRemovals => ({ active, ended: [] });
	const find = (current: typeof repository) => (path: string) => path === current.path ? current : undefined;

	test("a row that left stays until its repository is read again, and names that repository to read", () => {
		const { held } = followRemovals(NO_REMOVALS, told(row), find(repository));
		const gone = followRemovals(held, told(), find(repository));
		expect(gone.read).toEqual([repository.path]);
		expect(removalRows(gone.held, find(repository))).toEqual([row]);
		expect(removalRows(gone.held, find({ ...repository }))).toEqual([]);
	});

	test("a row that comes back is drawn once, as told now", () => {
		const gone = followRemovals(followRemovals(NO_REMOVALS, told(row), find(repository)).held, told(), find(repository));
		const again = followRemovals(gone.held, told({ ...row, status: "waiting" }), find(repository));
		expect(removalRows(again.held, find(repository))).toEqual([{ ...row, status: "waiting" }]);
	});
});

describe("a queue that is not stopped by what goes wrong around it", () => {
	test("callbacks that throw neither stop the queue nor keep a claim", async () => {
		const applied: string[] = [];
		const broken = () => {
			throw new Error("The socket is gone.");
		};
		const removals = createRemovals({
			apply: async ({ path }) => {
				applied.push(path);
				return removed;
			},
			mayDeleteReview: () => false,
			paired: () => true,
			whyStopped: () => null,
			describe: async () => {
				throw new Error("Settings cannot be read.");
			},
			settled: broken,
			tellWindow: broken,
			tellPhones: broken,
		});
		expect(removals.start("phone", ask(first, second))).toEqual({ outcome: "started" });
		await flush();
		removals.start("phone", ask(third));
		await flush();
		expect(applied).toEqual([first, second, third]);
		for (let turn = 0; turn < 2; turn++) expect(await removals.run({ repository: repository.path, path: first }, "phone", async () => removed)).toEqual(removed);
		expect(removals.read("phone").ended.map(end => [end.name, end.removed])).toEqual([[repository.path, 2], [repository.path, 1]]);
	});

	test("why a worktree was not removed says what Timber printed, its end when that is long", async () => {
		const queue = registry();
		queue.removals.start("phone", ask(first, second));
		const printed = (text: string): DoneApplyResult => ({ outcome: "failed", ran: true, failure: { command: null, diagnostic: "It failed.", output: { text, truncated: false } } });
		await queue.end(printed("error: a hook said no"));
		await queue.end(printed(`${"x".repeat(5_000)}the last line`));
		const [short, long] = queue.removals.read("phone").ended[0]!.failures.map(failure => failure.problem);
		expect(short).toBe("It failed.\nerror: a hook said no");
		expect(long!.length).toBeLessThan(1_100);
		expect(long).toEndWith("the last line");
	});
});
