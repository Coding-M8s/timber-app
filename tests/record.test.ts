import { beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { TestMap, TestRecord } from "../scripts/record/format";
import { JOURNAL_VARIABLE, note } from "../scripts/record/journal";
import { record } from "../scripts/record/run";
import { browserPath } from "./support/browser";

// The recorder run for real, under strace, over the files in support/record-fixtures: Linux with strace and a
// browser only. CI installs strace for it.

const root = resolve(import.meta.dirname, "..");
const fixtures = ["git", "source", "page"].map(name => `tests/support/record-fixtures/${name}.ts`);

// A process that is traced cannot be traced again, so a recording of this file cannot see what it uses.
if (process.env[JOURNAL_VARIABLE]) note("unknown", "records other tests, which cannot happen inside a recording");
const traced = process.platform === "linux" && !/^TracerPid:\t0$/m.test(readFileSync("/proc/self/status", "utf8"));
const skipped = process.platform !== "linux" || traced || Bun.which("strace") === null || browserPath === null;

describe.skipIf(skipped)("a recording", () => {
	let map: TestMap;
	const of = (name: string): TestRecord => map.tests[`tests/support/record-fixtures/${name}.ts`]!;

	beforeAll(async () => {
		const out = mkdtempSync(join(tmpdir(), "record-test-"));
		// Here rather than through scripts/test.ts, so that the coverage of the runner is measured.
		await record(["--record", out, ...fixtures.map(file => join(root, file))], { files: [], durations: {} });
		map = JSON.parse(readFileSync(join(out, "map.json"), "utf8")) as TestMap;
		rmSync(out, { recursive: true, force: true });
	}, 180_000);

	test("of a test on real Git names the programs, and tells a function that ran from a file that only loaded", () => {
		const record = of("git");
		expect(record.unknown).toBeUndefined();
		expect(record.programs).toEqual(expect.arrayContaining(["git", "bun"]));
		expect(record.ran!["src/shared/shell-quote.ts"]).toEqual([0, 1]);
		expect(record.ran!["src/shared/worktree-label.ts"]).toEqual([0]);
		expect(map.source["src/shared/shell-quote.ts"]![0]![4]).toBe("shellQuote");
		// Started without the preload, so only the whole file can be named.
		expect(record.files).toContain("src/shared/worktree-origin.ts");
		expect(record.ran!["src/shared/worktree-origin.ts"]).toBeUndefined();
		expect(record.files).not.toContain("src/shared/shell-quote.ts");
	});

	test("of a test that reads source as data names the file, the folders listed, and what was skipped", () => {
		const record = of("source");
		expect(record.unknown).toBeUndefined();
		expect(record.files).toContain("src/shared/schedule.ts");
		expect(record.files).toContain("tests/fixtures/timber-result/succeeded.json");
		expect(record.checked).toContain("src/shared/turns.ts");
		expect(record.files).not.toContain("src/shared/turns.ts");
		expect(record.listed).toEqual(expect.arrayContaining(["docs/verification", "tests/fixtures/timber-result"]));
		expect(record.skipped).toEqual(["left out"]);
	});

	test("of a browser test names the functions the pages ran and the style rules they used", () => {
		const record = of("page");
		expect(record.unknown).toBeUndefined();
		expect(record.programs).toContain("chrome");
		expect(record.builds).toEqual(["pages", "phone-page"]);
		expect(record.ran!["src/mainview/components/Sidebar.tsx"]!.length).toBeGreaterThan(1);
		expect(record.ran!["src/phone/main.tsx"]).toContain(0);
		expect(record.files).not.toContain("src/mainview/components/Sidebar.tsx");
		expect(record.sheets).toEqual(expect.arrayContaining(["src/mainview/styles.css", "src/phone/styles.css"]));
		expect(record.rules).toContain(".group-header");
		// A dialog that was never opened.
		expect(record.rules!.filter(rule => rule.includes(".settings-"))).toEqual([]);
		// Every rule Chrome used was found in a source file, in both builds.
		expect(record.rulesPartial).toBeUndefined();
		expect(map.builds["phone-page"]!.files).toContain("src/phone/sw.ts");
		expect(map.builds["pages"]!.files).toContain("vite.config.ts");
	});
});
