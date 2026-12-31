import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createGitWrites } from "../src/bun/git-writes";
import { createRepositoryTurns } from "../src/bun/repository-turns";
import { runStashAction } from "../src/bun/stash-actions";
import { stashActionOutcome, stashFailureTitle } from "../src/mainview/components/stash-action-dialog-parts";
import type { Repository } from "../src/shared/model";
import {
	KEPT, LIST_MOVED_AFTER, STAGED_NOT_BACK, type StashAction, planStashAction, shownStashCommands, stashActionProblem, stashActionReadable, stashParts,
} from "../src/shared/stash-actions";
import { windows } from "./support/runtime";
import { git } from "./support/timber";

const HASH = "a".repeat(40);
const OTHER = "b".repeat(40);
const asked = (action: StashAction, index = 0, hash = HASH) => ({ repository: "/r", worktree: "/w", action, stash: { index, hash }, shown: shownStashCommands(action, { index, hash }) });

describe("what a stash action runs", () => {
	test("Apply names the stash by its hash, Pop applies and then drops, and Drop drops", () => {
		const commands = (action: StashAction) => shownStashCommands(action, { index: 2, hash: HASH }).map(words => words.join(" "));
		expect(commands("apply")).toEqual([`stash apply --index ${HASH}`, `stash apply ${HASH}`]);
		expect(commands("pop")).toEqual([`stash apply --index ${HASH}`, "stash drop stash@{2}", `stash apply ${HASH}`]);
		expect(commands("drop")).toEqual(["stash drop stash@{2}"]);
		expect(planStashAction("drop", { index: 0, hash: HASH }).instead).toBeNull();
	});

	test("nothing runs once the list moved, during a conflict, or with other commands than the ones shown", () => {
		const listing = { hashes: [HASH], conflicted: false };
		expect(stashActionProblem(asked("pop"), listing)).toBeNull();
		expect(stashActionProblem(asked("drop"), { hashes: [OTHER, HASH], conflicted: false })).toBe("The stash list has moved: stash@{0} is not the stash you chose. Nothing was changed.");
		expect(stashActionProblem(asked("apply"), { ...listing, conflicted: true })).toContain("while a file is in conflict");
		expect(stashActionProblem(asked("drop"), { ...listing, conflicted: true })).toBeNull();
		expect(stashActionProblem({ ...asked("pop"), shown: [] }, listing)).toContain("others than the ones shown");
	});

	test("a request names an action, a place, and a whole hash", () => {
		expect(stashActionReadable(asked("apply"))).toBe(true);
		for (const bad of [null, {}, { ...asked("apply"), action: "branch" }, asked("apply", -1), asked("apply", 0, "--all")]) expect(stashActionReadable(bad)).toBe(false);
	});

	test("a stash's line is its branch and its message", () => {
		expect(stashParts("On feat/x: try: lanes")).toEqual({ branch: "feat/x", message: "try: lanes" });
		expect(stashParts("WIP on (no branch): 1234abc Subject")).toEqual({ branch: "(no branch)", message: "WIP: 1234abc Subject" });
		expect(stashParts("made by hand")).toEqual({ branch: null, message: "made by hand" });
	});

	test("the dialog closes on a clean end, and is not offered again once something ran other than as asked", () => {
		expect(stashActionOutcome("pop", { outcome: "done", command: "c", note: null })).toEqual({ outcome: { ok: true, toast: "Popped the stash" }, over: false });
		expect(stashActionOutcome("pop", { outcome: "done", command: "c", note: KEPT }).over).toBe(true);
		expect(stashActionOutcome("pop", { outcome: "conflicts", command: "c", message: "m" }).over).toBe(true);
		expect(stashActionOutcome("drop", { outcome: "refused", message: "m" }).over).toBe(false);
		expect(stashActionOutcome("drop", null).outcome.ok).toBe(false);
		expect(stashFailureTitle("pop", { outcome: "done", command: "c", note: KEPT })).toBe("Applied, and not popped as asked");
		expect(stashFailureTitle("drop", { outcome: "failed", command: "c", message: "m" })).toBe("Could not drop the stash");
		const unsure = { outcome: "failed", command: "c", message: "m", unsure: true } as const;
		expect(stashActionOutcome("pop", unsure).over).toBe(true);
		expect(stashFailureTitle("pop", unsure)).toBe("The stash may not be finished");
	});
});

let root: string;
const realGit = Bun.which("git")!;
const BASE = { "f.txt": "a\nb\nc\nd\ne\nf\ng\n", "g.txt": "one\n", "k.txt": "one\n", "m.txt": "one\n" };

/** A repository with a linked worktree, as the app's list answers for it. */
function sample(name: string) {
	const primary = join(root, name);
	const linked = join(root, `${name}-worktrees`, "feat x");
	git(root, "init", "--initial-branch=main", primary);
	git(primary, "config", "user.name", "Tester");
	git(primary, "config", "user.email", "tester@example.com");
	for (const [file, text] of Object.entries(BASE)) writeFileSync(join(primary, file), text);
	git(primary, "add", "--all");
	git(primary, "commit", "-m", "Files");
	git(primary, "worktree", "add", "-b", "feat/x", linked);
	const listed: Repository = {
		path: primary, name, available: true, failure: null, setup: "repository", fallbackBase: null,
		worktrees: [primary, linked].map(path => ({
			id: path, path, canonicalPath: path, branch: "feat/x", head: null, primary: path === primary, detached: false, locked: false, prunable: false,
			pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
		})),
	};
	const findRepository = async (path: string) => (path === primary ? listed : null);
	const write = (path: string, text: string) => writeFileSync(join(linked, path), text);
	const run = (...words: string[]) => git(linked, ...words);
	/** Each file's status, and what the index holds of each. */
	const state = () => run("status", "--porcelain", "--untracked-files=all") + run("ls-files", "-s");
	const hashes = () => run("stash", "list", "--format=%H").split("\n").filter(line => line !== "");
	const lines = () => run("stash", "list", "--format=%gs").split("\n").filter(line => line !== "");
	/** A staged change, an unstaged one, and an untracked file in a new folder, stashed. */
	const stash = () => {
		write("f.txt", BASE["f.txt"].replace("a", "A"));
		run("add", "f.txt");
		write("g.txt", "two\n");
		mkdirSync(join(linked, "new"));
		write("new/u.txt", "u\n");
		run("stash", "push", "--include-untracked", "-m", "work");
		return hashes()[0]!;
	};
	const act = (action: StashAction, hash: string, { index = 0, tool = realGit, timeout }: { index?: number; tool?: string; timeout?: number } = {}) =>
		runStashAction(
			{ writes: createGitWrites({ findRepository, turns: createRepositoryTurns(), git: tool }), git: tool, ...(timeout === undefined ? {} : { timeoutMilliseconds: timeout }) },
			{ repository: primary, worktree: linked, action, stash: { index, hash }, shown: shownStashCommands(action, { index, hash }) },
		);
	return { linked, write, run, state, hashes, lines, stash, act };
}

/** Git that runs `before`, once, ahead of the first command whose arguments hold `words`. */
function gitThat(name: string, words: string, before: string): string {
	const path = join(root, name);
	writeFileSync(path, `#!/bin/sh\ncase "$*" in *"${words}"*) if [ ! -e "${path}.ran" ]; then : > "${path}.ran"; ${before}; fi ;; esac\nexec "${realGit}" "$@"\n`);
	chmodSync(path, 0o755);
	return path;
}

/** Another stash at the top of the list, as an agent in another worktree would add, without touching a file here. */
const SHIFT = (file: string) => `echo moved > ${file}; "${realGit}" stash store -m other "$("${realGit}" stash create)"`;

describe.skipIf(windows)("acting on a stash of a real repository", () => {
	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "stash-actions-")));
	});
	afterAll(() => rmSync(root, { recursive: true, force: true }));

	test("Apply brings back staged, unstaged, and untracked files and keeps the stash, and Pop drops it", async () => {
		const { stash, act, state, hashes } = sample("apply");
		const hash = stash();
		const answer = await act("apply", hash);
		expect(answer).toEqual({ outcome: "done", command: `git stash apply --index ${hash}`, note: null });
		const after = state();
		expect(after).toStartWith("M  f.txt\n M g.txt\n?? new/u.txt\n");
		expect(hashes()).toEqual([hash]);

		const other = sample("pop");
		const popped = other.stash();
		expect(await other.act("pop", popped)).toEqual({ outcome: "done", command: `git stash apply --index ${popped}\ngit stash drop 'stash@{0}'`, note: null });
		expect(other.state()).toStartWith("M  f.txt\n M g.txt\n?? new/u.txt\n");
		expect(other.hashes()).toEqual([]);
	});

	test("Drop takes the one stash from the list and changes no file", async () => {
		const { stash, write, run, act, state, lines, hashes } = sample("drop");
		stash();
		write("k.txt", "two\n");
		run("stash", "push", "-m", "second");
		const before = state();
		expect((await act("drop", hashes()[1]!, { index: 1 })).outcome).toBe("done");
		expect(lines()).toEqual(["On feat/x: second"]);
		expect(state()).toBe(before);
	});

	test("once another stash was pushed, nothing runs", async () => {
		const { stash, write, run, act, state, hashes } = sample("moved");
		const hash = stash();
		write("k.txt", "two\n");
		run("stash", "push", "-m", "second");
		const before = state();
		for (const action of ["pop", "apply", "drop"] as const) {
			expect(await act(action, hash)).toEqual({ outcome: "refused", message: "The stash list has moved: stash@{0} is not the stash you chose. Nothing was changed." });
		}
		expect(state()).toBe(before);
		expect(hashes()).toHaveLength(2);
	});

	test("a conflicting Pop keeps the stash, leaves the files in conflict, and says the staged changes did not come back", async () => {
		const { stash, write, run, act, hashes } = sample("conflict");
		const hash = stash();
		write("f.txt", BASE["f.txt"].replace("a", "Z"));
		run("commit", "-am", "Theirs");
		const answer = await act("pop", hash);
		if (answer.outcome !== "conflicts") throw new Error(JSON.stringify(answer));
		expect(answer.message).toContain("conflicts in f.txt. The stash is kept.");
		expect(answer.message).toContain(STAGED_NOT_BACK);
		expect(answer.command).toBe(`git stash apply --index ${hash}\ngit stash apply ${hash}`);
		expect(run("ls-files", "-u")).toContain("f.txt");
		expect(hashes()).toEqual([hash]);
		expect((await act("apply", hash)).outcome).toBe("refused");
	});

	test("local changes that block it are left as they were, with Git's message, though Git puts untracked files back", async () => {
		const { linked, stash, write, act, state, hashes } = sample("blocked");
		const hash = stash();
		write("g.txt", "mine\n");
		const before = state();
		const answer = await act("pop", hash);
		if (answer.outcome !== "failed") throw new Error(JSON.stringify(answer));
		expect(answer.message).toContain("Your local changes to the following files would be overwritten by merge");
		expect(answer.message).toEndWith("Nothing was changed.");
		expect(answer.message).not.toContain("already exists");
		expect(state()).toBe(before);
		expect(existsSync(join(linked, "new"))).toBe(false);
		expect(hashes()).toEqual([hash]);
	});

	test("with something staged already, the staged changes stay staged and the stash's come back unstaged, so Pop keeps it", async () => {
		const { stash, write, run, act, hashes } = sample("staged");
		const hash = stash();
		write("k.txt", "staged\n");
		run("add", "k.txt");
		write("k.txt", "on disk\n");
		run("rm", "--quiet", "m.txt");
		write("added.txt", "added\n");
		run("add", "added.txt");
		const index = () => run("ls-files", "-s", "k.txt", "m.txt", "added.txt");
		const before = index();
		const answer = await act("pop", hash);
		expect(answer).toEqual({ outcome: "done", command: `git stash apply ${hash}`, note: `${STAGED_NOT_BACK} ${KEPT}` });
		expect(index()).toBe(before);
		expect(run("status", "--porcelain")).toContain(" M f.txt\n");
		expect(hashes()).toEqual([hash]);
	});

	test("a stash whose staged change no longer fits comes back without --index", async () => {
		const { stash, write, run, act, hashes } = sample("index-conflict");
		const hash = stash();
		write("f.txt", BASE["f.txt"].replace("d", "D"));
		run("commit", "-am", "Nearby");
		const answer = await act("pop", hash);
		expect(answer).toEqual({ outcome: "done", command: `git stash apply --index ${hash}\ngit stash apply ${hash}`, note: `${STAGED_NOT_BACK} ${KEPT}` });
		expect(run("status", "--porcelain")).toContain(" M f.txt\n");
		expect(hashes()).toEqual([hash]);
	});

	test("a staged new file comes back staged even without --index, so nothing is said", async () => {
		const { write, run, act, hashes } = sample("new-staged");
		write("added.txt", "added\n");
		run("add", "added.txt");
		run("stash", "push", "-m", "added");
		const hash = hashes()[0]!;
		write("k.txt", "staged\n");
		run("add", "k.txt");
		expect(await act("pop", hash)).toMatchObject({ outcome: "done", note: null });
		expect(run("status", "--porcelain")).toBe("A  added.txt\nM  k.txt\n");
		expect(hashes()).toEqual([]);
	});

	test("an untracked file that exists already refuses it before Git writes, even with the same text", async () => {
		const { linked, stash, write, act, state } = sample("exists");
		const hash = stash();
		mkdirSync(join(linked, "new"));
		write("new/u.txt", "u\n");
		const before = state();
		expect(await act("apply", hash)).toEqual({ outcome: "refused", message: "Git would not restore new/u.txt: new/u.txt already exists. Nothing was changed." });
		expect(state()).toBe(before);
		expect(readFileSync(join(linked, "new/u.txt"), "utf8")).toBe("u\n");
	});

	test("a stash pushed between applying and dropping leaves the list alone", async () => {
		const { stash, act, hashes } = sample("shift-after");
		const hash = stash();
		// The first list is the check, and the second is the one read before the drop.
		const counting = join(root, "counting-git");
		writeFileSync(counting, `#!/bin/sh\ncase "$*" in *"stash list"*) echo x >> "${counting}.lists"; if [ "$(wc -l < "${counting}.lists")" -eq 2 ]; then ${SHIFT("k.txt")}; fi ;; esac\nexec "${realGit}" "$@"\n`);
		chmodSync(counting, 0o755);
		expect(await act("pop", hash, { tool: counting })).toMatchObject({ outcome: "done", note: LIST_MOVED_AFTER });
		expect(hashes()).toHaveLength(2);
		expect(hashes()).toContain(hash);
	});

	test("when the list moves as Git drops, the other stash is put back", async () => {
		const { stash, act, lines } = sample("shift-drop");
		const hash = stash();
		const tool = gitThat("shift-drop-git", "stash drop", SHIFT("k.txt"));
		const answer = await act("drop", hash, { tool });
		if (answer.outcome !== "failed") throw new Error(JSON.stringify(answer));
		expect(answer.message).toContain("another stash was dropped and put back");
		// Put back under its commit's subject, which is the line `git stash push` gives.
		expect(lines()).toEqual([expect.stringMatching(/^WIP on feat\/x: /), "On feat/x: work"]);
	});

	test("Git stopped for taking too long drops nothing and takes nothing out", async () => {
		const { stash, act, hashes } = sample("slow");
		const hash = stash();
		const tool = gitThat("slow-git", "stash apply", "exec sleep 20");
		const answer = await act("pop", hash, { tool, timeout: 2000 });
		if (answer.outcome !== "failed") throw new Error(JSON.stringify(answer));
		expect(answer.message).toContain("may be partly done");
		expect(answer.command).toBe(`git stash apply --index ${hash}`);
		expect(hashes()).toEqual([hash]);
	}, 30_000);

	test("a conflict rerere resolves leaves the untracked files with the tracked ones", async () => {
		const { linked, stash, write, run, act, hashes } = sample("rerere");
		run("config", "rerere.enabled", "true");
		run("config", "rerere.autoupdate", "true");
		const hash = stash();
		write("f.txt", BASE["f.txt"].replace("a", "Z"));
		run("commit", "-am", "Theirs");
		Bun.spawnSync(["git", "-C", linked, "stash", "apply", hash]);
		write("f.txt", BASE["f.txt"].replace("a", "resolved"));
		run("rerere");
		run("reset", "--hard", "--quiet");
		run("clean", "-fdq");
		const answer = await act("pop", hash);
		expect(answer).toMatchObject({ outcome: "failed", unsure: true, message: expect.stringContaining("Some of the stash may be applied") });
		expect(existsSync(join(linked, "new/u.txt"))).toBe(true);
		expect(hashes()).toEqual([hash]);
	});

	test("the fallback is found after more of Git's messages than a write keeps", async () => {
		const { linked, write, run, act } = sample("large");
		const files = Array.from({ length: 150 }, (_, at) => `a-rather-long-file-name-to-fill-what-git-says-${at}.txt`);
		for (const file of files) write(file, BASE["f.txt"]);
		run("add", "--all");
		run("commit", "--quiet", "-m", "Many");
		for (const file of files) write(file, BASE["f.txt"].replace("a", "A"));
		run("add", "--all");
		run("stash", "push", "--quiet", "-m", "many");
		const hash = run("rev-parse", "refs/stash").trim();
		for (const file of files) write(file, BASE["f.txt"].replace("d", "D"));
		run("commit", "--quiet", "-am", "Nearby");
		expect(await act("apply", hash)).toEqual({ outcome: "done", command: `git stash apply --index ${hash}\ngit stash apply ${hash}`, note: STAGED_NOT_BACK });
		expect(existsSync(join(linked, files[0]!))).toBe(true);
	});

	test("a file only marked to be added stays marked when the apply is blocked", async () => {
		const { stash, write, run, act, state } = sample("intent");
		const hash = stash();
		write("n.txt", "n\n");
		run("add", "-N", "n.txt");
		write("g.txt", "mine\n");
		const before = state();
		expect((await act("apply", hash)).outcome).toBe("failed");
		expect(state()).toBe(before);
	});

	test("an untracked file that is not what the stash holds is left and named, and a link put back goes", async () => {
		const { linked, write, run, act } = sample("left");
		write("g.txt", "two\n");
		write("u.txt", "u\n");
		symlinkSync("g.txt", join(linked, "link"));
		run("stash", "push", "--quiet", "--include-untracked", "-m", "work");
		const hash = run("rev-parse", "refs/stash").trim();
		write("g.txt", "mine\n");
		const changing = join(root, "changing-git");
		writeFileSync(changing, `#!/bin/sh\ncase "$*" in *"stash apply"*) "${realGit}" "$@"; code=$?; echo other > u.txt; exit $code ;; esac\nexec "${realGit}" "$@"\n`);
		chmodSync(changing, 0o755);
		const answer = await act("apply", hash, { tool: changing });
		expect(answer).toMatchObject({ outcome: "failed", unsure: true, message: expect.stringContaining("Left as they are: u.txt.") });
		expect(() => lstatSync(join(linked, "link"))).toThrow();
		expect(readFileSync(join(linked, "u.txt"), "utf8")).toBe("other\n");
	});

	test("an untracked name that is not UTF-8 refuses it before anything runs", async () => {
		const { linked, run, act, state } = sample("bytes");
		writeFileSync(Buffer.concat([Buffer.from(`${linked}/`), Buffer.from([0x62, 0xff])]), "b\n");
		run("stash", "push", "--quiet", "--include-untracked", "-m", "bytes");
		const before = state();
		expect(await act("apply", run("rev-parse", "refs/stash").trim())).toMatchObject({ outcome: "refused", message: expect.stringContaining("is not UTF-8") });
		expect(state()).toBe(before);
	});
});
