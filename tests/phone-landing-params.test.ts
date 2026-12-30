// What a phone's landing requests may carry (issue 1549, src/shared/phone/landing-params.ts).
import { describe, expect, test } from "bun:test";
import {
	APPROVE_TOO_LONG, MAX_PHONE_APPROVE_TEXT_BYTES, MAX_PHONE_LANDING_BRANCHES, readLandingApproveParams, readLandingChangeParams, readLandingMergeParams,
	readLandingPlanParams, readLandingStartParams, whyTooLongToApprove,
} from "../src/shared/phone/landing-params";

const repository = "/work/sample";
const plan = { repository, branches: ["feat"] };
const start = { repository, branches: [{ name: "feat", head: "abc" }], main: { ref: "refs/heads/main", commit: "def" }, branch: "landing/2026-01-01", check: "", command: "timber new" };
const change = { repository, id: "l1", action: "stop" };
const approve = { repository, id: "l1", commit: "abc", title: "Land", body: "", command: "timber pr" };
const merge = { repository, id: "l1", branch: "feat", path: "a.txt" };

describe("a phone's landing requests", () => {
	test("each is read as the window sends it", () => {
		expect(readLandingPlanParams(plan)).toEqual(plan);
		expect(readLandingStartParams(start)).toEqual(start);
		expect(readLandingChangeParams(change)).toEqual(change as never);
		expect(readLandingApproveParams(approve)).toEqual(approve);
		expect(readLandingMergeParams(merge)).toEqual(merge);
	});

	test("another shape is refused with a sentence", () => {
		for (const [read, good] of [[readLandingPlanParams, plan], [readLandingStartParams, start], [readLandingChangeParams, change], [readLandingApproveParams, approve], [readLandingMergeParams, merge]] as const) {
			expect(() => read(null)).toThrow();
			expect(() => read({ ...good, extra: 1 })).toThrow("A phone may not send extra");
			expect(() => read({ ...good, repository: "" })).toThrow();
		}
		expect(() => readLandingPlanParams({ repository, branches: [] })).toThrow("A mass-merge takes");
		expect(() => readLandingPlanParams({ repository, branches: Array.from({ length: MAX_PHONE_LANDING_BRANCHES + 1 }, () => "feat") })).toThrow("A mass-merge takes");
		expect(() => readLandingPlanParams({ repository, branches: [1] })).toThrow("each branch");
		expect(() => readLandingStartParams({ ...start, branches: [{ name: "feat", head: "abc", more: 1 }] })).toThrow();
		expect(() => readLandingStartParams({ ...start, main: { ref: "refs/heads/main" } })).toThrow();
		expect(() => readLandingStartParams({ ...start, check: 1 })).toThrow();
		expect(() => readLandingChangeParams({ ...change, action: "delete" })).toThrow("an action of");
		expect(() => readLandingApproveParams({ ...approve, body: null })).toThrow();
	});

	test("a title and description too long for one message are refused before and after sending", () => {
		const fits = { ...approve, body: "x".repeat(MAX_PHONE_APPROVE_TEXT_BYTES - approve.title.length) };
		expect(whyTooLongToApprove(fits)).toBeNull();
		expect(readLandingApproveParams(fits)).toEqual(fits);
		const long = { ...fits, body: `${fits.body}x` };
		expect(whyTooLongToApprove(long)).toBe(APPROVE_TOO_LONG);
		expect(() => readLandingApproveParams(long)).toThrow(APPROVE_TOO_LONG);
		// Short text whose quoted command does not fit one message.
		expect(whyTooLongToApprove({ ...approve, command: "\u0001".repeat(10_000) })).toBe(APPROVE_TOO_LONG);
	});
});
