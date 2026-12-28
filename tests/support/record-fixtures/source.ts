// Recorded by tests/record.test.ts: source read as data, folders listed, a file only looked for, and a skipped test.
import { expect, test } from "bun:test";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dir, "../../..");

test("the source is read as text", () => {
	expect(readFileSync(join(root, "src/shared/schedule.ts"), "utf8")).toContain("export");
	expect(existsSync(join(root, "src/shared/turns.ts"))).toBe(true);
	expect(readdirSync(join(root, "docs/verification")).length).toBeGreaterThan(0);
	const copy = mkdtempSync(join(tmpdir(), "record-copy-"));
	cpSync(join(root, "tests/fixtures/timber-result"), copy, { recursive: true });
	rmSync(copy, { recursive: true, force: true });
});

test.skip("left out", () => {});
