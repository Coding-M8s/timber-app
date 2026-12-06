import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { FIELD_PARTS_NOT_ASKED, type IssueUpdateResult, botEventUpdate, isIssueUpdate, issueUpdateArguments, issueUpdateCommand, readIssueUpdate } from "../src/shared/bots";
import {
	FORWARD_ONLY_MESSAGE, UNSUPPORTED_MOVES_MESSAGE, moveCommand, moveSupportArguments, moveUpdate, readMove, readMoveSupport,
} from "../src/shared/issue-moves";

/**
 * Moving an issue from the board (issue 631): the probe of which moves a
 * Timber makes, read from what real Timbers printed, and the update and
 * command of one move.
 */

const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "timber-app-bot", name), "utf8");

describe("readMoveSupport", () => {
	test("a Timber built from main answers the probe with a failed record, on every tracker: it moves both ways", () => {
		for (const tracker of ["github", "jira", "linear"]) {
			expect(readMoveSupport(fixture(`any-direction-probe-${tracker}-main.stdout`), "", 1)).toEqual({ ok: true, support: "any-direction" });
		}
	});

	test("Timber 0.4.0 rejects --any-direction with no record: it moves only forward", () => {
		expect(readMoveSupport("", fixture("unknown-any-direction-0.4.0.stderr"), 1)).toEqual({ ok: true, support: "forward-only" });
	});

	test("Timber 0.2.0 has no __app-issue-update: it cannot move at all", () => {
		expect(readMoveSupport("", fixture("unknown-issue-update-0.2.0.stderr"), 1)).toEqual({ ok: true, support: "unsupported" });
	});

	test("anything else is a failure, never a guess", () => {
		expect(readMoveSupport("", "Segmentation fault", 139)).toMatchObject({ ok: false, message: expect.stringContaining("The board cannot tell which moves this Timber makes.") });
		expect(readMoveSupport("not json", "", 1)).toMatchObject({ ok: false });
		expect(readMoveSupport(JSON.stringify({ schemaVersion: 2, outcome: "failed" }), "", 1)).toMatchObject({ ok: false });
		// Commander's words count only with nothing printed and exit 1.
		expect(readMoveSupport("", fixture("unknown-any-direction-0.4.0.stderr"), 0)).toMatchObject({ ok: false });
	});

	test("the probe asks for --any-direction without --status, with a key of the tracker's shape after --", () => {
		expect(moveSupportArguments("github")).toEqual(["__app-issue-update", "--tracker=github", "--any-direction", "--", "1"]);
		expect(moveSupportArguments("jira")).toEqual(["__app-issue-update", "--tracker=jira", "--any-direction", "--", "APP-1"]);
		expect(moveSupportArguments("linear")).toEqual(["__app-issue-update", "--tracker=linear", "--any-direction", "--", "APP-1"]);
	});
});

describe("one move", () => {
	test("its update carries --any-direction only when the Timber found has it", () => {
		expect(moveUpdate("jira", "In Progress", "any-direction")).toEqual({ tracker: "jira", status: "In Progress", anyDirection: true });
		expect(moveUpdate("jira", "In Progress", "forward-only")).toEqual({ tracker: "jira", status: "In Progress", anyDirection: false });
		expect(issueUpdateArguments("ENG-4", moveUpdate("linear", "Done", "forward-only"))).toEqual(["__app-issue-update", "--tracker=linear", "--status=Done", "--", "ENG-4"]);
		expect(issueUpdateArguments("ENG-4", moveUpdate("linear", "In Review", "any-direction"))).toEqual(["__app-issue-update", "--tracker=linear", "--status=In Review", "--any-direction", "--", "ENG-4"]);
	});

	test("its command is shown exactly as it runs", () => {
		expect(moveCommand("github", "41", "In review", "any-direction")).toBe("timber __app-issue-update --tracker=github --status=In review --any-direction -- 41");
		expect(moveCommand("jira", "TIM-90", "Done", "forward-only")).toBe("timber __app-issue-update --tracker=jira --status=Done -- TIM-90");
	});

	const detail = (outcome: "moved" | "already-there" | "already-further" | "not-asked") => ({ key: "TIM-90", tracker: "jira" as const, status: { outcome, name: "To Do" }, labels: { added: [], removed: [] }, comment: "not-asked" as const, fields: [], assignee: { outcome: "not-asked" as const, id: null }, ...FIELD_PARTS_NOT_ASKED });

	test("moved or already there went through; already further did not move, and says why; a failure says Timber's reason", () => {
		expect(readMove({ outcome: "updated", ...detail("moved") }, "TIM-90", "To Do")).toEqual({ moved: true });
		expect(readMove({ outcome: "updated", ...detail("already-there") }, "TIM-90", "To Do")).toEqual({ moved: true });
		expect(readMove({ outcome: "updated", ...detail("already-further") }, "TIM-90", "To Do")).toEqual({ moved: false, message: `TIM-90 was not moved to To Do: it is further along already. ${FORWARD_ONLY_MESSAGE}` });
		expect(readMove({ outcome: "updated", ...detail("not-asked") }, "TIM-90", "To Do")).toMatchObject({ moved: false });
		const failed: IssueUpdateResult = { outcome: "failed", reason: "failed", message: "timber __app-issue-update failed: No transition reaches To Do.", detail: null };
		expect(readMove(failed, "TIM-90", "To Do")).toEqual({ moved: false, message: "TIM-90 was not moved to To Do. timber __app-issue-update failed: No transition reaches To Do." });
	});

	test("a move sent to a Timber without --any-direction fails as unsupported with the board's words, and writes nothing", () => {
		const command = issueUpdateCommand("41", moveUpdate("github", "Todo", "any-direction"));
		expect(readIssueUpdate("", fixture("unknown-any-direction-0.4.0.stderr"), 1, command)).toEqual({ outcome: "failed", reason: "unsupported", message: `${FORWARD_ONLY_MESSAGE} Nothing was written.`, detail: null });
	});

	test("the messages name what each Timber can do", () => {
		expect(UNSUPPORTED_MOVES_MESSAGE).toBe("This Timber has no timber __app-issue-update, so the board cannot move issues. Timber 0.3.0 or newer can.");
		expect(FORWARD_ONLY_MESSAGE).toBe("This Timber moves an issue only forward, so a move back to an earlier status needs a Timber built from its main branch.");
	});
});

describe("anyDirection in an update", () => {
	test("must be a boolean when given", () => {
		expect(isIssueUpdate({ status: "Done", anyDirection: true })).toBe(true);
		expect(isIssueUpdate({ status: "Done", anyDirection: false })).toBe(true);
		expect(isIssueUpdate({ status: "Done", anyDirection: "yes" })).toBe(false);
	});

	test("bots' events never carry it, so their moves never go backward", () => {
		const settings = {
			tracker: "jira" as const,
			events: {
				claimed: { status: "In Progress", fields: {}, comment: null },
				pr: { status: "In Review", fields: {}, comment: "PR {pr_url}" },
				done: { status: "Done", fields: {}, comment: null },
			},
		};
		for (const event of ["pr", "done"] as const) {
			const update = botEventUpdate(settings, { bot: "fixer", key: "TIM-1", branch: "TIM-1-fix" }, event, { prUrl: "https://example.com/pr/1", machine: "laptop" });
			expect(update).not.toBeNull();
			expect(update).not.toHaveProperty("anyDirection");
			expect(issueUpdateArguments("TIM-1", update!)).not.toContain("--any-direction");
		}
	});
});
