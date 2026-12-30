import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileChanges } from "../src/bun/file-changes";
import { createGitWrites } from "../src/bun/git-writes";
import { createRepositoryTurns } from "../src/bun/repository-turns";
import type { FileChange, FileChangeTarget } from "../src/shared/file-changes";
import { MAX_ARGUMENT_CHARACTERS } from "../src/shared/index-writes";
import type { Repository } from "../src/shared/model";
import { LAST_COMMIT, filesToStash, planStash, stagedAndUnstaged, stashLine, typedStashMessage, whyNoStash } from "../src/shared/stash-files";
import { windows } from "./support/runtime";
import { git } from "./support/timber";

const change = (area: FileChange["area"], kind: FileChange["kind"], path: string, previousPath: string | null = null): FileChange => ({ area, kind, path, previousPath, added: null, removed: null, version: "" });
const target = (area: FileChange["area"], path: string, previousPath: string | null = null): FileChangeTarget => ({ area, path, previousPath });

describe("which files a stash takes", () => {
	const listed = [
		change("staged", "renamed", "to", "from"), change("untracked", "untracked", "from"),
		change("staged", "modified", "both"), change("unstaged", "modified", "both"),
		change("staged", "copied", "copy", "source"), change("unstaged", "modified", "source"),
		change("untracked", "untracked", "nested/"),
	];
	const paths = (picked: FileChangeTarget[]) => filesToStash(picked, listed).map(file => `${file.area} ${file.path}`);

	test("a path goes whole, and both sides of a rename with what stands at its old path", () => {
		expect(paths([target("staged", "both")])).toEqual(["staged both", "unstaged both"]);
		expect(paths([target("untracked", "from")])).toEqual(["staged to", "untracked from"]);
		expect(paths([target("staged", "to", "from")])).toEqual(["staged to", "untracked from"]);
	});

	test("a tracked file that took a folder's place takes what is listed beneath it, and an untracked one does not", () => {
		const under = (area: FileChange["area"]) => [change(area, area === "untracked" ? "untracked" : "added", "dd"), change("staged", "deleted", "dd/x"), change("staged", "deleted", "dd-other")];
		const taken = (files: FileChange[]) => filesToStash([target(files[0]!.area, "dd")], files).map(file => file.path);
		expect(taken(under("staged"))).toEqual(["dd", "dd/x"]);
		expect(taken(under("untracked"))).toEqual(["dd"]);
	});

	test("a copy's source did not change with it, and a nested repository is never taken", () => {
		expect(paths([target("staged", "copy", "source")])).toEqual(["staged copy"]);
		expect(paths([target("untracked", "nested/")])).toEqual([]);
		expect(stagedAndUnstaged(listed)).toEqual(["both"]);
	});

	test("the message is one line, or Git's WIP line", () => {
		expect(typedStashMessage("  two\r\nlines \n")).toBe("two lines");
		expect(stashLine("fix", "main", "abc Subject")).toBe("On main: fix");
		expect(stashLine(" ", "(no branch)", "abc Subject")).toBe("WIP on (no branch): abc Subject");
		expect(whyNoStash([], true)).toBeNull();
	});
});

let root: string;

interface Sample {
	primary: string;
	linked: string;
	changes: ReturnType<typeof createFileChanges>;
}

const BASE = { "keep.txt": "one\n", "both.txt": "one\n", "gone.txt": "one\n", "old.txt": "a\nb\nc\nd\ne\n", "other.txt": "one\n", "there.txt": "one\n", ".gitignore": "*.log\n" };

/** A repository with a linked worktree, as the app's list answers for it, and the Changes side over both. */
function sample(name: string, setUp: (linked: string) => void, { commit = true }: { commit?: boolean } = {}): Sample {
	const primary = join(root, name);
	const linked = join(root, `${name}-worktrees`, "feat x");
	git(root, "init", "--initial-branch=main", primary);
	git(primary, "config", "user.name", "Tester");
	git(primary, "config", "user.email", "tester@example.com");
	if (commit) {
		for (const [file, text] of Object.entries(BASE)) writeFileSync(join(primary, file), text);
		git(primary, "add", "--all");
		git(primary, "commit", "-m", "Files");
	}
	git(primary, "worktree", "add", ...(commit ? ["-b", "feat/x"] : ["--orphan", "-b", "feat/x"]), linked);
	setUp(linked);
	const listed: Repository = {
		path: primary, name, available: true, failure: null, setup: "repository", fallbackBase: null,
		worktrees: [primary, linked].map(path => ({
			id: path, path, canonicalPath: path, branch: "feat/x", head: null, primary: path === primary, detached: false, locked: false, prunable: false,
			pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
		})),
	};
	const findRepository = async (path: string) => (path === primary ? listed : null);
	const writes = createGitWrites({ findRepository, turns: createRepositoryTurns() });
	return { primary, linked, changes: createFileChanges({ findRepository, writes }) };
}

const run = (folder: string, ...words: string[]) => Bun.spawnSync(["git", "-C", folder, ...words], { env: { ...process.env, GIT_OPTIONAL_LOCKS: "0" } }).stdout.toString();
/** Each file's two status letters, staged and unstaged. */
const status = (folder: string) => run(folder, "status", "--porcelain", "--untracked-files=all");
const stashes = (folder: string) => run(folder, "stash", "list", "--format=%gs").trim().split("\n").filter(line => line !== "");
const stashedFiles = (folder: string) => run(folder, "stash", "show", "--include-untracked", "--name-status").trim().split("\n").sort();
const write = (folder: string, path: string, text: string) => writeFileSync(join(folder, path), text);
const text = (folder: string, path: string) => readFileSync(join(folder, path), "utf8");

async function listed(sampled: Sample): Promise<FileChange[]> {
	const read = await sampled.changes.read({ repository: sampled.primary, worktree: sampled.linked, compare: "uncommitted" });
	if (read.outcome !== "read") throw new Error(read.message);
	return read.files;
}

/** Stash as the window does: the files of those paths picked, and the commands from the list it read. */
async function stash(sampled: Sample, paths: string[], message = "") {
	const files = await listed(sampled);
	const picked = files.filter(file => paths.includes(file.path));
	const decided = planStash(filesToStash(picked, files), stashLine(message, "feat/x", LAST_COMMIT));
	const shown = decided.ok ? decided.plan.commands.map(command => command.args) : [];
	return sampled.changes.stash({ repository: sampled.primary, worktree: sampled.linked, files: picked, message, shown });
}

/** `git stash apply --index` on the now clean paths gives back every state. */
function applied(sampled: Sample): string {
	const answer = Bun.spawnSync(["git", "-C", sampled.linked, "stash", "apply", "--index"]);
	if (answer.exitCode !== 0) throw new Error(answer.stderr.toString());
	return status(sampled.linked);
}

describe.skipIf(windows)("stashing in real repositories", () => {
	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-stash-")));
	});
	afterAll(() => rmSync(root, { recursive: true, force: true }));

	test("picked files go whole, staged, unstaged, deleted, renamed, and untracked; the others keep their contents and staged state", async () => {
		const sampled = sample("every kind", linked => {
			write(linked, "both.txt", "staged\n");
			git(linked, "add", "both.txt");
			write(linked, "both.txt", "unstaged\n");
			git(linked, "rm", "-q", "gone.txt");
			git(linked, "mv", "old.txt", "new name.txt");
			write(linked, "fresh.txt", "fresh\n");
			write(linked, "keep.txt", "kept staged\n");
			git(linked, "add", "keep.txt");
			write(linked, "keep.txt", "kept unstaged\n");
			git(linked, "rm", "-q", "there.txt");
			rmSync(join(linked, "other.txt"));
			write(linked, "stray.txt", "stray\n");
		});
		const before = status(sampled.linked);
		const result = await stash(sampled, ["both.txt", "gone.txt", "new name.txt", "fresh.txt"], "some files");
		expect(result.outcome).toBe("written");
		expect(status(sampled.linked)).toBe("MM keep.txt\n D other.txt\nD  there.txt\n?? stray.txt\n");
		expect([text(sampled.linked, "keep.txt"), text(sampled.linked, "both.txt"), text(sampled.linked, "old.txt")]).toEqual(["kept unstaged\n", "one\n", "a\nb\nc\nd\ne\n"]);
		expect(stashes(sampled.linked)).toEqual(["On feat/x: some files"]);
		expect(stashedFiles(sampled.linked)).toEqual(["A\tfresh.txt", "D\tgone.txt", "M\tboth.txt", "R100\told.txt\tnew name.txt"]);
		git(sampled.linked, "reset", "-q", "--hard");
		git(sampled.linked, "clean", "-qfd");
		expect(applied(sampled)).toBe(before.split("\n").filter(line => !/keep|other|there|stray/.test(line)).join("\n"));
	});

	test("an untracked file alone, with no message, is saved under Git's WIP line", async () => {
		const sampled = sample("untracked", linked => {
			mkdirSync(join(linked, "notes"));
			write(linked, "notes/todo.md", "todo\n");
			write(linked, "ignored.log", "log\n");
		});
		expect((await stash(sampled, ["notes/todo.md"])).outcome).toBe("written");
		expect(stashes(sampled.linked)[0]).toMatch(/^WIP on feat\/x: [0-9a-f]+ Files$/);
		expect([existsSync(join(sampled.linked, "notes/todo.md")), existsSync(join(sampled.linked, "ignored.log"))]).toEqual([false, true]);
		expect(applied(sampled)).toBe("?? notes/todo.md\n");
	});

	test("an edit of the same size right after git add is stashed, not the staged text", async () => {
		for (let round = 0; round < 10; round += 1) {
			const sampled = sample(`racy ${round}`, linked => {
				write(linked, "keep.txt", "two\n");
				git(linked, "add", "keep.txt");
				write(linked, "keep.txt", "six\n");
			});
			expect((await stash(sampled, ["keep.txt"])).outcome).toBe("written");
			applied(sampled);
			expect(text(sampled.linked, "keep.txt")).toBe("six\n");
		}
	});

	test.each([
		["a file removed from the index alone", (linked: string) => { git(linked, "rm", "-q", "--cached", "keep.txt"); write(linked, "keep.txt", "on disk\n"); }, "keep.txt"],
		["a new file where a renamed one was", (linked: string) => { git(linked, "mv", "old.txt", "moved.txt"); write(linked, "old.txt", "on disk\n"); }, "old.txt"],
	])("%s is stashed and comes back", async (_name, setUp, path) => {
		const sampled = sample(`twice ${path}`, setUp);
		const before = status(sampled.linked);
		expect((await stash(sampled, [path])).outcome).toBe("written");
		expect(status(sampled.linked)).toBe("");
		expect(applied(sampled)).toBe(before);
		expect(text(sampled.linked, path)).toBe("on disk\n");
	});

	test("a file that took a folder's place is stashed with the folder's deleted file, and both come back", async () => {
		const sampled = sample("folder to file", linked => {
			mkdirSync(join(linked, "dd"));
			write(linked, "dd/x", "x\n");
			git(linked, "add", "dd/x");
			git(linked, "commit", "-qm", "Folder");
			git(linked, "rm", "-rq", "dd");
			write(linked, "dd", "now a file\n");
			git(linked, "add", "dd");
		});
		const before = status(sampled.linked);
		expect((await stash(sampled, ["dd"])).outcome).toBe("written");
		expect([status(sampled.linked), text(sampled.linked, "dd/x")]).toEqual(["", "x\n"]);
		expect(applied(sampled)).toBe(before);
	});

	test("an intent-to-add file is stashed", async () => {
		const sampled = sample("intent", linked => {
			write(linked, "meant.txt", "meant\n");
			git(linked, "add", "--intent-to-add", "meant.txt");
		});
		expect((await stash(sampled, ["meant.txt"])).outcome).toBe("written");
		expect(status(sampled.linked)).toBe("");
		applied(sampled);
		expect(text(sampled.linked, "meant.txt")).toBe("meant\n");
	});

	test("with copies detected, a copy's source keeps its changes", async () => {
		const sampled = sample("copies", linked => {
			git(linked, "config", "status.renames", "copies");
			write(linked, "copy.txt", BASE["old.txt"]);
			write(linked, "old.txt", `${BASE["old.txt"]}f\n`);
			git(linked, "add", "copy.txt", "old.txt");
		});
		expect((await listed(sampled)).find(file => file.path === "copy.txt")?.kind).toBe("copied");
		expect((await stash(sampled, ["copy.txt"])).outcome).toBe("written");
		expect(status(sampled.linked)).toBe("M  old.txt\n");
	});

	test("many paths go on standard input", async () => {
		const names = Array.from({ length: 400 }, (_, index) => `file-${index}-${"x".repeat(20)}.txt`);
		expect(names.join(" ").length).toBeGreaterThan(MAX_ARGUMENT_CHARACTERS);
		const sampled = sample("many", linked => {
			for (const name of names) write(linked, name, "new\n");
			git(linked, "add", "--all");
		});
		expect((await stash(sampled, names)).outcome).toBe("written");
		expect(status(sampled.linked)).toBe("");
		expect(stashedFiles(sampled.linked)).toHaveLength(400);
	});

	test("without a name for the person it is saved as Git's own stash is", async () => {
		const sampled = sample("nobody", linked => write(linked, "keep.txt", "two\n"));
		git(sampled.primary, "config", "--unset", "user.name");
		git(sampled.primary, "config", "--unset", "user.email");
		git(sampled.primary, "config", "user.useConfigOnly", "true");
		expect((await stash(sampled, ["keep.txt"])).outcome).toBe("written");
		expect(run(sampled.linked, "log", "-1", "--format=%cn <%ce>", "refs/stash")).toBe("git stash <git@stash>\n");
	});

	/** Refused, with nothing written: the status, the index, and the stashes are as they were. */
	async function refused(sampled: Sample, paths: string[], message: RegExp) {
		const state = () => [status(sampled.linked), run(sampled.linked, "ls-files", "--stage"), stashes(sampled.linked)];
		const before = state();
		const result = await stash(sampled, paths);
		expect(result).toMatchObject({ outcome: "refused", message: expect.stringMatching(message) });
		expect(state()).toEqual(before);
	}

	test("nothing is stashed during a conflict", async () => {
		const sampled = sample("conflict", linked => {
			write(linked, "keep.txt", "theirs\n");
			git(linked, "stash", "push", "-q");
			write(linked, "keep.txt", "ours\n");
			git(linked, "commit", "-qam", "Ours");
			Bun.spawnSync(["git", "-C", linked, "stash", "apply", "-q"]);
			write(linked, "both.txt", "two\n");
		});
		await refused(sampled, ["both.txt"], /in conflict.*Nothing was stashed\./);
	});

	test("nothing is stashed before the first commit", async () => {
		const sampled = sample("orphan", linked => write(linked, "new.txt", "new\n"), { commit: false });
		await refused(sampled, ["new.txt"], /before the first commit/);
	});

	test("nothing is stashed where an ignored folder stands at a file's place", async () => {
		const sampled = sample("folder", linked => {
			git(linked, "rm", "-q", "gone.txt");
			mkdirSync(join(linked, "gone.txt"));
			write(linked, "gone.txt/kept.log", "kept\n");
		});
		await refused(sampled, ["gone.txt"], /A folder now stands at gone\.txt/);
		expect(text(sampled.linked, "gone.txt/kept.log")).toBe("kept\n");
	});

	test.each([["staged", true], ["unstaged", false]])("a submodule moved and %s is refused", async (name, staged) => {
		const sampled = sample(`submodule ${name}`, linked => {
			const module = join(linked, "module");
			git(root, "init", "-q", "--initial-branch=main", module);
			const commit = (subject: string) => git(module, "-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "-q", "--allow-empty", "-m", subject);
			commit("First");
			git(linked, "add", "module");
			git(linked, "commit", "-qm", "Module");
			commit("Second");
			if (staged) git(linked, "add", "module");
		});
		await refused(sampled, ["module"], /module is a submodule/);
	});

	test("files that could not be put back stay, and the stash that has them is told", async () => {
		const sampled = sample("locked", linked => write(linked, "keep.txt", "two\n"));
		const lock = join(run(sampled.linked, "rev-parse", "--absolute-git-dir").trim(), "index.lock");
		writeFileSync(lock, "");
		const result = await stash(sampled, ["keep.txt"]);
		rmSync(lock);
		expect(result).toMatchObject({ outcome: "saved-not-cleared", message: expect.stringContaining("not every file was put back") });
		expect(stashes(sampled.linked)).toHaveLength(1);
		expect(text(sampled.linked, "keep.txt")).toBe("two\n");
	});
});
