import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { LOST_DECISION, NOT_SAVED_AFTER_SYNC } from "../src/mainview/review-artifact-format";
import { createReviewTabs } from "../src/mainview/store/review-tabs";
import { type AppState, initialState } from "../src/mainview/store/state";
import type { ReportDecision, ReviewLookup, ReviewRecord } from "../src/shared/review-artifact";
import { readReviewRecord } from "../src/shared/review-artifact";

/**
 * The Review tab's reads, decisions, and syncs (issue 662), over an engine
 * whose answers the test hands out one at a time.
 */

const WORKTREE = "/home/me/code/machine a";
const REPOSITORY = "/home/me/code/repo";
const ID = "w1";
const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "timber-app-review", name), "utf8");
const found = (): ReviewRecord => {
	const answer = readReviewRecord(fixture("app-review-read.json"), "", 0, WORKTREE, "read");
	if (!answer.ok) throw new Error(answer.message);
	return answer.record;
};
const saved = (shared = true): ReviewLookup => ({ ok: true, record: { ...found(), outcome: "saved", me: { login: "bob", name: null }, shared, warnings: shared ? [] : ["The decision is saved locally; run timber review sync to share it."] } });

/** An engine whose every call waits until the test answers it, in order. */
function heldEngine() {
	const calls: { action: string; decision: ReportDecision | undefined; answer: (lookup: ReviewLookup) => void }[] = [];
	const held = (action: string) => (request: { decision?: ReportDecision }) => new Promise<ReviewLookup>(resolve => calls.push({ action, decision: request.decision, answer: resolve }));
	return {
		calls,
		engine: {
			readReview: held("read"), decideReview: held("decide"), syncReview: held("sync"),
			readReviewRound: async () => ({ ok: false as const, message: "none" }), readReviewShot: async () => ({ ok: false as const, message: "none" }),
		},
	};
}

function setUp(clock: () => number = () => 1_000) {
	let state: AppState = initialState;
	const toasts: string[] = [];
	const logins: [string, string][] = [];
	const shown: string[] = [];
	const { engine, calls } = heldEngine();
	const tabs = createReviewTabs({
		engine: engine as never, state: () => state, update: patch => { state = { ...state, ...patch }; },
		rememberLogin: (repository, login) => logins.push([repository, login]), showToast: text => toasts.push(text), now: clock,
		showTab: worktreeId => shown.push(worktreeId),
	});
	return { tabs, calls, toasts, logins, shown, state: () => state };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

async function looked(background = false, clock?: () => number) {
	const set = setUp(clock);
	const look = set.tabs.look(REPOSITORY, ID, WORKTREE, "feature/login", background);
	await settle();
	set.calls.shift()!.answer({ ok: true, record: found() });
	await look;
	return set;
}

describe("the Review tab's store", () => {
	test("a first look reads with no network, then syncs once when background fetching is on; a second look only reads", async () => {
		const { tabs, calls, state } = setUp();
		const first = tabs.look(REPOSITORY, ID, WORKTREE, "feature/login", true);
		await settle();
		expect(calls.map(call => call.action)).toEqual(["read"]);
		calls.shift()!.answer({ ok: true, record: found() });
		await settle();
		expect(calls.map(call => call.action)).toEqual(["sync"]);
		calls.shift()!.answer({ ok: true, record: { ...found(), outcome: "synced" } });
		await first;
		expect(state().reviewTabs[ID]!.syncedAt).toBe(1_000);
		const second = tabs.look(REPOSITORY, ID, WORKTREE, "feature/login", true);
		await settle();
		calls.shift()!.answer({ ok: true, record: found() });
		await second;
		expect(calls).toEqual([]);
	});

	test("decisions run one at a time, in order; one made again while waiting replaces the waiting one", async () => {
		const { tabs, calls, state, logins } = await looked();
		expect(tabs.decide(ID, { kind: "finding", slug: "push-moves-ref", pick: "fix", note: null })).toBeNull();
		tabs.decide(ID, { kind: "finding", slug: "long-name", pick: "leave", note: null });
		tabs.decide(ID, { kind: "finding", slug: "long-name", pick: "other", note: "Rename it." });
		await settle();
		// Only the first runs; both show at once as saving.
		expect(calls.map(call => call.decision?.slug)).toEqual(["push-moves-ref"]);
		expect(Object.values(state().reviewTabs[ID]!.pending).map(pending => [pending.decision.slug, pending.state])).toEqual([["push-moves-ref", "saving"], ["long-name", "saving"]]);
		calls.shift()!.answer(saved());
		await settle();
		expect(calls.map(call => call.decision)).toEqual([{ kind: "finding", slug: "long-name", pick: "other", note: "Rename it." }]);
		calls.shift()!.answer(saved());
		await settle();
		expect(state().reviewTabs[ID]!.pending).toEqual({});
		// Timber named the person: remembered for the repository.
		expect(logins).toEqual([[REPOSITORY, "bob"], [REPOSITORY, "bob"]]);
	});

	test("a decision Timber refuses stays marked failed with Retry; one saved but not pushed marks the sync bar", async () => {
		const { tabs, calls, state, toasts } = await looked();
		tabs.decide(ID, { kind: "finding", slug: "push-moves-ref", pick: "fix", note: null });
		await settle();
		calls.shift()!.answer({ ok: false, reason: "refused", message: "That round is gone." });
		await settle();
		expect(state().reviewTabs[ID]!.pending["push-moves-ref"]).toMatchObject({ state: "failed", message: "That round is gone." });
		expect(toasts).toEqual(["The decision was not saved: That round is gone."]);
		tabs.retry(ID, "push-moves-ref");
		await settle();
		expect(calls.map(call => call.action)).toEqual(["decide"]);
		calls.shift()!.answer(saved(false));
		await settle();
		expect(state().reviewTabs[ID]!.syncFailure).toBe("The decision is saved locally; run timber review sync to share it.");
	});

	test("a decision the round does not offer, or on an older round, is refused before Timber runs", async () => {
		const { tabs, calls, state } = await looked();
		expect(tabs.decide(ID, { kind: "finding", slug: "nope", pick: "fix", note: null })).not.toBeNull();
		expect(tabs.decide(ID, { kind: "finding", slug: "long-name", pick: "retry", note: null })).not.toBeNull();
		expect(tabs.decide(ID, { kind: "finding", slug: "long-name", pick: "other", note: "  " })).toBe("Say what to do instead.");
		tabs.showRound(ID, 1);
		expect(state().reviewTabs[ID]!.round).toBeNull();
		await settle();
		expect(calls).toEqual([]);
	});

	test("a Timber without __app-review stops every Review tab until another is found", async () => {
		const { tabs, calls, state } = setUp();
		const look = tabs.look(REPOSITORY, ID, WORKTREE, "feature/login", false);
		await settle();
		calls.shift()!.answer({ ok: false, reason: null, message: "Needs a newer Timber.", unsupported: true });
		await look;
		expect(state().reviewUnsupported).toBe(true);
		await tabs.look(REPOSITORY, ID, WORKTREE, "feature/login", false);
		expect(calls).toEqual([]);
		tabs.forgetSupport();
		expect(state().reviewUnsupported).toBe(false);
	});

	test("another branch is another review: the waiting decisions go, and a detached HEAD has no tab", async () => {
		const { tabs, calls, state } = await looked();
		tabs.decide(ID, { kind: "finding", slug: "push-moves-ref", pick: "fix", note: null });
		tabs.decide(ID, { kind: "finding", slug: "long-name", pick: "leave", note: null });
		await settle();
		const other = tabs.look(REPOSITORY, ID, WORKTREE, "feature/other", false);
		await settle();
		expect(state().reviewTabs[ID]!.pending).toEqual({});
		calls.shift()!.answer(saved());
		calls.shift()!.answer({ ok: true, record: found() });
		await other;
		await settle();
		// The decision on the old branch that was still waiting never ran.
		expect(calls).toEqual([]);
		await tabs.look(REPOSITORY, ID, WORKTREE, null, false);
		expect(state().reviewTabs[ID]).toBeUndefined();
	});

	test("an older read that answers after a newer one is dropped", async () => {
		const { tabs, calls, state } = await looked();
		const sync = tabs.sync(ID);
		await settle();
		const later = tabs.look(REPOSITORY, ID, WORKTREE, "feature/login", false);
		await settle();
		const [syncCall, readCall] = calls.splice(0);
		readCall!.answer({ ok: true, record: { ...found(), round: 1, decisions: [] } });
		await later;
		syncCall!.answer({ ok: true, record: found() });
		await sync;
		expect(state().reviewTabs[ID]!.record!.decisions).toEqual([]);
		expect(state().reviewTabs[ID]!.syncing).toBe(false);
	});
});

/** A record of a review with two rounds, the second the latest. */
const twoRounds = (): ReviewRecord => ({ ...found(), commit: "1".repeat(40), round: 2, rounds: [1, 2] });

describe("bringing the tab up to a round the sidebar marks (issue 731)", () => {
	test("reads first, syncs once more when the read did not bring it and background fetching is on, and asks once per round", async () => {
		const { tabs, calls, state } = await looked();
		const round = found().round!;
		const catching = tabs.catchUp(ID, round + 1, true);
		await settle();
		expect(calls.map(call => call.action)).toEqual(["read"]);
		calls.shift()!.answer({ ok: true, record: found() });
		await settle();
		expect(calls.map(call => call.action)).toEqual(["sync"]);
		calls.shift()!.answer({ ok: true, record: { ...found(), outcome: "synced", round: round + 1, rounds: [...found().rounds, round + 1] } });
		await catching;
		expect(state().reviewTabs[ID]!.record!.round).toBe(round + 1);
		// Up to date, or asked already: nothing more runs.
		await tabs.catchUp(ID, round + 1, true);
		await tabs.catchUp(ID, round, true);
		expect(calls).toEqual([]);
	});

	test("a round the local read brings, as one published here, needs no sync, and with background fetching off none runs", async () => {
		const round = found().round!;
		for (const [background, local] of [[true, true], [false, false]] as const) {
			const { tabs, calls } = await looked();
			const catching = tabs.catchUp(ID, round + 1, background);
			await settle();
			calls.shift()!.answer({ ok: true, record: local ? { ...found(), round: round + 1, rounds: [...found().rounds, round + 1] } : found() });
			await catching;
			expect(calls).toEqual([]);
		}
	});

	test("a worktree with no tab is left alone", async () => {
		const { tabs, calls } = setUp();
		await tabs.catchUp(ID, 4, true);
		expect(calls).toEqual([]);
	});
});

describe("opening a review from a review link (issue 676)", () => {
	test("reads, then syncs out loud, showing the tab and the round asked for as soon as the local read has them", async () => {
		const { tabs, calls, shown, state } = setUp();
		const open = tabs.open(REPOSITORY, ID, WORKTREE, "feature/login", 1);
		await settle();
		expect(calls.map(call => call.action)).toEqual(["read"]);
		calls.shift()!.answer({ ok: true, record: twoRounds() });
		await settle();
		expect(shown).toEqual([ID]);
		expect(state().reviewTabs[ID]!.round?.round).toBe(1);
		expect(calls.map(call => call.action)).toEqual(["sync"]);
		calls.shift()!.answer({ ok: true, record: { ...twoRounds(), outcome: "synced" } });
		expect(await open).toEqual([1, 2]);
		// The sync's answer keeps the round shown.
		expect(state().reviewTabs[ID]!.round?.round).toBe(1);
	});

	test("once shown, a later answer does not pull the person back to the link's round or tab", async () => {
		const { tabs, calls, shown, state } = setUp();
		const open = tabs.open(REPOSITORY, ID, WORKTREE, "feature/login", 1);
		await settle();
		calls.shift()!.answer({ ok: true, record: twoRounds() });
		await settle();
		expect(state().reviewTabs[ID]!.round?.round).toBe(1);
		// The person goes back to the latest round while the sync runs.
		await tabs.showRound(ID, 2);
		expect(state().reviewTabs[ID]!.round).toBeNull();
		calls.shift()!.answer({ ok: true, record: { ...twoRounds(), outcome: "synced" } });
		await open;
		expect(state().reviewTabs[ID]!.round).toBeNull();
		expect(shown).toEqual([ID]);
	});

	test("a sync already running is waited for, not started again, and a round it brings shows", async () => {
		const { tabs, calls, shown, state } = setUp();
		const look = tabs.look(REPOSITORY, ID, WORKTREE, "feature/login", true);
		await settle();
		calls.shift()!.answer({ ok: true, record: { ...found(), round: null, rounds: [], review: null } });
		await settle();
		expect(calls.map(call => call.action)).toEqual(["sync"]);
		const open = tabs.open(REPOSITORY, ID, WORKTREE, "feature/login", 2);
		await settle();
		expect(calls.map(call => call.action)).toEqual(["sync"]);
		expect(shown).toEqual([]);
		// The round arrives only with the sync, which was running before the link was opened; a read follows it.
		calls.shift()!.answer({ ok: true, record: { ...twoRounds(), outcome: "synced" } });
		await settle();
		expect(calls.map(call => call.action)).toEqual(["read"]);
		calls.shift()!.answer({ ok: true, record: twoRounds() });
		expect(await open).toEqual([1, 2]);
		await look;
		expect(calls).toEqual([]);
		// Shown by the sync's answer, and again by the read after it.
		expect(new Set(shown)).toEqual(new Set([ID]));
		expect(state().reviewTabs[ID]!.round).toBeNull();
	});

	test("offline, the local copy still shows, and the failed sync says why", async () => {
		const { tabs, calls, shown, toasts } = setUp();
		const open = tabs.open(REPOSITORY, ID, WORKTREE, "feature/login", 1);
		await settle();
		calls.shift()!.answer({ ok: true, record: found() });
		await settle();
		calls.shift()!.answer({ ok: false, reason: "offline", message: "The remote could not be reached." });
		await settle();
		// The read again after a failed sync.
		calls.shift()?.answer({ ok: true, record: found() });
		expect(await open).toEqual([1]);
		expect(shown).toContain(ID);
		expect(toasts).toEqual(["The review was not synced: The remote could not be reached."]);
	});

	test("with no review on the branch, nothing shows and the answer says so", async () => {
		const { tabs, calls, shown } = setUp();
		const open = tabs.open(REPOSITORY, ID, WORKTREE, "feature/login", 1);
		await settle();
		calls.shift()!.answer({ ok: true, record: { ...found(), round: null, rounds: [], review: null } });
		await settle();
		calls.shift()!.answer({ ok: true, record: { ...found(), outcome: "synced", round: null, rounds: [], review: null } });
		expect(await open).toBeNull();
		expect(shown).toEqual([]);
	});
});

describe("opening the Review tab fetches the review (issue 896)", () => {
	test("syncs quietly with background fetching off: a failure shows on the sync bar, not as a toast, and the local copy stays", async () => {
		const { tabs, calls, state, toasts } = await looked(false);
		tabs.opened(ID);
		expect(calls.map(call => call.action)).toEqual(["sync"]);
		expect(state().reviewTabs[ID]!.syncing).toBe(true);
		calls.shift()!.answer({ ok: false, reason: "offline", message: "The remote could not be reached." });
		await settle();
		// The read again after a failed sync keeps the local copy.
		calls.shift()?.answer({ ok: true, record: found() });
		await settle();
		expect(state().reviewTabs[ID]!.syncFailure).toBe("The remote could not be reached.");
		expect(state().reviewTabs[ID]!.record).not.toBeNull();
		expect(toasts).toEqual([]);
	});

	test("a sync already running is used, and one that succeeded less than 30 seconds ago is not run again", async () => {
		let clock = 1_000;
		const { tabs, calls } = await looked(false, () => clock);
		tabs.opened(ID);
		tabs.opened(ID);
		expect(calls.map(call => call.action)).toEqual(["sync"]);
		calls.shift()!.answer({ ok: true, record: { ...found(), outcome: "synced" } });
		await settle();
		clock += 29_999;
		tabs.opened(ID);
		expect(calls).toEqual([]);
		clock += 1;
		tabs.opened(ID);
		expect(calls.map(call => call.action)).toEqual(["sync"]);
	});

	test("after a failed sync, opening again fetches at once", async () => {
		const { tabs, calls } = await looked(false);
		tabs.opened(ID);
		calls.shift()!.answer({ ok: false, reason: "offline", message: "The remote could not be reached." });
		await settle();
		calls.shift()?.answer({ ok: true, record: found() });
		await settle();
		tabs.opened(ID);
		expect(calls.map(call => call.action)).toEqual(["sync"]);
	});

	test("the Fetch button is not held back by the 30 seconds", async () => {
		const { tabs, calls } = await looked(false);
		tabs.opened(ID);
		calls.shift()!.answer({ ok: true, record: { ...found(), outcome: "synced" } });
		await settle();
		void tabs.sync(ID);
		expect(calls.map(call => call.action)).toEqual(["sync"]);
	});

	test("a worktree with no tab is left alone", () => {
		const { tabs, calls } = setUp();
		tabs.opened(ID);
		expect(calls).toEqual([]);
	});

	test("another branch, or detached HEAD and back, clears the 30 seconds", async () => {
		let clock = 1_000;
		const { tabs, calls } = await looked(false, () => clock);
		tabs.opened(ID);
		calls.shift()!.answer({ ok: true, record: { ...found(), outcome: "synced" } });
		await settle();
		clock += 5_000;
		const other = tabs.look(REPOSITORY, ID, WORKTREE, "feature/other", false);
		await settle();
		calls.shift()!.answer({ ok: true, record: found() });
		await other;
		tabs.opened(ID);
		expect(calls.map(call => call.action)).toEqual(["sync"]);
		calls.shift()!.answer({ ok: true, record: { ...found(), outcome: "synced" } });
		await settle();
		clock += 5_000;
		await tabs.look(REPOSITORY, ID, WORKTREE, null, false);
		const back = tabs.look(REPOSITORY, ID, WORKTREE, "feature/other", false);
		await settle();
		calls.shift()!.answer({ ok: true, record: found() });
		await back;
		tabs.opened(ID);
		expect(calls.map(call => call.action)).toEqual(["sync"]);
	});

	test("a look that follows opening waits for the opening sync instead of dropping its answer", async () => {
		const { tabs, calls, state } = await looked(false);
		tabs.opened(ID);
		const after = tabs.look(REPOSITORY, ID, WORKTREE, "feature/login", false);
		await settle();
		expect(calls.map(call => call.action)).toEqual(["sync"]);
		calls.shift()!.answer({ ok: true, record: { ...twoRounds(), outcome: "synced" } });
		await after;
		expect(state().reviewTabs[ID]!.record!.round).toBe(2);
		expect(state().reviewTabs[ID]!.syncing).toBe(false);
	});

	test("a sync whose answer was dropped does not start the 30 seconds", async () => {
		let clock = 1_000;
		const { tabs, calls } = await looked(false, () => clock);
		const sync = tabs.sync(ID);
		await settle();
		const later = tabs.look(REPOSITORY, ID, WORKTREE, "feature/login", false);
		await settle();
		const [syncCall, readCall] = calls.splice(0);
		readCall!.answer({ ok: true, record: found() });
		await later;
		syncCall!.answer({ ok: true, record: { ...found(), outcome: "synced" } });
		await sync;
		clock += 5_000;
		tabs.opened(ID);
		expect(calls.map(call => call.action)).toEqual(["sync"]);
	});
});

describe("the fetch opening the Review tab starts, as it ends (issue 896)", () => {
	test("keeps an older round being read", async () => {
		const { tabs, calls, state } = setUp();
		const look = tabs.look(REPOSITORY, ID, WORKTREE, "feature/login", false);
		await settle();
		calls.shift()!.answer({ ok: true, record: twoRounds() });
		await look;
		tabs.opened(ID);
		const reading = tabs.showRound(ID, 1);
		calls.shift()!.answer({ ok: true, record: { ...twoRounds(), outcome: "synced" } });
		await reading;
		await settle();
		expect(state().reviewTabs[ID]!.round?.round).toBe(1);
		expect(state().reviewTabs[ID]!.syncing).toBe(false);
	});
});

describe("another device's change, and an answer that was lost (issue 1520)", () => {
	const BOBS = { kind: "finding", slug: "push-moves-ref", pick: "retry", note: "Cheaper for now." } as const;
	const UNSAVED = { kind: "finding", slug: "long-name", pick: "leave", note: null } as const;

	test("a change reads the same worktree again, and leaves another's alone", async () => {
		const { tabs, calls } = await looked();
		tabs.changed(REPOSITORY, "/elsewhere");
		tabs.changed("/another/repository", WORKTREE);
		await settle();
		expect(calls).toEqual([]);
		tabs.changed(REPOSITORY, WORKTREE);
		await settle();
		expect(calls.map(call => call.action)).toEqual(["read"]);
	});

	test("a change during a sync waits for it: a sync that answers shows it, one that fails leaves a read to do", async () => {
		const { tabs, calls } = await looked();
		const answered = tabs.sync(ID);
		await settle();
		tabs.changed(REPOSITORY, WORKTREE);
		await settle();
		expect(calls.map(call => call.action)).toEqual(["sync"]);
		calls.shift()!.answer({ ok: true, record: { ...found(), outcome: "synced" } });
		await answered;
		await settle();
		expect(calls).toEqual([]);
		const failing = tabs.sync(ID);
		await settle();
		tabs.changed(REPOSITORY, WORKTREE);
		calls.shift()!.answer({ ok: false, reason: null, message: "No network.", unsupported: false });
		await failing;
		await settle();
		expect(calls.map(call => call.action)).toEqual(["read"]);
	});

	test("an unpushed decision that the other device pushed leaves no failure to retry", async () => {
		const { tabs, calls, state } = await looked();
		tabs.decide(ID, BOBS);
		await settle();
		calls.shift()!.answer(saved(false));
		await settle();
		expect(state().reviewTabs[ID]!.syncFailure).not.toBeNull();
		tabs.changed(REPOSITORY, WORKTREE);
		await settle();
		calls.shift()!.answer(saved(true));
		await settle();
		expect(state().reviewTabs[ID]!.syncFailure).toBeNull();
	});

	/** A tab whose engine loses the answer to every decision: the reads and syncs are handed out by the test. */
	async function lostSetUp() {
		let state: AppState = initialState;
		const { engine, calls } = heldEngine();
		const tabs = createReviewTabs({
			engine: { ...engine, decideReview: async () => { throw new Error("the connection closed"); } } as never,
			state: () => state, update: patch => { state = { ...state, ...patch }; },
			rememberLogin: () => {}, showToast: () => {}, isLost: () => true,
		});
		const look = tabs.look(REPOSITORY, ID, WORKTREE, "feature/login", false);
		await settle();
		calls.shift()!.answer({ ok: true, record: { ...found(), me: { login: "bob", name: null }, decisions: [] } });
		await look;
		return { tabs, calls, state: () => state };
	}

	test("a decision whose answer was lost says it may have been saved, and goes once a record shows it", async () => {
		const { tabs, calls, state } = await lostSetUp();
		tabs.decide(ID, BOBS);
		await settle();
		expect(state().reviewTabs[ID]!.pending[BOBS.slug]).toMatchObject({ state: "failed", lost: true, message: LOST_DECISION });
		tabs.changed(REPOSITORY, WORKTREE);
		await settle();
		calls.shift()!.answer(saved());
		await settle();
		expect(state().reviewTabs[ID]!.pending).toEqual({});
	});

	test("a sync whose record lacks a lost decision says it was not saved, with Retry", async () => {
		const { tabs, calls, state } = await lostSetUp();
		tabs.decide(ID, UNSAVED);
		await settle();
		const synced = tabs.sync(ID);
		await settle();
		calls.shift()!.answer({ ok: true, record: { ...found(), outcome: "synced" } });
		await synced;
		const pending = state().reviewTabs[ID]!.pending[UNSAVED.slug]!;
		expect([pending.state, pending.message, pending.lost]).toEqual(["failed", NOT_SAVED_AFTER_SYNC, undefined]);
	});
});
