import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createReviewerReader, readReviewers } from "../src/bun/reviewers";
import { type ReviewersLookup, readReviewersRecord } from "../src/shared/reviewers";
import { REAL_TIMBER_TIMEOUT_MS, fingerprint, git, privateFolder, readyAt, realTimber, standIn } from "./support/timber";

setDefaultTimeout(REAL_TIMBER_TIMEOUT_MS);

/**
 * Reading who can review a worktree's pull request with `timber
 * __app-reviewers` (issue 400). Fixtures in tests/fixtures/timber-app-reviewers:
 *
 * - `offline`, `bitbucket-sign-in-needed`, `not-supported`, `no-match`:
 *   recorded from the installed Timber 0.3.0 on Linux with standard input
 *   closed, an empty home folder, no tokens set, and HTTPS_PROXY pointing at
 *   a closed port, exactly as printed except that the temporary folder it
 *   ran in is written `/work/repo`. GitHub offline (exit code 0), Bitbucket
 *   without a login (0), a remote on gitlab.com (1), and a path that is no
 *   registered worktree (1).
 * - `github`, `bitbucket`: written by hand in the form of the contract
 *   (docs/ide-contract.md in Timber 0.3.0), since a found list needs a real
 *   login; the people in them are made up.
 * - `unknown-command-0.2.0.stderr`: what a Timber without the command says:
 *   Timber 0.1.2's words for `__app-issue`, with the command's name changed.
 */
const fixture = (name: string) => readFileSync(join(import.meta.dir, "fixtures", "timber-app-reviewers", name), "utf8");
const REPO = "/work/repo";

const message = (lookup: ReviewersLookup): string => {
	if (lookup.ok) throw new Error(`Expected a failure, got ${lookup.outcome}`);
	return lookup.message;
};

/** The GitHub record with some fields replaced. */
function altered(change: (record: Record<string, any>) => void, name = "github.json"): string {
	const record = JSON.parse(fixture(name));
	change(record);
	return JSON.stringify(record);
}

const UNREADABLE = "timber __app-reviewers did not answer with a record this app can read: ";

describe("readReviewersRecord, on what Timber printed", () => {
	test("GitHub: collaborators, teams, and code owners, in Timber's order", () => {
		const lookup = readReviewersRecord(fixture("github.json"), "", 0, REPO);
		expect(lookup).toEqual({
			ok: true, outcome: "found", host: "github", incomplete: [],
			reviewers: [
				{ kind: "user", id: "alice", name: "alice", codeOwner: true, defaultReviewer: false },
				{ kind: "team", id: "example/core", name: "example/core", codeOwner: true, defaultReviewer: false },
				{ kind: "user", id: "bob", name: "bob", codeOwner: false, defaultReviewer: false },
				{ kind: "team", id: "example/docs", name: "example/docs", codeOwner: false, defaultReviewer: false },
			],
		});
	});

	test("Bitbucket: account IDs and display names, one name twice, a default reviewer, and the account Timber could not read", () => {
		const lookup = readReviewersRecord(fixture("bitbucket.json"), "", 0, REPO);
		if (!lookup.ok || lookup.outcome !== "found") throw new Error("found");
		expect(lookup.host).toBe("bitbucket");
		expect(lookup.reviewers.map(candidate => [candidate.name, candidate.defaultReviewer])).toEqual([["Priya Natarajan", true], ["Alex Doe", false], ["Alex Doe", false]]);
		expect(lookup.incomplete).toEqual([{ list: "account", reason: "forbidden", diagnostic: "Bitbucket did not let this login read its account; the token needs read:user:bitbucket." }]);
	});

	test("lists Timber could not read are kept with what was read, and the outcome is still found", () => {
		const offline = readReviewersRecord(fixture("offline.json"), "", 0, REPO);
		expect(offline).toMatchObject({ ok: true, outcome: "found", host: "github", reviewers: [] });
		expect(offline.ok && offline.outcome === "found" && offline.incomplete.map(list => `${list.list} ${list.reason}`)).toEqual(["collaborators offline", "teams offline", "code-owners no-base", "account offline"]);
		const bitbucket = readReviewersRecord(fixture("bitbucket-sign-in-needed.json"), "", 0, REPO);
		expect(bitbucket.ok && bitbucket.outcome === "found" && bitbucket.incomplete.map(list => list.reason)).toEqual(["sign-in-needed", "sign-in-needed", "sign-in-needed"]);
	});

	test("failed: a remote on neither host, and a path that is no worktree", () => {
		expect(readReviewersRecord(fixture("not-supported.json"), "", 1, REPO)).toEqual({
			ok: true, outcome: "failed", reason: "not-supported",
			diagnostic: "The worktree's remote is not a github.com or bitbucket.org repository. Check its saved base, the remote setting or the origin fetch URL.",
		});
		expect(readReviewersRecord(fixture("no-match.json"), "", 1, `${REPO}/nowhere`)).toMatchObject({ ok: true, outcome: "failed", reason: "failed" });
	});

	test("a Timber without the command passes on what it said", () => {
		expect(readReviewersRecord("", fixture("unknown-command-0.2.0.stderr"), 1, REPO)).toEqual({ ok: false, message: "timber __app-reviewers exited with code 1: unknown command '__app-reviewers'" });
	});

	test("anything that does not agree is unreadable, never a guess", () => {
		const cases: [string, number | null, string][] = [
			[fixture("github.json"), 1, "it exited with code 1, which does not match its outcome"],
			[fixture("not-supported.json"), 0, "it exited with code 0, which does not match its outcome"],
			[altered(record => { record.worktree.path = "/work/other"; }), 0, "it is about another worktree"],
			[altered(record => { record.outcome = "maybe"; }), 0, "its outcome is not one this app knows"],
			[altered(record => { record.diagnostic = "x"; }), 0, "its fields do not match its outcome"],
			[altered(record => { record.pullRequestRepository = null; }), 0, "it does not say which host the pull request opens on"],
			[altered(record => { record.pullRequestRepository.host = "gitlab"; }), 0, "it does not say which host the pull request opens on"],
			[altered(record => { record.reviewers[0].kind = "bot"; }), 0, "its reviewers are not a list this app can read"],
			[altered(record => { record.reviewers[0].id = "two words"; }), 0, "its reviewers are not a list this app can read"],
			[altered(record => { record.reviewers[0].id = ""; }), 0, "its reviewers are not a list this app can read"],
			[altered(record => { record.reviewers[0].codeOwner = "yes"; }), 0, "its reviewers are not a list this app can read"],
			[altered(record => { record.reviewers = Array.from({ length: 3001 }, () => record.reviewers[0]); }), 0, "its reviewers are not a list this app can read"],
			[altered(record => { record.incomplete = [{ list: "friends", reason: "offline", diagnostic: "x" }]; }), 0, "its incomplete lists are not ones this app can read"],
			[altered(record => { record.reviewers = [{ kind: "user", id: "a", name: "a", codeOwner: false, defaultReviewer: false }]; }, "not-supported.json"), 1, "its fields do not match its outcome"],
			["{", 0, "the output is not valid JSON"],
		];
		for (const [stdout, exitCode, detail] of cases) expect(message(readReviewersRecord(stdout, "", exitCode, REPO))).toBe(`${UNREADABLE}${detail}.`);
		expect(message(readReviewersRecord(altered(record => { record.schemaVersion = 2; }), "", 0, REPO))).toContain("answered with schema version 2, and this app reads version 1 only");
	});

	test("names from the host are made safe to show, and an empty one shows the id", () => {
		const lookup = readReviewersRecord(altered(record => {
			record.reviewers[2].name = "  Bob\u001b[31mevil  ";
			record.reviewers[3].name = " ";
		}), "", 0, REPO);
		if (!lookup.ok || lookup.outcome !== "found") throw new Error("found");
		expect(lookup.reviewers[2]!.name).toBe("Bob\uFFFD[31mevil");
		expect(lookup.reviewers[3]!.name).toBe("example/docs");
	});
});

let root: string;
let folder: string;

beforeAll(() => {
	root = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-reviewers-")));
	// The working directory has a space and non-ASCII characters in it.
	folder = join(root, "my repo zażółć");
	mkdirSync(folder);
});

afterAll(() => {
	rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
});

describe("readReviewers with a stand-in Timber", () => {
	test("runs timber __app-reviewers with the worktree after --, in the repository folder, with standard input closed", async () => {
		const timber = standIn(root, "found", { stdout: fixture("github.json") });
		expect(await readReviewers(timber.path, folder, REPO)).toMatchObject({ ok: true, outcome: "found", host: "github" });
		const notes = timber.notes()!;
		expect(notes.arguments).toEqual(["__app-reviewers", "--", REPO]);
		expect(realpathSync(notes.cwd)).toBe(folder);
		expect(notes.input).toBe(0);
	});

	test("a path that looks like an option is passed as one argument after --", async () => {
		const timber = standIn(root, "dash", { stdout: fixture("no-match.json"), exitCode: 1 });
		await readReviewers(timber.path, folder, "--help; rm -rf /");
		expect(timber.notes()!.arguments).toEqual(["__app-reviewers", "--", "--help; rm -rf /"]);
	});

	test("a Timber that takes too long is stopped, and that is a failure", async () => {
		const timber = standIn(root, "stuck", { stdout: fixture("github.json"), waitMs: 5_000 });
		const started = Date.now();
		const lookup = await readReviewers(timber.path, folder, REPO, process.env, 300);
		expect(Date.now() - started).toBeLessThan(4_000);
		expect(lookup).toEqual({ ok: false, message: `timber __app-reviewers for ${REPO} was stopped before it finished. The app waits 0.3 seconds for it.` });
	});

	test("an executable that cannot be started is a failure", async () => {
		expect(message(await readReviewers(join(root, "no such timber"), folder, REPO))).toStartWith("Could not run timber __app-reviewers for ");
	});
});

describe("createReviewerReader", () => {
	const ready = readyAt("0.3.0");
	const listed = (paths: string[]) => async (path: string) => paths.includes(path);

	test("reads a worktree of a repository from the list with the Timber that was found", async () => {
		const timber = standIn(root, "reader", { stdout: fixture("offline.json") });
		const reader = createReviewerReader({ timber: async () => ready(timber.path), isListed: listed([folder]) });
		expect(await reader.read({ repository: folder, worktree: REPO })).toMatchObject({ ok: true, outcome: "found" });
	});

	test("refuses a repository not in the list, a request without a full path, and a Timber that is not ready, running nothing", async () => {
		const timber = standIn(root, "refused", { stdout: fixture("github.json") });
		const reader = createReviewerReader({ timber: async () => ready(timber.path), isListed: listed([folder]) });
		expect(await reader.read({ repository: "/elsewhere", worktree: REPO })).toEqual({ ok: false, message: "/elsewhere is not a repository in the app's list." });
		expect(await reader.read({ repository: folder, worktree: "relative" })).toEqual({ ok: false, message: "The request for reviewers names no full worktree path." });
		expect(await reader.read({ repository: "", worktree: REPO })).toEqual({ ok: false, message: "The request for reviewers names no repository." });
		expect(await reader.read(null as never)).toEqual({ ok: false, message: "The request for reviewers names no repository." });
		const missing = createReviewerReader({ timber: async () => ({ state: "not-found", source: "path", path: null }), isListed: listed([folder]) });
		expect(message(await missing.read({ repository: folder, worktree: REPO }))).toContain("Timber");
		expect(timber.notes()).toBeNull();
	});
});

/** Whether this Timber has `__app-reviewers`. Run the tests with TIMBER_APP_TIMBER_PATH naming a Timber that has it. */
function canReadReviewers(timber: string | null): boolean {
	if (timber === null) return false;
	const probe = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-probe-")));
	try {
		const result = Bun.spawnSync([timber, "__app-reviewers", "--", probe], { cwd: probe, stdin: "ignore", stdout: "pipe", stderr: "pipe", timeout: 10_000 });
		return result.stdout.toString().startsWith("{");
	} finally {
		rmSync(probe, { recursive: true, force: true });
	}
}

describe.skipIf(!canReadReviewers(realTimber))("with a real Timber that has __app-reviewers, on a real repository", () => {
	let work: string;
	let repository: string;
	let tree: string;
	let environment: Record<string, string>;

	beforeAll(() => {
		work = realpathSync(mkdtempSync(join(tmpdir(), "timber-app-reviewers-real-")));
		repository = join(work, "sample repo");
		tree = join(work, "sample-worktrees", "feat-owned");
		mkdirSync(repository);
		git(repository, "init", "-q", "-b", "main");
		mkdirSync(join(repository, ".github"));
		writeFileSync(join(repository, ".github", "CODEOWNERS"), "* @example/core\n/docs/ @alice\n");
		writeFileSync(join(repository, "README.md"), "sample\n");
		git(repository, "add", ".");
		git(repository, "commit", "-q", "-m", "init");
		git(repository, "remote", "add", "origin", "https://github.com/example/sample.git");
		// The saved base as last fetched, without a fetch.
		git(repository, "update-ref", "refs/remotes/origin/main", "HEAD");
		git(repository, "worktree", "add", "-q", "-b", "feat/owned", tree);
		mkdirSync(join(tree, "docs"));
		writeFileSync(join(tree, "docs", "guide.md"), "guide\n");
		git(tree, "add", ".");
		git(tree, "commit", "-q", "-m", "docs");
		// Saving a base takes a look at the remote, so it is written as Timber saves it (src/git/base-metadata.ts in Timber).
		const gitDir = realpathSync(git(tree, "rev-parse", "--absolute-git-dir").trim());
		const commonGitDir = realpathSync(git(repository, "rev-parse", "--path-format=absolute", "--git-common-dir").trim());
		privateFolder(join(gitDir, "timber"));
		writeFileSync(join(gitDir, "timber", "base.json"), `${JSON.stringify({ version: 1, ref: "refs/remotes/origin/main", worktreePath: tree, commonGitDir, worktreeGitDir: gitDir })}\n`, { mode: 0o600 });
		// Only what Timber needs, so nothing of the person's own settings or logins is read, and GitHub cannot be reached.
		environment = {
			PATH: process.env.PATH ?? "", HOME: join(work, "home"), XDG_CONFIG_HOME: join(work, "config"), XDG_STATE_HOME: join(work, "state"), XDG_DATA_HOME: join(work, "data"),
			GH_CONFIG_DIR: join(work, "gh"), HTTPS_PROXY: "http://127.0.0.1:9", https_proxy: "http://127.0.0.1:9",
		};
	});

	afterAll(() => {
		rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
	});

	test("GitHub: code owners come from local Git, the lists that need GitHub are incomplete, and nothing changes", async () => {
		const before = [fingerprint(repository), fingerprint(tree)];
		const lookup = await readReviewers(realTimber!, repository, tree, environment);
		if (!lookup.ok || lookup.outcome !== "found") throw new Error(`found: ${JSON.stringify(lookup)}`);
		expect(lookup.host).toBe("github");
		// The last matching line decides: /docs/ belongs to alice.
		expect(lookup.reviewers.filter(candidate => candidate.codeOwner).map(candidate => candidate.id)).toEqual(["alice"]);
		const lists = lookup.incomplete.map(list => list.list);
		expect(lists).toContain("collaborators");
		expect(lists).not.toContain("code-owners");
		for (const list of lookup.incomplete) expect(["offline", "sign-in-needed"]).toContain(list.reason);
		expect([fingerprint(repository), fingerprint(tree)]).toEqual(before);
	});

	test("a remote on neither host is not supported, and Timber contacts nothing and changes nothing", async () => {
		git(repository, "remote", "set-url", "origin", "https://gitlab.com/example/sample.git");
		try {
			const before = [fingerprint(repository), fingerprint(tree)];
			expect(await readReviewers(realTimber!, repository, tree, environment)).toMatchObject({ ok: true, outcome: "failed", reason: "not-supported" });
			expect([fingerprint(repository), fingerprint(tree)]).toEqual(before);
		} finally {
			git(repository, "remote", "set-url", "origin", "https://github.com/example/sample.git");
		}
	});
});
