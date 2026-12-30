import { describe, expect, test } from "bun:test";
import { COMMIT_COMMAND_LINE } from "../src/shared/commit-staged";
import type { BaseComparison, ChangeArea, FileChange } from "../src/shared/file-changes";
import { describeGitCommand, indexCommand } from "../src/shared/index-writes";
import type { Worktree } from "../src/shared/model";
import type { SyncConfirmSetting } from "../src/shared/sync-confirm-setting";
import { type SyncActionResult, describeSyncStep, syncActionSteps } from "../src/shared/sync-actions";
import { sampleRepositories } from "../src/mainview/engine/mock";
import {
	TOO_LARGE, type ReadChanges, asksFirst, commitPlan, runCommit, runSync, commitRows, committedNote, isTicked, syncButtons, syncOutcome, syncSheet, toggle, toneClass,
} from "../src/phone/commit-plan";

const place = { repository: "/work/timber", worktree: "/work/timber-worktrees/feat" };
const none: ReadonlySet<string> = new Set();

const file = (area: ChangeArea, path: string): FileChange =>
	({ area, kind: "modified", path, previousPath: null, added: 1, removed: 0, version: "" });
const base: BaseComparison = { usable: false, reason: "No base." };
const read = (files: FileChange[], rest: Partial<ReadChanges> = {}): ReadChanges =>
	({ outcome: "read", files, more: false, compared: "uncommitted", base, hasCommit: true, operation: null, detached: false, ...rest });

const staged = file("staged", "src/a.ts");
const unstaged = file("unstaged", "src/b.ts");
const untracked = file("untracked", "src/c.ts");
const keyOf = (area: ChangeArea, path: string) => commitRows([file(area, path)])[0]!.key;

describe("the Commit screen's rows and boxes", () => {
	test("one row per file that takes a box, with its box on as the index is, and its group", () => {
		const rows = commitRows([unstaged, staged, untracked, file("base", "README.md")]);
		expect(rows.map(row => [row.file.path, row.staged, row.group])).toEqual([
			["src/a.ts", true, "Staged"], ["src/b.ts", false, "Unstaged"], ["src/c.ts", false, "Untracked"],
		]);
		expect(rows.map(row => isTicked(row, none))).toEqual([true, false, false]);
	});

	test("a nested repository takes no box, as it is never staged (issue 1586)", () => {
		expect(commitRows([untracked, file("untracked", "clone/")]).map(row => row.file.path)).toEqual(["src/c.ts"]);
	});

	test("a file in two groups has a row in each", () => {
		const rows = commitRows([file("staged", "src/a.ts"), file("unstaged", "src/a.ts")]);
		expect(rows.map(row => row.group)).toEqual(["Staged", "Unstaged"]);
		expect(new Set(rows.map(row => row.key)).size).toBe(2);
	});

	test("ticking turns a box the other way, and ticking again puts it back", () => {
		const [row] = commitRows([unstaged]);
		const once = toggle(none, row!.key);
		expect(isTicked(row!, once)).toBe(true);
		expect(isTicked(row!, toggle(once, row!.key))).toBe(false);
		expect(once.size).toBe(1);
		expect(none.size).toBe(0);
	});
});

describe("the plan for the boxes", () => {
	test("ticking a file builds git add, and the commands end with the commit line, as the desktop's builders say", () => {
		const plan = commitPlan(place, read([staged, unstaged]), new Set([keyOf("unstaged", "src/b.ts")]), "Add b");
		expect(plan.stage?.request).toEqual({ ...place, files: [{ area: "unstaged", path: "src/b.ts", previousPath: null }], shown: ["add", "--", "src/b.ts"] });
		expect(plan.unstage).toBeNull();
		expect(plan.commands).toEqual([describeGitCommand(indexCommand("stage", [{ area: "unstaged", path: "src/b.ts", previousPath: null }], true)), COMMIT_COMMAND_LINE]);
		expect(plan.commands[0]).toBe("git add -- src/b.ts");
		expect(plan.commit).toEqual({ ...place, message: "Add b", shown: ["commit", "-F", "-"] });
		expect(plan.blocker).toBeNull();
	});

	test("unticking a staged file builds git restore --staged, and git rm --cached -f before the first commit", () => {
		const target = [{ area: "staged", path: "src/a.ts", previousPath: null }] as const;
		const off = new Set([keyOf("staged", "src/a.ts")]);
		const plan = commitPlan(place, read([staged, unstaged]), new Set([...off, keyOf("unstaged", "src/b.ts")]), "x");
		expect(plan.commands).toEqual(["git add -- src/b.ts", "git restore --staged -- src/a.ts", COMMIT_COMMAND_LINE]);
		expect(plan.unstage?.command).toEqual(indexCommand("unstage", target, true));
		const first = commitPlan(place, read([staged, unstaged], { hasCommit: false }), off, "x");
		expect(first.commands[0]).toBe("git rm --cached -f -- src/a.ts");
		expect(first.commands[0]).toBe(describeGitCommand(indexCommand("unstage", target, false)));
	});

	test("a file staged in part whose Unstaged row is ticked is staged whole, so unticking its Staged row adds no unstage", () => {
		const rows = [file("staged", "src/a.ts"), file("unstaged", "src/a.ts")];
		const ticked = new Set([keyOf("staged", "src/a.ts"), keyOf("unstaged", "src/a.ts")]);
		const plan = commitPlan(place, read(rows), ticked, "Add a");
		expect(plan.commands).toEqual(["git add -- src/a.ts", COMMIT_COMMAND_LINE]);
		expect(plan.unstage).toBeNull();
		expect(plan.blocker).toBeNull();
	});

	test("a request too large for one message turns Commit off with its reason", () => {
		const many = Array.from({ length: 2000 }, (_, index) => file("untracked", `src/generated/a-rather-long-folder-name/file-${index}.ts`));
		const plan = commitPlan(place, read(many), new Set(commitRows(many).map(row => row.key)), "Add them");
		expect(plan.blocker).toBe(TOO_LARGE);
		expect(commitPlan(place, read([staged]), none, "x".repeat(60_000)).blocker).toBe(TOO_LARGE);
		expect(commitPlan(place, read(many.slice(0, 20)), new Set(commitRows(many.slice(0, 20)).map(row => row.key)), "Add them").blocker).toBeNull();
	});

	test("with nothing ticked since, only the commit line is shown", () => {
		const plan = commitPlan(place, read([staged]), none, "Fix");
		expect([plan.stage, plan.unstage, plan.commands]).toEqual([null, null, [COMMIT_COMMAND_LINE]]);
		expect(plan.blocker).toBeNull();
	});

	test("each reason Commit may not run comes out as the desktop's own words", () => {
		const blocker = (changes: ReadChanges, message = "Fix") => commitPlan(place, changes, none, message).blocker;
		expect(blocker(read([staged], { operation: "merge" }))).toBe("A merge is in progress. Finish it, then commit.");
		expect(blocker(read([staged], { operation: "rebase" }))).toBe("A rebase is in progress. Finish it, then commit.");
		expect(blocker(read([staged], { detached: true }))).toBe("HEAD is detached, so there is no branch to commit on. Commit in the terminal.");
		expect(blocker(read([unstaged]))).toBe("Nothing is staged. Stage the files to commit first.");
		expect(blocker(read([staged]), "  \n ")).toBe("Write a commit message first.");
	});

	test("more files than listed, with none staged, does not say nothing is staged", () => {
		expect(commitPlan(place, read([unstaged], { more: true }), none, "Fix").blocker).toBeNull();
		expect(commitPlan(place, read([unstaged], { more: true }), none, "").blocker).toBe("Write a commit message first.");
	});

	test("the note after a commit names the first line only", () => {
		expect(committedNote("Add the lookup\n\nIt reads the issue.")).toBe("Committed “Add the lookup”.");
		expect(committedNote("\n  Fix it  \r\nmore")).toBe("Committed “Fix it”.");
	});
});

const worktreeWith = (sync: Worktree["sync"]): Worktree => ({ ...sampleRepositories[0]!.worktrees[1]!, sync });
const tracking = (ahead: number, behind: number): Worktree["sync"] => ({ kind: "tracking", upstream: "origin/x", remote: "origin", upstreamRef: "refs/remotes/origin/x", ahead, behind });
const labels = (sync: Worktree["sync"]) => syncButtons(worktreeWith(sync)).map(button => [button.action, button.label]);

describe("Pull and Push", () => {
	test("Pull shows only when behind, Push when ahead, Publish when unpublished with commits, none otherwise", () => {
		expect(labels(tracking(0, 2))).toEqual([["pull", "Pull"]]);
		expect(labels(tracking(2, 0))).toEqual([["push", "Push"]]);
		// Diverged: the desktop offers neither, Rebase is the way on.
		expect(labels(tracking(2, 1))).toEqual([]);
		expect(labels({ kind: "unpublished", unpushed: 1 })).toEqual([["push", "Publish"]]);
		expect(labels({ kind: "unpublished", unpushed: 0 })).toEqual([]);
		expect(labels(tracking(0, 0))).toEqual([]);
		expect(labels(null)).toEqual([]);
	});

	test("a sheet shows the desktop's own steps and sends the same target", () => {
		const worktree = worktreeWith(tracking(2, 0));
		const sheet = syncSheet("push", "/work/timber", worktree, "Push")!;
		expect(sheet.request).toMatchObject({ action: "push", repository: "/work/timber", worktree: worktree.path });
		expect(sheet.commands).toEqual(syncActionSteps("push", sheet.request.target, worktree.path).map(describeSyncStep));
		expect(sheet.title.startsWith("Push ")).toBe(true);
		expect(syncSheet("pull", "/work/timber", worktreeWith(null), "Pull")).toBeNull();
	});

	test("Pull asks first by the desktop's setting, and Push always does", () => {
		const asking: SyncConfirmSetting = { ask: true, skip: [] };
		const skipped: SyncConfirmSetting = { ask: true, skip: ["/work/timber"] };
		const never: SyncConfirmSetting = { ask: false, skip: [] };
		expect(asksFirst("pull", asking, "/work/timber")).toBe(true);
		expect(asksFirst("pull", skipped, "/work/timber")).toBe(false);
		expect(asksFirst("pull", skipped, "/work/other")).toBe(true);
		expect(asksFirst("pull", never, "/work/timber")).toBe(false);
		for (const setting of [asking, skipped, never]) expect(asksFirst("push", setting, "/work/timber")).toBe(true);
	});

	test("the outcome: done tells it as the desktop's toast, refused its note and Git's words, failed Git's words", () => {
		const worktree = worktreeWith(tracking(2, 0));
		const label = syncSheet("push", "/work/timber", worktree, "Push")!.title.slice("Push ".length);
		const failure = { command: "git pull", diagnostic: "It did not fast-forward.", output: { text: "fatal: not possible", truncated: false } } as never;
		const done: SyncActionResult = { outcome: "done", action: "push", moved: true, fetchFailure: null };
		expect(syncOutcome(worktree, done)).toEqual({ tone: "done", text: `Pushed ${label} to origin/x.` });
		const refused: SyncActionResult = { outcome: "refused", action: "pull", reason: "local-changes", fetchFailure: null, failure };
		const told = syncOutcome(worktree, refused);
		expect(told.tone).toBe("refused");
		expect(told.text).toContain("Commit or put away the changes Git names");
		expect(told.text).toContain("It did not fast-forward.\nfatal: not possible");
		const failed: SyncActionResult = { outcome: "failed", action: "push", ran: true, failure };
		expect(syncOutcome(worktree, failed)).toEqual({ tone: "failed", text: "It did not fast-forward.\nfatal: not possible" });
	});

	test("a refusal is drawn in its own words, and only a failure as an error", () => {
		expect(toneClass("done")).toBe("commit-note");
		expect(toneClass("refused")).toBe("commit-refused");
		expect(toneClass("failed")).toBe("commit-problem");
	});
});

describe("running the plan and an action", () => {
	const ticked = new Set([keyOf("staged", "src/a.ts"), keyOf("unstaged", "src/b.ts")]);
	const plan = commitPlan(place, read([staged, unstaged]), ticked, "Add b\n\nbody");
	const asked: string[] = [];
	const engine = (answers: { stage?: unknown; unstage?: unknown; commit?: unknown }) => ({
		stageFiles: async () => (asked.push("stage"), (answers.stage ?? { outcome: "written", command: "git add" }) as never),
		unstageFiles: async () => (asked.push("unstage"), (answers.unstage ?? { outcome: "written", command: "git restore" }) as never),
		commitStaged: async () => {
			asked.push("commit");
			if (answers.commit instanceof Error) throw answers.commit;
			return (answers.commit ?? { outcome: "committed", command: "git commit", commit: "abc", short: "abc" }) as never;
		},
	});

	test("stages, unstages, then commits, and says the subject", async () => {
		asked.length = 0;
		expect(await runCommit(engine({}), plan, "Add b\n\nbody")).toEqual({ outcome: "committed", note: "Committed “Add b”." });
		expect(asked).toEqual(["stage", "unstage", "commit"]);
	});

	test("stops at the first step that does not work, and an error stops it in its own words", async () => {
		asked.length = 0;
		expect(await runCommit(engine({ stage: { outcome: "refused", message: "not listed" } }), plan, "x")).toEqual({ outcome: "stopped", problem: "not listed" });
		expect(asked).toEqual(["stage"]);
		expect(await runCommit(engine({ commit: { outcome: "failed", command: "git commit", message: "hook failed" } }), plan, "x")).toEqual({ outcome: "stopped", problem: "hook failed" });
		expect(await runCommit(engine({ commit: new Error("Timber did not say how it ended") }), plan, "x")).toEqual({ outcome: "stopped", problem: "Timber did not say how it ended" });
		const none = commitPlan(place, read([staged]), new Set(), "x");
		asked.length = 0;
		expect(await runCommit(engine({}), none, "x")).toMatchObject({ outcome: "committed" });
		expect(asked).toEqual(["commit"]);
	});

	test("an action tells how it ended, and an error is a failure in its own words", async () => {
		const worktree = { ...sampleRepositories[0]!.worktrees[1]!, sync: { kind: "tracking", upstream: "origin/x", remote: "origin", upstreamRef: "refs/remotes/origin/x", ahead: 0, behind: 2 } } as Worktree;
		const request = syncSheet("pull", "/r", worktree, "Pull")!.request;
		const done: SyncActionResult = { outcome: "done", action: "pull", moved: true, fetchFailure: null };
		expect((await runSync({ runSyncAction: async () => done }, worktree, request)).tone).toBe("done");
		expect(await runSync({ runSyncAction: async () => { throw new Error("Not connected to Timber."); } }, worktree, request)).toEqual({ tone: "failed", text: "Not connected to Timber." });
	});
});
