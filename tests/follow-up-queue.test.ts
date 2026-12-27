/** The rules of the list of messages that wait for each worker (issue 1332), over a saved value alone. */
import { describe, expect, test } from "bun:test";
import type { SavedDispatches } from "../src/shared/dispatch-queue";
import type { FollowUp } from "../src/shared/follow-up";
import {
	followUpsOf, queueFollowUp, whyNoRoom, withHold, withNotSent, withoutFollowUps, withoutResetWaits, withoutUntypedReview, withReleased, withSending, withWords,
} from "../src/shared/follow-up-queue";

const NOW = Date.parse("2026-01-01T12:00:00Z");
const LATER = "2026-01-01T13:00:00Z";
const EARLIER = "2026-01-01T11:00:00Z";
const FULL = "10 messages wait for this worker already.";

const message = (id: string, change: Partial<FollowUp> = {}): FollowUp => ({ id, worktree: "/w/a", from: "person", text: "Fix it.", ...change });
const saved = (...followUps: FollowUp[]): SavedDispatches => ({ workers: [], queue: [], limit: 3, followUps });
const many = (count: number, change: Partial<FollowUp> = {}) => Array.from({ length: count }, (_, index) => message(`m${index}`, change));
const ids = (value: SavedDispatches) => followUpsOf(value).map(each => each.id);

/** What Dispatch keeps, and how often it was written. */
function store(first: SavedDispatches) {
	const at = {
		value: first,
		writes: 0,
		async change(_repository: string, next: (current: SavedDispatches) => SavedDispatches) {
			at.writes += 1;
			at.value = next(at.value);
		},
	};
	return at;
}

describe("queuing a message", () => {
	test("goes to the end, in one write with the writer's own record", async () => {
		const at = store(saved(message("a")));
		expect(await queueFollowUp(at, "/repo", message("b"), current => ({ ...current, limit: 9 }))).toBeNull();
		expect(ids(at.value)).toEqual(["a", "b"]);
		expect(at.value.limit).toBe(9);
		expect(at.writes).toBe(1);
	});

	test("starts a list that was not there", async () => {
		const at = store({ workers: [], queue: [], limit: 3 });
		await queueFollowUp(at, "/repo", message("a"));
		expect(ids(at.value)).toEqual(["a"]);
	});

	test.each(["person", "orchestrator", "checks"] as const)("from %s is refused when the worker has 10, and nothing is saved with it", async from => {
		const at = store(saved(...many(10)));
		expect(await queueFollowUp(at, "/repo", message("z", { from }), current => ({ ...current, limit: 9 }))).toBe(FULL);
		expect(at.value).toEqual(saved(...many(10)));
	});

	test("from the review loop is never refused, and counts toward the limit for the others", async () => {
		const at = store(saved(...many(10)));
		expect(await queueFollowUp(at, "/repo", message("r", { from: "review" }))).toBeNull();
		expect(ids(at.value)).toHaveLength(11);
		const mixed = saved(...many(9), message("r", { from: "review" }));
		expect(whyNoRoom(mixed, message("z"))).toBe(FULL);
	});

	test("counts each worker's own", () => {
		expect(whyNoRoom(saved(...many(9), message("other", { worktree: "/w/b" })), message("z"))).toBeNull();
		expect(whyNoRoom(saved(...many(10)), message("z", { worktree: "/w/b" }))).toBeNull();
	});
});

describe("taking messages out", () => {
	test("leaves a list that was not there left out", () => {
		const none: SavedDispatches = { workers: [], queue: [], limit: 3 };
		expect(withoutFollowUps(none, () => true)).toBe(none);
	});

	test("for a reset drops the worker's waits still to come, but for those kept", () => {
		const list = saved(
			message("past", { notBefore: EARLIER }), message("to-come", { notBefore: LATER }), message("kept", { notBefore: LATER }),
			message("other", { notBefore: LATER, worktree: "/w/b" }), message("plain"),
		);
		expect(ids(withoutResetWaits(list, "/w/a", NOW, new Set(["kept"])))).toEqual(["past", "kept", "other", "plain"]);
	});

	test("of a review drops only the worker's that are not being typed", () => {
		const list = saved(
			message("points", { from: "review" }), message("typing", { from: "review", sending: true }),
			message("other", { from: "review", worktree: "/w/b" }), message("plain"),
		);
		expect(ids(withoutUntypedReview(list, "/w/a"))).toEqual(["typing", "other", "plain"]);
	});
});

describe("changing one message", () => {
	const target = { session: "s1", agent: "codex" as const, conversation: null };
	const first = (value: SavedDispatches) => followUpsOf(value)[0];

	test("noted as being typed, then not sent", () => {
		const sending = withSending(saved(message("a"), message("b")), "a", target);
		expect(followUpsOf(sending)).toEqual([message("a", { target, sending: true }), message("b")]);
		expect(first(withNotSent(sending, "a", null))).toEqual(message("a", { target }));
		expect(first(withNotSent(sending, "a", "asked"))).toEqual(message("a", { target, problem: "asked" }));
	});

	test("let through by a press loses what held it, and one the person did not write is approved", () => {
		const held = { held: true as const, sending: true as const, problem: "quit" as const, notBefore: LATER };
		expect(first(withReleased(saved(message("a", held)), "a"))).toEqual(message("a"));
		expect(first(withReleased(saved(message("a", { ...held, from: "orchestrator", ask: { session: "o", why: "No plan." } })), "a")))
			.toEqual(message("a", { from: "orchestrator", approved: true }));
		expect(first(withReleased(saved(message("a", { ask: { session: "o", why: "No plan." } })), "a"))).toEqual(message("a", { approved: true }));
	});

	test("held, then let go", () => {
		const held = withHold(saved(message("a")), "a", true);
		expect(first(held)).toEqual(message("a", { held: true }));
		expect(first(withHold(held, "a", false))).toEqual(message("a"));
	});

	test("with new words has no problem, and one about failing checks becomes the person's", () => {
		const check = { pull: 5, commit: "abcdef1", names: ["test"] };
		const before = saved(message("a", { from: "checks", check, problem: "pasted", sending: true }));
		expect(first(withWords(before, "a", "Do this."))).toEqual(message("a", { from: "person", check, text: "Do this." }));
		expect(first(withWords(saved(message("a", { from: "orchestrator" })), "a", "Do this."))).toEqual(message("a", { from: "orchestrator", text: "Do this." }));
	});
});
