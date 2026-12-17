import { describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { hearsEveryChange, hearsEveryChangeOn } from "../src/bun/local-file-system";

describe("hearsEveryChangeOn", () => {
	test("on Linux, only the listed local file systems", () => {
		for (const type of [0xEF53, 0x9123683E, 0x58465342, 0x01021994, 0x2FC12FC1, 0xF2F52010, 0xCA451A4E]) {
			expect(hearsEveryChangeOn("linux", type)).toBe(true);
		}
	});

	test("on Linux, network folders, FUSE, 9p, and overlayfs are not", () => {
		// NFS, SMB, CIFS, FUSE, 9p, overlayfs, and a type nobody knows.
		for (const type of [0x6969, 0x517B, 0xFF534D42, 0x65735546, 0x01021997, 0x794C7630, 0]) {
			expect(hearsEveryChangeOn("linux", type)).toBe(false);
		}
	});

	test("a 32-bit magic number that came back negative is the same file system", () => {
		expect(hearsEveryChangeOn("linux", 0x9123683E - 2 ** 32)).toBe(true);
		expect(hearsEveryChangeOn("linux", BigInt(0xCA451A4E) - 2n ** 32n)).toBe(true);
		expect(hearsEveryChangeOn("linux", BigInt(0xEF53))).toBe(true);
	});

	test("on macOS and Windows, never, since the watch was not measured there", () => {
		expect(hearsEveryChangeOn("darwin", 0xEF53)).toBe(false);
		expect(hearsEveryChangeOn("win32", 0xEF53)).toBe(false);
	});
});

describe("hearsEveryChange", () => {
	test("a folder that is not there is not known to", async () => {
		expect(await hearsEveryChange(join(tmpdir(), "timber-app-no-such-folder-921"))).toBe(false);
	});

	test("answers for a real folder without failing", async () => {
		const folder = mkdtempSync(join(tmpdir(), "timber-app-fs-"));
		try {
			expect(typeof await hearsEveryChange(folder)).toBe("boolean");
		} finally {
			rmSync(folder, { recursive: true, force: true });
		}
	});
});
