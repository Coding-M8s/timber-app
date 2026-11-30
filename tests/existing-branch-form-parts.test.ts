import { describe, expect, test } from "bun:test";
import { type KeptWorktree, finishesCreation, succeededRun } from "../src/mainview/components/worktree-modes/existing-branch-form";
import type { ReportedWorktree } from "../src/shared/model";

const reported = (id: string, path: string): ReportedWorktree => ({ id, path, branch: "feat/thing" });
const made = reported("w1", "/work/timber-worktrees/feat-thing");
const kept = (created: boolean, worktree = made): KeptWorktree => ({ worktree, created, workflow: null });

describe("finishesCreation", () => {
	test("opening again the worktree an earlier run made finishes it, by identity or by path", () => {
		expect(finishesCreation(kept(true), made)).toBe(true);
		expect(finishesCreation(kept(true), reported("other", made.path))).toBe(true);
		expect(finishesCreation(kept(true), reported(made.id, "/elsewhere"))).toBe(true);
	});

	test("nothing kept, a kept worktree this dialog did not make, no report, or another worktree finishes nothing", () => {
		expect(finishesCreation(null, made)).toBe(false);
		expect(finishesCreation(kept(false), made)).toBe(false);
		expect(finishesCreation(kept(true), null)).toBe(false);
		expect(finishesCreation(kept(true), reported("w2", "/elsewhere"))).toBe(false);
	});
});

describe("succeededRun", () => {
	test("a worktree Timber created is reported as created, with its workflow", () => {
		const run = succeededRun({ worktree: made, created: true }, true, made, "review");
		expect(run.outcome).toEqual({ ok: true, toast: expect.stringContaining("Created worktree ") });
		expect(run.created).toBe(made);
		expect(run.setup).toBe(made);
		expect(run.workflow).toBe("review");
		expect("startedToast" in run).toBe(false);
	});

	test("a worktree that was there is only opened, and never created", () => {
		const run = succeededRun({ worktree: made, created: false }, false, null, null);
		expect(run.outcome).toEqual({ ok: true, toast: expect.stringContaining("Its worktree was already there.") });
		expect(run.created).toBeNull();
		expect(run.setup).toBeNull();
		expect("startedToast" in run).toBe(false);
	});

	test("finishing a worktree this dialog made says setup started, once setup runs", () => {
		const run = succeededRun({ worktree: made, created: false }, true, made, null);
		expect(run.created).toBe(made);
		expect(run.startedToast).toStartWith("Setup started in ");
		expect("startedToast" in succeededRun({ worktree: made, created: false }, true, null, null)).toBe(false);
	});
});
