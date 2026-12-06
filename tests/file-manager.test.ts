import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFileManagerOpener, fileManagerCommand } from "../src/bun/file-manager";
import type { Repository } from "../src/shared/model";
import { until, windows } from "./support/runtime";

describe("the command that shows a folder in the file manager", () => {
	// A folder with a space, quotes, a comma, and shell syntax: each is one argument, as it is.
	const folder = "/work/my repo-worktrees/feat 'x\",y $(touch pwned)";

	test("is the system's opener with the folder whole as its one argument", () => {
		expect(fileManagerCommand("linux", folder)).toEqual(["xdg-open", folder]);
		expect(fileManagerCommand("darwin", folder)).toEqual(["open", folder]);
		expect(fileManagerCommand("win32", "C:\\work\\feat x")).toEqual(["explorer.exe", "C:\\work\\feat x"]);
		// Git may print a Windows path with forward slashes; Explorer gets its own form.
		expect(fileManagerCommand("win32", "C:/work/feat x")).toEqual(["explorer.exe", "C:\\work\\feat x"]);
	});

	test("is none on a system the app knows no file manager for", () => {
		expect(fileManagerCommand("freebsd", folder)).toBeNull();
	});
});

// The stand-in openers are shell scripts named xdg-open and open, the Linux and macOS openers.
describe.skipIf(windows)("showing a worktree's folder, with stand-in openers", () => {
	let root: string;
	let bin: string;
	let record: string;
	let repository: string;
	let worktree: string;
	let missing: string;

	beforeAll(() => {
		// Paths are compared as the opener sees them, so resolve the temporary folder once (it is a link on macOS).
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-file-manager-")));
		bin = join(root, "bin");
		record = join(bin, "calls");
		repository = join(root, "my repo");
		worktree = join(root, "my repo-worktrees", "feat $(touch pwned)");
		missing = join(root, "my repo-worktrees", "gone");
		for (const folder of [bin, repository, worktree]) mkdirSync(folder, { recursive: true });
		// A stand-in opener that writes each argument on a line of its own.
		for (const name of ["xdg-open", "open"]) {
			writeFileSync(join(bin, name), `#!/bin/sh\nfor argument in "$@"; do printf '%s\\n' "$argument"; done > "${record}.tmp"\nmv "${record}.tmp" "${record}"\n`);
			chmodSync(join(bin, name), 0o755);
		}
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true });
	});

	/** The repository as the app's list would answer, listing the worktree and one whose folder is gone. */
	const listed = (): Repository => ({
		path: repository, name: "my repo", available: true, failure: null, setup: "repository", fallbackBase: null,
		worktrees: [worktree, missing].map(path => ({
			id: path, path, canonicalPath: path, branch: "feat/x", head: null, primary: false, detached: false, locked: false, prunable: false,
			pathExists: path === worktree, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
		})),
	});

	const opener = (platform: NodeJS.Platform, path = bin) => createFileManagerOpener({
		findRepository: async path => (path === repository ? listed() : null),
		findKnownRepository: async () => null,
		platform,
		path,
	});

	async function shown(platform: NodeJS.Platform): Promise<string[]> {
		rmSync(record, { force: true });
		expect(await opener(platform).show({ repository, worktree })).toEqual({ outcome: "shown" });
		expect(await until(() => existsSync(record))).toBe(true);
		return readFileSync(record, "utf8").split("\n").slice(0, -1);
	}

	test("the opener gets the listed folder as one argument, never read by a shell", async () => {
		expect(await shown("linux")).toEqual([worktree]);
		expect(await shown("darwin")).toEqual([worktree]);
		expect(existsSync("pwned")).toBe(false);
		expect(existsSync(join(bin, "pwned"))).toBe(false);
	});

	test("a folder that is missing, not listed, or of a repository not in the list opens nothing, and says so", async () => {
		rmSync(record, { force: true });
		expect(await opener("linux").show({ repository, worktree: missing })).toEqual({ outcome: "failed", message: `The folder ${missing} is missing. No file manager was opened.` });
		expect(await opener("linux").show({ repository, worktree: join(root, "elsewhere") }))
			.toEqual({ outcome: "failed", message: `Timber lists no worktree at ${join(root, "elsewhere")} in ${repository}. No file manager was opened. Refresh the list.` });
		expect(await opener("linux").show({ repository: join(root, "other"), worktree }))
			.toEqual({ outcome: "failed", message: `${join(root, "other")} is not a repository in this app's list. No file manager was opened.` });
		expect(await opener("linux").show({ repository, worktree: "relative/path" })).toMatchObject({ outcome: "failed" });
		expect(existsSync(record)).toBe(false);
	});

	test("an opener not on the PATH, or a system with none, says so", async () => {
		expect(await opener("linux", join(root, "empty")).show({ repository, worktree }))
			.toEqual({ outcome: "failed", message: "Could not start xdg-open, which shows folders on this system. Is it installed and on the PATH? No file manager was opened." });
		expect(await opener("freebsd").show({ repository, worktree })).toEqual({ outcome: "failed", message: "The app knows no file manager on freebsd. No file manager was opened." });
	});
});
