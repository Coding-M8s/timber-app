import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseClientMessage, parseHostMessage } from "../src/shared/host-protocol";
import { findHostPaths, hostPaths, hostParentFolders, hostsIn, isPipePath, pipePath } from "../src/bun/host-paths";
import { newNonce, proofOf, provesToken } from "../src/bun/host-proof";
import { treeOf, windowsSessionProcesses } from "../src/bun/process-tree";
import { privateAccessList, privateTo } from "../src/bun/sddl";
import { copyOf, windowsLaunch } from "../src/bun/windows-host";

/* The parts of the Windows session host that need no Windows (issue 1589). tests/session-host-windows.test.ts runs it for real. */

const me = "S-1-5-21-1-2-3-1001";
const other = "S-1-5-21-1-2-3-1004";

describe("access lists", () => {
	test("the private list leaves the system and the person alone, a folder's passing to what is in it", () => {
		expect(privateAccessList(me, false)).toBe(`D:P(A;;FA;;;SY)(A;;FA;;;${me})`);
		expect(privateAccessList(me, true)).toBe(`D:P(A;OICI;FA;;;SY)(A;OICI;FA;;;${me})`);
		expect(privateTo(`O:${me}${privateAccessList(me, true)}`, me)).toBe(true);
	});

	test("what others may open, or another user owns, is not private", () => {
		// As a pipe Bun makes has it: Everyone and Anonymous may read.
		expect(privateTo(`O:${me}G:${me}D:(A;;FR;;;WD)(A;;FR;;;AN)(A;;FA;;;SY)(A;;FA;;;BA)(A;;FA;;;${me})`, me)).toBe(false);
		// As %LOCALAPPDATA% had it on the machine tried: a local group may read, inherited.
		expect(privateTo(`O:${me}D:AI(A;OICIID;0x1200a9;;;${other})(A;OICIID;FA;;;SY)(A;OICIID;FA;;;BA)(A;OICIID;FA;;;${me})`, me)).toBe(false);
		expect(privateTo(`O:${other}D:P(A;;FA;;;SY)(A;;FA;;;${other})`, me)).toBe(false);
		expect(privateTo(`O:${me}D:NO_ACCESS_CONTROL`, me)).toBe(false);
		expect(privateTo(`O:${me}`, me)).toBe(false);
	});

	test("the system and Administrators may hold an entry, a deny entry takes nothing, and an inherited list counts as the person's own", () => {
		expect(privateTo(`O:${me}D:AI(A;ID;FA;;;SY)(A;ID;FA;;;BA)(A;ID;FA;;;${me})(D;;FW;;;WD)`, me)).toBe(true);
		expect(privateTo(`O:${me}G:S-1-5-21-1-2-3-513D:PAI(A;OICI;FA;;;SY)(A;OICI;FA;;;${me})S:AI(ML;;NW;;;LW)`, me)).toBe(true);
	});

	test("what an elevated program made is owned by Administrators, and the built-in Administrator is written by its alias", () => {
		expect(privateTo(`O:BAD:P(A;;FA;;;SY)(A;;FA;;;${me})`, me)).toBe(true);
		const administrator = "S-1-5-21-1-2-3-500";
		expect(privateTo("O:LAD:P(A;;FA;;;SY)(A;;FA;;;LA)", administrator)).toBe(true);
		expect(privateTo("O:LAD:P(A;;FA;;;SY)(A;;FA;;;LA)", me)).toBe(false);
	});
});

describe("the host's proof", () => {
	test("only the token's holder answers a nonce, and each nonce is new", () => {
		const token = "a".repeat(64);
		const nonce = newNonce();
		expect(nonce).toMatch(/^[0-9a-f]{64}$/);
		expect(newNonce()).not.toBe(nonce);
		expect(provesToken(token, nonce, proofOf(token, nonce))).toBe(true);
		expect(provesToken(token, nonce, proofOf("b".repeat(64), nonce))).toBe(false);
		expect(provesToken(token, nonce, proofOf(token, newNonce()))).toBe(false);
		expect(provesToken(token, nonce, "")).toBe(false);
	});

	test("prove and proof carry 32 bytes as hex, and nothing else is read", () => {
		const frame = (header: object) => ({ header: header as Record<string, unknown>, body: new Uint8Array() });
		const hex = "0123456789abcdef".repeat(4);
		expect(parseClientMessage(frame({ type: "prove", nonce: hex }))).toEqual({ type: "prove", nonce: hex });
		expect(parseHostMessage(frame({ type: "proof", proof: hex }))).toEqual({ type: "proof", proof: hex });
		for (const bad of ["", "xyz", hex.toUpperCase(), `${hex}00`, 7]) {
			expect(parseClientMessage(frame({ type: "prove", nonce: bad }))).toBeNull();
			expect(parseHostMessage(frame({ type: "proof", proof: bad }))).toBeNull();
		}
	});
});

describe("where a Windows host listens", () => {
	const options = { environment: { LOCALAPPDATA: "C:\\Users\\me\\AppData\\Local" }, channel: "stable", settingsFolder: "C:\\Users\\me\\AppData\\Roaming\\timber-app", platform: "win32", user: me };

	test("a pipe named for the channel and the person, beside a folder in the local app data", () => {
		const paths = hostPaths(options);
		expect(paths.folder).toBe("C:\\Users\\me\\AppData\\Local\\timber-app\\timber-app-host-stable");
		expect(paths.token).toBe("C:\\Users\\me\\AppData\\Local\\timber-app\\timber-app-host-stable\\token");
		expect(paths.socket).toMatch(/^\\\\\.\\pipe\\timber-app-host-stable-[0-9a-f]{8}$/);
		expect(isPipePath(paths.socket)).toBe(true);
		expect(isPipePath("/run/user/1/timber-app-host-stable/host.sock")).toBe(false);
		// Another Windows user of the machine gets another pipe.
		expect(hostPaths({ ...options, user: other }).socket).not.toBe(paths.socket);
		expect(pipePath("timber-app-host-stable", me)).toBe(paths.socket);
		expect(findHostPaths(options, () => false)).toEqual(paths);
	});

	test("the settings folder holds it where there is no local app data, and one folder is looked in", () => {
		expect(hostPaths({ ...options, environment: {} }).folder).toBe("C:\\Users\\me\\AppData\\Roaming\\timber-app\\timber-app-host-stable");
		expect(hostParentFolders(options.environment, options.settingsFolder, "win32")).toEqual(["C:\\Users\\me\\AppData\\Local\\timber-app"]);
	});

	test("every host folder found is given its pipe", () => {
		const root = mkdtempSync(join(tmpdir(), "wh-"));
		try {
			mkdirSync(join(root, "timber-app-host-stable"));
			mkdirSync(join(root, "host-copies"));
			const found = hostsIn([root], { platform: "win32", user: me });
			expect(found.map(host => host.socket)).toEqual([pipePath("timber-app-host-stable", me)]);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});
});

describe("a Windows session's process tree", () => {
	const table = [
		{ pid: 0, parent: 0 },
		{ pid: 4, parent: 0 },
		{ pid: 10, parent: 4 },
		{ pid: 20, parent: 10 },
		{ pid: 21, parent: 10 },
		{ pid: 30, parent: 20 },
		{ pid: 40, parent: 99 },
	];

	test("is the shell and what it started, down every level, and what started it is not in it", () => {
		expect(treeOf(10, table).sort((a, b) => a - b)).toEqual([10, 20, 21, 30]);
		expect(treeOf(20, table).sort((a, b) => a - b)).toEqual([20, 30]);
		// A shell that ended leaves what it started, which still names it.
		expect(treeOf(10, table.filter(entry => entry.pid !== 10)).sort((a, b) => a - b)).toEqual([20, 21, 30]);
		expect(treeOf(77, table)).toEqual([]);
		// Never the idle process's or the system's, whatever names them.
		expect(treeOf(0, table)).toEqual([]);
		expect(treeOf(4, table)).toEqual([]);
	});

	test("is read again each time, once the shell ended only its leftovers, and the tree taken at the close is ended after the wait", () => {
		let now = table;
		const processes = windowsSessionProcesses(() => now);
		expect(processes.members({ pid: 10, leftovers: null })?.sort((a, b) => a - b)).toEqual([10, 20, 21, 30]);
		expect(processes.leftAt(10).sort((a, b) => a - b)).toEqual([20, 21, 30]);
		expect(processes.members({ pid: 10, leftovers: [21] })).toEqual([21]);
		const left = processes.watchEnd!({ pid: 10, leftovers: null });
		// 20 ended, so 30 no longer names a process of the tree; it is still ended.
		now = table.filter(entry => entry.pid !== 20 && entry.pid !== 10);
		expect(processes.members({ pid: 10, leftovers: null })).toEqual([21]);
		expect(left().sort((a, b) => a - b)).toEqual([21, 30]);
		expect(windowsSessionProcesses(() => null).members({ pid: 10, leftovers: null })).toBeNull();
	});
});

describe("how a click starts the installed app on Windows", () => {
	test("through the install's launcher, and not at all for a copy run from source", () => {
		const install = "C:\\Users\\me\\AppData\\Local\\com.codingm8s.timber-app\\stable";
		const launch = windowsLaunch(`${install}\\app\\bin\\bun.exe`, { A: "b", B: undefined }, path => path === `${install}\\app\\bin\\launcher.exe`);
		expect(launch).toEqual({ executable: `${install}\\app\\bin\\launcher.exe`, args: [], env: { A: "b" }, cwd: install });
		expect(windowsLaunch("C:\\src\\node_modules\\bun.exe", {}, () => true)).toBeNull();
		expect(windowsLaunch(`${install}\\app\\bin\\bun.exe`, {}, () => false)).toBeNull();
	});

	test("a host knows the copy it runs from", () => {
		const root = join("C:", "x", "host-copies");
		expect(copyOf(join(root, "abc", "bin", "bun.exe"), root)).toBe("abc");
		expect(copyOf(join("C:", "y", "bin", "bun.exe"), root)).toBeNull();
	});
});
