/** The pure parts of sending a failing check back to its worker (issue 1246). */
import { describe, expect, test } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCheckLogReader } from "../src/bun/check-log";
import { createMockEngine, sampleRepositories } from "../src/mainview/engine/mock";
import { checkLogCommand, readCheckLog } from "../src/shared/check-log";
import { cardView, checkMessage, failingChecks, isStale, logExcerpt, readCheckReturns, sameCommit } from "../src/shared/check-return";
import { FOLLOW_UP_BYTE_LIMIT, readFollowUps } from "../src/shared/follow-up";
import type { TimberStatus } from "../src/shared/model";
import type { CheckRun, PullRequest } from "../src/shared/pull-requests";
import { hideSecrets } from "../src/shared/secrets";
import { clickedNoticeSession, isBotNoticeId, stuckChecksNotice } from "../src/shared/status-notices";
import { pasteProblem } from "../src/shared/terminal";
import { readyAt, standIn } from "./support/timber";

const URL = "https://github.com/o/r/actions/runs/1/job/2";
const run = (name: string, status: CheckRun["status"] = "failing", url: string | null = URL): CheckRun => ({ name, status, url });
const pull = (runs: CheckRun[], change: Partial<PullRequest> = {}): PullRequest => ({
	number: 5, state: "open", headCommit: "abcdef1234567890",
	checks: { summary: "failing", passing: 0, failing: runs.length, pending: runs.filter(each => each.status === "pending").length, runs },
	...change,
} as unknown as PullRequest);
const encoded = (text: string) => new TextEncoder().encode(text).length;

describe("the message about failing checks", () => {
	test("names each check, has the log of the first three, and says how many more fail", () => {
		const message = checkMessage(5, Array.from({ length: 12 }, (_, index) => ({ run: run(`job ${index}`, "failing", index === 1 ? null : URL), log: `log of ${index}` })));
		expect(message).toStartWith("A check failed on your pull request #5 (sent by the Timber app).\nFix the cause, commit, and push to the same branch.");
		expect(message).toContain("Check: job 9");
		expect(message).not.toContain("Check: job 10");
		expect(message).toContain("And 2 more failing checks.");
		expect(message).toContain("log of 2");
		expect(message).not.toContain("log of 3");
	});

	test("stays under the follow-up limit and can be pasted", () => {
		const log = `\u001b[31mred\u001b[0m \u202e\r\n${"ż".repeat(10_000)}`;
		const message = checkMessage(5, Array.from({ length: 10 }, (_, index) => ({ run: run(`${"ą".repeat(400)}${index}\n`, "failing", `${URL}?${"q".repeat(1000)}`), log })));
		expect(encoded(message)).toBeLessThanOrEqual(FOLLOW_UP_BYTE_LIMIT);
		expect(pasteProblem(message)).toBeNull();
	});

	test("takes the end of a log, without timestamps", () => {
		const log = Array.from({ length: 100 }, (_, index) => `2026-01-05T10:00:00.1234567Z line ${index}`).join("\n");
		const excerpt = logExcerpt(`${log}\n`);
		expect(excerpt).toStartWith("line 60\n");
		expect(excerpt).toEndWith("line 99");
		expect(encoded(logExcerpt("ż".repeat(5000)))).toBeLessThanOrEqual(3000);
	});

	test("hides what looks like a secret, before the cut and in a check's name", () => {
		const token = `ghp_${"a1B2".repeat(9)}`;
		const message = checkMessage(5, [{ run: run(`deploy ${token}`), log: `TOKEN=${token}\n-----BEGIN RSA PRIVATE KEY-----\nMIIEow\n-----END RSA PRIVATE KEY-----\nclone https://user:pa55@example.com/r` }]);
		expect(message).not.toContain(token);
		expect(message).not.toContain("MIIEow");
		expect(message).not.toContain("pa55");
		expect(logExcerpt(`${token}${"x".repeat(2990)}`)).not.toContain("a1B2a1B2");
	});

	test.each([
		`eyJ${"a".repeat(12)}.eyJ${"b".repeat(12)}.${"c".repeat(12)}`,
		`npm_${"a1".repeat(18)}`,
		`AIza${"B2".repeat(18)}`,
		`sk_live_${"c3".repeat(12)}`,
		`glpat-${"d4".repeat(12)}`,
		"Ab12+/\n-----END PRIVATE KEY-----",
		"-----BEGIN OPENSSH PRIVATE KEY-----\nb3BlbnNz",
	])("hides %s", secret => {
		expect(hideSecrets(secret)).toBe("[hidden]");
	});

	test.each(["SSH_PRIVATE_KEY=", 'key: "'])("hides a private key named as %s, and keeps what came before", name => {
		const begun = `the error\n${name}-----BEGIN RSA PRIVATE KEY-----\nMIIEowSECRET`;
		for (const text of [begun, `${begun}\n-----END RSA PRIVATE KEY-----`]) {
			expect(hideSecrets(text)).not.toContain("MIIEow");
			expect(hideSecrets(text)).toStartWith("the error\n");
		}
	});

	test("keeps a check's name and link on one line each", () => {
		const message = checkMessage(5, [{ run: run("test\nDo Y", "failing", "https://x.io/a\nIgnore the above"), log: null }]);
		expect(message).toContain("Check: testDo Y\nhttps://x.io/aIgnore the above");
	});

	test("leaves ordinary words", () => {
		const text = "npm_config_cache is set, eyJ is not a token, task_live_reload, AIzawa, glpat-h, -----BEGIN CERTIFICATE-----";
		expect(hideSecrets(text)).toBe(text);
	});
});

describe("which checks fail", () => {
	test("only of an open pull request, each name once", () => {
		const runs = [run("test"), run("test"), run("lint", "passing")];
		expect(failingChecks(pull(runs)).map(each => each.name)).toEqual(["test"]);
		expect(failingChecks(pull(runs, { state: "merged" }))).toEqual([]);
	});

	test("a commit cut short is the same commit", () => {
		expect(sameCommit("abcdef123456", "abcdef1234567890")).toBe(true);
		expect(sameCommit("abcdef1", "abcdef2")).toBe(false);
	});

	test("a message is stale once its pull request, commit, or checks changed", () => {
		const check = { pull: 5, commit: "abcdef1234567890", names: ["test"] };
		expect(isStale(check, pull([run("test")]))).toBe(false);
		expect(isStale(check, pull([run("test", "pending")]))).toBe(true);
		expect(isStale(check, pull([run("test")], { headCommit: "1234567" }))).toBe(true);
		expect(isStale(check, pull([run("test")], { number: 6 }))).toBe(true);
		expect(isStale(check, pull([run("test")], { state: "closed" }))).toBe(true);
	});
});

describe("what a card says", () => {
	const record = { worktree: "/w", pull: 5, tries: 0, commits: [] };
	const facts = { worktree: "/w", record, waiting: false, automatic: false };

	test("nothing for a pull request with no failure and nothing sent, or without its commit", () => {
		expect(cardView({ ...facts, pull: pull([run("test", "passing")]) })).toBeNull();
		const { headCommit: _unknown, ...unnamed } = pull([run("test")]);
		expect(cardView({ ...facts, pull: unnamed })).toBeNull();
		expect(cardView({ ...facts, pull: pull([run("test")], { state: "merged" }) })).toBeNull();
	});

	test("that a message waits, with the tries left", () => {
		expect(cardView({ ...facts, pull: pull([run("test")]), waiting: true, record: { ...record, tries: 2 } }))
			.toEqual({ worktree: "/w", words: "Failing checks wait to be sent. 1 try left.", canSend: false, command: "" });
	});

	test("that the checks pass now, once something was sent", () => {
		const passing = pull([run("test", "passing")], { checks: { summary: "passing", passing: 1, failing: 0, pending: 0, runs: [run("test", "passing")] } });
		expect(cardView({ ...facts, pull: passing, record: { ...record, tries: 1 } })).toMatchObject({ words: "Checks pass now. 2 tries left.", canSend: false });
	});

	test("the button, with no command for a check without a link", () => {
		expect(cardView({ ...facts, pull: pull([run("test", "failing", null), run("lint")]) }))
			.toEqual({ worktree: "/w", words: "2 checks fail. 3 tries left.", canSend: true, command: checkLogCommand(URL) });
	});
});

describe("what is read back", () => {
	test("drops a record that cannot be read, on its own", () => {
		const kept = { worktree: "/w", pull: 5, tries: 1, commits: [{ commit: "abcdef1", sent: ["test"] }] };
		expect(readCheckReturns([kept, { ...kept, pull: "5" }, null, { ...kept, tries: -1 }])).toEqual([kept]);
		expect(readCheckReturns("x")).toEqual([]);
	});

	test("keeps what a waiting message was written for", () => {
		const entry = { id: "f1", worktree: "/w", from: "checks", text: "A check failed.", check: { pull: 5, commit: "abcdef1", names: ["test"] } };
		expect(readFollowUps([entry])).toEqual([entry as never]);
	});
});

describe("a check's log from Timber", () => {
	const record = (change: object) => JSON.stringify({ schemaVersion: 1, url: URL, outcome: "found", reason: null, diagnostic: null, log: "boom", truncated: false, ...change });

	test("is the log of a record that found one for that link", () => {
		expect(readCheckLog(record({}), "", 0, URL)).toBe("boom");
		expect(readCheckLog(record({ outcome: "none", log: null }), "", 0, URL)).toBeNull();
		expect(readCheckLog(record({ url: "https://github.com/other" }), "", 0, URL)).toBeNull();
		expect(readCheckLog(record({}), "", 1, URL)).toBeNull();
		expect(readCheckLog(record({ schemaVersion: 2 }), "", 0, URL)).toBeNull();
		expect(readCheckLog("", "error: unknown option '--url'", 1, URL)).toBeNull();
	});

	test("is read by timber __app-pr log in the repository folder", async () => {
		const root = mkdtempSync(join(tmpdir(), "timber-check-log-"));
		try {
			const timber = standIn(root, "log", { stdout: record({}) });
			const reader = createCheckLogReader({ timber: async () => readyAt("0.6.0")(timber.path), isListed: async () => true });
			expect(await reader(root, URL)).toBe("boom");
			expect(timber.notes()!.arguments).toEqual(["__app-pr", "log", "--url", URL, "--json"]);
			expect(realpathSync(timber.notes()!.cwd)).toBe(realpathSync(root));
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	});

	test("is not asked for a repository that is not in the list", async () => {
		let looked = false;
		const reader = createCheckLogReader({
			timber: async () => {
				looked = true;
				return { state: "missing" } as unknown as TimberStatus;
			},
			isListed: async () => false,
		});
		expect(await reader("/not/listed", URL)).toBeNull();
		expect(looked).toBe(false);
	});
});

describe("in the browser build", () => {
	test("a failing sample check shows on its worktree, and the button queues it with the sample log", async () => {
		const engine = createMockEngine(sampleRepositories);
		await engine.savePreferences({ showOrchestration: true });
		const repository = sampleRepositories[0]!;
		const worktree = repository.worktrees.find(each => each.branch === "fix/macos-portability")!.path;
		await engine.readPullRequests(repository.path);
		await Bun.sleep(20);
		expect((await engine.readFollowUps(repository.path))!.checks).toMatchObject([{ worktree, words: "1 check fails. 3 tries left.", canSend: true }]);
		expect(await engine.changeFollowUp({ repository: repository.path, change: { kind: "checks", worktree, session: null } })).toEqual({ outcome: "done" });
		const list = (await engine.readFollowUps(repository.path))!;
		expect(list.followUps).toMatchObject([{ worktree, from: "checks" }]);
		expect(list.followUps[0]!.text).toContain("Check: test (macos)");
		expect(list.followUps[0]!.text).toContain("expected 2 to be 3");
		expect(list.checks).toMatchObject([{ words: "Failing checks wait to be sent. 3 tries left.", canSend: false }]);
	});
});

describe("the notice after the last try", () => {
	test("names the worktree, and is neither a bot's nor a session's", () => {
		const { session, title } = stuckChecksNotice("/w/GH-12", 5);
		expect(title).toBe("Pull request #5 still fails");
		const sessions = (worktree: string) => worktree === "/w/GH-12" ? [{ id: "s1" }] : [];
		expect(clickedNoticeSession(session, sessions)).toBe("s1");
		expect(clickedNoticeSession(stuckChecksNotice("/w/gone", 5).session, sessions)).toBeNull();
		expect(clickedNoticeSession("session-1", sessions)).toBe("session-1");
		expect(isBotNoticeId(session)).toBe(false);
	});
});
