import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { fileURLToPath } from "node:url";
import { installHooks } from "../scripts/install-hooks";
import { git } from "./support/timber";

const root = fileURLToPath(new URL("..", import.meta.url));
const CHECKS = [
	"run typecheck",
	"run check:fallow:quick",
	"run test tests/webkit-tests.test.ts",
	"run check:audit",
];

let folder: string;
let origin: string;
let primary: string;
let bin: string;
let log: string;

/** The environment with `bin` first on the path, whatever case the platform spells PATH in. */
function hookEnv(extra: Record<string, string> = {}): Record<string, string | undefined> {
	const env: Record<string, string | undefined> = { ...process.env, GIT_CONFIG_GLOBAL: "", GIT_CONFIG_NOSYSTEM: "1", STUB_LOG: log, ...extra };
	const key = Object.keys(env).find((name) => name.toUpperCase() === "PATH") ?? "PATH";
	env[key] = `${bin}${delimiter}${env[key] ?? ""}`;
	return env;
}

/**
 * `git push` in `cwd` with the stub tools on the path; its exit code and errors.
 * The hooks are this checkout's, unless `ownHooks` leaves the clone's own config to choose them.
 */
function push(cwd: string, args: string[], extra: Record<string, string> = {}, ownHooks = false) {
	const hooks = ownHooks ? [] : ["-c", `core.hooksPath=${join(root, ".githooks")}`];
	const result = Bun.spawnSync(["git", ...hooks, "push", ...args], {
		cwd, stdin: "ignore", stdout: "pipe", stderr: "pipe", env: hookEnv(extra),
	});
	return { exitCode: result.exitCode, stderr: result.stderr.toString() };
}

/** The stub commands the hook ran, in order. */
function ran(): string[] {
	return existsSync(log) ? readFileSync(log, "utf8").split("\n").filter(Boolean) : [];
}

function remoteHas(branch: string): boolean {
	return git(origin, "branch", "--list", branch).trim() !== "";
}

/** Stand-ins for bun and bunx that write their arguments to STUB_LOG and fail when they contain STUB_FAIL. */
function writeStubs(): void {
	mkdirSync(bin);
	for (const name of ["bun", "bunx"]) {
		const stub = join(bin, name);
		writeFileSync(stub, [
			"#!/bin/sh",
			'echo "$*" >> "$STUB_LOG"',
			'echo "${GIT_DIR-unset}" >> "$STUB_LOG.git-dir"',
			'if [ -n "$STUB_FAIL" ]; then case "$*" in *"$STUB_FAIL"*) echo "stub failure" >&2; exit 1 ;; esac; fi',
			"exit 0",
			"",
		].join("\n"));
		chmodSync(stub, 0o755);
	}
}

beforeEach(() => {
	folder = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-hooks-")));
	origin = join(folder, "origin.git");
	primary = join(folder, "sample");
	bin = join(folder, "bin");
	log = join(folder, "ran.log");
	git(folder, "init", "--bare", "--initial-branch=main", origin);
	git(folder, "init", "--initial-branch=main", primary);
	writeFileSync(join(primary, "a.txt"), "one\n");
	git(primary, "add", "a.txt");
	git(primary, "commit", "-m", "First");
	git(primary, "remote", "add", "origin", origin);
	git(primary, "push", "origin", "main");
	writeStubs();
});

afterEach(() => rmSync(folder, { recursive: true, force: true }));

describe("bun install turns the hooks on", () => {
	test("a fresh clone gets core.hooksPath .githooks, once, and a second run leaves it", () => {
		expect(installHooks(primary)).toBe("set");
		expect(git(primary, "config", "--local", "--get", "core.hooksPath").trim()).toBe(".githooks");
		expect(installHooks(primary)).toBe("already");
	});

	test("a linked worktree sets it for the whole clone", () => {
		const linked = join(folder, "linked");
		git(primary, "worktree", "add", "-b", "feature", linked);
		expect(installHooks(linked)).toBe("set");
		expect(git(primary, "config", "--local", "--get", "core.hooksPath").trim()).toBe(".githooks");
	});

	test("a clone that points core.hooksPath elsewhere keeps it", () => {
		git(primary, "config", "core.hooksPath", "my-hooks");
		expect(installHooks(primary)).toBe("kept");
		expect(git(primary, "config", "--local", "--get", "core.hooksPath").trim()).toBe("my-hooks");
	});

	test("a folder inside another repository leaves that repository's config alone", () => {
		const vendored = join(primary, "vendor", "download");
		mkdirSync(vendored, { recursive: true });
		expect(installHooks(vendored)).toBe("not-a-repository");
		expect(() => git(primary, "config", "--local", "--get", "core.hooksPath")).toThrow();
	});

	test("a folder that is not a Git work tree is left alone, without an error", () => {
		const plain = join(folder, "download");
		mkdirSync(plain);
		expect(installHooks(plain)).toBe("not-a-repository");
		expect(existsSync(join(plain, ".git"))).toBe(false);
	});
});

describe("the pre-push hook", () => {
	beforeEach(() => {
		mkdirSync(join(primary, "node_modules"));
		git(primary, "switch", "-c", "feature");
		writeFileSync(join(primary, "a.txt"), "two\n");
		git(primary, "commit", "-am", "Second");
	});

	test("a clean push runs the four checks in order and goes through", () => {
		const result = push(primary, ["origin", "feature"]);
		expect(result.exitCode).toBe(0);
		expect(ran()).toEqual(CHECKS);
		expect(remoteHas("feature")).toBe(true);
	});

	for (const [failing, named] of [
		["typecheck", "bun run typecheck"],
		["check:fallow:quick", "bun run check:fallow:quick"],
		["webkit-tests", "bun run test tests/webkit-tests.test.ts"],
		["check:audit", "bun run check:audit"],
	] as const) {
		test(`a failing ${failing} refuses the push, names the check, and runs no later check`, () => {
			const result = push(primary, ["origin", "feature"], { STUB_FAIL: failing });
			expect(result.exitCode).not.toBe(0);
			expect(result.stderr).toContain(`"${named}" failed, so the push was refused`);
			expect(result.stderr).toContain("--no-verify");
			const index = CHECKS.findIndex((check) => check.includes(failing));
			expect(ran()).toEqual(CHECKS.slice(0, index + 1));
			expect(remoteHas("feature")).toBe(false);
		});
	}

	test("the audit compares with an origin/main fetched just before it", () => {
		const other = join(folder, "other");
		git(folder, "clone", origin, other);
		writeFileSync(join(other, "b.txt"), "new on main\n");
		git(other, "add", "b.txt");
		git(other, "commit", "-m", "Moved main");
		git(other, "push", "origin", "main");

		expect(push(primary, ["origin", "feature"]).exitCode).toBe(0);
		expect(git(primary, "rev-parse", "origin/main")).toBe(git(origin, "rev-parse", "main"));
	});

	test("a failed fetch warns and goes on with the origin/main already there", () => {
		git(primary, "config", "remote.origin.pushurl", origin);
		git(primary, "config", "remote.origin.url", join(folder, "missing.git"));
		const result = push(primary, ["origin", "feature"]);
		expect(result.exitCode).toBe(0);
		expect(result.stderr).toContain("could not fetch origin main");
		expect(ran()).toEqual(CHECKS);
		expect(remoteHas("feature")).toBe(true);
	});

	test("--no-verify skips the checks", () => {
		const result = push(primary, ["--no-verify", "origin", "feature"], { STUB_FAIL: "typecheck" });
		expect(result.exitCode).toBe(0);
		expect(ran()).toEqual([]);
		expect(remoteHas("feature")).toBe(true);
	});

	test("deleting a remote branch runs no check", () => {
		expect(push(primary, ["--no-verify", "origin", "feature"]).exitCode).toBe(0);
		const result = push(primary, ["origin", "--delete", "feature"], { STUB_FAIL: "typecheck" });
		expect(result.exitCode).toBe(0);
		expect(ran()).toEqual([]);
		expect(remoteHas("feature")).toBe(false);
	});

	test("without node_modules the push is refused with a hint to run bun install", () => {
		rmSync(join(primary, "node_modules"), { recursive: true });
		const result = push(primary, ["origin", "feature"]);
		expect(result.exitCode).not.toBe(0);
		expect(result.stderr).toContain("run bun install first");
		expect(ran()).toEqual([]);
		expect(remoteHas("feature")).toBe(false);
	});

	test("a push from a linked worktree runs the checks there, with the relative hooks path bun install sets", () => {
		mkdirSync(join(primary, ".githooks"));
		copyFileSync(join(root, ".githooks/pre-push"), join(primary, ".githooks/pre-push"));
		git(primary, "add", ".githooks/pre-push");
		git(primary, "update-index", "--chmod=+x", ".githooks/pre-push");
		git(primary, "commit", "-m", "Hooks");
		expect(installHooks(primary)).toBe("set");
		const linked = join(folder, "linked");
		git(primary, "worktree", "add", "-b", "other", linked);
		mkdirSync(join(linked, "node_modules"));

		const refused = push(linked, ["origin", "other"], { STUB_FAIL: "check:fallow:quick" }, true);
		expect(refused.exitCode).not.toBe(0);
		expect(refused.stderr).toContain('"bun run check:fallow:quick" failed');
		expect(remoteHas("other")).toBe(false);
		rmSync(log);

		expect(push(linked, ["origin", "other"], {}, true).exitCode).toBe(0);
		expect(ran()).toEqual(CHECKS);
		// Git sets GIT_DIR for this hook; the checks' own temporary repositories must not inherit it.
		expect(new Set(readFileSync(`${log}.git-dir`, "utf8").split("\n").filter(Boolean))).toEqual(new Set(["unset"]));
		expect(remoteHas("other")).toBe(true);
	});
});
