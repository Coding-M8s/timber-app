/** Git's line rules without Git, against `git merge-file` itself. */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mergeLines } from "../src/shared/structural-merge/lines";

const folder = mkdtempSync(join(tmpdir(), "merge-lines-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** What `git merge-file` makes of the three, or null for a conflict. */
function byGit(base: string, ours: string, theirs: string): string | null {
	const paths = [ours, base, theirs].map((text, index) => {
		const path = join(folder, String(index));
		writeFileSync(path, text);
		return path;
	});
	const run = Bun.spawnSync(["git", "merge-file", "-p", ...paths]);
	if (run.exitCode < 0 || run.exitCode > 127) throw new Error(run.stderr.toString());
	return run.exitCode === 0 ? run.stdout.toString() : null;
}

describe("mergeLines", () => {
	test("takes changes to different lines", () => {
		expect(mergeLines("a\nb\nc\n", "A\nb\nc\n", "a\nb\nC\n")).toBe("A\nb\nC\n");
	});

	test("takes the same change once", () => {
		expect(mergeLines("a\nc\n", "a\nb\nc\n", "a\nb\nc\n")).toBe("a\nb\nc\n");
	});

	test("conflicts on changes that touch", () => {
		expect(mergeLines("a\nb\n", "A\nb\n", "a\nB\n")).toBeNull();
	});

	test("conflicts on two additions in one place", () => {
		expect(mergeLines("a\n", "a\nb\n", "a\nc\n")).toBeNull();
	});

	test("conflicts on a line removed and edited", () => {
		expect(mergeLines("a\nb\nc\n", "a\nc\n", "a\nB\nc\n")).toBeNull();
	});

	test("keeps line ends as they are", () => {
		expect(mergeLines("a\r\nb\r\nc", "A\r\nb\r\nc", "a\r\nb\r\nc\n")).toBe("A\r\nb\r\nc\n");
	});

	test("agrees with git merge-file on small random texts", () => {
		let seed = 1538;
		const random = (below: number) => {
			seed = (seed * 48271) % 2147483647;
			return seed % below;
		};
		let next = 0;
		const line = () => `line ${random(3) === 0 ? random(4) : 100 + next++}\n`;
		const edit = (lines: readonly string[]) => {
			const result = [...lines];
			for (let edits = 1 + random(2); edits > 0; edits--) {
				const at = random(result.length + 1);
				const what = random(3);
				if (what === 0) result.splice(at, 0, line());
				else if (what === 1) result.splice(at, 1);
				else result.splice(at, 1, line());
			}
			return result.join("");
		};
		const differing: [string, string, string][] = [];
		let clean = 0;
		for (let round = 0; round < 400; round++) {
			const base = Array.from({ length: 4 + random(8) }, line);
			const [text, ours, theirs] = [base.join(""), edit(base), edit(base)];
			const expected = byGit(text, ours, theirs);
			if (expected !== null) clean++;
			if (mergeLines(text, ours, theirs) !== expected) differing.push([text, ours, theirs]);
		}
		expect(differing).toEqual([]);
		expect(clean).toBeGreaterThan(50);
	});
});
