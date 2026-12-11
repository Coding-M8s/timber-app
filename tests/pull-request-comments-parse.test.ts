import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { COMMENT_BODY_LIMIT, appPrCommentsArguments, appPrCommentsCommand, commentText, readPullRequestCommentsRecord } from "../src/shared/pull-request-comments";
import { isSafeText } from "../src/shared/safe-text";

const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "timber-app-pr-comments", name), "utf8");
const record = (name: string) => JSON.parse(fixture(name)) as Record<string, unknown>;
const BRANCH = "feat/login";
const read = (stdout: string, exitCode: number | null = 0, stderr = "") => readPullRequestCommentsRecord(stdout, stderr, exitCode, BRANCH);
const unreadable = (detail: string) => ({ ok: false as const, message: `timber __app-pr comments --branch feat/login --json did not answer with a record this app can read: ${detail}.` });

describe("the command", () => {
	test("is Timber's documented form, with the branch as an argument of its own", () => {
		expect(appPrCommentsArguments("feat/a b; rm -rf")).toEqual(["__app-pr", "comments", "--branch", "feat/a b; rm -rf", "--json"]);
		expect(appPrCommentsCommand(BRANCH)).toBe("timber __app-pr comments --branch feat/login --json");
	});
});

describe("readPullRequestCommentsRecord, for each status", () => {
	test("found on GitHub: every comment, oldest first, with its lines, flags, and text made safe", () => {
		const answer = read(fixture("found-github.json"));
		if (!answer.ok || answer.outcome !== "found") throw new Error("not found");
		expect(answer.host).toBe("github");
		expect(answer.pullRequest).toEqual({ number: 12, url: "https://github.com/example/app/pull/12", state: "open", headCommit: "653755923b7da2da2dc1a25c92c8d14eb422bbbf" });
		expect(answer.complete).toBe(true);
		expect(answer.comments.map(comment => [comment.id, comment.replyTo, comment.path, comment.newLine, comment.oldLine, comment.outdated, comment.resolved])).toEqual([
			["PRC_1", null, null, null, null, false, null],
			["PRRC_1", null, "src/login.ts", 14, null, false, false],
			["PRRC_2", "PRRC_1", "src/login.ts", 14, null, false, false],
			["PRRC_3", null, "src/login.ts", null, 9, false, true],
			["PRRC_4", null, "src/session.ts", null, null, true, false],
			["PRRC_5", null, "README.md", null, null, false, false],
		]);
		// Windows line endings become one break.
		expect(answer.comments[1]!.body).toBe("Check the token's expiry here.\nIt can be in the past.");
		expect(answer.comments[4]!.originalNewLine).toBe(30);
		expect(answer.comments[5]!.author).toBeNull();
	});

	test("found on Bitbucket: a draft, incomplete, with a deleted reply kept for its thread", () => {
		const answer = read(fixture("found-bitbucket.json"));
		if (!answer.ok || answer.outcome !== "found") throw new Error("not found");
		expect(answer.host).toBe("bitbucket");
		expect(answer.pullRequest.state).toBe("draft");
		expect(answer.pullRequest.headCommit).toBe("653755923b7d");
		expect(answer.complete).toBe(false);
		expect(answer.comments[0]!.author).toBe("Mona Lisa");
		expect(answer.comments[1]).toMatchObject({ id: "102", replyTo: "101", deleted: true, body: "" });
	});

	test("none: no open pull request", () => {
		expect(read(fixture("none.json"))).toEqual({ ok: true, outcome: "none", branch: BRANCH });
	});

	test.each([
		["offline.json", "offline", "Cannot reach GitHub; check connectivity and try again."],
		["sign-in-needed.json", "sign-in-needed", "No usable GitHub login. Run gh auth login or set GH_TOKEN."],
		["not-github.json", "not-github", "The selected remote is not a github.com or bitbucket.org repository."],
		["failed.json", "failed", "GitHub refused the request: rate limit exceeded."],
	])("failed with exit code 1: %s", (name, reason, diagnostic) => {
		expect(read(fixture(name), 1)).toEqual({ ok: true, outcome: "failed", branch: BRANCH, reason: reason as never, diagnostic });
	});
});

describe("an answer that is not trusted is a failure, never a shorter one", () => {
	test("a Timber without the command passes on what it said", () => {
		expect(read("", 1, "error: unknown command '__app-pr'\n")).toEqual({ ok: false, message: "timber __app-pr comments --branch feat/login --json exited with code 1: unknown command '__app-pr'" });
	});

	test("another schema version asks for a matching Timber", () => {
		const answer = read(JSON.stringify({ ...record("none.json"), schemaVersion: 2 }));
		expect(!answer.ok && answer.message).toContain("answered with schema version 2, and this app reads version 1 only");
	});

	test("an exit code that does not match the outcome", () => {
		expect(read(fixture("offline.json"), 0)).toEqual(unreadable("it exited with code 0, which does not match its outcome"));
		expect(read(fixture("none.json"), 1)).toEqual(unreadable("it exited with code 1, which does not match its outcome"));
	});

	test("a record about another branch", () => {
		expect(read(JSON.stringify({ ...record("none.json"), branch: "main" }))).toEqual(unreadable("it is about another branch"));
	});

	test("an unknown outcome or reason", () => {
		expect(read(JSON.stringify({ ...record("none.json"), outcome: "maybe" }))).toEqual(unreadable("its outcome is not one this app knows"));
		expect(read(JSON.stringify({ ...record("failed.json"), reason: "gone" }), 1)).toEqual(unreadable("its fields do not agree with a failure"));
	});

	test("none with comments, or found with a failure", () => {
		expect(read(JSON.stringify({ ...record("none.json"), comments: record("found-github.json").comments }))).toEqual(unreadable("it has comments without a pull request"));
		expect(read(JSON.stringify({ ...record("found-github.json"), reason: "failed" }))).toEqual(unreadable("it found a pull request and also failed"));
	});

	test("a comment placed on both sides, or with a line that is not a whole number from 1", () => {
		const found = record("found-github.json");
		const comments = found.comments as Record<string, unknown>[];
		const withFirst = (change: Record<string, unknown>) => JSON.stringify({ ...found, comments: [{ ...comments[1], ...change }] });
		expect(read(withFirst({ newLine: 3, oldLine: 4 }))).toEqual(unreadable("comment 1 of 1 is not one this app can read"));
		for (const newLine of [0, -2, 1.5, "3"]) expect(read(withFirst({ newLine })).ok).toBe(false);
	});

	test("a pull request link that is not https, or an unknown host", () => {
		const found = record("found-github.json");
		expect(read(JSON.stringify({ ...found, pullRequest: { ...(found.pullRequest as object), url: "javascript:alert(1)" } }))).toEqual(unreadable("its pull request is not one"));
		expect(read(JSON.stringify({ ...found, pullRequestRepository: { host: "gitlab", owner: "a", name: "b" } }))).toEqual(unreadable("its pull request repository is not on a host this app knows"));
	});

	test("output that is not JSON", () => {
		expect(read("not json")).toEqual(unreadable("the output is not valid JSON"));
	});
});

describe("comment text is other people's words, made safe to show", () => {
	test("control and invisible characters become a replacement mark, so the text passes isSafeText", () => {
		const hostile = "run \u001b[31mthis\u001b[0m ‮evil‬ ​zero\u0000 and a lone \ud800";
		const answer = read(JSON.stringify({ ...record("found-github.json"), comments: [{ ...(record("found-github.json").comments as object[])[1], body: hostile, author: "mo‮na", path: "src/\u001blogin.ts" }] }));
		if (!answer.ok || answer.outcome !== "found") throw new Error("not found");
		const [comment] = answer.comments;
		expect(isSafeText(comment!.body)).toBe(true);
		expect(comment!.body).toBe("run �[31mthis�[0m �evil� �zero� and a lone �");
		expect(isSafeText(comment!.author!)).toBe(true);
		expect(comment!.path).toBe("src/�login.ts");
	});

	test("line breaks and tabs stay, emoji joiners stay, and a long body is cut", () => {
		expect(commentText("a\r\n\tb \u{1F468}‍\u{1F469}")).toBe("a\n\tb \u{1F468}‍\u{1F469}");
		const long = commentText("x".repeat(COMMENT_BODY_LIMIT + 10));
		expect(Array.from(long)).toHaveLength(COMMENT_BODY_LIMIT);
		expect(long.endsWith("…")).toBe(true);
	});
});
