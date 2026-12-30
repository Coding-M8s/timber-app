// The app's merge of one file, in a process of its own (issue 1538).
import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createLandingMerge, mergeWorkerPath } from "../src/bun/landing-merge";
import type { MergeInput } from "../src/shared/landing";
import { mergeFile } from "../src/shared/structural-merge";

const folder = mkdtempSync(join(tmpdir(), "timber-merge-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** A program that stands in for the merge. */
function pretend(name: string, code: string): string {
	const script = join(folder, `${name}.ts`);
	writeFileSync(script, code);
	return script;
}

const list = (...names: string[]) => `export const names = [\n${names.map(name => `\t"${name}",\n`).join("")}];\n`;
const input: MergeInput = { path: "list.ts", base: list("a"), ours: list("a", "b"), theirs: list("a", "c") };
const go = () => new AbortController().signal;

describe("the merge in a process of its own", () => {
	test("is the script beside the bundle, or from source its TypeScript", () => {
		expect(mergeWorkerPath(folder)).toEndWith("landing-merge-worker.ts");
		writeFileSync(join(folder, "landing-merge-worker.js"), "");
		expect(mergeWorkerPath(folder)).toEndWith("landing-merge-worker.js");
	});

	test("answers what the merge answers, a refusal too", async () => {
		const merge = createLandingMerge();
		expect(await merge(input, go())).toEqual(mergeFile(input));
		expect(await merge(input, go())).toMatchObject({ ok: true, text: list("a", "b", "c") });
		const refused: MergeInput = { path: "a.txt", base: "a\n", ours: "b\n", theirs: "c\n" };
		expect(await merge(refused, go())).toEqual(mergeFile(refused));
		expect((await merge(refused, go())).ok).toBe(false);
	});

	test("keeps line ends, a byte order mark, and characters JSON does not escape", async () => {
		const merge = createLandingMerge();
		for (const change of [
			(text: string) => text.replaceAll("\n", "\r\n"),
			(text: string) => `\uFEFF${text}`,
			(text: string) => `// \u007f \u001b[31m é 雪 🌲 \u2028\n${text}`,
		]) {
			const changed = { ...input, base: change(input.base!), ours: change(input.ours!), theirs: change(input.theirs!) };
			const answer = await merge(changed, go());
			expect(answer).toEqual(mergeFile(changed));
			expect(answer).toMatchObject({ ok: true, text: change(list("a", "b", "c")) });
		}
	});

	test.each([
		["says something else", 'console.log("hello")', {}, "The merge answered with something that is not a merge."],
		["answers no merge", 'console.log(JSON.stringify({ ok: true }))', {}, "The merge answered with something that is not a merge."],
		["fails", "process.exit(3)", {}, "The merge ended without an answer."],
		["says too much", 'process.stdout.write("x".repeat(5000))', { outputBytes: 100 }, "The merged file is too large."],
		["never ends", "setInterval(() => {}, 1000)", { timeoutMilliseconds: 50 }, "The merge took too long, and was stopped."],
	] as const)("refuses the file when the program %s", async (name, code, options, reason) => {
		const merge = createLandingMerge({ script: pretend(name.replaceAll(" ", "-"), code), ...options });
		expect(await merge(input, go())).toEqual({ ok: false, reason });
	});

	test("refuses the file when the program cannot be started", async () => {
		const merge = createLandingMerge({ script: join(folder, "missing", "merge.ts") });
		expect(await merge(input, go())).toMatchObject({ ok: false, reason: expect.stringContaining("The merge could not be run") });
	});

	test("ends the process on a stop, and throws rather than refuses", async () => {
		const started = join(folder, "started");
		const merge = createLandingMerge({ script: pretend("waits", `await Bun.write(${JSON.stringify(started)}, String(process.pid)); setInterval(() => {}, 1000);`) });
		const abort = new AbortController();
		const merging = Promise.resolve(merge(input, abort.signal));
		while (!await Bun.file(started).exists() || await Bun.file(started).text() === "") await Bun.sleep(5);
		const pid = Number(await Bun.file(started).text());
		abort.abort("stop");
		await expect(merging).rejects.toBe("stop");
		expect(() => process.kill(pid, 0)).toThrow();
		await expect(Promise.resolve(merge(input, abort.signal))).rejects.toBe("stop");
	});
});
