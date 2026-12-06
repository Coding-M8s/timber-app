import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type TerminalSessions, createTerminalSessions, sessionEnvironment } from "../src/bun/terminals";
import { TIMBER_CLI_VARIABLE, searchPathKey, sessionTimberOf, withFolderFirst } from "../src/bun/timber";
import type { Repository, TimberStatus } from "../src/shared/model";
import type { TerminalOutput } from "../src/shared/terminal";
import { until } from "./support/runtime";

const windows = process.platform === "win32";
const bundled: TimberStatus = { state: "ready", source: "bundled", path: "/opt/timber-app/timber/timber", version: "0.5.0" };

describe("what a session learns of the Timber the app runs", () => {
	test("the bundled Timber's folder goes first, and every ready Timber is named in TIMBER_CLI", () => {
		expect(sessionTimberOf(bundled)).toEqual({ folder: "/opt/timber-app/timber", cli: "/opt/timber-app/timber/timber" });
		// A folder the person chose, or one on PATH, may hold other programs: their order is the person's.
		for (const source of ["setting", "path", "override"] as const) {
			expect(sessionTimberOf({ ...bundled, source, path: "/usr/local/bin/timber" })).toEqual({ folder: null, cli: "/usr/local/bin/timber" });
		}
	});

	test("a Timber that is not ready changes nothing", () => {
		expect(sessionTimberOf({ state: "not-found", source: "bundled", path: null })).toBeNull();
		expect(sessionTimberOf({ state: "too-old", source: "bundled", path: "/opt/t/timber", found: "0.1.0", required: "0.3.0" })).toBeNull();
	});
});

describe("a session's search path", () => {
	test("puts the app's Timber first, then the person's folders in their order", () => {
		const env = sessionEnvironment({ PATH: "/home/a/.local/bin:/usr/bin:/bin" }, null, null, sessionTimberOf(bundled), "linux");
		expect(env.PATH).toBe("/opt/timber-app/timber:/home/a/.local/bin:/usr/bin:/bin");
		expect(env[TIMBER_CLI_VARIABLE]).toBe("/opt/timber-app/timber/timber");
	});

	test("an empty or missing search path gets no separator, which would mean the current folder", () => {
		expect(sessionEnvironment({ PATH: "" }, null, null, sessionTimberOf(bundled), "linux").PATH).toBe("/opt/timber-app/timber");
		expect(sessionEnvironment({}, null, null, sessionTimberOf(bundled), "linux").PATH).toBe("/opt/timber-app/timber");
		expect(withFolderFirst("/t", undefined, ":")).toBe("/t");
	});

	test("on Windows, the one variable already there is changed, with semicolons, and no second one is added", () => {
		const timber = { folder: "C:\\Program Files\\Timber\\timber", cli: "C:\\Program Files\\Timber\\timber\\timber.exe" };
		const env = sessionEnvironment({ Path: "C:\\Windows;C:\\Users\\a\\bin" }, null, null, timber, "win32");
		expect(env.Path).toBe("C:\\Program Files\\Timber\\timber;C:\\Windows;C:\\Users\\a\\bin");
		expect("PATH" in env).toBe(false);
		expect(sessionEnvironment({ PATH: "C:\\Windows" }, null, null, timber, "win32").PATH).toBe("C:\\Program Files\\Timber\\timber;C:\\Windows");
		expect(searchPathKey({ PATH: "a", Path: "b" })).toBe("PATH");
	});

	test("a Timber chosen elsewhere leaves the search path alone, and none at all drops the TIMBER_CLI another run of the app named", () => {
		const inherited = { PATH: "/usr/bin", [TIMBER_CLI_VARIABLE]: "/home/a/timber" };
		expect(sessionEnvironment(inherited, null, null, { folder: null, cli: "/usr/local/bin/timber" }, "linux")).toMatchObject({ PATH: "/usr/bin", [TIMBER_CLI_VARIABLE]: "/usr/local/bin/timber" });
		const none = sessionEnvironment(inherited, null, null, null, "linux");
		expect(none.PATH).toBe("/usr/bin");
		expect(TIMBER_CLI_VARIABLE in none).toBe(false);
	});
});

describe.skipIf(windows)("command -v timber in a session's shell", () => {
	let root: string;

	beforeEach(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-session-path-")));
	});
	afterEach(() => rmSync(root, { recursive: true, force: true }));

	function fakeTimber(folder: string): string {
		mkdirSync(folder, { recursive: true });
		const path = join(folder, "timber");
		writeFileSync(path, "#!/bin/sh\necho 0.5.0\n");
		chmodSync(path, 0o755);
		return path;
	}

	test("finds the bundled Timber before the person's own", () => {
		const own = fakeTimber(join(root, "own-bin"));
		const app = fakeTimber(join(root, "app", "timber"));
		const env = sessionEnvironment({ PATH: `${join(root, "own-bin")}:/usr/bin:/bin` }, null, null, sessionTimberOf({ ...bundled, path: app }), "linux");
		const found = Bun.spawnSync(["/bin/sh", "-c", "command -v timber"], { env: env as Record<string, string> });
		expect(found.stdout.toString().trim()).toBe(app);
		expect(env.PATH).toBe(`${join(root, "app", "timber")}:${join(root, "own-bin")}:/usr/bin:/bin`);
		expect(own).not.toBe(app);
	});
});

describe.skipIf(windows)("a real session's shell", () => {
	let root: string;
	let repository: string;
	let sessions: TerminalSessions;
	let outputs: TerminalOutput[];

	beforeEach(() => {
		root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-session-timber-")));
		repository = join(root, "repo");
		mkdirSync(repository);
		outputs = [];
	});
	afterEach(() => {
		sessions?.killAll();
		rmSync(root, { recursive: true, force: true });
	});

	const listed = (): Repository => ({
		path: repository, name: "repo", available: true, failure: null, setup: "repository", fallbackBase: null,
		worktrees: [{
			id: "id:repo", path: repository, canonicalPath: repository, branch: "main", head: null, primary: true, detached: false,
			locked: false, prunable: false, pathExists: true, changes: { kind: "known", modified: [], untracked: [] }, base: null, issue: null, sync: null, baseCounts: null,
		}],
	});

	test("runs the app's bundled Timber as timber, and names it in TIMBER_CLI", async () => {
		const own = join(root, "own-bin");
		mkdirSync(own);
		writeFileSync(join(own, "timber"), "#!/bin/sh\necho own\n", { mode: 0o755 });
		const appFolder = join(root, "app", "timber");
		mkdirSync(appFolder, { recursive: true });
		const app = join(appFolder, "timber");
		writeFileSync(app, "#!/bin/sh\necho app\n", { mode: 0o755 });
		sessions = createTerminalSessions({
			findRepository: async path => path === repository ? listed() : null,
			onOutput: output => outputs.push(output),
			onChange: () => {},
			timber: async () => ({ state: "ready", source: "bundled", path: app, version: "0.5.0" }),
			environment: { PATH: `${own}:/usr/bin:/bin`, HOME: root, SHELL: "/bin/sh", PS1: "$ ", LANG: "C.UTF-8" },
			closeMilliseconds: 300,
		});
		const result = await sessions.open({ repository, worktree: repository, cols: 80, rows: 24 });
		if (result.outcome !== "opened") throw new Error(`Not opened: ${JSON.stringify(result)}`);
		const id = result.session.id;
		sessions.write(id, 'echo "ran:$(timber):$TIMBER_CLI:end"\r');
		const printed = () => outputs.filter(output => output.id === id).map(output => output.data).join("");
		expect(await until(() => printed().includes(`ran:app:${app}:end`))).toBe(true);
	});
});
