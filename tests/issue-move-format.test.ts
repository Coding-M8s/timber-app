import { describe, expect, test } from "bun:test";
import type { SuggestedIssue } from "../src/shared/issue-search";
import type { AllowedStatus } from "../src/shared/issue-statuses";
import { FORWARD_ONLY_MESSAGE, UNSUPPORTED_MOVES_MESSAGE } from "../src/shared/issue-moves";
import { trackerStatuses } from "../src/mainview/issue-view-format";
import {
	GITHUB_NEEDS_PROJECT, type MoveInputs, asMoving, currentStatus, describeMoveButton, describeMoved, describeNoDrop, moveChoices, targetIn,
} from "../src/mainview/issue-move-format";
import { type BoardMoves, boardStatuses, moveInputs, moveStatusKey, movesOn, needsOwnStatuses, withMovesForgotten, withStatusesRead, withStatusesSeen, noMoves, withMoveEnded, withMoveStarted, withMovesShown } from "../src/mainview/store/issue-moves";

/** Where an issue on the board can move (issue 631), worked out without a window. */

const issue = (tracker: SuggestedIssue["tracker"], key: string, status: AllowedStatus, projectStatus: string | null = null): SuggestedIssue => ({
	tracker, key, url: tracker === "github" ? `https://github.com/example/timber/issues/${key}` : `https://example.atlassian.net/browse/${key}`, title: "A title", status,
	assignee: null, worktree: null, pullRequests: [], assignedToMe: false, blockedBy: [], blocked: false, labels: [], projectStatus, milestone: "none", generatedBranch: null,
});
const JIRA: AllowedStatus[] = [{ name: "To Do", category: "open" }, { name: "In Progress", category: "in-progress" }, { name: "In Review", category: "in-progress" }, { name: "Done", category: "closed" }];
const PROJECT: AllowedStatus[] = [{ name: "Todo", category: "open" }, { name: "In progress", category: "in-progress" }, { name: "Done", category: "closed" }];
const inReview = issue("jira", "TIM-88", { name: "In Review", category: "in-progress" });
const jiraInputs = (over: Partial<MoveInputs> = {}): MoveInputs => ({
	tracker: "jira", support: { ok: true, support: "any-direction" }, githubProject: null, statuses: JIRA, allowed: { ok: true, outcome: "found", statuses: JIRA }, githubRepository: null, ...over,
});
const githubInputs = (over: Partial<MoveInputs> = {}): MoveInputs => ({
	tracker: "github", support: { ok: true, support: "any-direction" }, githubProject: "example/5", statuses: PROJECT, allowed: undefined, githubRepository: "example/timber", ...over,
});
const names = (choices: ReturnType<typeof moveChoices>) => choices.kind === "targets" ? choices.targets.map(target => target.status.name) : choices;

describe("moveChoices", () => {
	test("every status the issue can move to but its own, each with the command a drop runs", () => {
		const choices = moveChoices(inReview, jiraInputs());
		expect(names(choices)).toEqual(["To Do", "In Progress", "Done"]);
		expect(choices.kind === "targets" && choices.targets[0]).toEqual({
			status: { name: "To Do", category: "open" }, command: "timber __app-issue-update --tracker=jira --status=To Do --any-direction -- TIM-88", blocked: null,
		});
	});

	test("waits for which moves Timber makes, and for the statuses only when the board knows none", () => {
		expect(moveChoices(inReview, jiraInputs({ support: undefined }))).toEqual({ kind: "reading", text: "Reading which moves this Timber makes..." });
		// The board's statuses are enough: the issue's own read only takes some away once it found them.
		expect(names(moveChoices(inReview, jiraInputs({ allowed: "reading" })))).toEqual(["To Do", "In Progress", "Done"]);
		expect(moveChoices(inReview, jiraInputs({ statuses: [], allowed: "reading" }))).toEqual({ kind: "reading", text: "Reading where TIM-88 can move..." });
		expect(moveChoices(inReview, jiraInputs({ statuses: null, allowed: undefined }))).toMatchObject({ kind: "reading" });
	});

	test("a status Jira's workflow offers the issue no way to is offered disabled; a read that failed limits nothing", () => {
		const onlyDone = moveChoices(inReview, jiraInputs({ allowed: { ok: true, outcome: "found", statuses: [{ name: "Done", category: "closed" }] } }));
		expect(onlyDone.kind === "targets" && onlyDone.targets.map(target => [target.status.name, target.blocked])).toEqual([
			["To Do", "Jira offers no move from In Review to To Do for TIM-88."],
			["In Progress", "Jira offers no move from In Review to In Progress for TIM-88."],
			["Done", null],
		]);
		const failed = moveChoices(inReview, jiraInputs({ allowed: { ok: false, unsupported: true, message: "Needs --details." } }));
		expect(failed.kind === "targets" && failed.targets.every(target => target.blocked === null)).toBe(true);
	});

	test("says why there are none: no __app-issue-update, the support unread, the statuses unread", () => {
		expect(moveChoices(inReview, jiraInputs({ support: { ok: true, support: "unsupported" } }))).toEqual({ kind: "none", text: UNSUPPORTED_MOVES_MESSAGE });
		expect(moveChoices(inReview, jiraInputs({ support: { ok: false, message: "Timber stopped." } }))).toEqual({ kind: "none", text: "Timber stopped." });
		expect(moveChoices(inReview, jiraInputs({ statuses: null, allowed: { ok: true, outcome: "failed", reason: "offline", diagnostic: "Could not reach Jira." } }))).toEqual({ kind: "none", text: "Timber could not read where TIM-88 can move. Could not reach Jira." });
		expect(moveChoices(inReview, jiraInputs({ statuses: [{ name: "in review", category: "in-progress" }] }))).toEqual({ kind: "none", text: "TIM-88 has nowhere else to move." });
	});

	test("with a Timber that moves only forward, a status behind the issue is offered disabled, with the reason", () => {
		const choices = moveChoices(inReview, jiraInputs({ support: { ok: true, support: "forward-only" } }));
		expect(choices.kind === "targets" && choices.targets.map(target => [target.status.name, target.blocked, target.command])).toEqual([
			["To Do", FORWARD_ONLY_MESSAGE, "timber __app-issue-update --tracker=jira --status=To Do -- TIM-88"],
			["In Progress", null, "timber __app-issue-update --tracker=jira --status=In Progress -- TIM-88"],
			["Done", null, "timber __app-issue-update --tracker=jira --status=Done -- TIM-88"],
		]);
	});

	test("GitHub moves through the Project's Status options, its own issues only, and a closed one only forward-only blocked", () => {
		const open = issue("github", "41", { name: "Open", category: "open" }, "In progress");
		expect(names(moveChoices(open, githubInputs()))).toEqual(["Todo", "Done"]);
		expect(moveChoices(open, githubInputs({ githubProject: null }))).toEqual({ kind: "none", text: GITHUB_NEEDS_PROJECT });
		// With a Project set but its options not read for the Board, they are read for the issue.
		expect(moveChoices(open, githubInputs({ statuses: null, allowed: "reading" }))).toEqual({ kind: "reading", text: "Reading where #41 can move..." });
		expect(names(moveChoices(open, githubInputs({ statuses: null, allowed: { ok: true, outcome: "found", statuses: PROJECT } })))).toEqual(["Todo", "Done"]);
		expect(moveChoices(open, githubInputs({ statuses: [], allowed: { ok: true, outcome: "failed", reason: "forbidden", diagnostic: "No read:project scope." } }))).toEqual({ kind: "none", text: "Timber could not read where #41 can move. No read:project scope." });
		const other = { ...open, url: "https://github.com/example/other/issues/41" };
		expect(moveChoices(other, githubInputs())).toEqual({ kind: "none", text: "Timber moves only issues of example/timber, and #41 is of another repository on the Project." });
		const closed = issue("github", "7", { name: "Closed", category: "closed" }, "Done");
		const forward = moveChoices(closed, githubInputs({ support: { ok: true, support: "forward-only" } }));
		expect(forward.kind === "targets" && forward.targets.every(target => target.blocked === FORWARD_ONLY_MESSAGE)).toBe(true);
		// An open issue moves freely between options: a Project keeps no order Timber goes by.
		const back = moveChoices(open, githubInputs({ support: { ok: true, support: "forward-only" } }));
		expect(back.kind === "targets" && back.targets.every(target => target.blocked === null)).toBe(true);
	});
});

describe("columns and drops", () => {
	const choices = moveChoices(inReview, jiraInputs());
	const targets = choices.kind === "targets" ? choices.targets : [];

	test("every column is one status, the target of its name; any other column, such as No status, is none", () => {
		expect(targetIn({ label: "Done" }, targets)?.status.name).toBe("Done");
		expect(targetIn({ label: "in progress" }, targets)?.status.name).toBe("In Progress");
		expect(targetIn({ label: "In Review" }, targets)).toBeNull();
		expect(targetIn({ label: "No status" }, targets)).toBeNull();
	});

	test("the words around a move", () => {
		expect(describeNoDrop(inReview, "In progress", true)).toBe("TIM-88 is here.");
		expect(describeNoDrop(inReview, "Open", false)).toBe("TIM-88 cannot move to Open.");
		expect(describeMoved(issue("github", "41", { name: "Open", category: "open" }), "In review")).toBe("Moved #41 to In review.");
		expect(describeMoveButton(inReview)).toBe("Move to: TIM-88, now In Review");
		expect(describeMoveButton(issue("github", "42", { name: "Open", category: "open" }))).toBe("Move to: #42");
		expect(currentStatus(issue("github", "41", { name: "Open", category: "open" }, "Todo"))).toBe("Todo");
	});
});

describe("the board's moves", () => {
	test("a card shows in its new place while its move runs, and the line says how it went once done", () => {
		const target = { name: "Done", category: "closed" as const };
		const before: BoardMoves = { ...noMoves(), moveNote: { text: "old", failed: true } };
		const started = withMoveStarted(before, inReview.url, target);
		expect(started.moving).toEqual({ [inReview.url]: target });
		expect(started.moveNote).toBeNull();
		expect(withMovesShown([inReview], started.moving)[0]!.status).toEqual({ name: "Done", category: "closed" });
		const github = issue("github", "41", { name: "Open", category: "open" }, "Todo");
		expect(asMoving(github, { name: "Done", category: "closed" })).toMatchObject({ projectStatus: "Done", status: { name: "Open", category: "open" } });
		const ended = withMoveEnded(started, inReview.url, { text: "Moved.", failed: false });
		expect(ended.moving).toEqual({});
		expect(ended.moveNote).toEqual({ text: "Moved.", failed: false });
	});

	test("an issue's statuses are kept by tracker and key as Timber checks it, and read as reading while asked", () => {
		expect(moveStatusKey("jira", "tim-88")).toBe("move jira TIM-88");
		const key = moveStatusKey("jira", "TIM-88");
		const github = { repository: null, project: null };
		expect(moveInputs({ ...noMoves(), reading: [key] }, "jira", inReview, github, null).allowed).toBe("reading");
		expect(moveInputs({ ...noMoves(), reading: [] }, "jira", inReview, github, null).allowed).toBeUndefined();
	});

	test("Jira and Linear read each issue's statuses; GitHub only with a Project whose options the Board did not read", () => {
		expect(needsOwnStatuses("jira", null, null)).toBe(true);
		expect(needsOwnStatuses("linear", PROJECT, null)).toBe(true);
		expect(needsOwnStatuses("github", PROJECT, "example/5")).toBe(false);
		expect(needsOwnStatuses("github", null, "example/5")).toBe(true);
		expect(needsOwnStatuses("github", [], "example/5")).toBe(true);
		expect(needsOwnStatuses("github", null, null)).toBe(false);
	});

	test("a Jira or Linear board's statuses: learned once, kept in place, by category, and never forgotten on Refresh", () => {
		const listed = [{ name: "In Review", category: "in-progress" as const }, { name: "To Do", category: "open" as const }];
		const seen = withStatusesSeen(noMoves(), "linear", listed);
		expect(seen.trackerStatuses.linear).toEqual({ statuses: listed, ordered: false });
		// The first read of where an issue can move gives the tracker's own order, then those only listed.
		const LINEAR = [{ name: "Backlog", category: "open" as const }, { name: "Todo", category: "open" as const }, { name: "In Progress", category: "in-progress" as const }, { name: "Done", category: "closed" as const }];
		const read = withStatusesRead(seen, "linear", LINEAR);
		expect(read.trackerStatuses.linear!.statuses.map(status => status.name)).toEqual(["Backlog", "Todo", "In Progress", "Done", "In Review", "To Do"]);
		// After it, a read of another issue adds only what is new, after what is known: nothing shown moves.
		const again = withStatusesRead(read, "linear", [{ name: "Canceled", category: "closed" }, ...LINEAR.slice().reverse()]);
		expect(again.trackerStatuses.linear!.statuses.map(status => status.name)).toEqual(["Backlog", "Todo", "In Progress", "Done", "In Review", "To Do", "Canceled"]);
		expect(trackerStatuses(again.trackerStatuses.linear!.statuses, []).map(status => status.name)).toEqual(["Backlog", "Todo", "To Do", "In Progress", "In Review", "Done", "Canceled"]);
		expect(withMovesForgotten(again).trackerStatuses).toEqual(again.trackerStatuses);
		expect(withStatusesSeen(again, "linear", [{ name: "done", category: "closed" }]).trackerStatuses.linear!.statuses).toHaveLength(7);
	});

	test("the Board's statuses: a Project's options on GitHub, else those learned with those listed; GitHub moves only with a Project", () => {
		const board = { ...withStatusesSeen(noMoves(), "jira", [JIRA[3]!]), foundStatuses: PROJECT };
		expect(boardStatuses(board, "github", [])).toBe(PROJECT);
		expect(boardStatuses(board, "jira", [inReview])!.map(status => status.name)).toEqual(["In Review", "Done"]);
		expect(boardStatuses(board, "linear", [])).toEqual([]);
		expect(movesOn({ trackers: { ok: true, githubProject: "example/5" } }, "github")).toBe(true);
		expect(movesOn({ trackers: { ok: true, githubProject: null } }, "github")).toBe(false);
		expect(movesOn({ trackers: undefined }, "jira")).toBe(true);
	});

	test("a Refresh reads where issues move again, and which moves Timber makes unless it moves both ways", () => {
		const statuses = { [moveStatusKey("jira", "TIM-88")]: { ok: true as const, outcome: "found" as const, statuses: JIRA } };
		const both: BoardMoves = { ...noMoves(), moveSupport: { ok: true, support: "any-direction" }, moveStatuses: statuses };
		expect(withMovesForgotten(both)).toEqual({ ...both, moveStatuses: {} });
		for (const support of [{ ok: true as const, support: "forward-only" as const }, { ok: true as const, support: "unsupported" as const }, { ok: false as const, message: "Stopped." }]) {
			expect(withMovesForgotten({ ...both, moveSupport: support }).moveSupport).toBeUndefined();
		}
	});
});
