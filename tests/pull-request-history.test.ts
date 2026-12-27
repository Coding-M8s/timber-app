import { describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPullRequestHistoryReader } from "../src/bun/pull-request-history";
import { readPullRequestHistoryRecord } from "../src/shared/pull-request-history";
import { REAL_TIMBER_TIMEOUT_MS, readyAt, standIn } from "./support/timber";

const github = { number: 7, url: "https://github.com/acme/app/pull/7", state: "merged", createdAt: "2026-12-01T10:00:00Z", mergedAt: "2026-12-01T12:00:00Z", firstChecks: "failing" };
const record = (change: Record<string, unknown> = {}) => JSON.stringify({ schemaVersion: 1, branch: "feat/login", pullRequestRepository: { host: "github", owner: "acme", name: "app" }, outcome: "found", reason: null, diagnostic: null, pullRequest: github, ...change });
const read = (stdout: string, exitCode = 0, stderr = "") => readPullRequestHistoryRecord(stdout, stderr, exitCode, "feat/login");

describe("the history record", () => {
	test("gives the dates and the first checks of a GitHub pull request", () => {
		expect(read(record())).toEqual({ ok: true, pullRequest: { number: 7, state: "merged", createdAt: "2026-12-01T10:00:00Z", mergedAt: "2026-12-01T12:00:00Z", firstChecks: "failing" } });
	});

	test("reads a Bitbucket one, with its dates, where Timber may not read the first checks", () => {
		const bitbucket = { ...github, url: "https://bitbucket.org/acme/app/pull-requests/7", createdAt: "2026-12-01T10:00:00.123456+00:00", mergedAt: "2026-12-02T10:00:00.5+00:00", firstChecks: null };
		expect(read(record({ pullRequestRepository: { host: "bitbucket", owner: "acme", name: "app" }, pullRequest: bitbucket })))
			.toEqual({ ok: true, pullRequest: { number: 7, state: "merged", createdAt: bitbucket.createdAt, mergedAt: bitbucket.mergedAt, firstChecks: null } });
	});

	test("a branch with no pull request is an answer", () => {
		expect(read(record({ outcome: "none", pullRequest: null }))).toEqual({ ok: true, pullRequest: null });
	});

	test("a failed lookup says Timber's reason", () => {
		const answer = read(record({ outcome: "failed", reason: "offline", diagnostic: "Cannot reach GitHub.", pullRequest: null }), 1);
		expect(answer).toEqual({ ok: false, message: "timber __app-pr history --branch feat/login --json failed: Cannot reach GitHub." });
	});

	test("an older Timber prints no record, and the message says which one has the command", () => {
		const answer = read("", 1, "error: unknown command 'history'\n");
		expect(answer.ok).toBe(false);
		expect(!answer.ok && answer.message).toContain("unknown command 'history'");
		expect(!answer.ok && answer.message).toContain("need Timber 0.5.8 or newer");
	});

	test.each([
		["another schema version", record({ schemaVersion: 2 })],
		["another branch", record({ branch: "main" })],
		["a date that is none", record({ pullRequest: { ...github, createdAt: "soon" } })],
		["an unknown first result", record({ pullRequest: { ...github, firstChecks: "green" } })],
		["no number", record({ pullRequest: { ...github, number: null } })],
		["not JSON", "oops"],
	])("is not trusted with %s", (_name, stdout) => {
		expect(read(stdout).ok).toBe(false);
	});
});

describe("asking Timber for a branch's history", () => {
	test("runs the command in the primary checkout, with the branch as its own argument, only for a listed repository", async () => {
		const root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-pr-history-")));
		try {
			const timber = standIn(root, "history", { stdout: record() });
			const reader = createPullRequestHistoryReader({ timber: async () => readyAt("0.5.8")(timber.path), isListed: async path => path === root });
			expect(await reader(root, "feat/login")).toMatchObject({ ok: true });
			expect(timber.notes()!.arguments).toEqual(["__app-pr", "history", "--branch", "feat/login", "--json"]);
			expect(realpathSync(timber.notes()!.cwd)).toBe(root);
			expect(await reader("/not/listed", "feat/login")).toEqual({ ok: false, message: "/not/listed is not a repository in the app's list." });
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	}, REAL_TIMBER_TIMEOUT_MS);
});
