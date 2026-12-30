import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { DRAFT_KEEP_MS, type DraftStorage } from "../src/phone/file-drafts";
import { TEXT_TOO_LARGE, createPhoneReview, openFolds } from "../src/phone/review-state";
import { reviewedIn } from "../src/phone/use-review-diff";
import { NOT_LISTED_WORKTREE, REVIEW_BASE_UNUSABLE, REVIEW_CHANGES_UNREAD, notInReviewDiff } from "../src/mainview/review-artifact-format";
import { NOTE_LIMIT, readReviewRecord } from "../src/shared/review-artifact";
import { readDecideReviewParams, readReviewRoundParams, readReviewSeenParams, readReviewShotParams } from "../src/shared/phone/review-params";

/** What a phone keeps for its Review tab, and what the desktop reads of what it sends (issue 1520). */

const REPOSITORY = "/home/me/code/repo";
const WORKTREE = "/home/me/code/machine a";
const PLACE = { repository: REPOSITORY, worktree: WORKTREE, branch: "feature/login", slug: "long-name" };
const record = () => {
	const answer = readReviewRecord(readFileSync(join(import.meta.dir, "fixtures", "timber-app-review", "app-review-read.json"), "utf8"), "", 0, WORKTREE, "read");
	if (!answer.ok) throw new Error(answer.message);
	return answer.record;
};

function storage(refuses = false): DraftStorage & { kept: Map<string, string> } {
	const kept = new Map<string, string>();
	return {
		kept,
		names: () => [...kept.keys()],
		get: name => kept.get(name) ?? null,
		set: (name, value) => {
			if (refuses) return false;
			kept.set(name, value);
			return true;
		},
		remove: name => void kept.delete(name),
	};
}

describe("typed text", () => {
	test("is kept under its worktree, branch, and finding, over a reload, until it expires or is emptied", () => {
		const phone = storage();
		const make = (now: number) => createPhoneReview({ engine: () => null, drafts: phone, now: () => now });
		expect(make(0).drafts.keep(PLACE, "Rename it.")).toBe(true);
		expect(make(1).drafts.read(PLACE)).toBe("Rename it.");
		expect(make(1).drafts.read({ ...PLACE, branch: "other" })).toBeNull();
		expect(make(DRAFT_KEEP_MS + 1).drafts.read(PLACE)).toBeNull();
		const review = make(0);
		review.drafts.keep(PLACE, "Again.");
		review.drafts.keep(PLACE, "");
		expect(phone.kept.size).toBe(0);
	});

	test("a phone that will not keep it holds it while the page is open, and says so", () => {
		const review = createPhoneReview({ engine: () => null, drafts: storage(true) });
		expect(review.drafts.keep(PLACE, "Rename it.")).toBe(false);
		expect(review.drafts.read(PLACE)).toBe("Rename it.");
		review.drafts.clear();
		expect(review.drafts.read(PLACE)).toBeNull();
	});
});

test("a note too long for one message is refused with the reason and not sent; a shorter one is sent whole", async () => {
	const sent: string[] = [];
	const engine = {
		readReview: async () => ({ ok: true, record: record() }),
		decideReview: async (request: { decision: { note: string } }) => {
			sent.push(request.decision.note);
			return { ok: true, record: record() };
		},
	};
	const review = createPhoneReview({ engine: () => engine as never, drafts: storage() });
	await review.tabs.look(REPOSITORY, "w1", WORKTREE, "feature/login", false);
	const note = (text: string) => ({ kind: "finding", slug: "long-name", pick: "other", note: text }) as const;
	// Within Timber's limit of characters, but each is three bytes.
	expect(review.decide("w1", note("語".repeat(NOTE_LIMIT)))).toBe(TEXT_TOO_LARGE);
	expect(review.decide("w1", note("a".repeat(NOTE_LIMIT)))).toBeNull();
	await Bun.sleep(0);
	expect(sent.map(text => text.length)).toEqual([NOTE_LIMIT]);
});

test("folds start with the questions open, and another device's change names the login", () => {
	const review = createPhoneReview({ engine: () => null, drafts: storage() });
	expect(openFolds(review.snapshot(), "w1")).toEqual(["questions"]);
	review.toggle("w1", "details");
	review.toggle("w1", "questions");
	expect(openFolds(review.snapshot(), "w1")).toEqual(["details"]);
	review.heard({ repository: REPOSITORY, worktree: WORKTREE, login: "bob" });
	review.heard({ repository: REPOSITORY, worktree: WORKTREE, login: null });
	expect(review.snapshot().logins).toEqual({ [REPOSITORY]: "bob" });
});

test("the desktop reads a phone's requests whole, and refuses rather than cuts", () => {
	const request = { repository: REPOSITORY, worktree: WORKTREE };
	const commit = "a".repeat(40);
	const note = { kind: "finding", slug: "a", pick: "other", note: "x".repeat(NOTE_LIMIT) } as const;
	expect(readDecideReviewParams({ ...request, decision: note })).toEqual({ ...request, decision: note });
	expect(() => readDecideReviewParams({ ...request, decision: { ...note, note: `${note.note}x` } })).toThrow("longer than 20,000 characters");
	expect(() => readDecideReviewParams({ ...request, decision: { kind: "question", slug: "a", answer: 3 } })).toThrow();
	expect(() => readDecideReviewParams({ ...request, decision: { kind: "other", slug: "a" } })).toThrow();
	expect(readReviewRoundParams({ ...request, commit, round: 1 })).toEqual({ ...request, commit, round: 1 });
	for (const bad of [{ commit: "HEAD", round: 1 }, { commit, round: 0 }, { commit, round: 1.5 }]) expect(() => readReviewRoundParams({ ...request, ...bad })).toThrow();
	expect(readReviewShotParams({ ...request, commit, round: 1, name: "a.png" }).name).toBe("a.png");
	expect(() => readReviewShotParams({ ...request, commit, round: 1, name: "../a.png" })).toThrow();
	expect(readReviewSeenParams({ repository: REPOSITORY, branch: "feat", round: 2 })).toEqual({ repository: REPOSITORY, branch: "feat", round: 2 });
	expect(() => readReviewSeenParams({ repository: REPOSITORY, branch: "", round: 2 })).toThrow();
});

test("a finding's file opens only from the branch's changes against its base, and says why otherwise", () => {
	const file = { area: "committed", kind: "modified", path: "src/sync.ts", previousPath: null, added: 1, removed: 0, version: "" };
	const read = { outcome: "read", compared: "base", files: [file] } as never;
	expect(reviewedIn(read, "src/sync.ts")).toMatchObject({ file: { path: "src/sync.ts" } });
	expect(reviewedIn(read, "src/gone.ts")).toEqual({ refusal: notInReviewDiff("src/gone.ts") });
	expect(reviewedIn({ outcome: "read", compared: "uncommitted", files: [file] } as never, "src/sync.ts")).toEqual({ refusal: REVIEW_BASE_UNUSABLE });
	expect(reviewedIn({ outcome: "not-listed" } as never, "src/sync.ts")).toEqual({ refusal: NOT_LISTED_WORKTREE });
	expect(reviewedIn(null, "src/sync.ts")).toEqual({ refusal: REVIEW_CHANGES_UNREAD });
});
