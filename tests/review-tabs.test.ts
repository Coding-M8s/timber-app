import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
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

function setUp() {
	let state: AppState = initialState;
	const toasts: string[] = [];
	const logins: [string, string][] = [];
	const { engine, calls } = heldEngine();
	const tabs = createReviewTabs({
		engine: engine as never, state: () => state, update: patch => { state = { ...state, ...patch }; },
		rememberLogin: (repository, login) => logins.push([repository, login]), showToast: text => toasts.push(text), now: () => 1_000,
	});
	return { tabs, calls, toasts, logins, state: () => state };
}

const settle = () => new Promise(resolve => setTimeout(resolve, 0));

async function looked(background = false) {
	const set = setUp();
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
