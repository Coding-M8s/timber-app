import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type RunProgram, lockCommands, lockWindowsCrewRoot, sidOfWhoami, windowsCrewRoot } from "../src/bun/windows-crew-folder";

const SID = "S-1-5-21-1527997549-3790840525-2184319396-1001";

describe("the crew folders' parent on Windows (issue 1591)", () => {
	let scratch: string;
	beforeEach(() => {
		scratch = mkdtempSync(join(tmpdir(), "timber-app-crew-root-test-"));
	});
	afterEach(() => rmSync(scratch, { recursive: true, force: true }));

	test("is in the local application data, beside the app's other local folders", () => {
		expect(windowsCrewRoot({ LOCALAPPDATA: "C:\\Users\\a\\AppData\\Local" })).toBe("C:\\Users\\a\\AppData\\Local\\timber-app\\crew");
		expect(windowsCrewRoot({})).toBeNull();
		expect(windowsCrewRoot({ LOCALAPPDATA: "relative" })).toBeNull();
	});

	test("the person's SID is read from whoami, and nothing else is taken for one", () => {
		expect(sidOfWhoami(`"desktop\\a","${SID}"\r\n`)).toBe(SID);
		for (const output of ["", "\"desktop\\a\",\"nobody\"", "ERROR: Access is denied."]) expect(sidOfWhoami(output)).toBeNull();
	});

	test("its access list drops what it was given or inherits, and lets in only the person, SYSTEM, and Administrators", () => {
		expect(lockCommands("icacls.exe", "C:\\x\\crew", SID)).toEqual([
			["icacls.exe", "C:\\x\\crew", "/reset", "/Q"],
			["icacls.exe", "C:\\x\\crew", "/inheritance:r", "/grant:r", `*${SID}:(OI)(CI)F`, "/grant:r", "*S-1-5-18:(OI)(CI)F", "/grant:r", "*S-1-5-32-544:(OI)(CI)F", "/Q"],
		]);
	});

	test("it is made, and each program is run as an argument list", () => {
		const ran: (readonly string[])[] = [];
		const run: RunProgram = argv => (ran.push(argv), { code: 0, stdout: `"desktop\\a","${SID}"` });
		const root = join(scratch, "timber-app", "crew");
		expect(lockWindowsCrewRoot(root, run, { SystemRoot: "C:\\Windows" })).toBeNull();
		expect(ran.map(argv => argv[0])).toEqual(["C:\\Windows\\System32\\whoami.exe", "C:\\Windows\\System32\\icacls.exe", "C:\\Windows\\System32\\icacls.exe"]);
		expect(ran[1]![1]).toBe(root);
	});

	test("a file in its place, an unknown user, or a failed icacls leaves it unused, saying why", () => {
		const file = join(scratch, "crew");
		writeFileSync(file, "");
		const fine: RunProgram = () => ({ code: 0, stdout: `"a","${SID}"` });
		expect(lockWindowsCrewRoot(file, fine)).toMatch(/is not a folder|could not be made/);
		const root = join(scratch, "root");
		expect(lockWindowsCrewRoot(root, () => null)).toBe("whoami did not say who this user is");
		const icaclsFails: RunProgram = argv => argv[0]!.endsWith("whoami.exe") ? { code: 0, stdout: `"a","${SID}"` } : { code: 5, stdout: "" };
		expect(lockWindowsCrewRoot(root, icaclsFails)).toBe(`icacls could not keep ${root} to this user`);
	});

	test.skipIf(process.platform !== "win32")("on Windows, it inherits nothing and lets three accounts in, and what is made in it inherits that", () => {
		const root = join(scratch, "timber-app", "crew");
		expect(lockWindowsCrewRoot(root)).toBeNull();
		const child = mkdtempSync(join(root, "timber-app-crew-"));
		writeFileSync(join(child, "app"), "{}");
		const icacls = (path: string) => Bun.spawnSync(["icacls", path]).stdout.toString();
		const entries = (path: string) => icacls(path).split(/\r?\n/).filter(line => /:\(/.test(line));
		expect(entries(root)).toHaveLength(3);
		expect(entries(root).some(line => line.includes("(I)"))).toBe(false);
		expect(entries(child)).toHaveLength(3);
		expect(entries(join(child, "app")).every(line => line.includes("(I)"))).toBe(true);
		// Run again, as at every launch, it leaves the same three.
		expect(lockWindowsCrewRoot(root)).toBeNull();
		expect(entries(root)).toHaveLength(3);
	});
});
