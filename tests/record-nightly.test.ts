// The nightly look (issue 1559): record the test map when main moved or the last map is about to go.
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { nightly, RECORD_AGAIN_DAYS, whyRecord } from "../scripts/record-nightly";
import { git, run } from "../scripts/test-change/git";

const ROOT = join(import.meta.dir, "..");
const NOW = Date.parse("2026-06-20T03:00:00Z");
const daysAgo = (days: number) => new Date(NOW - days * 86_400_000).toISOString();
const recording = (headSha: string, days: number) => ({ databaseId: 1, headSha, createdAt: daysAgo(days) });

describe("whether main is recorded tonight", () => {
	test("when something merged since the last map", () => {
		expect(whyRecord("new", recording("old", 1), NOW)).toContain("main moved");
	});

	test("when there is no map", () => {
		expect(whyRecord("new", undefined, NOW)).toContain("no recording");
	});

	test("not when nothing merged", () => {
		expect(whyRecord("same", recording("same", 1), NOW)).toBeNull();
		expect(whyRecord("same", recording("same", RECORD_AGAIN_DAYS - 0.1), NOW)).toBeNull();
	});

	test("when nothing merged but the map is about to be deleted", () => {
		expect(whyRecord("same", recording("same", RECORD_AGAIN_DAYS), NOW)).toContain("will be deleted");
	});

	test("leaves nights to try again before record.yml deletes a map", () => {
		const kept = [...readFileSync(join(ROOT, ".github/workflows/record.yml"), "utf8").matchAll(/retention-days: (\d+)/g)];
		expect(kept.length).toBeGreaterThan(0);
		for (const [, days] of kept) expect(Number(days) - RECORD_AGAIN_DAYS).toBeGreaterThanOrEqual(2);
	});
});

describe("the nightly look", () => {
	const head = git(ROOT, "rev-parse", "HEAD").trim();
	/** `gh`, answering the list with `listed` and the start with `started`. */
	const look = (listed: { code: number; stdout: string }, started = 0) => {
		const calls: string[] = [];
		const said: string[] = [];
		const gh: typeof run = (_cwd, command) => {
			calls.push(command.join(" "));
			return command[1] === "run" ? { ...listed, stderr: "offline" } : { code: started, stdout: "", stderr: "refused" };
		};
		return { code: nightly(ROOT, gh, NOW, line => said.push(line)), calls, said: said.join("\n") };
	};
	const answer = (headSha: string) => ({ code: 0, stdout: JSON.stringify([recording(headSha, 1)]) });

	test("asks for the last successful recording on main, and starts one when due", () => {
		const { code, calls } = look(answer("0".repeat(40)));
		expect(code).toBe(0);
		expect(calls).toEqual(["gh run list --workflow record.yml --branch main --event workflow_dispatch --status success --limit 1 --json databaseId,headSha,createdAt", "gh workflow run record.yml --ref main"]);
	});

	test("starts none when nothing merged", () => {
		const { code, calls, said } = look(answer(head));
		expect(code).toBe(0);
		expect(calls).toHaveLength(1);
		expect(said).toContain("Nothing to record");
	});

	test("fails when the recordings cannot be listed, or one cannot be started", () => {
		const unlisted = look({ code: 1, stdout: "" });
		expect(unlisted.code).toBe(1);
		expect(unlisted.calls).toHaveLength(1);
		const refused = look({ code: 0, stdout: "[]" }, 1);
		expect(refused.code).toBe(1);
		expect(refused.said).toContain("refused");
	});
});
