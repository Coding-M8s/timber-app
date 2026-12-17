import { describe, expect, test } from "bun:test";
import { COVERED_POLL_MILLISECONDS, createRefreshPolicy } from "../src/bun/refresh-policy";
import type { Attention, AttendedWorktree } from "../src/shared/attention";
import { manualClock } from "./support/clock";

const settle = () => Bun.sleep(0);
const A = "/work/a";
const B = "/work/b";
const A_MAIN: AttendedWorktree = { repository: A, worktree: A, id: "a-main" };
const A_FEAT: AttendedWorktree = { repository: A, worktree: "/work/a-worktrees/feat", id: "a-feat" };
const B_MAIN: AttendedWorktree = { repository: B, worktree: B, id: "b-main" };

const shown = (selected: AttendedWorktree | null, focused = true): Attention => ({ visible: true, focused, selected, session: null });
const hidden = (selected: AttendedWorktree | null): Attention => ({ visible: false, focused: false, selected, session: null });

function setup() {
	const clock = manualClock();
	const announced: string[] = [];
	const stamps = new Map<string, string | null>();
	const reads: string[] = [];
	let returns = 0;
	const policy = createRefreshPolicy({
		announce: path => announced.push(path),
		readStamp: async worktree => {
			reads.push(worktree.worktree);
			return stamps.has(worktree.worktree) ? stamps.get(worktree.worktree)! : "clean";
		},
		onReturn: () => returns++,
		schedule: clock.schedule,
		now: clock.now,
	});
	/** Move the clock, and let every check that came due answer. */
	async function advance(milliseconds: number): Promise<void> {
		clock.advance(milliseconds);
		await settle();
		await settle();
	}
	return { clock, announced, stamps, reads, policy, advance, returns: () => returns };
}

describe("createRefreshPolicy", () => {
	test("passes changes on while the window shows, even before it has said anything", () => {
		const { policy, announced } = setup();
		policy.changed(A);
		expect(announced).toEqual([A]);
	});

	test("collects changes while the window is hidden, and passes each on once when it shows again", async () => {
		const { policy, announced, advance } = setup();
		policy.attend(hidden(null));
		policy.changed(A);
		policy.changed(B);
		policy.changed(A);
		await advance(60_000);
		expect(announced).toEqual([]);
		policy.attend(shown(null));
		await settle();
		expect(announced.sort()).toEqual([A, B]);
	});

	test("checks nothing while the window is hidden", async () => {
		const { policy, reads, advance } = setup();
		policy.attend(hidden(A_MAIN));
		await advance(60_000);
		expect(reads).toEqual([]);
	});

	test("checks the selected worktree every few seconds and announces its repository when the stamp changes", async () => {
		const { policy, announced, stamps, reads, advance } = setup();
		policy.attend(shown(A_FEAT));
		// The first stamp is only the baseline.
		await advance(0);
		expect(reads).toEqual([A_FEAT.worktree]);
		await advance(4000);
		expect(reads.length).toBe(2);
		expect(announced).toEqual([]);

		stamps.set(A_FEAT.worktree, "edited");
		await advance(4000);
		expect(announced).toEqual([A]);
		// The same stamp again is not news.
		await advance(4000);
		expect(announced).toEqual([A]);
	});

	test("reads the stamp before announcing the selected repository, so the next check does not announce it again", async () => {
		const { policy, announced, stamps, advance } = setup();
		policy.attend(shown(A_MAIN));
		await advance(0);
		// A commit: the watcher reports it, and the status changes with it.
		stamps.set(A, "committed");
		policy.changed(A);
		await settle();
		expect(announced).toEqual([A]);
		await advance(4000);
		await advance(4000);
		expect(announced).toEqual([A]);
	});

	test("announces another repository at once, without reading a stamp", async () => {
		const { policy, announced, reads, advance } = setup();
		policy.attend(shown(A_MAIN));
		await advance(0);
		reads.length = 0;
		policy.changed(B);
		expect(announced).toEqual([B]);
		expect(reads).toEqual([]);
	});

	test("starts over with a new baseline when the selection moves", async () => {
		const { policy, announced, stamps, reads, advance } = setup();
		stamps.set(A, "a");
		stamps.set(B, "b");
		policy.attend(shown(A_MAIN));
		await advance(0);
		policy.attend(shown(B_MAIN));
		await advance(0);
		expect(reads).toEqual([A, B]);
		await advance(4000);
		// A different stamp from another worktree is not a change.
		expect(announced).toEqual([]);
	});

	test("does not announce a stamp that cannot be read, and still sees a change across it", async () => {
		const { policy, announced, stamps, advance } = setup();
		policy.attend(shown(A_MAIN));
		await advance(0);
		stamps.set(A, null);
		await advance(4000);
		expect(announced).toEqual([]);
		// Back to what it was: nothing changed.
		stamps.delete(A);
		await advance(4000);
		expect(announced).toEqual([]);
		stamps.set(A, null);
		await advance(4000);
		stamps.set(A, "edited meanwhile");
		await advance(4000);
		expect(announced).toEqual([A]);
	});

	test("gives up on a stamp that never answers, and goes on checking and announcing", async () => {
		const clock = manualClock();
		const announced: string[] = [];
		let calls = 0;
		const policy = createRefreshPolicy({
			announce: path => announced.push(path),
			// The first read hangs for good, as on a stuck network folder. Later ones answer.
			readStamp: () => ++calls === 1 ? new Promise<string>(() => {}) : Promise.resolve("same"),
			schedule: clock.schedule,
			now: clock.now,
		});
		const advance = async (milliseconds: number) => {
			clock.advance(milliseconds);
			await settle();
			await settle();
		};
		policy.attend(shown(A_MAIN));
		await advance(0);
		policy.changed(A);
		await advance(9_999);
		expect(announced).toEqual([]);
		await advance(1);
		expect(announced).toEqual([A]);
		// A check that took the whole limit waits ten times as long before the next one.
		expect(calls).toBe(2);
		await advance(100_000);
		expect(calls).toBe(3);
		policy.stop();
	});

	test("refreshes the selected repository when the focus comes back, at most once in two seconds", async () => {
		const { policy, announced, advance, returns } = setup();
		policy.attend(shown(A_MAIN, false));
		await advance(0);
		announced.length = 0;
		policy.attend(shown(A_MAIN, true));
		await settle();
		expect(announced).toEqual([A]);
		expect(returns()).toBe(1);

		// Switching windows quickly.
		policy.attend(shown(A_MAIN, false));
		policy.attend(shown(A_MAIN, true));
		await settle();
		expect(announced).toEqual([A]);

		await advance(2000);
		policy.attend(shown(A_MAIN, false));
		policy.attend(shown(A_MAIN, true));
		await settle();
		expect(announced).toEqual([A, A]);
	});

	test("showing the window again refreshes the selected repository and what changed meanwhile, once each", async () => {
		const { policy, announced, advance } = setup();
		policy.attend(shown(A_MAIN));
		await advance(0);
		policy.attend(hidden(A_MAIN));
		policy.changed(A);
		policy.changed(B);
		policy.attend(shown(A_MAIN));
		await settle();
		await settle();
		expect(announced.sort()).toEqual([A, B]);
	});

	test("a slow check waits longer before the next one", async () => {
		const clock = manualClock();
		const reads: number[] = [];
		const policy = createRefreshPolicy({
			announce: () => {},
			readStamp: async () => {
				reads.push(clock.now());
				// The status takes a second.
				clock.advance(1000);
				return "same";
			},
			schedule: clock.schedule,
			now: clock.now,
		});
		policy.attend(shown(A_MAIN));
		clock.advance(0);
		await settle();
		await settle();
		clock.advance(9_999);
		await settle();
		expect(reads.length).toBe(1);
		clock.advance(1);
		await settle();
		expect(reads.length).toBe(2);
		policy.stop();
	});

	test("stop ends the checks and drops what was collected", async () => {
		const { policy, announced, reads, clock, advance } = setup();
		policy.attend(shown(A_MAIN));
		await advance(0);
		policy.attend(hidden(A_MAIN));
		policy.changed(B);
		policy.stop();
		policy.attend(shown(A_MAIN));
		policy.changed(A);
		reads.length = 0;
		await advance(60_000);
		expect(announced).toEqual([]);
		expect(reads).toEqual([]);
		expect(clock.waiting()).toBe(0);
	});

	describe("worktrees where an agent's turn runs (issue 559)", () => {
		const busy = (selected: AttendedWorktree | null, worktrees: AttendedWorktree[], visible = true): Attention => ({ visible, focused: visible, selected, session: null, busy: worktrees });

		test("are checked too, and a changed stamp announces the repository; the first stamp is only the baseline", async () => {
			const { policy, announced, stamps, reads, advance } = setup();
			policy.attend(busy(A_MAIN, [B_MAIN]));
			await advance(0);
			expect(reads.sort()).toEqual([A_MAIN.worktree, B_MAIN.worktree].sort());
			expect(announced).toEqual([]);
			stamps.set(B_MAIN.worktree, "edited");
			await advance(4000);
			expect(announced).toEqual([B]);
			// The same stamp again is no change.
			await advance(4000);
			expect(announced).toEqual([B]);
		});

		test("take turns, one check at a time, and the selected one is not checked twice", async () => {
			const { policy, reads, advance } = setup();
			policy.attend(busy(A_FEAT, [A_FEAT, A_MAIN, B_MAIN]));
			await advance(0);
			await advance(4000);
			await advance(4000);
			const busyReads = reads.filter(read => read !== A_FEAT.worktree);
			expect(busyReads).toEqual([A_MAIN.worktree, B_MAIN.worktree, A_MAIN.worktree]);
		});

		test("a stamp that cannot be read keeps the last one, so a change across it is still seen", async () => {
			const { policy, announced, stamps, advance } = setup();
			policy.attend(busy(null, [B_MAIN]));
			await advance(0);
			stamps.set(B_MAIN.worktree, null);
			await advance(4000);
			expect(announced).toEqual([]);
			stamps.set(B_MAIN.worktree, "edited");
			await advance(4000);
			expect(announced).toEqual([B]);
		});

		test("stop being checked once the turn ends, and nothing is checked while the window is hidden", async () => {
			const { policy, reads, advance } = setup();
			policy.attend(busy(null, [B_MAIN]));
			await advance(0);
			expect(reads).toEqual([B_MAIN.worktree]);
			policy.attend(busy(null, []));
			await advance(20_000);
			expect(reads).toEqual([B_MAIN.worktree]);
			policy.attend(busy(null, [B_MAIN], false));
			await advance(20_000);
			expect(reads).toEqual([B_MAIN.worktree]);
		});

		test("a change of attention during a slow check does not start the next one sooner than its pacing", async () => {
			const clock = manualClock();
			const reads: string[] = [];
			let answer: (stamp: string) => void = () => {};
			const policy = createRefreshPolicy({
				announce: () => {},
				readStamp: worktree => {
					reads.push(worktree.worktree);
					return new Promise<string>(resolve => {
						answer = resolve;
					});
				},
				schedule: clock.schedule,
				now: clock.now,
			});
			policy.attend(busy(null, [B_MAIN]));
			clock.advance(0);
			await settle();
			expect(reads).toHaveLength(1);
			// Git takes 2 seconds, so the next check waits ten times that; the focus going meanwhile does not hurry it.
			clock.advance(2000);
			policy.attend({ ...busy(null, [B_MAIN]), focused: false });
			answer("clean");
			await settle();
			await settle();
			clock.advance(4000);
			await settle();
			expect(reads).toHaveLength(1);
			clock.advance(16_000);
			await settle();
			expect(reads).toHaveLength(2);
			policy.stop();
		});

		test("a worktree that is busy again starts from a new baseline", async () => {
			const { policy, announced, stamps, advance } = setup();
			policy.attend(busy(null, [B_MAIN]));
			await advance(0);
			policy.attend(busy(null, []));
			stamps.set(B_MAIN.worktree, "edited between turns");
			policy.attend(busy(null, [B_MAIN]));
			await advance(0);
			expect(announced).toEqual([]);
		});
	});
});

describe("the pace of the selected worktree while a watch covers it", () => {
	test("is half a minute, and an edit the watch lost is announced by that check", async () => {
		const { policy, announced, stamps, reads, advance } = setup();
		expect(COVERED_POLL_MILLISECONDS).toBe(30_000);
		policy.attend(shown(A_FEAT));
		await advance(0);
		policy.cover(A_FEAT, true);
		await advance(0);
		expect(reads).toHaveLength(2);
		stamps.set(A_FEAT.worktree, "edited without an event");
		await advance(29_999);
		expect(reads).toHaveLength(2);
		expect(announced).toEqual([]);
		await advance(1);
		expect(reads).toHaveLength(3);
		expect(announced).toEqual([A]);
	});

	test("is still four seconds while nothing covers it, or only another worktree is covered", async () => {
		const { policy, reads, advance } = setup();
		policy.cover(B_MAIN, true);
		policy.attend(shown(A_FEAT));
		await advance(0);
		await advance(4000);
		expect(reads).toHaveLength(2);
		policy.cover(B_MAIN, false);
		policy.cover({ repository: A, worktree: "/work/a-worktrees/other" }, true);
		await advance(4000);
		expect(reads).toHaveLength(3);
	});

	test("starting to cover checks at once, and announces an edit made before the watches ran", async () => {
		const { policy, announced, stamps, reads, advance } = setup();
		policy.attend(shown(A_FEAT));
		await advance(0);
		stamps.set(A_FEAT.worktree, "edited before the watches ran");
		policy.cover(A_FEAT, true);
		await advance(0);
		expect(reads).toHaveLength(2);
		expect(announced).toEqual([A]);
	});

	test("ending to cover checks at once, and goes back to four seconds", async () => {
		const { policy, announced, stamps, reads, advance } = setup();
		policy.attend(shown(A_FEAT));
		await advance(0);
		policy.cover(A_FEAT, true);
		await advance(0);
		stamps.set(A_FEAT.worktree, "edited while the watch was breaking");
		policy.cover(A_FEAT, false);
		await advance(0);
		expect(reads).toHaveLength(3);
		expect(announced).toEqual([A]);
		await advance(3999);
		expect(reads).toHaveLength(3);
		await advance(1);
		expect(reads).toHaveLength(4);
	});

	test("a change of another worktree's coverage changes nothing", async () => {
		const { policy, reads, advance } = setup();
		policy.attend(shown(A_FEAT));
		await advance(0);
		policy.cover(B_MAIN, true);
		policy.cover(B_MAIN, false);
		policy.cover(A_MAIN, true);
		await advance(0);
		expect(reads).toHaveLength(1);
		await advance(4000);
		expect(reads).toHaveLength(2);
	});

	test("nothing is checked while the window is hidden, and the pace is the covered one once it shows", async () => {
		const { policy, reads, advance } = setup();
		policy.attend(hidden(A_FEAT));
		policy.cover(A_FEAT, true);
		await advance(60_000);
		expect(reads).toEqual([]);
		policy.attend(shown(A_FEAT));
		await advance(0);
		expect(reads).toHaveLength(1);
		await advance(29_999);
		expect(reads).toHaveLength(1);
		await advance(1);
		expect(reads).toHaveLength(2);
	});

	test("a selection that moves to a worktree already covered uses the slow pace from its first check", async () => {
		const { policy, reads, advance } = setup();
		policy.attend(shown(A_FEAT));
		await advance(0);
		policy.cover(B_MAIN, true);
		policy.attend(shown(B_MAIN));
		await advance(0);
		expect(reads).toEqual([A_FEAT.worktree, B_MAIN.worktree]);
		await advance(29_999);
		expect(reads).toHaveLength(2);
		await advance(1);
		expect(reads).toHaveLength(3);
	});

	test("a change while a check is under way waits for it, then checks once more, without a second timer", async () => {
		const clock = manualClock();
		const announced: string[] = [];
		let answer: ((stamp: string) => void) | null = null;
		let reads = 0;
		const policy = createRefreshPolicy({
			announce: path => announced.push(path),
			readStamp: () => {
				reads++;
				return reads === 1 ? Promise.resolve("clean") : new Promise<string>(resolve => void (answer = resolve));
			},
			schedule: clock.schedule,
			now: clock.now,
		});
		policy.attend(shown(A_MAIN));
		clock.advance(0);
		await settle();
		await settle();
		clock.advance(4000);
		await settle();
		expect(reads).toBe(2);
		// The second check is waiting for Git.
		policy.cover(A_MAIN, true);
		await settle();
		expect(reads).toBe(2);
		clock.advance(0);
		await settle();
		expect(reads).toBe(2);
		answer!("edited");
		await settle();
		await settle();
		expect(announced).toEqual([A]);
		// One more check follows at once, since the answer may predate the watches; then every half minute.
		clock.advance(0);
		await settle();
		expect(reads).toBe(3);
		answer!("edited");
		await settle();
		await settle();
		clock.advance(29_999);
		await settle();
		expect(reads).toBe(3);
		policy.stop();
		expect(clock.waiting()).toBe(0);
	});

	test("a change while a check is under way is not lost when the window's attention changes too", async () => {
		const clock = manualClock();
		let answer: (stamp: string) => void = () => {};
		let reads = 0;
		const policy = createRefreshPolicy({
			announce: () => {}, schedule: clock.schedule, now: clock.now,
			readStamp: () => {
				reads++;
				return new Promise<string>(resolve => void (answer = resolve));
			},
		});
		policy.attend(shown(A_MAIN));
		clock.advance(0);
		await settle();
		expect(reads).toBe(1);
		policy.cover(A_MAIN, true);
		policy.attend({ ...shown(A_MAIN), busy: [B_MAIN] });
		answer("clean");
		await settle();
		await settle();
		// The busy worktree is read in its turn; the selected one is checked once more at once, not in half a minute.
		answer("clean");
		await settle();
		clock.advance(0);
		await settle();
		answer("clean");
		await settle();
		clock.advance(0);
		await settle();
		expect(reads).toBe(3);
		policy.stop();
	});

	test("a change soon after a slow check waits ten times as long as that check took", async () => {
		const clock = manualClock();
		let answer: (stamp: string) => void = () => {};
		let reads = 0;
		const policy = createRefreshPolicy({
			announce: () => {}, schedule: clock.schedule, now: clock.now,
			readStamp: () => {
				reads++;
				return new Promise<string>(resolve => void (answer = resolve));
			},
		});
		policy.attend(shown(A_MAIN));
		clock.advance(0);
		await settle();
		clock.advance(200);
		answer("clean");
		await settle();
		await settle();
		policy.cover(A_MAIN, true);
		clock.advance(1999);
		await settle();
		expect(reads).toBe(1);
		clock.advance(1);
		await settle();
		expect(reads).toBe(2);
		policy.stop();
	});
});
