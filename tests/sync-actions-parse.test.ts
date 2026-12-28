import { describe, expect, test } from "bun:test";
import { parseBranchSync } from "../src/shared/git-parse";
import type { SyncState } from "../src/shared/model";
import {
	SYNC_ACTION_KINDS, applicableSyncActions, describeSyncStep, isSyncActionKind, suggestsAlign, suggestsForcePush, readPullRuns, readSyncRefusal, syncActionApplies, syncActionSteps, syncNotRun, syncTargetOf,
} from "../src/shared/sync-actions";

const target = { remote: "origin", upstreamRef: "refs/remotes/origin/feat/login" };
const worktreePath = "/work/app-worktrees/feat-login";
const tracking = (ahead: number, behind: number, extra: Partial<Extract<SyncState, { kind: "tracking" }>> = {}): SyncState => ({
	kind: "tracking", upstream: "origin/feat/login", ahead, behind, ...target, ...extra,
});

describe("parseBranchSync, for sync actions", () => {
	test("keeps the remote and the upstream's full ref of a remote-tracking upstream", () => {
		const output = `${["refs/heads/feat/login", "origin/feat/login", "behind 2", "refs/remotes/origin/feat/login", "origin"].join("\0")}\n`;
		expect(parseBranchSync(output).get("feat/login")).toEqual(tracking(0, 2));
	});

	test("leaves them out for an upstream that is another local branch", () => {
		const output = `${["refs/heads/topic", "main", "behind 1", "refs/heads/main", "."].join("\0")}\n`;
		expect(parseBranchSync(output).get("topic")).toEqual({ kind: "tracking", upstream: "main", ahead: 0, behind: 1 });
	});
});

describe("the sync action table", () => {
	test("knows pull, push, align, and force push, and nothing else", () => {
		expect(SYNC_ACTION_KINDS).toEqual(["pull", "push", "align", "force-push"]);
		expect(isSyncActionKind("force-push")).toBe(true);
		expect(isSyncActionKind("pull")).toBe(true);
		expect(isSyncActionKind("push")).toBe(true);
		expect(isSyncActionKind("align")).toBe(true);
		expect(isSyncActionKind("shove")).toBe(false);
		expect(isSyncActionKind(undefined)).toBe(false);
	});

	test("pull is a fetch of the remote, then a fast-forward to the upstream's full ref, never a merge commit or an autostash", () => {
		const steps = syncActionSteps("pull", target, worktreePath);
		expect(steps).toEqual([
			{ program: "git", args: ["fetch", "origin"], network: true },
			{ program: "git", args: ["merge", "--ff-only", "--no-autostash", "refs/remotes/origin/feat/login"], network: false },
		]);
		expect(steps.map(describeSyncStep)).toEqual(["git fetch origin", "git merge --ff-only --no-autostash refs/remotes/origin/feat/login"]);
	});

	test("align is a fetch, the backup of the branch's own commits when it has some, then a reset that keeps uncommitted changes", () => {
		const align = { ...target, branch: "feat/login", commit: "a".repeat(40), backup: null };
		expect(syncActionSteps("align", align, worktreePath).map(describeSyncStep)).toEqual(["git fetch origin", "git reset --keep refs/remotes/origin/feat/login"]);
		expect(syncActionSteps("align", { ...align, backup: "backup/feat/login-20261228-101112" }, worktreePath).map(describeSyncStep)).toEqual([
			"git fetch origin",
			"git branch --no-track backup/feat/login-20261228-101112 refs/heads/feat/login",
			"git reset --keep refs/remotes/origin/feat/login",
		]);
		expect(syncActionSteps("align", target, worktreePath)).toEqual([]);
	});

	test("force push is one Timber step with the full lease, none without one, and a push never takes it", () => {
		const forced = { ...target, branch: "feat/login", commit: "a".repeat(40), lease: "b".repeat(40) };
		expect(syncActionSteps("force-push", forced, worktreePath).map(describeSyncStep)).toEqual([`timber publish --force-with-lease=${"b".repeat(40)} --result-file <temporary file> -- ${worktreePath}`]);
		expect(syncActionSteps("force-push", target, worktreePath)).toEqual([]);
		expect(syncActionSteps("push", forced, worktreePath).map(describeSyncStep)).toEqual([`timber publish --result-file <temporary file> -- ${worktreePath}`]);
	});

	test("force push applies to a diverged branch that may be replaced, and is suggested only when it was rewritten here", () => {
		const may = (extra: Partial<Extract<SyncState, { kind: "tracking" }>> = {}, ahead = 1, behind = 1): SyncState => ({ ...tracking(ahead, behind), forcePushable: true, ...extra } as SyncState);
		const states = [may(), may({ rewrittenBy: "you" }), may({ rewrittenBy: "them" }), tracking(1, 1), may({}, 1, 0), may({}, 0, 1), null];
		expect(states.map(sync => syncActionApplies("force-push", sync))).toEqual([true, true, true, false, false, false, false]);
		expect(states.map(suggestsForcePush)).toEqual([false, true, false, false, false, false, false]);
	});

	test("align applies to a diverged branch, whoever rewrote it, and is suggested only when someone else did", () => {
		const by = (rewrittenBy: "them" | "you", ahead = 1, behind = 1): SyncState => ({ ...tracking(ahead, behind), rewrittenBy } as SyncState);
		expect([tracking(1, 1), by("them"), by("you"), by("them", 1, 0)].map(sync => syncActionApplies("align", sync))).toEqual([true, true, true, true]);
		expect([tracking(1, 1), by("them"), by("you"), by("them", 1, 0)].map(suggestsAlign)).toEqual([false, true, false, true]);
		expect([tracking(0, 2), tracking(2, 0), tracking(0, 0), { kind: "gone", upstream: "origin/x" } as SyncState, null].map(sync => syncActionApplies("align", sync))).toEqual([false, false, false, false, false]);
		// An upstream that only dropped commits: a push would bring them back.
		expect(syncActionApplies("push", by("them", 1, 0))).toBe(false);
		expect(syncActionApplies("push", tracking(1, 0))).toBe(true);
	});

	test("shows a remote or a ref with a space quoted, while the arguments keep it as it is", () => {
		const [fetchStep] = syncActionSteps("pull", { remote: "my remote", upstreamRef: "refs/remotes/my remote/main" }, worktreePath);
		expect(fetchStep!.args).toEqual(["fetch", "my remote"]);
		expect(describeSyncStep(fetchStep!)).toBe("git fetch 'my remote'");
	});

	test("push is one Timber command, timber publish, with a result file and the worktree's path after --", () => {
		const steps = syncActionSteps("push", target, worktreePath);
		expect(steps).toEqual([{ program: "timber", args: ["publish", "--result-file", "<temporary file>", "--", worktreePath], network: true }]);
		expect(steps.map(describeSyncStep)).toEqual([`timber publish --result-file <temporary file> -- ${worktreePath}`]);
		// A path that starts with a dash stays one argument after --, and is quoted when shown.
		const [dashed] = syncActionSteps("push", target, "-my tree");
		expect(dashed!.args.slice(-2)).toEqual(["--", "-my tree"]);
		expect(describeSyncStep(dashed!)).toBe("timber publish --result-file <temporary file> -- '-my tree'");
	});

	test("push is offered only when ahead and not behind, with an upstream on a remote that was not rewritten", () => {
		expect(syncActionApplies("push", tracking(2, 0))).toBe(true);
		expect(applicableSyncActions(tracking(2, 0))).toEqual(["push"]);
		const notOffered: (SyncState | null)[] = [
			tracking(0, 0),
			tracking(0, 3),
			// Diverged: Timber would refuse, and Rebase is the way on.
			tracking(1, 3),
			tracking(2, 0, { forcePushed: { at: 1 } }),
			{ kind: "gone", upstream: "origin/feat/login" },
			{ kind: "unpublished" },
			{ kind: "tracking", upstream: "main", ahead: 1, behind: 0 },
			null,
		];
		for (const sync of notOffered) expect(syncActionApplies("push", sync)).toBe(false);
	});

	test("pull is offered only when behind and not ahead, with an upstream on a remote that was not rewritten", () => {
		expect(syncActionApplies("pull", tracking(0, 3))).toBe(true);
		expect(applicableSyncActions(tracking(0, 3))).toEqual(["pull"]);
		const notOffered: (SyncState | null)[] = [
			tracking(0, 0),
			tracking(0, 3, { forcePushed: { at: 1 } }),
			{ kind: "gone", upstream: "origin/feat/login" },
			{ kind: "unpublished" },
			// An upstream that is a local branch, or one Git did not name a remote for.
			{ kind: "tracking", upstream: "main", ahead: 0, behind: 1 },
			null,
		];
		for (const sync of notOffered) expect(applicableSyncActions(sync)).toEqual([]);
		// Diverged: Rebase or Align is the way on.
		expect(applicableSyncActions(tracking(1, 3))).toEqual(["align"]);
		// Ahead and not behind is Push's, never Pull's.
		expect(syncActionApplies("pull", tracking(2, 0))).toBe(false);
	});

	test("a target is only one the commands can use as they are", () => {
		expect(syncTargetOf(tracking(0, 1))).toEqual(target);
		expect(syncTargetOf(tracking(0, 1, { remote: "--upload-pack=evil", upstreamRef: "refs/remotes/--upload-pack=evil/x" }))).toBeNull();
		expect(syncTargetOf(tracking(0, 1, { upstreamRef: "refs/remotes/upstream/feat/login" }))).toBeNull();
		expect(syncTargetOf(tracking(0, 1, { upstreamRef: "refs/heads/feat/login" }))).toBeNull();
		expect(syncTargetOf({ kind: "unpublished" })).toBeNull();
	});
});

describe("reading a pull", () => {
	const ok = { exitCode: 0, stdout: "", stderr: "" };
	const AT = 1_700_000_000_000;

	test("done, with or without a move", () => {
		expect(readPullRuns(target, { fetch: ok, merge: ok, moved: true }, AT)).toEqual({ outcome: "done", action: "pull", moved: true, fetchFailure: null });
		expect(readPullRuns(target, { fetch: ok, merge: { ...ok, stdout: "Already up to date.\n" }, moved: false }, AT)).toMatchObject({ outcome: "done", moved: false });
	});

	test("done on the last fetched commits when the fetch failed, with Git's words for why and no password", () => {
		const fetch = { exitCode: 128, stdout: "", stderr: "fatal: unable to access 'https://sam:secret@example.com/x.git/': Could not resolve host: example.com\n" };
		const result = readPullRuns(target, { fetch, merge: ok, moved: true }, AT);
		expect(result).toMatchObject({ outcome: "done", moved: true, fetchFailure: { kind: "offline", at: AT } });
		if (result.outcome !== "done") throw new Error("unreachable");
		expect(result.fetchFailure!.message).toContain("Could not resolve host");
		expect(result.fetchFailure!.message).not.toContain("secret");
	});

	test("refused when diverged, with Git's message and the command that refused", () => {
		const merge = { exitCode: 128, stdout: "", stderr: "hint: Diverging branches can't be fast-forwarded, you need to either:\nfatal: Not possible to fast-forward, aborting.\n" };
		const result = readPullRuns(target, { fetch: ok, merge, moved: false }, AT);
		expect(result).toMatchObject({ outcome: "refused", reason: "diverged", fetchFailure: null });
		if (result.outcome !== "refused") throw new Error("unreachable");
		expect(result.failure).toMatchObject({ command: "git merge --ff-only --no-autostash refs/remotes/origin/feat/login", diagnostic: "fatal: Not possible to fast-forward, aborting." });
		expect(result.failure.output?.text).toContain("Diverging branches");
	});

	test("refused when local changes would be overwritten", () => {
		const merge = { exitCode: 1, stdout: "Updating 1111111..2222222\n", stderr: "error: Your local changes to the following files would be overwritten by merge:\n\treadme.md\nPlease commit your changes or stash them before you merge.\nAborting\n" };
		const result = readPullRuns(target, { fetch: ok, merge, moved: false }, AT);
		expect(result).toMatchObject({ outcome: "refused", reason: "local-changes" });
		if (result.outcome !== "refused") throw new Error("unreachable");
		expect(result.failure.diagnostic).toBe("error: Your local changes to the following files would be overwritten by merge:");
	});

	test("failed when Git did not finish", () => {
		expect(readPullRuns(target, { fetch: ok, merge: { exitCode: null, stdout: "", stderr: "" }, moved: false }, AT)).toMatchObject({ outcome: "failed", ran: true });
	});

	test("refusal reasons from Git's words", () => {
		expect(readSyncRefusal("fatal: Not possible to fast-forward, aborting.")).toBe("diverged");
		expect(readSyncRefusal("error: The following untracked working tree files would be overwritten by merge:")).toBe("local-changes");
		expect(readSyncRefusal("fatal: Unable to create '/x/.git/index.lock': File exists.")).toBeNull();
	});

	test("any other stop is a failure that may have changed files, never a promise that nothing changed", () => {
		const merge = { exitCode: 128, stdout: "Updating 1111111..2222222\n", stderr: "error: unable to unlink old 'src/app.ts': Permission denied\n" };
		const result = readPullRuns(target, { fetch: ok, merge, moved: false }, AT);
		expect(result).toMatchObject({ outcome: "failed", action: "pull", ran: true });
		if (result.outcome !== "failed") throw new Error("unreachable");
		expect(result.failure.diagnostic).toBe("error: unable to unlink old 'src/app.ts': Permission denied. Check the worktree before trying again.");
		expect(result.failure.command).toBe("git merge --ff-only --no-autostash refs/remotes/origin/feat/login");
	});

	test("a refusal from before anything ran says so", () => {
		expect(syncNotRun("pull", "No upstream.")).toEqual({ outcome: "failed", action: "pull", ran: false, failure: { command: null, diagnostic: "No upstream. Nothing was run.", output: null } });
	});
});
