import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
	LOGIN_PATH_TIMEOUT_MS,
	applyLoginPath,
	loginPathArguments,
	loginShellOf,
	mergeSearchPaths,
	pathFromShellOutput,
} from "../src/bun/login-path";
import { findExecutable } from "../src/bun/find-executable";
import { windows } from "./support/runtime";

const darwin = process.platform === "darwin";

describe("the PATH read from a login shell", () => {
	test("is taken from between the marks, even when the shell wrote a banner", () => {
		expect(pathFromShellOutput("Welcome\n__TIMBER_PATH__/opt/homebrew/bin:/usr/bin__END_TIMBER_PATH__\n")).toBe("/opt/homebrew/bin:/usr/bin");
		expect(pathFromShellOutput("no marks here")).toBeNull();
		expect(pathFromShellOutput("__TIMBER_PATH____END_TIMBER_PATH__")).toBeNull();
	});

	test("puts the login folders first and keeps a started folder that was not among them", () => {
		expect(mergeSearchPaths("/opt/homebrew/bin:/usr/bin", "/usr/bin:/bin:/custom")).toBe("/opt/homebrew/bin:/usr/bin:/bin:/custom");
		expect(mergeSearchPaths("", "/usr/bin:/bin")).toBe("/usr/bin:/bin");
		expect(mergeSearchPaths("/usr/bin", "")).toBe("/usr/bin");
	});

	test("asks a POSIX shell and fish in their own words", () => {
		expect(loginPathArguments("/bin/zsh")).toEqual(["/bin/zsh", "-l", "-i", "-c", `printf '\\n__TIMBER_PATH__%s__END_TIMBER_PATH__\\n' "$PATH"`]);
		expect(loginPathArguments("/opt/homebrew/bin/fish")[4]).toContain("string join : $PATH");
	});

	test("falls back to zsh when SHELL is missing or not a program", () => {
		const executable = (path: string) => path === "/bin/zsh";
		expect(loginShellOf({ SHELL: "/bin/zsh" }, executable)).toBe("/bin/zsh");
		expect(loginShellOf({}, executable)).toBe("/bin/zsh");
		expect(loginShellOf({ SHELL: "zsh" }, executable)).toBe("/bin/zsh");
		expect(loginShellOf({ SHELL: "/no/such/shell" }, executable)).toBe("/bin/zsh");
		expect(loginShellOf({ SHELL: "/bin/zsh" }, () => false)).toBeNull();
	});
});

describe("on macOS the app takes the login shell's PATH", () => {
	let root: string;
	let bin: string;

	beforeAll(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-login-path-")));
		bin = join(root, "bin");
	});

	afterAll(() => {
		rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
	});

	let shells = 0;
	function shellThatPrints(path: string, extra = ""): string {
		// A Windows file name cannot hold `:` or `\`, and a PATH used as the name would.
		const file = join(root, `shell-${++shells}${extra.replaceAll(/[^A-Za-z0-9_-]/g, "_")}`);
		writeFileSync(file, `#!/bin/sh\n${extra}printf '\\n__TIMBER_PATH__%s__END_TIMBER_PATH__\\n' '${path}'\n`);
		chmodSync(file, 0o755);
		return file;
	}

	// The stand-in shells are POSIX scripts, so these run where there is one.
	test.skipIf(windows)("adds those folders, so a program that was only there is found", async () => {
		const tool = "login-path-tool";
		mkdirSync(bin, { recursive: true });
		writeFileSync(join(bin, tool), "#!/bin/sh\nexit 0\n");
		chmodSync(join(bin, tool), 0o755);
		const environment = { PATH: "/usr/bin:/bin:/usr/sbin:/sbin", SHELL: shellThatPrints(`${bin}:/usr/bin:/bin`) };
		expect(findExecutable(tool, environment.PATH, { what: "the tool", command: "The command", section: "Settings" }).ok).toBe(false);
		await applyLoginPath(environment, { platform: "darwin", isExecutable: () => true });
		expect(environment.PATH.startsWith(`${bin}:`)).toBe(true);
		expect(environment.PATH).toContain("/usr/sbin");
		const found = findExecutable(tool, environment.PATH, { what: "the tool", command: "The command", section: "Settings" });
		expect(found.ok && found.path).toBe(join(bin, tool));
	});

	test.skipIf(windows)("a shell that fails or prints nothing leaves the started PATH", async () => {
		const failing = join(root, "failing-shell");
		writeFileSync(failing, "#!/bin/sh\nexit 1\n");
		chmodSync(failing, 0o755);
		const warnings: string[] = [];
		const failed = { PATH: "/usr/bin:/bin", SHELL: failing };
		await applyLoginPath(failed, { platform: "darwin", isExecutable: () => true, warn: message => warnings.push(message) });
		expect(failed.PATH).toBe("/usr/bin:/bin");
		expect(warnings[0]).toContain("PATH the app was started with");

		const empty = { PATH: "/usr/bin:/bin", SHELL: shellThatPrints("") };
		await applyLoginPath(empty, { platform: "darwin", isExecutable: () => true, warn: () => undefined });
		expect(empty.PATH).toBe("/usr/bin:/bin");
	});

	test.skipIf(windows)("a slow shell does not hold the start past the time limit", async () => {
		const slow = join(root, "slow-shell");
		writeFileSync(slow, "#!/bin/sh\nsleep 10\nprintf '\\n__TIMBER_PATH__/late/bin__END_TIMBER_PATH__\\n'\n");
		chmodSync(slow, 0o755);
		const environment = { PATH: "/usr/bin:/bin", SHELL: slow };
		const started = Date.now();
		await applyLoginPath(environment, { platform: "darwin", timeoutMs: 300, isExecutable: () => true, warn: () => undefined });
		expect(Date.now() - started).toBeLessThan(3_000);
		expect(environment.PATH).toBe("/usr/bin:/bin");
	});

	test("Linux and Windows keep the PATH they were started with", async () => {
		let ran = false;
		const environment = { PATH: "/usr/bin:/bin", SHELL: "/bin/zsh" };
		await applyLoginPath(environment, {
			platform: "linux",
			run: async () => {
				ran = true;
				return "__TIMBER_PATH__/opt/homebrew/bin__END_TIMBER_PATH__";
			},
		});
		expect(ran).toBe(false);
		expect(environment.PATH).toBe("/usr/bin:/bin");
		await applyLoginPath(environment, { platform: "win32", run: async () => { ran = true; return null; } });
		expect(ran).toBe(false);
	});

	test("the real login shell on this Mac adds folders the Dock PATH does not have", async () => {
		if (!darwin) return;
		expect(LOGIN_PATH_TIMEOUT_MS).toBe(5_000);
		const environment = { ...process.env, PATH: "/usr/bin:/bin:/usr/sbin:/sbin" };
		await applyLoginPath(environment, { platform: "darwin" });
		expect(environment.PATH).toContain("/usr/bin");
		expect(environment.PATH!.split(":").length).toBeGreaterThan(4);
		const login = Bun.spawnSync(["/bin/zsh", "-l", "-i", "-c", "printf %s \"$PATH\""], { stdout: "pipe", stderr: "ignore" });
		const loginPath = login.stdout.toString();
		for (const folder of loginPath.split(":").filter(Boolean).slice(0, 3)) {
			expect(environment.PATH).toContain(folder);
		}
	});
});
