import { describe, expect, test } from "bun:test";
import type { ListedFile, WorktreeFilesResult } from "../src/shared/worktree-file-list";
import { type TerminalPathLookups, filesEndingIn, shellFolderInWorktree, shellFolderOfOsc7, terminalPathTarget } from "../src/mainview/terminal-path-target";

const worktree = { path: "/code/shop", canonicalPath: "/private/code/shop" };

const file = (path: string, ignored = false): ListedFile => ({ path, ignored });

/** A worktree holding `files`, which records what the resolver asked. */
function lookups(files: readonly ListedFile[], listing?: WorktreeFilesResult) {
	const asked: string[] = [];
	const present = new Set(files.map(item => item.path));
	const given: TerminalPathLookups = {
		async exists(relative) {
			asked.push(`exists ${relative}`);
			return present.has(relative) || [...present].some(path => path.startsWith(`${relative}/`));
		},
		async listFiles(ignored) {
			asked.push(ignored ? "list with ignored" : "list");
			return listing ?? { outcome: "listed", files: files.filter(item => ignored || !item.ignored), complete: true };
		},
	};
	return { asked, given };
}

const SHOP = [
	file("README.md"),
	file("app/Http/Register.php"),
	file("tests/Feature/RegisterTest.php"),
	file("tests/Feature/LoginTest.php"),
	file("tests/Unit/LoginTest.php"),
	file("vendor/acme/tests/RegisterTest.php", true),
	file("dist/bundle.js", true),
	file("dist/only-ignored.js", true),
	file("build/only-ignored.js", true),
];

describe("terminalPathTarget", () => {
	test("a bare file name with one match in the worktree opens that file", async () => {
		const { asked, given } = lookups(SHOP);
		expect(await terminalPathTarget(worktree, "RegisterTest.php", null, given)).toEqual({ kind: "open", path: "tests/Feature/RegisterTest.php" });
		expect(asked).toEqual(["exists RegisterTest.php", "list"]);
	});

	test("the last folders and the name find the file too", async () => {
		const { given } = lookups(SHOP);
		expect(await terminalPathTarget(worktree, "Unit/LoginTest.php", null, given)).toEqual({ kind: "open", path: "tests/Unit/LoginTest.php" });
	});

	test("several matches ask which one", async () => {
		const { given } = lookups(SHOP);
		expect(await terminalPathTarget(worktree, "LoginTest.php", null, given)).toEqual({
			kind: "choose",
			files: [file("tests/Feature/LoginTest.php"), file("tests/Unit/LoginTest.php")],
		});
	});

	test("no match opens the path as written, so the File tab says it is missing", async () => {
		const { given } = lookups(SHOP);
		expect(await terminalPathTarget(worktree, "Missing.php", null, given)).toEqual({ kind: "open", path: "Missing.php" });
	});

	test("a path that is there at the top of the worktree opens as before, without listing", async () => {
		const { asked, given } = lookups(SHOP);
		expect(await terminalPathTarget(worktree, "./README.md", null, given)).toEqual({ kind: "open", path: "./README.md" });
		expect(asked).toEqual(["exists README.md"]);
	});

	test("an ignored file at the top that is there is not traded for a copy elsewhere", async () => {
		const { given } = lookups([file("RegisterTest.php", true), ...SHOP]);
		expect(await terminalPathTarget(worktree, "RegisterTest.php", null, given)).toEqual({ kind: "open", path: "RegisterTest.php" });
	});

	test("the shell's current folder comes after the top of the worktree and before the name", async () => {
		const { asked, given } = lookups(SHOP);
		expect(await terminalPathTarget(worktree, "LoginTest.php", "tests/Unit", given)).toEqual({ kind: "open", path: "tests/Unit/LoginTest.php" });
		expect(asked).toEqual(["exists LoginTest.php", "exists tests/Unit/LoginTest.php"]);
		const top = lookups([file("LoginTest.php"), ...SHOP]);
		expect(await terminalPathTarget(worktree, "LoginTest.php", "tests/Unit", top.given)).toEqual({ kind: "open", path: "LoginTest.php" });
	});

	test("a path that is not in the shell's folder is looked for by name", async () => {
		const { given } = lookups(SHOP);
		expect(await terminalPathTarget(worktree, "RegisterTest.php", "app", given)).toEqual({ kind: "open", path: "tests/Feature/RegisterTest.php" });
	});

	test("a path that steps up from the shell's folder opens when it stays in the worktree, and as before when it leaves", async () => {
		const { asked, given } = lookups(SHOP);
		expect(await terminalPathTarget(worktree, "../../README.md", "tests", given)).toEqual({ kind: "open", path: "../../README.md" });
		expect(asked).toEqual([]);
		const up = lookups(SHOP);
		expect(await terminalPathTarget(worktree, "../README.md", "tests", up.given)).toEqual({ kind: "open", path: "README.md" });
		expect(up.asked).toEqual(["exists README.md"]);
		const unknown = lookups(SHOP);
		expect(await terminalPathTarget(worktree, "../README.md", null, unknown.given)).toEqual({ kind: "open", path: "../README.md" });
		expect(unknown.asked).toEqual([]);
	});

	test("complete paths, inside the worktree or out, open as before without a look", async () => {
		for (const path of ["/code/shop/RegisterTest.php", "/etc/hosts", "C:/code/x.ts"]) {
			const { asked, given } = lookups(SHOP);
			expect(await terminalPathTarget(worktree, path, "tests", given)).toEqual({ kind: "open", path });
			expect(asked).toEqual([]);
		}
	});

	test("the ignored files are listed only when no other file ends in the path", async () => {
		const { asked, given } = lookups(SHOP);
		expect(await terminalPathTarget(worktree, "RegisterTest.php", null, given)).toEqual({ kind: "open", path: "tests/Feature/RegisterTest.php" });
		expect(asked).toEqual(["exists RegisterTest.php", "list"]);
		const ignored = lookups(SHOP);
		expect(await terminalPathTarget(worktree, "bundle.js", null, ignored.given)).toEqual({ kind: "open", path: "dist/bundle.js" });
		expect(ignored.asked).toEqual(["exists bundle.js", "list", "list with ignored"]);
		const twice = lookups(SHOP);
		expect(await terminalPathTarget(worktree, "only-ignored.js", null, twice.given)).toEqual({ kind: "choose", files: [file("dist/only-ignored.js", true), file("build/only-ignored.js", true)] });
	});

	test("files that could not be listed leave the path as written", async () => {
		const { given } = lookups(SHOP, { outcome: "failed", message: "Git did not answer." });
		expect(await terminalPathTarget(worktree, "RegisterTest.php", null, given)).toEqual({ kind: "open", path: "RegisterTest.php" });
	});

	test("a listing that is not complete still finds what it has", async () => {
		const { given } = lookups(SHOP, { outcome: "listed", files: [file("tests/Feature/RegisterTest.php")], complete: false });
		expect(await terminalPathTarget(worktree, "RegisterTest.php", null, given)).toEqual({ kind: "open", path: "tests/Feature/RegisterTest.php" });
	});
});

describe("filesEndingIn", () => {
	test("matches whole names and whole folders, never part of one", () => {
		expect(filesEndingIn(SHOP, "Register.php").map(item => item.path)).toEqual(["app/Http/Register.php"]);
		expect(filesEndingIn(SHOP, "Test.php")).toEqual([]);
		expect(filesEndingIn(SHOP, "ature/LoginTest.php")).toEqual([]);
	});

	test("prefers files Git does not ignore, and falls back to ignored ones", () => {
		expect(filesEndingIn(SHOP, "RegisterTest.php").map(item => item.path)).toEqual(["tests/Feature/RegisterTest.php"]);
		expect(filesEndingIn(SHOP, "only-ignored.js").map(item => item.path)).toEqual(["dist/only-ignored.js", "build/only-ignored.js"]);
	});
});

describe("shellFolderOfOsc7", () => {
	test("reads the folder of a file address, percent-decoded", () => {
		expect(shellFolderOfOsc7("file://laptop/code/shop/tests")).toBe("/code/shop/tests");
		expect(shellFolderOfOsc7("file:///code/my%20shop")).toBe("/code/my shop");
		expect(shellFolderOfOsc7("file://pc/C:/code/shop")).toBe("C:/code/shop");
	});

	test("anything else is no folder", () => {
		for (const data of ["", "/code/shop", "kitty-shell-cwd://host/code", "file://host", "file://host/bad%zz", "file://host/a%00b"]) {
			expect(shellFolderOfOsc7(data)).toBeNull();
		}
	});
});

describe("shellFolderInWorktree", () => {
	test("the top of the worktree is empty, by either of its paths", () => {
		expect(shellFolderInWorktree(worktree, "/code/shop")).toBe("");
		expect(shellFolderInWorktree(worktree, "/code/shop/")).toBe("");
		expect(shellFolderInWorktree(worktree, "/private/code/shop")).toBe("");
	});

	test("a folder in it is relative to it", () => {
		expect(shellFolderInWorktree(worktree, "/code/shop/tests/Unit")).toBe("tests/Unit");
		expect(shellFolderInWorktree(worktree, "/private/code/shop/tests")).toBe("tests");
	});

	test("an unknown folder, one outside, and a relative one are none", () => {
		expect(shellFolderInWorktree(worktree, null)).toBeNull();
		expect(shellFolderInWorktree(worktree, "/code/other")).toBeNull();
		expect(shellFolderInWorktree(worktree, "/code/shopping")).toBeNull();
		expect(shellFolderInWorktree(worktree, "tests")).toBeNull();
	});
});
