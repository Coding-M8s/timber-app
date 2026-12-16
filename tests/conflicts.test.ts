import { describe, expect, test } from "bun:test";
import { answerMockFinish, conflictedSample } from "../src/mainview/engine/mock-file-changes";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { finishArguments, resolveCommands, settleFinish } from "../src/shared/conflicts";
import { parseStatus } from "../src/shared/file-changes";

const ONE = "1".repeat(40);
const NONE = "0".repeat(40);

describe("a conflict's sides and commands (issue 817)", () => {
	test("are read from the status: which side has the file, and a submodule", () => {
		const record = (xy: string, modes: string, path: string) => `u ${xy} N... ${modes} ${ONE} ${ONE} ${NONE} ${path}\0`;
		const files = parseStatus([
			record("UU", "100644 100644 100644 100644", "both"), record("UD", "100644 100644 000000 100644", "gone there"),
			record("DU", "100644 000000 100755 100644", "gone here"), record("DD", "100644 000000 000000 000000", "renamed twice"), record("UU", "160000 160000 160000 160000", "module"),
		].join(""));
		expect(files.map(file => [file.path, file.conflict])).toEqual([
			["both", { ours: true, theirs: true, submodule: false }], ["gone there", { ours: true, theirs: false, submodule: false }],
			["gone here", { ours: false, theirs: true, submodule: false }], ["renamed twice", { ours: false, theirs: false, submodule: false }],
			["module", { ours: true, theirs: true, submodule: true }],
		]);
		expect(files.map(file => ["ours", "theirs"].map(side => {
			const plan = resolveCommands(file, side as "ours" | "theirs");
			return plan.ok ? plan.commands.map(command => command.args[0]).join("+") : "refused";
		}))).toEqual([["checkout+add", "checkout+add"], ["checkout+add", "rm"], ["rm", "checkout+add"], ["rm", "rm"], ["refused", "refused"]]);
	});

	test("Continue's end is read from where Git stands, not from its exit code", () => {
		const failed = { outcome: "failed", command: "git rebase --continue", message: "CONFLICT" } as const;
		const written = { outcome: "written", command: "git rebase --continue" } as const;
		const at = (operation: "rebase" | null, conflicts: number) => ({ operation, conflicts, truncated: false });
		expect(settleFinish("continue", written, at(null, 0)).outcome).toBe("finished");
		expect(settleFinish("continue", failed, at("rebase", 2))).toEqual({ outcome: "stopped", command: failed.command, conflicts: 2, message: "CONFLICT" });
		expect(settleFinish("continue", written, at("rebase", 0)).outcome).toBe("stopped");
		expect(settleFinish("continue", failed, at("rebase", 0))).toEqual(failed);
		// Git failed and left nothing in progress: never told as finished.
		expect(settleFinish("continue", failed, at(null, 0))).toMatchObject({ outcome: "failed", message: expect.stringMatching(/^CONFLICT\n.*nothing is in progress now/) });
		// An Abort that failed with a file still in conflict did not go on.
		expect(settleFinish("abort", failed, at("rebase", 1))).toEqual(failed);
	});
});

describe("the mock engine resolves and finishes as the main process decides", () => {
	test("a kept side is staged, Continue waits for it, and Abort clears what was resolved", async () => {
		const engine = createMockEngine(sampleRepositories);
		const { path: repository, worktrees } = sampleRepositories[0]!;
		const place = { repository, worktree: worktrees[2]!.path };
		engine.setFileChanges(place.worktree, [conflictedSample("src/a.ts")]);
		engine.setOperation(place.worktree, "rebase");
		const read = async () => {
			const answer = await engine.readFileChanges({ ...place, compare: "uncommitted" });
			if (answer.outcome !== "read") throw new Error("not read");
			return answer;
		};
		const conflict = (await read()).files.find(file => file.area === "conflicted")!;
		const plan = resolveCommands(conflict, "ours");
		if (!plan.ok) throw new Error(plan.message);
		const request = { ...place, path: conflict.path, side: "ours" as const, version: conflict.version, shown: plan.commands.map(command => command.args) };
		const finish = (action: "continue" | "abort") => engine.finishOperation({ ...place, operation: "rebase", action, shown: finishArguments("rebase", action) });
		expect(await finish("continue")).toMatchObject({ outcome: "refused", message: "1 file is still in conflict. Nothing was continued." });
		expect(await engine.resolveConflict({ ...request, version: "old" })).toMatchObject({ outcome: "refused" });
		expect(await engine.resolveConflict({ ...request, worktree: "/elsewhere" })).toMatchObject({ outcome: "refused", message: expect.stringContaining("Nothing was resolved.") });
		expect(await engine.resolveConflict(request)).toMatchObject({ outcome: "written" });
		expect((await read()).files.find(file => file.path === conflict.path)).toMatchObject({ area: "staged", kind: "modified" });
		expect(await finish("abort")).toMatchObject({ outcome: "finished" });
		const after = await read();
		expect([after.operation, after.files.filter(file => file.area === "staged" || file.area === "conflicted")]).toEqual([null, []]);

		expect(answerMockFinish([], { ...place, operation: "rebase", action: "abort", shown: ["rebase", "--skip"] }, "rebase").result).toMatchObject({ outcome: "refused" });
	});
});
