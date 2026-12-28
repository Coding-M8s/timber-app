import { describe, expect, test } from "bun:test";
import { backupBranchName, isBackupBranchOf } from "../src/shared/backup-branch";
import {
	canSyncBase, describeBaseStep, isShortHash, parseBaseRefs, readBaseText, readHashBase, syncBaseSteps, undoSyncBaseSteps,
} from "../src/shared/base-ref";
import {
	blocksCreate, currentRead, describeBaseRead, isPending, describeSynced, newWorktreeCommand, newWorktreeFrom, syncBaseOffer, withBaseArgument,
} from "../src/mainview/base-read-format";
import type { BaseRead } from "../src/shared/base-ref";
import type { NewWorktreeRequest, SyncState, WorktreeCommandResult } from "../src/shared/model";

const A = "a".repeat(40);
const B = "b".repeat(40);
const T = "c".repeat(40);
const C = "d".repeat(40);

/** The refs of a repository with two remotes whose names overlap, as `parseBaseRefs` reads them. */
const refs = parseBaseRefs([
	`refs/heads/main\0commit\0${A}\0\0`,
	`refs/heads/feat/x\0commit\0${B}\0\0`,
	`refs/remotes/origin/HEAD\0commit\0${A}\0\0`,
	`refs/remotes/origin/main\0commit\0${A}\0\0`,
	`refs/remotes/origin/only-here\0commit\0${B}\0\0`,
	`refs/remotes/origin/both\0commit\0${B}\0\0`,
	`refs/remotes/up/both\0commit\0${B}\0\0`,
	`refs/remotes/origin/team/one\0commit\0${B}\0\0`,
	`refs/remotes/origin/team\0commit\0${A}\0\0`,
	`refs/tags/v1\0tag\0${T}\0commit\0${C}`,
	`refs/tags/light\0commit\0${A}\0\0`,
	`refs/tags/tree\0tag\0${T}\0tree\0${B}`,
	"odd line",
].join("\n"));
const remotes = ["origin", "up", "origin/team"];
const readText = (text: string) => readBaseText(text, refs, remotes);

describe("parsing the refs a base can name", () => {
	test("a remote's HEAD is left out, an annotated tag is its commit, and a tag of a tree names no commit", () => {
		expect(refs.has("refs/remotes/origin/HEAD")).toBe(false);
		expect(refs.get("refs/tags/v1")).toBe(C);
		expect(refs.get("refs/tags/light")).toBe(A);
		expect(refs.get("refs/tags/tree")).toBeNull();
		expect(refs.size).toBe(11);
	});
});

describe("what typed text names", () => {
	test("a local branch, by name or full ref, is given to Timber by its full ref", () => {
		expect(readText("main")).toMatchObject({ kind: "local", branch: "main", argument: "refs/heads/main", commit: A });
		expect(readText("refs/heads/feat/x")).toMatchObject({ kind: "local", branch: "feat/x", argument: "refs/heads/feat/x" });
	});

	test("a remote branch, with its remote, by full ref, or by a name only one remote has, is given by its full ref", () => {
		expect(readText("origin/main")).toEqual({ kind: "remote", remote: "origin", branch: "main", argument: "refs/remotes/origin/main", commit: A });
		expect(readText("refs/remotes/up/both")).toEqual({ kind: "remote", remote: "up", branch: "both", argument: "refs/remotes/up/both", commit: B });
		expect(readText("only-here")).toEqual({ kind: "remote", remote: "origin", branch: "only-here", argument: "refs/remotes/origin/only-here", commit: B });
	});

	test("the longest remote a name starts with wins, as Timber decides", () => {
		expect(readText("origin/team/one")).toMatchObject({ kind: "remote", remote: "origin/team", branch: "one" });
	});

	test("a remote branch never fetched is still a remote branch, to fetch first", () => {
		expect(readText("origin/new-work")).toEqual({ kind: "remote", remote: "origin", branch: "new-work", argument: "refs/remotes/origin/new-work", commit: null });
	});

	test("a name on more than one remote asks for the remote", () => {
		expect(readText("both")).toEqual({ kind: "unknown", message: "More than one remote has a branch both. Type it with its remote, such as origin/both." });
	});

	test("a tag is given to Timber as its commit, and one that names no commit is refused", () => {
		expect(readText("v1")).toEqual({ kind: "tag", tag: "v1", argument: C, commit: C });
		expect(readText("refs/tags/light")).toEqual({ kind: "tag", tag: "light", argument: A, commit: A });
		expect(readText("tree")).toEqual({ kind: "unknown", message: "The tag tree does not point to a commit." });
	});

	test("hashes are looked up, full or abbreviated, and a branch named like a hash is the branch", () => {
		expect(readText(A.toUpperCase())).toEqual({ kind: "lookup", hash: A });
		expect(readText("abc1234")).toEqual({ kind: "lookup", hash: "abc1234" });
		const hexBranch = parseBaseRefs(`refs/heads/beef\0commit\0${A}\0\0`);
		expect(readBaseText("beef", hexBranch, [])).toMatchObject({ kind: "local", branch: "beef" });
	});

	test("anything else, and a full ref this repository does not have, names nothing", () => {
		expect(readText("nope")).toEqual({ kind: "unknown", message: "This repository has no branch, tag, or commit named nope." });
		expect(readText("refs/heads/nope")).toEqual({ kind: "unknown", message: "This repository has no branch, tag, or commit named refs/heads/nope." });
		expect(readText("abc")).toMatchObject({ kind: "unknown" });
	});

	test("a looked-up hash names a commit, nothing, or more than one object", () => {
		expect(readHashBase("abc1234", { kind: "commit", commit: A })).toEqual({ kind: "commit", argument: A, commit: A });
		expect(readHashBase("abc1234", { kind: "none" })).toEqual({ kind: "unknown", message: "This repository has no commit abc1234." });
		expect(readHashBase("abc1", { kind: "ambiguous" })).toEqual({ kind: "unknown", message: "abc1 is the start of more than one object's hash. Type more of it." });
	});

	test("short hashes are 4 to 39 hexadecimal characters", () => {
		expect(isShortHash("abcd")).toBe(true);
		expect(isShortHash("abc")).toBe(false);
		expect(isShortHash(A)).toBe(false);
		expect(isShortHash("abcg")).toBe(false);
	});
});

describe("Sync base commands", () => {
	const request = { repository: "/r", branch: "main", remote: "origin", upstreamRef: "refs/remotes/origin/main" };
	const shown = (steps: ReturnType<typeof syncBaseSteps>) => steps.map(step => describeBaseStep(step, "/r"));

	test("a branch no worktree has checked out moves with commands that refuse a branch in use", () => {
		expect(shown(syncBaseSteps({ ...request, checkout: null, backup: null }))).toEqual(["git fetch origin", "git fetch . refs/remotes/origin/main:refs/heads/main"]);
		expect(shown(syncBaseSteps({ ...request, checkout: null, backup: "backup/main-20261220-093005" }))).toEqual([
			"git fetch origin", "git branch --no-track backup/main-20261220-093005 refs/heads/main", "git branch --force main refs/remotes/origin/main",
		]);
	});

	test("a checked-out branch moves in its worktree, named when it is not the primary checkout", () => {
		expect(shown(syncBaseSteps({ ...request, checkout: "/r", backup: null })).at(-1)).toBe("git merge --ff-only --no-autostash refs/remotes/origin/main");
		expect(shown(syncBaseSteps({ ...request, checkout: "/w", backup: "backup/main-20261220-093005" })).at(-1)).toBe("git reset --keep refs/remotes/origin/main  (in /w)");
	});

	test("Undo moves the branch back, then deletes the backup only while it is at the commit it was made at", () => {
		const undo = { repository: "/r", branch: "main", commit: B, backup: "backup/main-20261220-093005", backupCommit: A, checkout: null };
		expect(shown(undoSyncBaseSteps(undo))).toEqual([`git branch --force main ${A}`, `git update-ref -d refs/heads/backup/main-20261220-093005 ${A}`]);
	});

	test("backup names carry the branch and the local time, and only such names are taken", () => {
		expect(backupBranchName("feat/x", new Date(2026, 0, 2, 3, 4, 5))).toBe("backup/feat/x-20260102-030405");
		expect(isBackupBranchOf("backup/feat/x-20260102-030405", "feat/x")).toBe(true);
		expect(isBackupBranchOf("backup/feat/x-latest", "feat/x")).toBe(false);
		expect(isBackupBranchOf("main", "main")).toBe(false);
	});
});

const local = (sync: SyncState | null, changed = false): BaseRead => ({
	kind: "local", branch: "main", argument: "refs/heads/main", commit: A, sync, checkout: { path: "/r", changed },
});
const tracking = (ahead: number, behind: number) => ({ kind: "tracking" as const, upstream: "origin/main", ahead, behind, remote: "origin", upstreamRef: "refs/remotes/origin/main" });

describe("the Start from field", () => {
	const request: NewWorktreeRequest = { repository: "/r", name: "fix-login", base: "v1" };

	test("only the read of the text as it is now counts, and one Git could not make is none", () => {
		const read: BaseRead = { kind: "tag", tag: "v1", argument: C, commit: C };
		expect(currentRead(" v1 ", { text: "v1", read })).toBe(read);
		expect(currentRead("v2", { text: "v1", read })).toBeNull();
		expect(currentRead("v1", { text: "v1", read: { kind: "unread", message: "No." } })).toBeNull();
	});

	test("an unknown base keeps Create off with an inline error; anything else, or no read, does not", () => {
		const unknown: BaseRead = { kind: "unknown", message: "This repository has no branch, tag, or commit named v9." };
		expect(blocksCreate(unknown)).toBe(true);
		expect(blocksCreate(null)).toBe(false);
		expect(describeBaseRead(unknown)).toEqual({ text: unknown.message, error: true });
	});

	test("the command gives Timber the read's exact name, and the text as typed when there is no read", () => {
		expect(newWorktreeCommand(request, { kind: "tag", tag: "v1", argument: C, commit: C })).toContain(`--base ${C}`);
		expect(newWorktreeCommand(request, null)).toContain("--base v1");
		expect(withBaseArgument({ ...request, base: null }, { kind: "tag", tag: "v1", argument: C, commit: C }).base).toBeNull();
	});

	test("a remote base's fetch is shown first, and runs first", async () => {
		const remote: BaseRead = { kind: "remote", remote: "origin", branch: "new-work", argument: "refs/remotes/origin/new-work", commit: null };
		const shown = newWorktreeCommand({ ...request, base: "origin/new-work" }, remote).split("\n");
		expect(shown[0]).toBe("git fetch --no-tags origin +refs/heads/new-work:refs/remotes/origin/new-work");
		expect(shown[1]).toContain("timber new --base refs/remotes/origin/new-work");

		const calls: string[] = [];
		const created: WorktreeCommandResult = { outcome: "cancelled" } as WorktreeCommandResult;
		const store = { fetchBaseBranch: async () => (calls.push("fetch"), { outcome: "fetched" as const, commit: B }) };
		const result = await newWorktreeFrom(store, { ...request, base: "origin/new-work" }, remote, async made => (calls.push(`new ${made.base}`), created));
		expect(result).toBe(created);
		expect(calls).toEqual(["fetch", "new refs/remotes/origin/new-work"]);
	});

	test("offline, no worktree is made even from a remote branch fetched before, since Timber fetches it too", async () => {
		const remote: BaseRead = { kind: "remote", remote: "origin", branch: "main", argument: "refs/remotes/origin/main", commit: A };
		let made = false;
		const result = await newWorktreeFrom({ fetchBaseBranch: async () => ({ outcome: "failed", message: "Could not fetch origin/main: offline." }) }, { ...request, base: "origin/main" }, remote, async () => {
			made = true;
			return { outcome: "cancelled" } as WorktreeCommandResult;
		});
		expect(made).toBe(false);
		expect(result).toMatchObject({ outcome: "failed", created: false, failure: { diagnostic: "Could not fetch origin/main: offline. No worktree was made." } });
	});

	test("Create waits for a base not read yet, and not for an empty one", () => {
		expect(isPending("v1", null)).toBe(true);
		expect(isPending("v1", { text: "v0", read: null })).toBe(true);
		expect(isPending(" v1 ", { text: "v1", read: null })).toBe(false);
		expect(isPending("  ", null)).toBe(false);
		expect(blocksCreate(null, true)).toBe(true);
	});

	test("when the fetch fails, no worktree is made and the failure names the fetch", async () => {
		const remote: BaseRead = { kind: "remote", remote: "origin", branch: "gone", argument: "refs/remotes/origin/gone", commit: null };
		let made = false;
		const result = await newWorktreeFrom({ fetchBaseBranch: async () => ({ outcome: "failed", message: "origin has no branch gone." }) }, { ...request, base: "origin/gone" }, remote, async () => {
			made = true;
			return { outcome: "cancelled" } as WorktreeCommandResult;
		});
		expect(made).toBe(false);
		expect(result).toEqual({
			outcome: "failed", worktree: null, created: false, setupSkipped: false,
			failure: { command: "git fetch --no-tags origin +refs/heads/gone:refs/remotes/origin/gone", diagnostic: "origin has no branch gone. No worktree was made.", output: null },
		});
	});

	test("the hint says what the base is", () => {
		expect(describeBaseRead({ kind: "tag", tag: "v1", argument: C, commit: C })?.text).toBe("Tag v1, as this repository has it, at commit ddddddd. Timber saves the commit as the base.");
		expect(describeBaseRead(local(tracking(0, 3)))?.text).toBe("Local branch main, checked out in /r; 3 commits behind origin/main as of the last fetch.");
	});
});

describe("Sync base as offered", () => {
	const at = new Date(2026, 11, 20, 9, 30, 5);

	test("it is offered only for a local branch behind its upstream on a remote", () => {
		expect(syncBaseOffer("/r", local(tracking(0, 0)), at)).toBeNull();
		expect(syncBaseOffer("/r", local(tracking(2, 0)), at)).toBeNull();
		expect(syncBaseOffer("/r", local({ kind: "unpublished" }), at)).toBeNull();
		expect(syncBaseOffer("/r", { kind: "remote", remote: "origin", branch: "main", argument: "refs/remotes/origin/main", commit: A }, at)).toBeNull();
		expect(canSyncBase(local(tracking(0, 1)))).toBe(true);
	});

	test("a branch that is only behind fast-forwards; a diverged one names its backup and Undo", () => {
		expect(syncBaseOffer("/r", local(tracking(0, 1)), at)).toMatchObject({ text: "Sync base fast-forwards main to origin/main.", request: { backup: null, checkout: "/r" }, blocked: null });
		expect(syncBaseOffer("/r", local(tracking(2, 1)), at)).toMatchObject({
			text: "Sync base keeps the 2 commits only main has on backup/main-20261220-093005, then moves main to origin/main. Undo puts it back.",
			request: { backup: "backup/main-20261220-093005" },
		});
	});

	test("uncommitted changes in its checkout keep it from running, and say why", () => {
		expect(syncBaseOffer("/r", local(tracking(0, 1), true), at)?.blocked).toBe("Sync base does not run while /r, which has main checked out, has uncommitted changes. Commit or stash them first.");
	});

	test("the toast offers Undo only when a backup was kept", () => {
		const request = syncBaseOffer("/r", local(tracking(1, 1)), at)!.request;
		const synced = describeSynced({ outcome: "synced", branch: "main", upstream: "refs/remotes/origin/main", previous: A, commit: B, backup: { branch: request.backup!, commit: A }, fetchFailure: null }, request);
		expect(synced.text).toBe("Synced main to origin/main. Its own commits are on backup/main-20261220-093005.");
		expect(synced.undo).toEqual({ repository: "/r", branch: "main", commit: B, backup: "backup/main-20261220-093005", backupCommit: A, checkout: "/r" });
		expect(describeSynced({ outcome: "synced", branch: "main", upstream: "refs/remotes/origin/main", previous: A, commit: B, backup: null, fetchFailure: null }, request).undo).toBeNull();
		expect(describeSynced({ outcome: "refused", message: "No. Nothing was changed." }, request)).toEqual({ text: "Sync base did not run: No. Nothing was changed.", problem: true, undo: null });
	});
});
