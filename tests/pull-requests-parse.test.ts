import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type PullRequestEntry, type PullRequestList, descriptionText, pullRequestOf, readPullRequestList } from "../src/shared/pull-requests";

/**
 * `offline`, `sign-in-needed` (a token GitHub refused), `no-login`,
 * `not-github`, `not-a-repository`, and the standard error of Timber 0.1.2,
 * which has no `__app-pr`, were recorded from Timber on Linux, exactly as
 * printed, except that the temporary folder they ran in is written `/work`.
 * `found` is written by hand to the same shape, checked field by field
 * against a real run: the repository it was recorded from is private. Its
 * reviewers follow Timber 0.1.3's contract (docs/ide-contract.md in the
 * Timber repository); the real run they were checked against had none.
 * `not-github` has Timber 0.1.4's wording and `pullRequestRepository`, and
 * `bitbucket-sign-in-needed` was recorded from Timber 0.1.4 with no
 * Bitbucket login. `bitbucket-found` is written by hand to Timber 0.1.4's
 * contract for Bitbucket Cloud: display names, a bot, and no team, with
 * `viewerIsAuthor` as the first Timber after 0.5.2 gives it there
 * (Coding-M8s/timber#321).
 */
const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "timber-app-pr", name), "utf8");

const ok = (list: PullRequestList): PullRequestEntry[] => {
	if (!list.ok) throw new Error(list.message);
	return list.worktrees;
};

describe("descriptionText", () => {
	test("keeps lines and tabs, makes Windows line endings one break, and replaces other control characters", () => {
		expect(descriptionText("  One\r\nTwo\rThree\n\tindented\u0007\u001b[31m  ")).toBe("One\nTwo\nThree\n\tindented\uFFFD\uFFFD[31m");
		expect(descriptionText("a\u2028b")).toBe("a\uFFFDb");
	});

	test("cuts a long description short with an ellipsis", () => {
		expect(descriptionText("abcdef", 4)).toBe("abc\u2026");
		expect(descriptionText("abcd", 4)).toBe("abcd");
	});
});

describe("readPullRequestList", () => {
	test("reads each state, the checks by status, and the review decision, each run, and the description as text", () => {
		const entries = ok(readPullRequestList(fixture("found.json"), "", 0));
		expect(entries.map(entry => [entry.path, entry.outcome])).toEqual([
			["/work/sample", "none"],
			["/work/sample-worktrees/feat-approved", "found"],
			["/work/sample-worktrees/feat-changes", "found"],
			["/work/sample-worktrees/feat-draft", "found"],
			["/work/sample-worktrees/fix-merged", "found"],
			["/work/sample-worktrees/old-closed", "found"],
			["/work/sample-worktrees/review", "none"],
		]);
		expect(entries[1]).toEqual({
			path: "/work/sample-worktrees/feat-approved",
			branch: "feat/approved",
			outcome: "found",
			pullRequest: {
				number: 12,
				url: "https://github.com/example/sample/pull/12",
				title: "Add the approved feature",
				state: "open",
				baseBranch: "main",
				// A skipped run counts as none of these.
				checks: {
					summary: "passing",
					passing: 2,
					failing: 0,
					pending: 0,
					runs: [
						{ name: "test", status: "passing", url: "https://github.com/example/sample/actions/runs/1" },
						{ name: "lint", status: "passing", url: "https://github.com/example/sample/actions/runs/2" },
						{ name: "docs", status: "skipped", url: "https://github.com/example/sample/actions/runs/3" },
					],
				},
				review: "approved",
				reviewers: [
					{ kind: "user", name: "alice", state: "approved", url: "https://github.com/alice" },
					{ kind: "bot", name: "copilot-pull-request-reviewer", state: "commented", url: null },
				],
				reviewersComplete: true,
				// Markup stays text: nothing here is ever rendered as markup.
				description: "Closes #11.\n\n<b>Markup</b> stays text.",
				viewerIsAuthor: true,
				mergeable: "mergeable",
				headCommit: "000000000000000000000000000000000000000c",
			},
		});
		const pulls = entries.flatMap(entry => entry.outcome === "found" ? [entry.pullRequest] : []);
		expect(pulls.map(pull => [pull.number, pull.state, pull.checks.summary, pull.review])).toEqual([
			[12, "open", "passing", "approved"],
			[13, "open", "failing", "changes-requested"],
			[14, "draft", "pending", "review-required"],
			[9, "merged", "passing", "none"],
			[7, "closed", "none", "none"],
		]);
		expect(pulls[1]!.checks).toMatchObject({ summary: "failing", passing: 1, failing: 1, pending: 1 });
		// A status with no link keeps none.
		expect(pulls[1]!.checks.runs.at(-1)).toEqual({ name: "legacy status", status: "pending", url: null });
		expect(pulls[4]!.checks.runs).toEqual([]);
		expect(pulls[1]!.description).toBe("");
		// Text from GitHub is trimmed, and a control character cannot reach the screen.
		expect(pulls[2]!.title).toBe("Work in progress�");
	});

	test("reads whether the signed-in login opened each one, and a missing or odd answer as not known (issue 688)", () => {
		const pulls = ok(readPullRequestList(fixture("found.json"), "", 0)).flatMap(entry => entry.outcome === "found" ? [entry.pullRequest] : []);
		// Pull request 14 has no viewerIsAuthor, as from a Timber before 0.5.0.
		expect(pulls.map(pull => [pull.number, pull.viewerIsAuthor])).toEqual([[12, true], [13, false], [14, null], [9, true], [7, false]]);
		const record = JSON.parse(fixture("found.json"));
		record.worktrees[1].pullRequest.viewerIsAuthor = "yes";
		const odd = ok(readPullRequestList(JSON.stringify(record), "", 0))[1]!;
		expect(odd.outcome === "found" && odd.pullRequest.viewerIsAuthor).toBeNull();
	});

	test("reads whether each one conflicts with its base, and leaves it out when Timber did not say or said something odd (issue 1027)", () => {
		const pulls = ok(readPullRequestList(fixture("found.json"), "", 0)).flatMap(entry => entry.outcome === "found" ? [entry.pullRequest] : []);
		// Pull request 14 has no mergeable, as from Timber 0.5.4 or older; Timber says null for a merged or closed one.
		expect(pulls.map(pull => [pull.number, pull.mergeable])).toEqual([[12, "mergeable"], [13, "conflicting"], [14, undefined], [9, undefined], [7, undefined]]);
		expect(pulls.map(pull => "mergeable" in pull)).toEqual([true, true, false, false, false]);
		// Pull request 12 says "mergeable" in the fixture; each answer below takes its place.
		const readAs = (value: unknown) => {
			const record = JSON.parse(fixture("found.json"));
			record.worktrees[1].pullRequest.mergeable = value;
			const entry = ok(readPullRequestList(JSON.stringify(record), "", 0))[1]!;
			return entry.outcome === "found" ? entry.pullRequest.mergeable : "not found";
		};
		expect(readAs("unknown")).toBe("unknown");
		for (const odd of ["CONFLICTING", true, null, 3]) expect(readAs(odd)).toBeUndefined();
	});

	test("reads the head commit in lower case, and leaves out one that is no commit id (issue 1246)", () => {
		const readAs = (value: unknown) => {
			const record = JSON.parse(fixture("found.json"));
			record.worktrees[1].pullRequest.headCommit = value;
			const entry = ok(readPullRequestList(JSON.stringify(record), "", 0))[1]!;
			return entry.outcome === "found" ? entry.pullRequest.headCommit : "not found";
		};
		expect(readAs("ABCDEF123456")).toBe("abcdef123456");
		for (const odd of ["main", "abc", null, 3]) expect(readAs(odd)).toBeUndefined();
	});

	test("a check link that is not https is not offered, and a run that is not one refuses the list", () => {
		const record = JSON.parse(fixture("found.json"));
		record.worktrees[1].pullRequest.checks.runs[0].url = "javascript:alert(1)";
		record.worktrees[1].pullRequest.checks.runs[1].url = "http://ci.example/run/2";
		const entries = ok(readPullRequestList(JSON.stringify(record), "", 0));
		const pull = entries[1]!.outcome === "found" ? entries[1]!.pullRequest : null;
		expect(pull?.checks.runs.slice(0, 2).map(run => run.url)).toEqual([null, null]);

		record.worktrees[1].pullRequest.checks.runs[0].url = 7;
		expect(readPullRequestList(JSON.stringify(record), "", 0).ok).toBe(false);
	});

	test("reads each reviewer in Timber's order, its kind and state, and whether the list is complete", () => {
		const entries = ok(readPullRequestList(fixture("found.json"), "", 0));
		const pulls = entries.flatMap(entry => entry.outcome === "found" ? [entry.pullRequest] : []);
		expect(pulls[1]!.reviewers).toEqual([
			{ kind: "team", name: "example/maintainers", state: "requested", url: "https://github.com/orgs/example/teams/maintainers" },
			{ kind: "user", name: "bob", state: "changes-requested", url: "https://github.com/bob" },
			{ kind: "user", name: "carol", state: "dismissed", url: "https://github.com/carol" },
		]);
		expect(pulls.map(pull => [pull.number, pull.reviewers.length, pull.reviewersComplete])).toEqual([
			[12, 2, true],
			[13, 3, true],
			[14, 1, false],
			[9, 1, true],
			[7, 0, true],
		]);
	});

	test("a reviewer link that is not https is not offered, and reviewer names are made safe to show", () => {
		const record = JSON.parse(fixture("found.json"));
		record.worktrees[1].pullRequest.reviewers[0].url = "javascript:alert(1)";
		record.worktrees[1].pullRequest.reviewers[0].name = " alice\u0007 ";
		const entries = ok(readPullRequestList(JSON.stringify(record), "", 0));
		const pull = entries[1]!.outcome === "found" ? entries[1]!.pullRequest : null;
		expect(pull?.reviewers[0]).toEqual({ kind: "user", name: "alice\uFFFD", state: "approved", url: null });
	});

	test("reviewers that are not Timber 0.1.3's refuse the list", () => {
		const record = JSON.parse(fixture("found.json"));
		const broken = (change: (pull: any) => void) => {
			const copy = structuredClone(record);
			change(copy.worktrees[1].pullRequest);
			return readPullRequestList(JSON.stringify(copy), "", 0).ok;
		};
		expect(broken(pull => void delete pull.reviewers)).toBe(false);
		expect(broken(pull => void delete pull.reviewersComplete)).toBe(false);
		expect(broken(pull => void (pull.reviewersComplete = "yes"))).toBe(false);
		expect(broken(pull => void (pull.reviewers = {}))).toBe(false);
		expect(broken(pull => void (pull.reviewers[0].kind = "robot"))).toBe(false);
		expect(broken(pull => void (pull.reviewers[0].state = "pending"))).toBe(false);
		expect(broken(pull => void (pull.reviewers[0].name = 7))).toBe(false);
		expect(broken(pull => void (pull.reviewers[0].url = 7))).toBe(false);
		expect(broken(pull => void (pull.reviewers[0] = null))).toBe(false);
	});

	test("a pull request without a description as text refuses the list", () => {
		const record = JSON.parse(fixture("found.json"));
		delete record.worktrees[1].pullRequest.description;
		expect(readPullRequestList(JSON.stringify(record), "", 0).ok).toBe(false);
	});

	test("a detached HEAD has no pull request and no branch", () => {
		const entries = ok(readPullRequestList(fixture("found.json"), "", 0));
		expect(entries.at(-1)).toEqual({ path: "/work/sample-worktrees/review", branch: null, outcome: "none" });
	});

	test("each reason a lookup failed comes through for every branch, with Timber's diagnostic", () => {
		const cases = [
			["offline.json", "offline", "Cannot reach GitHub; check connectivity and try again."],
			["sign-in-needed.json", "sign-in-needed", "GitHub rejected the login; check your environment token or sign in with gh auth login."],
			["no-login.json", "sign-in-needed", "No usable GitHub login. Sign in with gh auth login, or set GH_TOKEN or GITHUB_TOKEN to a valid token."],
			["not-github.json", "not-github", "The selected remote is not a github.com or bitbucket.org repository. Pull requests are read from github.com and bitbucket.org only; check the remote setting or the origin fetch URL."],
		] as const;
		for (const [name, reason, diagnostic] of cases) {
			expect(ok(readPullRequestList(fixture(name), "", 1))).toEqual([
				{ path: "/work/sample", branch: "main", outcome: "failed", reason, diagnostic },
				{ path: "/work/sample-worktrees/feat-login", branch: "feat/login", outcome: "failed", reason, diagnostic },
				{ path: "/work/sample-worktrees/review", branch: null, outcome: "none" },
			]);
		}
	});

	test("the host comes from the pull request repository: GitHub, Bitbucket, or none when the remote is on neither", () => {
		const host = (list: PullRequestList) => list.ok ? list.host : "not read";
		const record = JSON.parse(fixture("found.json"));
		// A record from before Timber 0.1.4 names no host.
		expect(host(readPullRequestList(fixture("found.json"), "", 0))).toBeUndefined();
		record.pullRequestRepository = { host: "github", owner: "example", name: "sample" };
		expect(host(readPullRequestList(JSON.stringify(record), "", 0))).toBe("github");
		expect(host(readPullRequestList(fixture("bitbucket-found.json"), "", 0))).toBe("bitbucket");
		expect(host(readPullRequestList(fixture("bitbucket-sign-in-needed.json"), "", 1))).toBe("bitbucket");
		expect(host(readPullRequestList(fixture("not-github.json"), "", 1))).toBeUndefined();
	});

	test("a pull request repository on a host this app does not know, or not one at all, refuses the list", () => {
		const record = JSON.parse(fixture("bitbucket-found.json"));
		for (const repository of [{ host: "gitlab", owner: "example", name: "sample" }, { owner: "example", name: "sample" }, "bitbucket"]) {
			record.pullRequestRepository = repository;
			const list = readPullRequestList(JSON.stringify(record), "", 0);
			expect(list.ok).toBe(false);
			if (!list.ok) expect(list.message).toStartWith("timber __app-pr did not answer with a record this app can read: its pull request repository");
		}
	});

	test("reads a Bitbucket pull request: build statuses as checks, display names and a bot as reviewers, and its description as text", () => {
		const list = readPullRequestList(fixture("bitbucket-found.json"), "", 0);
		expect(list.ok && list.host).toBe("bitbucket");
		const entries = ok(list);
		expect(entries.map(entry => [entry.branch, entry.outcome])).toEqual([["main", "none"], ["TIM-80-login", "found"], ["TIM-81-old", "found"]]);
		expect(entries[1]).toEqual({
			path: "/work/sample-worktrees/tim-80-login",
			branch: "TIM-80-login",
			outcome: "found",
			pullRequest: {
				number: 7,
				url: "https://bitbucket.org/example/sample/pull-requests/7",
				title: "TIM-80 Sign in with a saved login",
				state: "open",
				baseBranch: "main",
				checks: {
					summary: "failing",
					passing: 1,
					failing: 1,
					pending: 1,
					runs: [
						{ name: "Pipeline #41", status: "failing", url: "https://bitbucket.org/example/sample/pipelines/results/41" },
						{ name: "lint", status: "passing", url: "https://bitbucket.org/example/sample/pipelines/results/41/steps/lint" },
						{ name: "deploy preview", status: "pending", url: null },
					],
				},
				review: "changes-requested",
				reviewers: [
					{ kind: "user", name: "Alex Example", state: "changes-requested", url: "https://bitbucket.org/alex-example/" },
					{ kind: "user", name: "Sam Example", state: "approved", url: "https://bitbucket.org/sam-example/" },
					{ kind: "bot", name: "Example CI", state: "commented", url: "https://bitbucket.org/example-ci/" },
					{ kind: "user", name: "Robin Example", state: "requested", url: "https://bitbucket.org/robin-example/" },
				],
				reviewersComplete: true,
				description: "Closes **TIM-80**.\n\n* Reads the saved login",
				// Timber compared the signed-in Bitbucket account with the author's.
				viewerIsAuthor: true,
				// From the Git check in its mergeability checks.
				mergeable: "conflicting",
			},
		});
		expect(entries[2]).toMatchObject({ outcome: "found", pullRequest: { number: 3, state: "closed", checks: { summary: "none", runs: [] }, review: "none", reviewers: [], viewerIsAuthor: false } });
		expect(entries[2]?.outcome === "found" && "mergeable" in entries[2].pullRequest).toBe(false);
	});

	test("a Bitbucket pull request's author is not known without viewerIsAuthor: from an older Timber, or when Timber cannot read the account", () => {
		const record = JSON.parse(fixture("bitbucket-found.json"));
		delete record.worktrees[1].pullRequest.viewerIsAuthor;
		record.worktrees[2].pullRequest.viewerIsAuthor = null;
		const pulls = ok(readPullRequestList(JSON.stringify(record), "", 0)).flatMap(entry => entry.outcome === "found" ? [entry.pullRequest] : []);
		expect(pulls.map(pull => [pull.number, pull.viewerIsAuthor])).toEqual([[7, null], [3, null]]);
	});

	test("a missing Bitbucket login fails every branch with sign-in-needed and Timber's diagnostic", () => {
		const diagnostic = "No usable Bitbucket login. Run timber setup to save an Atlassian email and Bitbucket API token, or set BITBUCKET_EMAIL and BITBUCKET_API_TOKEN.";
		expect(readPullRequestList(fixture("bitbucket-sign-in-needed.json"), "", 1)).toEqual({
			ok: true,
			host: "bitbucket",
			worktrees: [
				{ path: "/work/sample", branch: "main", outcome: "failed", reason: "sign-in-needed", diagnostic },
				{ path: "/work/sample-worktrees/feat-login", branch: "feat/login", outcome: "failed", reason: "sign-in-needed", diagnostic },
			],
		});
	});

	test("a repository Timber could not read is a failure with its diagnostic, never an empty answer", () => {
		expect(readPullRequestList(fixture("not-a-repository.json"), "", 1)).toEqual({
			ok: false,
			message: "timber __app-pr could not read the repository: Not a Git repository: /work",
		});
	});

	test("a Timber without the command says so", () => {
		expect(readPullRequestList("", fixture("unknown-command-0.1.2.stderr"), 1)).toEqual({
			ok: false,
			message: "timber __app-pr exited with code 1: unknown command '__app-pr'",
		});
	});

	test("an exit code other than 0 or 1, or none, is a failure even with a record", () => {
		expect(readPullRequestList(fixture("found.json"), "", 2)).toEqual({ ok: false, message: "timber __app-pr exited with code 2 without saying why." });
		expect(readPullRequestList(fixture("found.json"), "", null)).toEqual({ ok: false, message: "timber __app-pr did not exit by itself without saying why." });
	});

	test("an exit code that does not match the entries is not trusted", () => {
		const found = readPullRequestList(fixture("found.json"), "", 1);
		expect(found.ok).toBe(false);
		expect(!found.ok && found.message).toContain("does not match its entries");
		expect(readPullRequestList(fixture("offline.json"), "", 0).ok).toBe(false);
	});

	test("another schema version is refused by name", () => {
		const record = fixture("found.json").replace('"schemaVersion":1', '"schemaVersion":2');
		expect(readPullRequestList(record, "", 0)).toEqual({
			ok: false,
			message: "timber __app-pr answered with schema version 2, and this app reads version 1 only. Update Timber app, or install a Timber that matches it.",
		});
	});

	test("one entry that cannot be read fails the whole answer", () => {
		const record = JSON.parse(fixture("found.json"));
		const broken = (change: (value: any) => void) => {
			const copy = structuredClone(record);
			change(copy);
			return readPullRequestList(JSON.stringify(copy), "", 0);
		};
		const unreadable = (list: PullRequestList) => !list.ok && list.message.startsWith("timber __app-pr did not answer with a record this app can read: worktree ");
		expect(unreadable(broken(copy => void (copy.worktrees[1].pullRequest.state = "reopened")))).toBe(true);
		expect(unreadable(broken(copy => void (copy.worktrees[1].pullRequest.checks.runs[0].status = "neutral")))).toBe(true);
		expect(unreadable(broken(copy => void (copy.worktrees[1].pullRequest.review = "maybe")))).toBe(true);
		expect(unreadable(broken(copy => void (copy.worktrees[1].pullRequest.number = "12")))).toBe(true);
		expect(unreadable(broken(copy => void (copy.worktrees[1].pullRequest = null)))).toBe(true);
		expect(unreadable(broken(copy => void (copy.worktrees[0].outcome = "maybe")))).toBe(true);
		// Only an https link is ever opened.
		expect(unreadable(broken(copy => void (copy.worktrees[1].pullRequest.url = "javascript:alert(1)")))).toBe(true);
		expect(unreadable(broken(copy => void (copy.worktrees[1].pullRequest.url = "http://github.com/example/sample/pull/12")))).toBe(true);
	});

	test("output that is not a record is a failure with a message", () => {
		expect(readPullRequestList("", "", 0)).toEqual({ ok: false, message: "timber __app-pr did not answer with a record this app can read: it printed nothing." });
		expect(readPullRequestList("{", "", 0)).toEqual({ ok: false, message: "timber __app-pr did not answer with a record this app can read: the output is not valid JSON." });
		expect(readPullRequestList("[]", "", 0)).toEqual({ ok: false, message: "timber __app-pr did not answer with a record this app can read: the output is not a JSON object." });
		expect(readPullRequestList('{"schemaVersion":1,"diagnostic":null}', "", 0)).toEqual({ ok: false, message: "timber __app-pr did not answer with a record this app can read: it has no list of worktrees." });
	});

	test("an entry is found by its worktree path", () => {
		const list = readPullRequestList(fixture("found.json"), "", 0);
		expect(pullRequestOf(list, "/work/sample-worktrees/fix-merged")?.outcome).toBe("found");
		expect(pullRequestOf(list, "/work/elsewhere")).toBeNull();
		expect(pullRequestOf(undefined, "/work/sample")).toBeNull();
		expect(pullRequestOf({ ok: false, message: "no" }, "/work/sample")).toBeNull();
	});
});
