import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileChanges } from "../src/bun/file-changes";
import { createGitWrites } from "../src/bun/git-writes";
import { createRepositoryTurns } from "../src/bun/repository-turns";
import type { ReadChanges } from "../src/phone/commit-plan";
import { runConflict } from "../src/phone/conflict-plan";
import { type ConflictSheet, finishSheet, finishState, resolveSheet } from "../src/shared/conflict-sheets";
import type { ConflictSide, FinishAction } from "../src/shared/conflicts";
import type { Repository } from "../src/shared/model";
import { PHONE_METHODS, type PhoneEngine, type PhoneEngineMethod } from "../src/shared/phone/methods";
import { phoneTable } from "./support/engine-parts";
import { windows } from "./support/runtime";
import { git } from "./support/timber";

/*
 * Resolving merge conflicts from the phone (issue 817) against real temporary repositories. Each request is built by
 * the phone's own sheets (src/shared/conflict-sheets.ts), checked as the bridge checks it, and run by the handler table
 * the app builds, over the real Changes code.
 */

/** The person's own Git config stays out, and commits get a test identity. An editor that fails shows that none opens. */
const ISOLATED = {
	GIT_CONFIG_GLOBAL: "", GIT_CONFIG_NOSYSTEM: "1", EDITOR: "false", VISUAL: "false",
	GIT_AUTHOR_NAME: "Timber Test", GIT_AUTHOR_EMAIL: "test@example.invalid", GIT_COMMITTER_NAME: "Timber Test", GIT_COMMITTER_EMAIL: "test@example.invalid",
};

/** Runs Git where it may stop on a conflict, which it says by failing. */
function attempt(cwd: string, ...args: string[]): void {
	Bun.spawnSync(["git", ...args], { cwd, env: { ...process.env, ...ISOLATED }, stdout: "ignore", stderr: "ignore" });
}

let root: string;
let made = 0;

describe.skipIf(windows)("the phone resolves merge conflicts", () => {
	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-phone-conflicts-")));
	});
	afterAll(() => rmSync(root, { recursive: true, force: true }));

	type Files = Record<string, string | null>;

	/** Writes or deletes files, and commits them. */
	function commit(cwd: string, files: Files, message: string): void {
		for (const [name, text] of Object.entries(files)) {
			if (text === null) rmSync(join(cwd, name));
			else writeFileSync(join(cwd, name), text);
		}
		git(cwd, "add", "--all");
		git(cwd, "commit", "-m", message);
	}

	/** A worktree on `topic` with its commits, beside a main that moved on, and the phone's calls over it. */
	function sample({ base, main, topic }: { base: Files; main: Files; topic: Files[] }) {
		made += 1;
		const primary = join(root, `sample-${made}`);
		const linked = join(root, `sample-${made}-worktrees`, "topic x");
		git(root, "init", "--initial-branch=main", primary);
		commit(primary, base, "Base");
		git(primary, "worktree", "add", "-b", "topic", linked);
		for (const [index, files] of topic.entries()) commit(linked, files, `Topic ${index + 1}`);
		commit(primary, main, "Main");
		const listed: Repository = {
			path: primary, name: "sample", available: true, failure: null, setup: "repository", fallbackBase: null,
			worktrees: [primary, linked].map(path => ({
				id: path, path, canonicalPath: path, branch: "topic", head: null, primary: path === primary, detached: false, locked: false, prunable: false,
				pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
			})),
		};
		const findRepository = async (path: string) => (path === primary ? listed : null);
		const told: string[] = [];
		const writes = createGitWrites({ findRepository, turns: createRepositoryTurns(), onWritten: path => told.push(path), environment: ISOLATED });
		const handlers = phoneTable({
			shown: { list: async () => [listed], reload: async () => listed },
			fileChanges: createFileChanges({ findRepository, writes }),
		});
		const send = async (method: PhoneEngineMethod, request: unknown): Promise<never> => {
			const checked = PHONE_METHODS[method].params(request);
			if (!checked.ok) throw new Error(`The bridge would refuse ${method}`);
			return (handlers[method] as (params: unknown) => Promise<never>)(checked.value);
		};
		const engine = {
			resolveConflict: request => send("resolveConflict", request),
			finishOperation: request => send("finishOperation", request),
		} satisfies Pick<PhoneEngine, "resolveConflict" | "finishOperation">;
		const place = { repository: primary, worktree: linked };
		const read = async (): Promise<ReadChanges> => {
			const answer = await send("readFileChanges", { ...place, compare: "uncommitted" }) as Awaited<ReturnType<PhoneEngine["readFileChanges"]>>;
			if (answer.outcome !== "read") throw new Error(`The changes were not read: ${JSON.stringify(answer)}`);
			return answer;
		};
		const sideSheet = async (path: string, side: ConflictSide): Promise<ConflictSheet> => {
			const { files, operation } = await read();
			return resolveSheet(place, operation, files.find(file => file.area === "conflicted" && file.path === path)!, side);
		};
		return {
			primary, linked, engine, place, read, told, sideSheet,
			keep: async (path: string, side: ConflictSide) => runConflict(engine, await sideSheet(path, side)),
			finish: async (action: FinishAction) => runConflict(engine, finishSheet(place, (await read()).operation!, action)),
			text: (path: string) => readFileSync(join(linked, path), "utf8"),
			status: () => git(linked, "status", "--porcelain").split("\n").filter(Boolean),
			head: () => git(linked, "rev-parse", "HEAD").trim(),
		};
	}

	const SIDES = { base: { "a b.txt": "base\n", "[x]*.txt": "base\n" }, main: { "a b.txt": "main\n", "[x]*.txt": "main\n" }, topic: [{ "a b.txt": "topic\n", "[x]*.txt": "topic\n" }] };

	test("a rebase: ours is the base and theirs the branch's commit, each sheet shows its commands, and Continue waits for the last conflict", async () => {
		const it = sample(SIDES);
		attempt(it.linked, "rebase", "main");
		const before = await it.read();
		expect(before.files.map(file => [file.area, file.path])).toEqual([["conflicted", "[x]*.txt"], ["conflicted", "a b.txt"]]);
		expect(finishState(before, "on the desktop")).toMatchObject({ operation: "rebase", ready: false, text: expect.stringContaining("2 files in conflict") });

		const ours = await it.sideSheet("a b.txt", "ours");
		expect(ours.commands).toEqual(["git checkout --ours -- 'a b.txt'", "git add -- 'a b.txt'"]);
		expect(ours.notes[0]).toContain("the base this branch is rebased onto");
		// Making the sheet ran nothing.
		expect(it.status()).toEqual(["UU [x]*.txt", "UU \"a b.txt\""]);
		expect(await runConflict(it.engine, ours)).toEqual({ done: true, note: "Kept ours in a b.txt." });
		expect(it.text("a b.txt")).toBe("main\n");
		expect(it.told).toContain(it.primary);
		// A name that is a pattern is that one file.
		expect(it.status()).toEqual(["UU [x]*.txt"]);

		const head = it.head();
		expect(await it.finish("continue")).toMatchObject({ done: false, outcome: { tone: "refused", text: "1 file is still in conflict. Nothing was continued." } });
		expect(it.head()).toBe(head);

		expect(await it.keep("[x]*.txt", "theirs")).toMatchObject({ done: true });
		expect(it.text("[x]*.txt")).toBe("topic\n");
		expect(finishState(await it.read(), "on the desktop")).toMatchObject({ ready: true });
		expect(await it.finish("continue")).toEqual({ done: true, note: "The rebase is finished." });
		expect(git(it.linked, "log", "--format=%s", "-2").trim().split("\n")).toEqual(["Topic 1", "Main"]);
		expect(git(it.linked, "symbolic-ref", "--short", "HEAD").trim()).toBe("topic");
		expect((await it.read()).operation).toBeNull();
	});

	test("a side that deleted the file deletes it, and the other side brings it back", async () => {
		const it = sample({ base: { "x.txt": "x\n", "y.txt": "y\n", "z.txt": "z\n" }, main: { "x.txt": null, "y.txt": null, "z.txt": "main\n" }, topic: [{ "x.txt": "topic\n", "y.txt": "topic\n", "z.txt": null }] });
		attempt(it.linked, "rebase", "main");
		const gone = await it.sideSheet("x.txt", "ours");
		expect(gone.commands).toEqual(["git rm -- x.txt"]);
		expect(gone.notes[0]).toContain("It has no file here");
		expect(await runConflict(it.engine, gone)).toMatchObject({ done: true });
		expect(existsSync(join(it.linked, "x.txt"))).toBe(false);
		expect(await it.keep("y.txt", "theirs")).toMatchObject({ done: true });
		expect(it.text("y.txt")).toBe("topic\n");
		expect(await it.keep("z.txt", "theirs")).toMatchObject({ done: true });
		expect(existsSync(join(it.linked, "z.txt"))).toBe(false);
		expect(it.status()).toEqual(["A  y.txt", "D  z.txt"]);
	});

	test("a rebase that conflicts again at a later commit says so, and a commit left empty is dropped", async () => {
		const it = sample({ base: { "a.txt": "base\n" }, main: { "a.txt": "main\n" }, topic: [{ "a.txt": "one\n" }, { "a.txt": "two\n" }] });
		attempt(it.linked, "rebase", "main");
		expect(await it.keep("a.txt", "ours")).toMatchObject({ done: true });
		expect(await it.finish("continue")).toEqual({ done: true, note: "The rebase went on and stopped again, with 1 file in conflict." });
		expect(await it.keep("a.txt", "theirs")).toMatchObject({ done: true });
		expect(await it.finish("continue")).toEqual({ done: true, note: "The rebase is finished." });
		expect(it.text("a.txt")).toBe("two\n");
		expect(git(it.linked, "log", "--format=%s", "-2").trim().split("\n")).toEqual(["Topic 2", "Main"]);
	});

	test("Abort puts the branch and the files back as they were before", async () => {
		const it = sample(SIDES);
		const before = it.head();
		attempt(it.linked, "rebase", "main");
		expect(await it.keep("a b.txt", "ours")).toMatchObject({ done: true });
		expect(await it.keep("[x]*.txt", "ours")).toMatchObject({ done: true });
		expect(await it.finish("abort")).toEqual({ done: true, note: "The rebase is aborted." });
		expect(it.head()).toBe(before);
		expect(it.text("a b.txt")).toBe("topic\n");
		expect(it.status()).toEqual([]);
	});

	test("a merge: ours is the branch, and Continue commits it with Git's message and no editor", async () => {
		const it = sample(SIDES);
		attempt(it.linked, "merge", "main");
		const sheet = await it.sideSheet("a b.txt", "ours");
		expect(sheet.notes[0]).toContain("Ours is this branch.");
		expect(await runConflict(it.engine, sheet)).toMatchObject({ done: true });
		expect(it.text("a b.txt")).toBe("topic\n");
		expect(await it.keep("[x]*.txt", "theirs")).toMatchObject({ done: true });
		expect(await it.finish("continue")).toEqual({ done: true, note: "The merge is finished." });
		expect(git(it.linked, "log", "-1", "--format=%s").trim()).toBe("Merge branch 'main' into topic");
	});

	test("a cherry-pick whose next commit cannot start is told as a failure, though none is in progress after it", async () => {
		const it = sample({ base: { "a.txt": "base\n" }, main: { "a.txt": "main\n" }, topic: [{ "a.txt": "topic\n" }] });
		commit(it.primary, { "new.txt": "picked\n" }, "New");
		writeFileSync(join(it.linked, "new.txt"), "untracked\n");
		attempt(it.linked, "cherry-pick", "main~1", "main");
		expect((await it.read()).operation).toBe("cherry-pick");
		expect(await it.keep("a.txt", "theirs")).toMatchObject({ done: true });
		expect(await it.finish("continue")).toMatchObject({ done: false, outcome: { tone: "failed", text: expect.stringMatching(/new\.txt[\s\S]*nothing is in progress now/) } });
		expect(it.text("new.txt")).toBe("untracked\n");
	});

	test("aborting a merge loses other staged changes, as its sheet says", async () => {
		const it = sample({ base: { "a.txt": "base\n", "other.txt": "other\n" }, main: { "a.txt": "main\n" }, topic: [{ "a.txt": "topic\n" }] });
		attempt(it.linked, "merge", "main");
		writeFileSync(join(it.linked, "other.txt"), "staged\n");
		writeFileSync(join(it.linked, "new.txt"), "new\n");
		git(it.linked, "add", "other.txt", "new.txt");
		expect(await it.keep("a.txt", "ours")).toMatchObject({ done: true });
		expect(finishSheet(it.place, "merge", "abort").notes[0]).toContain("So is every other staged change, and a file that was added with it is deleted.");
		expect(await it.finish("abort")).toMatchObject({ done: true });
		expect([it.text("other.txt"), existsSync(join(it.linked, "new.txt"))]).toEqual(["other\n", false]);
	});

	test("aborting a rebase resets other edits to tracked files, as its sheet says; a merge's keeps them", async () => {
		for (const [operation, kept] of [["rebase", false], ["merge", true]] as const) {
			const it = sample({ base: { "a.txt": "base\n", "other.txt": "other\n" }, main: { "a.txt": "main\n" }, topic: [{ "a.txt": "topic\n" }] });
			attempt(it.linked, operation, "main");
			writeFileSync(join(it.linked, "other.txt"), "an agent's edit\n");
			expect(await it.keep("a.txt", "ours")).toMatchObject({ done: true });
			expect(finishSheet(it.place, operation, "abort").notes[0]!.includes("every other uncommitted change")).toBe(!kept);
			expect(await it.finish("abort")).toMatchObject({ done: true });
			expect(it.text("other.txt")).toBe(kept ? "an agent's edit\n" : "other\n");
		}
	});

	test("Continue keeps a commit's message but for the lines Git takes as comments, as its sheet says", async () => {
		const it = sample({ base: { "a.txt": "base\n" }, main: { "a.txt": "main\n" }, topic: [{ "a.txt": "topic\n" }] });
		git(it.linked, "commit", "--amend", "--cleanup=verbatim", "-m", "Fix thing\n\n#817 is closed\nbody");
		attempt(it.linked, "rebase", "main");
		expect(finishSheet(it.place, "rebase", "continue").notes[1]).toContain("except lines that start with #");
		expect(await it.keep("a.txt", "theirs")).toMatchObject({ done: true });
		expect(await it.finish("continue")).toMatchObject({ done: true });
		expect(git(it.linked, "log", "-1", "--format=%B").trim()).toBe("Fix thing\n\nbody");
	});

	test("a hook that stops Continue leaves the merge in progress and its words in the sheet", async () => {
		const it = sample({ base: { "a.txt": "base\n" }, main: { "a.txt": "main\n" }, topic: [{ "a.txt": "topic\n" }] });
		attempt(it.linked, "merge", "main");
		expect(await it.keep("a.txt", "ours")).toMatchObject({ done: true });
		const hook = join(it.primary, ".git", "hooks", "commit-msg");
		writeFileSync(hook, "#!/bin/sh\necho 'lint says no' >&2\nexit 1\n");
		chmodSync(hook, 0o755);
		expect(await it.finish("continue")).toMatchObject({ done: false, outcome: { tone: "failed", text: expect.stringContaining("lint says no") } });
		expect((await it.read()).operation).toBe("merge");
	});

	test("a stash that conflicts can be resolved, and has nothing to continue", async () => {
		const it = sample({ base: { "a.txt": "base\n" }, main: { "a.txt": "main\n" }, topic: [] });
		writeFileSync(join(it.linked, "a.txt"), "stashed\n");
		git(it.linked, "stash");
		commit(it.linked, { "a.txt": "committed\n" }, "Edit");
		attempt(it.linked, "stash", "pop");
		const read = await it.read();
		expect([read.operation, finishState(read, "on the desktop")]).toEqual([null, null]);
		expect(await it.keep("a.txt", "theirs")).toMatchObject({ done: true });
		expect(it.text("a.txt")).toBe("stashed\n");
	});

	test("nothing runs for a file edited since it was shown, other commands, a resolved file, a path outside, or another operation", async () => {
		const it = sample(SIDES);
		attempt(it.linked, "rebase", "main");
		const sheet = await it.sideSheet("a b.txt", "ours");
		if (sheet.action.kind !== "resolve") throw new Error("not a side");
		const { request } = sheet.action;
		const refused = async (change: object, words: string) => expect(await it.engine.resolveConflict({ ...request, ...change })).toMatchObject({ outcome: "refused", message: expect.stringContaining(words) });
		const before = it.status();
		await refused({ side: "theirs" }, "not the one that was shown");
		await refused({ shown: [request.shown[0]!] }, "not the one that was shown");
		await refused({ shown: [request.shown[0]!, ["add", "--all"]] }, "not the one that was shown");
		await refused({ path: "clean.txt" }, "no longer in conflict");
		await refused({ path: "../elsewhere.txt" }, "Nothing was resolved.");
		await refused({ worktree: join(root, "elsewhere") }, "Nothing was resolved.");
		writeFileSync(join(it.linked, "a b.txt"), "an agent resolved this by hand\n");
		await refused({}, "changed since it was shown");
		expect(it.text("a b.txt")).toBe("an agent resolved this by hand\n");
		expect(it.status()).toEqual(before);

		const merge = finishSheet(it.place, "merge", "abort");
		expect(await runConflict(it.engine, merge)).toMatchObject({ done: false, outcome: { text: "No merge is in progress in this worktree. Nothing was aborted." } });
		expect(await it.engine.finishOperation({ ...it.place, operation: "rebase", action: "abort", shown: ["rebase", "--skip"] })).toMatchObject({ outcome: "refused" });
		expect((await it.read()).operation).toBe("rebase");
	});

	test("an index lock leaves the file in conflict, with Git's words", async () => {
		const it = sample(SIDES);
		attempt(it.linked, "rebase", "main");
		const lock = git(it.linked, "rev-parse", "--path-format=absolute", "--git-path", "index.lock").trim();
		writeFileSync(lock, "");
		expect(await it.keep("a b.txt", "ours")).toMatchObject({ done: false, outcome: { tone: "failed", text: expect.stringContaining("index.lock") } });
		rmSync(lock);
		expect(it.status()).toContain("UU \"a b.txt\"");
	});
});
