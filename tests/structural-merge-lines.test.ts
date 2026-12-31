/** Git's line rules without Git, against `git merge-file` itself. */

import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mergeLines } from "../src/shared/structural-merge/lines";

const folder = mkdtempSync(join(tmpdir(), "merge-lines-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** What `git merge-file` makes of the three, or null for a conflict. `name` keeps each call's files apart. */
async function byGit(name: string, base: string, ours: string, theirs: string): Promise<string | null> {
	const paths = [ours, base, theirs].map((text, index) => {
		const path = join(folder, `${name}-${index}`);
		writeFileSync(path, text);
		return path;
	});
	const run = Bun.spawn(["git", "merge-file", "-p", ...paths], { stdout: "pipe", stderr: "pipe" });
	const [exitCode, stdout, stderr] = await Promise.all([
		run.exited,
		new Response(run.stdout).text(),
		new Response(run.stderr).text(),
	]);
	if (exitCode < 0 || exitCode > 127) throw new Error(stderr);
	return exitCode === 0 ? stdout : null;
}

/** Runs `work` on every item, at most `width` at a time, and gives the results in order. */
async function inTurns<T, R>(items: readonly T[], width: number, work: (item: T, index: number) => Promise<R>): Promise<R[]> {
	const results: R[] = new Array(items.length);
	let taken = 0;
	const worker = async () => {
		while (taken < items.length) {
			const index = taken++;
			results[index] = await work(items[index] as T, index);
		}
	};
	await Promise.all(Array.from({ length: Math.min(width, items.length) }, worker));
	return results;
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

	test("agrees with git merge-file on small random texts", async () => {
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
		const cases = Array.from({ length: 400 }, (): [string, string, string] => {
			const base = Array.from({ length: 4 + random(8) }, line);
			return [base.join(""), edit(base), edit(base)];
		});
		// One Git process per case is most of the time, above all on Windows, where
		// starting one costs tens of milliseconds: run several at once (issue 1710).
		const byGitResults = await inTurns(cases, 8, ([text, ours, theirs], index) => byGit(String(index), text, ours, theirs));
		const clean = byGitResults.filter((expected) => expected !== null).length;
		const differing = cases.filter(([text, ours, theirs], index) => mergeLines(text, ours, theirs) !== byGitResults[index]);
		expect(differing).toEqual([]);
		expect(clean).toBeGreaterThan(50);
	});
});
