import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { SOCKET_PATH_LIMIT, ensureHostFolder, hostFolderName, findHostPaths, hostParentFolders, hostPaths, hostSocketsIn, keptSessionsUnavailable, loadToken, readToken, socketPathProblem } from "../src/bun/host-paths";

// These are the POSIX folder and socket. Windows' pipe and access lists are in tests/windows-host-parts.test.ts and tests/session-host-windows.test.ts.
const posix = process.platform !== "win32";

describe.skipIf(!posix)("where the host listens", () => {
	test("the folder is named for the channel, and a copy run from source also for its checkout", () => {
		expect(hostFolderName("stable")).toBe("timber-app-host-stable");
		expect(hostFolderName("canary", "/anywhere")).toBe("timber-app-host-canary");
		const one = hostFolderName("dev", "/work/timber-app");
		const other = hostFolderName("dev", "/work/timber-app-2");
		expect(one).toMatch(/^timber-app-host-dev-[0-9a-f]{8}$/);
		expect(other).not.toBe(one);
		expect(hostFolderName("dev", "/work/timber-app")).toBe(one);
		expect(hostFolderName("dev")).toBe("timber-app-host-dev");
		expect(hostFolderName("a/../b")).toBe("timber-app-host-a____b");
	});

	test("it is under the runtime folder, or the settings folder where there is none", () => {
		expect(hostPaths({ environment: { XDG_RUNTIME_DIR: "/run/user/1000" }, channel: "stable", settingsFolder: "/home/me/.config/Timber" })).toEqual({
			folder: "/run/user/1000/timber-app-host-stable", socket: "/run/user/1000/timber-app-host-stable/host.sock", token: "/run/user/1000/timber-app-host-stable/token",
		});
		for (const environment of [{}, { XDG_RUNTIME_DIR: "" }, { XDG_RUNTIME_DIR: "relative/run" }]) {
			expect(hostPaths({ environment, channel: "canary", settingsFolder: "/home/me/.config/Timber" }).folder).toBe("/home/me/.config/Timber/timber-app-host-canary");
		}
	});

	test("a socket path of 108 bytes or more is refused, counted in bytes", () => {
		expect(socketPathProblem("/run/user/1000/timber-app-host-stable/host.sock")).toBeNull();
		expect(socketPathProblem(`/${"a".repeat(SOCKET_PATH_LIMIT - 2)}`)).toBeNull();
		expect(socketPathProblem(`/${"a".repeat(SOCKET_PATH_LIMIT - 1)}`)).toContain("108");
		// Two bytes each.
		expect(socketPathProblem(`/${"é".repeat(54)}`)).not.toBeNull();
	});
});

describe.skipIf(!posix)("the folder and the token", () => {
	let root: string;
	beforeEach(() => {
		root = mkdtempSync(join(tmpdir(), "th-"));
	});
	afterEach(() => rmSync(root, { recursive: true, force: true }));

	test("the folder is made private, and one others can open is refused", () => {
		const folder = join(root, "a", "host");
		ensureHostFolder(folder);
		expect(statSync(folder).mode & 0o777).toBe(0o700);
		chmodSync(folder, 0o755);
		expect(() => ensureHostFolder(folder)).toThrow("can be opened by others");
		expect(statSync(folder).mode & 0o777).toBe(0o755);
	});

	test("a token file others can read is refused to load and read as none", () => {
		const file = join(root, "token");
		loadToken(file);
		chmodSync(file, 0o644);
		expect(() => loadToken(file)).toThrow("can be read by others");
		expect(readToken(file)).toBeNull();
	});

	test("a folder that is a link, a file, or another user's is refused", () => {
		const real = join(root, "real");
		mkdirSync(real, { mode: 0o700 });
		symlinkSync(real, join(root, "link"));
		expect(() => ensureHostFolder(join(root, "link"))).toThrow();
		expect(() => ensureHostFolder(real, (process.getuid?.() ?? 0) + 1)).toThrow("another user");
	});

	test("the token is made once, readable by the person only, and read back the same", () => {
		const file = join(root, "token");
		expect(readToken(file)).toBeNull();
		const token = loadToken(file);
		expect(token).toMatch(/^[0-9a-f]{64}$/);
		expect(statSync(file).mode & 0o777).toBe(0o600);
		expect(loadToken(file)).toBe(token);
		expect(readToken(file)).toBe(token);
		expect(readFileSync(file, "utf8")).toBe(`${token}\n`);
	});

	test("a token file that holds something else is replaced, and read as none", () => {
		const file = join(root, "token");
		writeFileSync(file, "short");
		expect(readToken(file)).toBeNull();
		expect(loadToken(file)).toMatch(/^[0-9a-f]{64}$/);
	});
});

describe("where sessions can be kept", () => {
	const socket = "/run/user/1000/timber-app-host-stable/host.sock";

	test("on Linux x64 with a socket path that fits, and on Windows x64 with its pipe, they can", () => {
		expect(keptSessionsUnavailable({ platform: "linux", arch: "x64", socket })).toBeNull();
		expect(keptSessionsUnavailable({ platform: "win32", arch: "x64", socket: "\\\\.\\pipe\\timber-app-host-stable-1a2b3c4d" })).toBeNull();
	});

	test("elsewhere the reason says so, and sessions run in the app", () => {
		for (const [platform, arch] of [["darwin", "arm64"], ["darwin", "x64"], ["win32", "arm64"], ["linux", "arm64"]] as const) {
			expect(keptSessionsUnavailable({ platform, arch, socket })).toBe("Keeping sessions running after Timber quits is built for Linux and Windows on x64 only so far. Sessions run in Timber here.");
		}
	});

	test("a socket path that is too long says how long, and is the reason", () => {
		const long = `/${"a".repeat(120)}/host.sock`;
		expect(keptSessionsUnavailable({ platform: "linux", arch: "x64", socket: long })).toStartWith("Keeping sessions running needs a socket, and The socket's path is");
	});
});

describe("where hosts can be found", () => {
	test("the runtime folder when it is set and absolute, and always the settings folder", () => {
		expect(hostParentFolders({ XDG_RUNTIME_DIR: "/run/user/1" }, "/home/a/.config/x", "linux")).toEqual(["/run/user/1", "/home/a/.config/x"]);
		expect(hostParentFolders({}, "/home/a/.config/x", "linux")).toEqual(["/home/a/.config/x"]);
		expect(hostParentFolders({ XDG_RUNTIME_DIR: "relative" }, "/s", "linux")).toEqual(["/s"]);
		expect(hostParentFolders({ XDG_RUNTIME_DIR: "/s" }, "/s", "linux")).toEqual(["/s"]);
	});

	test("every host folder of any channel in them, and none where the folder is not there", () => {
		const root = mkdtempSync(join(tmpdir(), "hp-"));
		try {
			mkdirSync(join(root, "timber-app-host-stable"));
			mkdirSync(join(root, "timber-app-host-dev-1a2b3c4d"));
			mkdirSync(join(root, "elsewhere"));
			expect(hostSocketsIn([root, join(root, "missing")]).sort()).toEqual([join(root, "timber-app-host-dev-1a2b3c4d", "host.sock"), join(root, "timber-app-host-stable", "host.sock")]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe.skipIf(!posix)("finding a host that already runs", () => {
	const options = { environment: { XDG_RUNTIME_DIR: "/run/u" }, channel: "stable", settingsFolder: "/cfg/timber-app" };

	test("the usual folder when a host is there or none is anywhere", () => {
		expect(findHostPaths(options, path => path === "/run/u/timber-app-host-stable/host.sock").socket).toBe("/run/u/timber-app-host-stable/host.sock");
		expect(findHostPaths(options, () => false)).toEqual(hostPaths(options));
	});

	test("the other folder when the host was started where XDG_RUNTIME_DIR was not set", () => {
		const found = findHostPaths(options, path => path === "/cfg/timber-app/timber-app-host-stable/host.sock");
		expect(found).toEqual({ folder: "/cfg/timber-app/timber-app-host-stable", socket: "/cfg/timber-app/timber-app-host-stable/host.sock", token: "/cfg/timber-app/timber-app-host-stable/token" });
	});
});
