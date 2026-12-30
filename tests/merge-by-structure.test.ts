import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { main, readText } from "../scripts/merge-by-structure";

/** A stand-in for the files: what each name holds. */
const reading = (files: Record<string, string>) => (file: string) => {
	const text = files[file];
	if (text === undefined) throw new Error("no such file");
	return text;
};

const BASE = "const o = { a: 1 };\n";
const FILES = { "base.ts": BASE, "ours.ts": "const o = { a: 1, b: 2 };\n", "theirs.ts": "const o = { a: 1, c: 3 };\n" };

describe("merge-by-structure", () => {
	test("prints the merged text exactly, and the rules to stderr", () => {
		expect(main(["base.ts", "ours.ts", "theirs.ts"], reading(FILES))).toEqual({
			code: 0,
			stdout: "const o = { a: 1, b: 2, c: 3 };\n",
			stderr: "Kept both additions to the properties of o, ours first: b, then c.\n",
		});
	});

	test("a refusal prints only the reason, and exits 1", () => {
		const files = { ...FILES, "ours.ts": "const o = { a: 2 };\n", "theirs.ts": "const o = { a: 3 };\n" };
		const outcome = main(["base.ts", "ours.ts", "theirs.ts"], reading(files));
		expect(outcome.code).toBe(1);
		expect(outcome.stdout).toBe("");
		expect(outcome.stderr).toContain("differently");
	});

	test("the kind of file comes from --path, else from ours, theirs, or base", () => {
		const files = { "1": BASE, "2": FILES["ours.ts"], "3": FILES["theirs.ts"] };
		expect(main(["1", "2", "3"], reading(files)).code).toBe(1);
		expect(main(["1", "2", "3", "--path", "src/a.ts"], reading(files)).code).toBe(0);
		expect(main(["--path", "src/a.ts", "1", "2", "3"], reading(files)).code).toBe(0);
		expect(main(["1", "/dev/null", "theirs.ts"], reading({ ...FILES, "1": BASE })).stderr).toContain("ours deleted the file");
	});

	test("/dev/null is no file on that side, and a merged deletion says so", () => {
		const files = { "base.ts": BASE, "theirs.ts": BASE };
		expect(main(["base.ts", "/dev/null", "theirs.ts"], reading(files))).toEqual({ code: 0, stdout: "", stderr: "Only ours changed the file.\nThe merge deletes the file.\n" });
		expect(main(["/dev/null", "/dev/null", "theirs.ts"], reading(files)).stdout).toBe(BASE);
	});

	test.each([[[]], [["a", "b"]], [["a", "b", "c", "d"]], [["a", "b", "c", "--path"]], [["a", "b", "c", "--what"]]])("wrong usage %j exits 2", args => {
		const outcome = main(args, reading({}));
		expect(outcome.code).toBe(2);
		expect(outcome.stderr).toStartWith("Usage:");
	});

	test("a file that cannot be read exits 2", () => {
		expect(main(["base.ts", "gone.ts", "theirs.ts"], reading(FILES))).toEqual({ code: 2, stdout: "", stderr: "Cannot read gone.ts: no such file\n" });
	});
});

describe("run as a script", () => {
	let dir: string;
	beforeAll(() => {
		dir = mkdtempSync(join(tmpdir(), "timber-merge-"));
	});
	afterAll(() => rmSync(dir, { recursive: true, force: true }));

	const written = (name: string, content: string | Uint8Array) => {
		const file = join(dir, name);
		writeFileSync(file, content);
		return file;
	};

	test("keeps every byte, and reads nothing that is not UTF-8", () => {
		expect(readText(written("bom.txt", "\ufeffa\r\nb"))).toBe("\ufeffa\r\nb");
		expect(() => readText(written("latin1.txt", new Uint8Array([0x61, 0xe9])))).toThrow();
	});

	test("writes the merge to stdout", () => {
		const files = Object.entries(FILES).map(([name, content]) => written(name, content));
		const done = Bun.spawnSync([process.execPath, join(import.meta.dir, "../scripts/merge-by-structure.ts"), ...files]);
		expect(done.exitCode).toBe(0);
		expect(done.stdout.toString()).toBe("const o = { a: 1, b: 2, c: 3 };\n");
		expect(done.stderr.toString()).toContain("Kept both additions");
	});
});
