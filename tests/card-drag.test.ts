import { describe, expect, test } from "bun:test";
import type { SuggestedIssue } from "../src/shared/issue-search";
import { type CardPress, columnVerdict, draggingCard, dropVerdict, droppedPress, settleDrop, steadyColumns } from "../src/mainview/card-drag";
import { type MoveChoices, moveChoices } from "../src/mainview/issue-move-format";

/** Dragging a card on the Board (issue 631): when a press drags, and what each column shows, without a window. */

const card = (): SuggestedIssue => ({
	tracker: "jira", key: "TIM-88", url: "https://example.atlassian.net/browse/TIM-88", title: "A title", status: { name: "In Review", category: "in-progress" },
	assignee: null, worktree: null, pullRequests: [], assignedToMe: false, blockedBy: [], blocked: false, labels: [], projectStatus: null, milestone: "none", generatedBranch: null,
});

describe("a press on a card", () => {
	const captured: number[] = [];
	const at = (pointerId: number, clientX: number, clientY: number) => ({ pointerId, clientX, clientY, currentTarget: { setPointerCapture: (id: number) => captured.push(id) } });

	test("drags once the pointer went far enough in any direction, and its card keeps the pointer from then", () => {
		captured.length = 0;
		const press: CardPress = { pointerId: 1, startX: 100, startY: 100, dragging: false };
		expect(draggingCard(press, at(1, 102, 101))).toBeNull();
		expect(press.dragging).toBe(false);
		expect(draggingCard(press, at(1, 100, 96))).toBe(press);
		expect(press.dragging).toBe(true);
		expect(draggingCard(press, at(1, 100, 100))).toBe(press);
		expect(captured).toEqual([1]);
	});

	test("another pointer, or none pressed, is not this press", () => {
		const press: CardPress = { pointerId: 1, startX: 0, startY: 0, dragging: true };
		expect(draggingCard(press, at(2, 50, 50))).toBeNull();
		expect(draggingCard(null, at(1, 50, 50))).toBeNull();
	});

	test("a release drops the card only when it was dragged", () => {
		expect(droppedPress({ pointerId: 1, startX: 0, startY: 0, dragging: true }, 1)).not.toBeNull();
		expect(droppedPress({ pointerId: 1, startX: 0, startY: 0, dragging: false }, 1)).toBeNull();
		expect(droppedPress({ pointerId: 1, startX: 0, startY: 0, dragging: true }, 2)).toBeNull();
		expect(droppedPress(null, 1)).toBeNull();
	});
});

describe("what a column says while a card is dragged over it, and what a drop there does", () => {
	const issue = card();
	const statuses = [{ name: "To Do", category: "open" as const }, { name: "In Progress", category: "in-progress" as const }, { name: "In Review", category: "in-progress" as const }, { name: "Done", category: "closed" as const }];
	const choices = (support: "any-direction" | "forward-only" = "any-direction") => moveChoices(issue, {
		tracker: "jira", support: { ok: true, support }, githubProject: null, statuses, allowed: undefined, githubRepository: null,
	});
	const column = (label: string, issues: SuggestedIssue[] = []) => ({ label, issues });

	test("another status's column moves the card there, with the command shown before the drop", () => {
		expect(columnVerdict(issue, choices(), column("Done"))).toMatchObject({ kind: "move", text: "timber __app-issue-update --tracker=jira --status=Done --any-direction -- TIM-88", target: { status: { name: "Done" } } });
		expect(dropVerdict(issue, choices(), column("In Progress"))).toMatchObject({ kind: "move", target: { status: { name: "In Progress" } } });
	});

	test("its own column holds it, and a drop outside every column does nothing", () => {
		expect(columnVerdict(issue, choices(), column("In Review", [issue]))).toEqual({ kind: "here", text: "TIM-88 is here." });
		expect(dropVerdict(issue, choices(), undefined)).toBeNull();
	});

	test("a column it cannot move to says why, and so does a drop there", () => {
		expect(columnVerdict(issue, choices("forward-only"), column("To Do"))).toMatchObject({ kind: "why", text: expect.stringContaining("only forward") });
		expect(columnVerdict(issue, choices(), column("No status"))).toEqual({ kind: "why", text: "TIM-88 cannot move to No status." });
		const reading: MoveChoices = { kind: "reading", text: "Reading which moves this Timber makes..." };
		expect(dropVerdict(issue, reading, column("Done"))).toEqual({ kind: "why", text: "Reading which moves this Timber makes..." });
	});

	test("a drop moves the issue, says why it did not, or does nothing, as the column said", () => {
		const done: string[] = [];
		const act = { move: (_issue: SuggestedIssue, target: { status: { name: string } }) => done.push(`move ${target.status.name}`), refuse: (_issue: SuggestedIssue, why: string) => done.push(`refuse ${why}`) };
		settleDrop(issue, columnVerdict(issue, choices(), column("Done")), act);
		settleDrop(issue, columnVerdict(issue, choices(), column("No status")), act);
		settleDrop(issue, columnVerdict(issue, choices(), column("In Review", [issue])), act);
		settleDrop(issue, null, act);
		expect(done).toEqual(["move Done", "refuse TIM-88 cannot move to No status."]);
	});

	test("while a card is dragged, only the columns there when it began show, so none moves under the pointer", () => {
		const columns = [{ id: "status:to do" }, { id: "status:in review" }, { id: "status:done" }];
		expect(steadyColumns(columns, null)).toEqual(columns);
		expect(steadyColumns(columns, new Set(["status:to do", "status:done"]))).toEqual([{ id: "status:to do" }, { id: "status:done" }]);
	});
});
