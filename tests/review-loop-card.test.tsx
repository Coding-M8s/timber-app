import { describe, expect, test } from "bun:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ReviewLoopView, StrongerPickerView } from "../src/mainview/components/card-addons/ReviewLoop";
import { followUpTextProblem } from "../src/shared/follow-up";
import { type OpenPoint, type ReviewLoopCard, judgeReview, pointsText, publishesUnasked, readReviewLoops, reviewFollowUp, reviewPlanNote } from "../src/shared/review-loop";
import type { ReviewFinding } from "../src/shared/review-artifact";

const point = (change: Partial<OpenPoint> = {}): OpenPoint => ({ severity: "issue", path: "src/a.ts", line: 4, label: "Label", problem: "Problem", fix: null, ...change });
const finding = (slug: string, severity: ReviewFinding["severity"]) => ({ ...point({ severity }), slug }) as ReviewFinding;

describe("what a review asks to be fixed", () => {
	const judge = (state: "ready" | "caveats" | "changes", findings: ReviewFinding[], picks: Record<string, string> = {}) =>
		judgeReview({ verdict: { state, text: "" }, findings } as never, [{ login: "me", name: null, picks, notes: {} } as never]);

	test("blocking and issue findings, never nits beside a pass", () => {
		expect(judge("caveats", [finding("a", "nit")])).toEqual({ kind: "passed" });
		expect(judge("ready", [finding("a", "blocking"), finding("b", "thought")])).toEqual({ kind: "points", points: [point({ severity: "blocking" })] });
	});

	test("a verdict that asks for changes with only nits sends them all", () => {
		expect(judge("changes", [finding("a", "nit")])).toMatchObject({ kind: "points" });
	});

	test("what someone decided to leave is left", () => {
		expect(judge("changes", [finding("a", "issue")], { a: "leave" })).toEqual({ kind: "passed" });
	});
});

describe("what the loop says", () => {
	test("a long review still fits a follow-up, and says how many points it left out", () => {
		const points = Array.from({ length: 60 }, () => point({ problem: "x".repeat(600), fix: "y".repeat(400) }));
		expect(pointsText(points)).toContain("more are in the review.");
		expect(followUpTextProblem(reviewFollowUp(2, points))).toBeNull();
	});

	test("publishing without asking needs Timber reviews on", () => {
		expect(publishesUnasked({ timberReviews: true, publishWithoutAsking: true })).toBe(true);
		expect(publishesUnasked({ timberReviews: false, publishWithoutAsking: true })).toBe(false);
		expect(reviewPlanNote("claude", 3, false)).toContain("asks you in its terminal");
		expect(reviewPlanNote("claude", 1, true)).toContain("reviews it once");
	});

	test("a saved loop that cannot be read is dropped on its own", () => {
		const kept = { worktree: "/w", rounds: 1, extra: 0, points: [point()], state: { kind: "stopped", why: "limit" } };
		expect(readReviewLoops([kept, { worktree: "/x", state: { kind: "lost" } }, 7])).toEqual([kept] as never);
	});
});

describe("the review loop on a worker's card", () => {
	const html = (card: Partial<ReviewLoopCard>) => renderToStaticMarkup(
		<ReviewLoopView card={{ worktree: "/w", words: "Review round 3 of 3: stopped.", notes: [], points: [], actions: [], ...card }} busy={false} failure={null} onChange={() => {}} onStronger={() => {}} onOpenReviewer={() => {}} />,
	);

	test("shows the round, the open points, and what can be done at the limit", () => {
		const drawn = html({ notes: ["The rounds ran out. Still open:"], points: ["[issue] src/a.ts:4 Label"], actions: ["stronger", "another", "takeover"] });
		for (const part of ["Review round 3 of 3", "Still open:", "src/a.ts:4", "Stronger model", "Another round", "Take over"]) expect(drawn).toContain(part);
	});

	test("offers the reviewer while it waits for the person", () => {
		expect(html({ reviewer: "r1", actions: ["takeover"] })).toContain("Open reviewer");
	});
});

describe("picking a stronger model", () => {
	const from = { agents: [{ name: "Codex", command: "codex" }], lists: {}, locations: null, signIns: null, kinds: {} };
	const html = (agent: string) => renderToStaticMarkup(<StrongerPickerView picked={{ agent, model: "stronger" }} from={from} pick={null} busy={false} onPick={() => {}} onCancel={() => {}} onContinue={() => {}} />);

	test("shows the command before the press", () => {
		const drawn = html("Codex");
		expect(drawn).toContain("codex --model stronger");
		expect(drawn).toContain("Continue with Codex");
	});

	test("offers nothing to press with no agent picked", () => {
		expect(html("")).toContain('disabled=""');
		expect(html("")).not.toContain("<pre");
	});
});
