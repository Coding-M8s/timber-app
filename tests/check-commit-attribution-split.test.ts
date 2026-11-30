import { afterAll, describe, expect, test } from "bun:test";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check, eventCommits, eventRange, logScope, rejectedCommits } from "../scripts/check-commit-attribution";

const A = "a".repeat(40);
const B = "b".repeat(40);

describe("the parts of the commit attribution check", () => {
	test("a pull request event names its base and head", () => {
		expect(eventCommits({ pull_request: { body: "Fixes it.", base: { sha: A }, head: { sha: B } } })).toEqual({ base: A, head: B, isPullRequest: true });
	});

	test("a push event names before and after", () => {
		expect(eventCommits({ before: A, after: B })).toEqual({ base: A, head: B, isPullRequest: false });
		expect(eventCommits({ before: "0".repeat(40), after: B })).toEqual({ base: "0".repeat(40), head: B, isPullRequest: false });
	});

	test("a pull request description that credits an assistant is refused", () => {
		expect(() => eventCommits({ pull_request: { body: "Co-Authored-By: Claude <noreply@anthropic.com>", base: { sha: A }, head: { sha: B } } }))
			.toThrow("AI attribution signatures are prohibited in PR descriptions.");
	});

	test("an event without two object ids cannot say what to check", () => {
		for (const event of [{}, { before: A }, { before: "main", after: B }, { pull_request: { base: { sha: A } } }]) {
			expect(() => eventCommits(event)).toThrow("Cannot determine commits to check from CI event.");
		}
	});

	test("commits that credit an assistant are named by short hash", () => {
		const commit = (hash: string, author: string, email: string, message: string) => [hash, author, email, "Sam", "sam@example.com", message];
		const fields = [
			...commit(`\n${A}`, "Sam", "sam@example.com", "Fix it.\n"),
			...commit(`\n${B}`, "Sam", "sam@example.com", "Fix it.\n\nCo-Authored-By: Claude <noreply@anthropic.com>\n"),
			"\n",
		];
		expect(rejectedCommits(fields)).toEqual([B.slice(0, 12)]);
		expect(rejectedCommits([])).toEqual([]);
	});
});

describe("the range a CI event covers", () => {
	const zero = "0".repeat(40);

	test("nothing to check when the head is all zeros", () => {
		expect(eventRange({ before: A, after: zero })).toBeNull();
	});

	test("a pull request covers its base to its head", () => {
		expect(eventRange({ pull_request: { base: { sha: A }, head: { sha: B } } })).toBe(`${A}..${B}`);
	});

	test("a new default branch is checked from its head alone", () => {
		expect(eventRange({ before: zero, after: B, ref: "refs/heads/main", repository: { default_branch: "main" } })).toBe(B);
	});

	test("a new branch without a readable default branch cannot be checked", () => {
		expect(() => eventRange({ before: zero, after: B })).toThrow("Cannot determine branch base from CI event.");
		expect(() => eventRange({ before: zero, after: B, ref: "main", repository: { default_branch: "main" } })).toThrow("Cannot determine branch base from CI event.");
	});

	test("a rewritten default branch whose old head is gone is refused", () => {
		expect(() => eventRange({ before: A, after: B, ref: "refs/heads/main", repository: { default_branch: "main" } }))
			.toThrow("Cannot check rewritten default branch without its previous commit history.");
	});
});

describe("which commits the arguments ask to check", () => {
	const folder = mkdtempSync(join(tmpdir(), "timber-app-attribution-"));
	const file = (name: string, text: string) => {
		const path = join(folder, name);
		writeFileSync(path, text);
		return path;
	};

	test("no arguments check the tip, --all-history every commit", async () => {
		expect(await logScope([])).toEqual({ range: "HEAD", tipOnly: true });
		expect(await logScope(["--all-history"])).toEqual({ range: "HEAD", tipOnly: false });
	});

	test("an event file gives its range, or nothing when its head is all zeros", async () => {
		expect(await logScope(["--event", file("pr.json", JSON.stringify({ pull_request: { base: { sha: A }, head: { sha: B } } }))])).toEqual({ range: `${A}..${B}`, tipOnly: false });
		expect(await logScope(["--event", file("zero.json", JSON.stringify({ before: A, after: "0".repeat(40) }))])).toBeNull();
	});

	test("an event that is not an object, and other arguments, are refused", async () => {
		await expect(logScope(["--event", file("list.json", "[]")])).rejects.toThrow("Cannot determine commits to check from CI event.");
		await expect(logScope(["--bogus"])).rejects.toThrow("Usage: check-commit-attribution.ts [--message-file <path> | --event <path> | --all-history]");
		await expect(logScope(["--all-history", "x"])).rejects.toThrow("Usage:");
	});

	test("a message file is accepted unless it credits an assistant", async () => {
		await expect(check(["--message-file", file("human.txt", "Fix it.\n\nCo-Authored-By: Sam <sam@example.com>\n")])).resolves.toBeUndefined();
		await expect(check(["--message-file", file("ai.txt", "Fix it.\n\nCo-Authored-By: Claude <noreply@anthropic.com>\n")])).rejects.toThrow("AI coauthor/attribution signatures are prohibited.");
		await expect(check(["--event", file("none.json", JSON.stringify({ before: A, after: "0".repeat(40) }))])).resolves.toBeUndefined();
	});

	afterAll(() => rmSync(folder, { recursive: true, force: true }));
});
