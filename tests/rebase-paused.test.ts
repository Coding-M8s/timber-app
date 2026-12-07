import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rebasePausedIn } from "../src/bun/read-git";

const root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-rebase-paused-")));
afterAll(() => rmSync(root, { recursive: true, force: true }));

const ISOLATED = { GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null", HOME: root };
function git(cwd: string, ...args: string[]): number {
	return Bun.spawnSync(["git", "-c", "user.name=Test", "-c", "user.email=test@example.invalid", ...args], { cwd, env: { ...process.env, ...ISOLATED }, stdout: "ignore", stderr: "ignore" }).exitCode;
}

describe("rebasePausedIn, read before timber rebase --resolve starts", () => {
	test("is true only while Git has a rebase stopped on conflicts there, and reads nothing else", async () => {
		const repository = join(root, "repo");
		git(root, "init", "-q", "-b", "main", repository);
		writeFileSync(join(repository, "a.txt"), "base\n");
		git(repository, "add", "a.txt");
		git(repository, "commit", "-q", "-m", "base");
		git(repository, "checkout", "-q", "-b", "feature");
		writeFileSync(join(repository, "a.txt"), "feature\n");
		git(repository, "commit", "-q", "-am", "feature");
		git(repository, "checkout", "-q", "main");
		writeFileSync(join(repository, "a.txt"), "main\n");
		git(repository, "commit", "-q", "-am", "main");
		git(repository, "checkout", "-q", "feature");
		expect(await rebasePausedIn(repository)).toBe(false);

		expect(git(repository, "rebase", "main")).not.toBe(0);
		const conflicted = readFileSync(join(repository, "a.txt"), "utf8");
		expect(await rebasePausedIn(repository)).toBe(true);
		// A read-only query: the conflicted file is left as Git left it.
		expect(readFileSync(join(repository, "a.txt"), "utf8")).toBe(conflicted);

		git(repository, "rebase", "--abort");
		expect(await rebasePausedIn(repository)).toBe(false);
		expect(await rebasePausedIn(join(root, "missing"))).toBe(false);
	});
});
